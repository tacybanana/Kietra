import type { ProfileThresholds, SensoryAuditReport } from '../../types/kietra';
import {
  analyzeAudioBuffer,
  type AcousticAnalysisOptions,
  type AcousticAnalysisResult,
  type AudioBufferLike,
} from './acousticAnalyzer';
import { buildSensoryAuditReport } from '../scoring/sensoryScorer';

/**
 * Deterministic Audio Sensory Stabilizer (Zero LLM)
 *
 * DSP Signal Chain (Browser OfflineAudioContext with Post-Render Clamp & Pure-TS Fallback):
 * 1. High-pass Biquad Filter: f0 = 80 Hz, Q = 0.707 (removes low-frequency rumble/DC offset).
 * 2. Peaking Biquad Filter:   f0 = 3500 Hz, Q = 1.2, gain = thresholds.harshFreqCutDb
 *    (attenuates piercing 2-6 kHz vocal sibilance & mic harshness).
 * 3. Dynamics Compressor:     threshold = clamp(thresholds.limiterCeilingDb - 17, -24, -16) dBFS,
 *    knee = 6 dB, ratio = 8:1, attack = 3 ms, release = 150 ms (5 ms lookahead in Pure-TS fallback)
 *    (tames sudden spikes without distorting calm <= -24 dBFS baseline audio).
 * 4. Peak Limiter:            threshold = thresholds.limiterCeilingDb,
 *    knee = 0 dB, ratio = 20:1, attack = 1 ms, release = 50 ms + deterministic per-channel ceiling clamp
 *    (guarantees output peaks never exceed thresholds.limiterCeilingDb even with Web Audio auto-makeup gain).
 */

export interface StabilizeAndVerifyResult {
  stabilizedBuffer: AudioBufferLike;
  beforeAnalysis: AcousticAnalysisResult;
  afterAnalysis: AcousticAnalysisResult;
  report: SensoryAuditReport;
}

interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const HIGHPASS_HZ = 80;
const HIGHPASS_Q = Math.SQRT1_2; // 0.7071
const HARSH_PEAK_HZ = 3500;
const HARSH_PEAK_Q = 1.2;

const COMPRESSOR_RATIO = 8;
const COMPRESSOR_KNEE_DB = 6;
const COMPRESSOR_ATTACK_SEC = 0.003;
const COMPRESSOR_RELEASE_SEC = 0.15;
const COMPRESSOR_LOOKAHEAD_SEC = 0.005;

const LIMITER_RATIO = 20;
const LIMITER_ATTACK_SEC = 0.001;
const LIMITER_RELEASE_SEC = 0.05;
const LIMITER_LOOKAHEAD_SEC = 0.002;

const MIN_AMPLITUDE = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeCompressorThresholdDb(thresholds: ProfileThresholds): number {
  return clamp(thresholds.limiterCeilingDb - 17, -24, -16);
}

function createHighpassCoefficients(sampleRate: number, freqHz: number, q: number): BiquadCoefficients {
  if (freqHz <= 0 || freqHz >= sampleRate * 0.45) {
    return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  }
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const a0 = 1 + alpha;

  return {
    b0: (1 + cosW0) / 2 / a0,
    b1: -(1 + cosW0) / a0,
    b2: (1 + cosW0) / 2 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function createPeakingCoefficients(
  sampleRate: number,
  freqHz: number,
  q: number,
  gainDb: number
): BiquadCoefficients {
  if (freqHz <= 0 || freqHz >= sampleRate * 0.45 || Math.abs(gainDb) < 1e-4) {
    return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  }
  const A = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const a0 = 1 + alpha / A;

  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

function applyBiquadInPlace(samples: Float32Array, coeff: BiquadCoefficients): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const { b0, b1, b2, a1, a2 } = coeff;

  for (let i = 0; i < samples.length; i++) {
    const x0 = Number.isFinite(samples[i]) ? samples[i] : 0;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = y0;
  }
}

/**
 * Computes sliding-window forward peak max_{j in [i, min(N-1, i + lookahead)]} detector[j]
 * in O(N) time so compressor/limiter envelopes anticipate sudden transients without overshoot.
 */
function computeLookaheadDetector(
  channels: Float32Array[],
  length: number,
  lookaheadSamples: number
): Float32Array {
  const linked = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let peak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const absVal = Math.abs(channels[ch][i]);
      if (absVal > peak) peak = absVal;
    }
    linked[i] = peak;
  }

  if (lookaheadSamples <= 0) {
    return linked;
  }

  const out = new Float32Array(length);
  const deque = new Int32Array(length);
  let head = 0;
  let tail = 0;
  let writeIdx = 0;

  for (let i = 0; i < length + lookaheadSamples; i++) {
    if (i < length) {
      const val = linked[i];
      while (tail > head && linked[deque[tail - 1]] <= val) {
        tail--;
      }
      deque[tail++] = i;
    }

    if (i >= lookaheadSamples) {
      while (head < tail && deque[head] < writeIdx) {
        head++;
      }
      out[writeIdx] = linked[deque[head]];
      writeIdx++;
    }
  }

  return out;
}

function computeSoftKneeGainDb(
  inputDb: number,
  thresholdDb: number,
  ratio: number,
  kneeDb: number
): number {
  const halfKnee = kneeDb / 2;
  const overshoot = inputDb - thresholdDb;

  if (kneeDb > 0 && Math.abs(overshoot) <= halfKnee) {
    const x = overshoot + halfKnee;
    const outputDb = inputDb + ((1 / ratio - 1) * x * x) / (2 * kneeDb);
    return outputDb - inputDb;
  }

  if (overshoot > halfKnee) {
    const outputDb = thresholdDb + overshoot / ratio;
    return outputDb - inputDb;
  }

  return 0;
}

function applyLinkedDynamicsStage(
  channels: Float32Array[],
  length: number,
  sampleRate: number,
  params: {
    thresholdDb: number;
    ratio: number;
    kneeDb: number;
    attackSec: number;
    releaseSec: number;
    lookaheadSec: number;
    hardCeilingLinear?: number;
  }
): void {
  const lookaheadSamples = Math.max(0, Math.round(params.lookaheadSec * sampleRate));
  const detector = computeLookaheadDetector(channels, length, lookaheadSamples);

  const attackCoeff = Math.exp(-1 / Math.max(1, params.attackSec * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, params.releaseSec * sampleRate));
  let env = 0;

  for (let i = 0; i < length; i++) {
    const target = detector[i];
    const coeff = target > env ? attackCoeff : releaseCoeff;
    env = coeff * env + (1 - coeff) * target;

    const envDb = 20 * Math.log10(Math.max(env, MIN_AMPLITUDE));
    const gainDb = computeSoftKneeGainDb(envDb, params.thresholdDb, params.ratio, params.kneeDb);
    const gain = gainDb < 0 ? 10 ** (gainDb / 20) : 1;

    for (let ch = 0; ch < channels.length; ch++) {
      let sample = channels[ch][i] * gain;
      if (params.hardCeilingLinear !== undefined) {
        if (sample > params.hardCeilingLinear) sample = params.hardCeilingLinear;
        else if (sample < -params.hardCeilingLinear) sample = -params.hardCeilingLinear;
      }
      channels[ch][i] = sample;
    }
  }
}

function createAudioBufferLike(channels: Float32Array[], sampleRate: number): AudioBufferLike {
  const length = channels[0]?.length ?? 0;
  return {
    sampleRate,
    length,
    duration: sampleRate > 0 ? length / sampleRate : 0,
    numberOfChannels: channels.length,
    getChannelData(channel: number): Float32Array {
      if (channel < 0 || channel >= channels.length) {
        throw new RangeError(`Invalid channel index ${channel}`);
      }
      return channels[channel];
    },
  };
}

/**
 * Deterministic per-channel hard-clamp pass at `ceilingLinear` (also sanitizes non-finite samples).
 */
function clampBufferInPlace(buffer: AudioBufferLike, ceilingLinear: number): void {
  const safeCeiling = Number.isFinite(ceilingLinear) && ceilingLinear >= 0 ? ceilingLinear : 1;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < channelData.length; i++) {
      const sample = channelData[i];
      if (!Number.isFinite(sample)) {
        channelData[i] = 0;
      } else if (sample > safeCeiling) {
        channelData[i] = safeCeiling;
      } else if (sample < -safeCeiling) {
        channelData[i] = -safeCeiling;
      }
    }
  }
}

/**
 * Pure-TypeScript deterministic implementation of the Kietra DSP stabilization chain.
 * Used in headless/Node verification and as an automatic fallback when Web Audio
 * `OfflineAudioContext` is unavailable or rejects buffer parameters (e.g. sample rate or channels).
 */
export function stabilizePcmDeterministic(
  buffer: AudioBufferLike,
  thresholds: ProfileThresholds
): AudioBufferLike {
  const numChannels = Math.max(1, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = Math.max(0, buffer.length);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const src = ch < buffer.numberOfChannels ? buffer.getChannelData(ch) : new Float32Array(length);
    channels.push(new Float32Array(src));
  }

  if (length === 0 || sampleRate <= 0) {
    return createAudioBufferLike(channels, Math.max(1, sampleRate));
  }

  const highpassCoeff = createHighpassCoefficients(sampleRate, HIGHPASS_HZ, HIGHPASS_Q);
  const peakingCoeff = createPeakingCoefficients(
    sampleRate,
    HARSH_PEAK_HZ,
    HARSH_PEAK_Q,
    thresholds.harshFreqCutDb
  );

  for (let ch = 0; ch < numChannels; ch++) {
    applyBiquadInPlace(channels[ch], highpassCoeff);
    applyBiquadInPlace(channels[ch], peakingCoeff);
  }

  applyLinkedDynamicsStage(channels, length, sampleRate, {
    thresholdDb: computeCompressorThresholdDb(thresholds),
    ratio: COMPRESSOR_RATIO,
    kneeDb: COMPRESSOR_KNEE_DB,
    attackSec: COMPRESSOR_ATTACK_SEC,
    releaseSec: COMPRESSOR_RELEASE_SEC,
    lookaheadSec: COMPRESSOR_LOOKAHEAD_SEC,
  });

  const limiterCeilingLinear = 10 ** (thresholds.limiterCeilingDb / 20);
  applyLinkedDynamicsStage(channels, length, sampleRate, {
    thresholdDb: thresholds.limiterCeilingDb,
    ratio: LIMITER_RATIO,
    kneeDb: 0,
    attackSec: LIMITER_ATTACK_SEC,
    releaseSec: LIMITER_RELEASE_SEC,
    lookaheadSec: LIMITER_LOOKAHEAD_SEC,
    hardCeilingLinear: limiterCeilingLinear,
  });

  return createAudioBufferLike(channels, sampleRate);
}

/**
 * Stabilizes audio using the browser Web Audio `OfflineAudioContext` DSP graph when available.
 * Runs a post-render deterministic per-channel hard-clamp pass at `thresholds.limiterCeilingDb`
 * so peaks can never overshoot due to compressor auto-makeup gain, and falls back cleanly to
 * `stabilizePcmDeterministic` if `OfflineAudioContext` is unavailable or rejects buffer parameters.
 */
export async function stabilizeAudioBuffer(
  buffer: AudioBufferLike,
  thresholds: ProfileThresholds
): Promise<AudioBufferLike> {
  if (buffer.length <= 0 || buffer.numberOfChannels <= 0 || buffer.sampleRate <= 0) {
    return stabilizePcmDeterministic(buffer, thresholds);
  }

  const OfflineCtx =
    typeof globalThis !== 'undefined' ? globalThis.OfflineAudioContext : undefined;

  if (typeof OfflineCtx !== 'function') {
    return stabilizePcmDeterministic(buffer, thresholds);
  }

  try {
    const offlineCtx = new OfflineCtx(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    const audioBuffer = offlineCtx.createBuffer(
      buffer.numberOfChannels,
      buffer.length,
      buffer.sampleRate
    );

    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const src = buffer.getChannelData(ch);
      const copy = new Float32Array(src.length);
      for (let i = 0; i < src.length; i++) {
        copy[i] = Number.isFinite(src[i]) ? src[i] : 0;
      }
      audioBuffer.copyToChannel(copy, ch);
    }

    const source = offlineCtx.createBufferSource();
    source.buffer = audioBuffer;

    const highpass = offlineCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = HIGHPASS_HZ;
    highpass.Q.value = HIGHPASS_Q;

    const harshCut = offlineCtx.createBiquadFilter();
    harshCut.type = 'peaking';
    harshCut.frequency.value = HARSH_PEAK_HZ;
    harshCut.Q.value = HARSH_PEAK_Q;
    harshCut.gain.value = thresholds.harshFreqCutDb;

    const compressor = offlineCtx.createDynamicsCompressor();
    compressor.threshold.value = computeCompressorThresholdDb(thresholds);
    compressor.knee.value = COMPRESSOR_KNEE_DB;
    compressor.ratio.value = COMPRESSOR_RATIO;
    compressor.attack.value = COMPRESSOR_ATTACK_SEC;
    compressor.release.value = COMPRESSOR_RELEASE_SEC;

    const limiter = offlineCtx.createDynamicsCompressor();
    limiter.threshold.value = thresholds.limiterCeilingDb;
    limiter.knee.value = 0;
    limiter.ratio.value = LIMITER_RATIO;
    limiter.attack.value = LIMITER_ATTACK_SEC;
    limiter.release.value = LIMITER_RELEASE_SEC;

    source.connect(highpass);
    highpass.connect(harshCut);
    harshCut.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(offlineCtx.destination);

    source.start(0);
    const rendered = await offlineCtx.startRendering();
    const limiterCeilingLinear = 10 ** (thresholds.limiterCeilingDb / 20);
    clampBufferInPlace(rendered, limiterCeilingLinear);
    return rendered;
  } catch {
    return stabilizePcmDeterministic(buffer, thresholds);
  }
}

/**
 * Runs closed-loop sensory audit:
 * 1. Analyze original buffer (Before)
 * 2. Stabilize via OfflineAudioContext or deterministic PCM DSP chain
 * 3. Re-analyze stabilized buffer (After)
 * 4. Return real Before vs After SensoryAuditReport
 */
export async function stabilizeAndVerifyAudio(
  buffer: AudioBufferLike,
  thresholds: ProfileThresholds,
  options?: AcousticAnalysisOptions
): Promise<StabilizeAndVerifyResult> {
  const startMs = performance.now();

  const beforeAnalysis = analyzeAudioBuffer(buffer, thresholds, options);
  const stabilizedBuffer = await stabilizeAudioBuffer(buffer, thresholds);
  const afterAnalysis = analyzeAudioBuffer(stabilizedBuffer, thresholds, options);

  const report = buildSensoryAuditReport({
    beforeAcoustic: beforeAnalysis,
    afterAcoustic: afterAnalysis,
    analysisTimeMs: performance.now() - startMs,
  });

  return {
    stabilizedBuffer,
    beforeAnalysis,
    afterAnalysis,
    report,
  };
}
