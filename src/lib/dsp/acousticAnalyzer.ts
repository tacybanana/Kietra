import type {
  ProfileThresholds,
  SensoryEvent,
  SensoryTriggerType,
  WaveformBucket,
} from '../../types/kietra';

/**
 * Deterministic Acoustic Signal Analyzer (Zero LLM, Zero External DSP Dependencies)
 *
 * Mathematical Assumptions & Signal Processing Constants:
 * 1. Amplitude to dBFS conversion:
 *    dBFS = 20 * log10(max(|amplitude|, 1e-6)), where 1.0 = 0 dBFS and floor = -120 dBFS.
 * 2. Sample sanitization & multi-channel handling:
 *    - Incoming non-finite PCM samples (NaN, +/-Infinity) are sanitized to 0.
 *    - Mono downmix for RMS & FFT: mono[i] = (1 / C) * sum_{c=0}^{C-1} channel_c[i].
 *    - Per-channel peak for peakDb & WaveformBucket.rawPeak:
 *      peakSignal[i] = max_{c=0}^{C-1} |channel_c[i]| so hard-panned or anti-phase stereo
 *      tracks are never under-reported compared to per-channel limiting.
 * 3. Analysis windowing:
 *    Fixed 50 ms non-overlapping windows (WINDOW_DURATION_SEC = 0.05) for short-term RMS and Peak dBFS.
 * 4. Sudden spike detection (`audio_spike`):
 *    - Trailing baseline = median of window Peak dBFS over the preceding 20 windows (1.0 s),
 *      floored at SPIKE_BASELINE_FLOOR_DB (-45 dBFS) so digital silence does not create extreme deltas.
 *    - Triggers when (windowPeakDb - trailingBaselineDb) > thresholds.maxSpikeDeltaDb
 *      AND windowPeakDb >= SPIKE_AUDIBILITY_FLOOR_DB (-30 dBFS) to ignore near-silence jumps.
 * 5. Harsh frequency detection (`harsh_frequency`):
 *    - Pure-TypeScript radix-2 Cooley-Tukey FFT (FFT_SIZE = 1024 samples) with a symmetric Hann window:
 *      w[n] = 0.5 * (1 - cos(2 * pi * n / (N - 1))).
 *    - Band energy ratio = sum(P[k] for 2000 Hz <= f_k <= 6000 Hz) / sum(P[k] for 1 <= k <= N/2).
 *    - Calibrated threshold = clamp(0.55 + thresholds.harshFreqCutDb * 0.02, 0.32, 0.65).
 *    - Requires >= 2 consecutive 50 ms windows (>= 100 ms sustained) above HARSH_AUDIBILITY_FLOOR_DB (-38 dBFS).
 * 6. Noise floor estimation & detection (`high_noise_floor`):
 *    - Track noiseFloorDb = 20th percentile of 50 ms window RMS dBFS values.
 *    - Profile threshold = clamp(-19 + thresholds.limiterCeilingDb, -28, -16) dBFS.
 *    - Triggers when noiseFloorDb >= noiseFloorThresholdDb, emitting merged elevated spans.
 * 7. Event merging:
 *    Adjacent windows of the same trigger type within EVENT_MERGE_GAP_SEC (0.25 s) merge into one SensoryEvent.
 */

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface AcousticAnalysisOptions {
  bucketCount?: number;
}

export interface AcousticAnalysisResult {
  durationSec: number;
  peakDb: number;
  rmsDb: number;
  noiseFloorDb: number;
  events: SensoryEvent[];
  waveform: WaveformBucket[];
  analysisTimeMs: number;
}

interface WindowMetrics {
  index: number;
  startSample: number;
  endSample: number;
  startSec: number;
  endSec: number;
  peakDb: number;
  rmsDb: number;
  harshRatio: number;
}

interface RawTriggerSpan {
  type: SensoryTriggerType;
  startSec: number;
  endSec: number;
  measuredValue: number;
  secondaryValue: number;
}

const MIN_AMPLITUDE = 1e-6;
const MIN_DBFS = -120;
const WINDOW_DURATION_SEC = 0.05;
const BASELINE_WINDOW_COUNT = 20;
const SPIKE_BASELINE_FLOOR_DB = -45;
const SPIKE_AUDIBILITY_FLOOR_DB = -30;
const HARSH_LOW_HZ = 2000;
const HARSH_HIGH_HZ = 6000;
const HARSH_AUDIBILITY_FLOOR_DB = -38;
const MIN_HARSH_CONSECUTIVE_WINDOWS = 2;
const NOISE_FLOOR_PERCENTILE = 0.2;
const EVENT_MERGE_GAP_SEC = 0.25;
const DEFAULT_BUCKET_COUNT = 240;
const FFT_SIZE = 1024;

// Precomputed Hann window and bit-reversal lookup for the fixed 1024-point FFT.
const HANN_WINDOW = new Float64Array(FFT_SIZE);
const BIT_REVERSAL = new Uint16Array(FFT_SIZE);

for (let n = 0; n < FFT_SIZE; n++) {
  HANN_WINDOW[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (FFT_SIZE - 1)));
}

const FFT_LOG2 = Math.log2(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++) {
  let rev = 0;
  for (let bit = 0; bit < FFT_LOG2; bit++) {
    if ((i & (1 << bit)) !== 0) {
      rev |= 1 << (FFT_LOG2 - 1 - bit);
    }
  }
  BIT_REVERSAL[i] = rev;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function amplitudeToDb(amplitude: number): number {
  const safeAmp = Number.isFinite(amplitude) ? Math.abs(amplitude) : 0;
  return 20 * Math.log10(Math.max(safeAmp, MIN_AMPLITUDE));
}

function median(values: number[]): number {
  if (values.length === 0) return MIN_DBFS;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return MIN_DBFS;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.floor((sorted.length - 1) * clamp(p, 0, 1));
  return sorted[idx];
}

function sanitizeSample(sample: number): number {
  return Number.isFinite(sample) ? sample : 0;
}

function prepareAnalysisSignals(buffer: AudioBufferLike): {
  mono: Float32Array;
  peakSignal: Float32Array;
} {
  const { length, numberOfChannels } = buffer;
  const mono = new Float32Array(length);

  if (numberOfChannels <= 1) {
    const src = buffer.getChannelData(0);
    const copyLen = Math.min(length, src.length);
    for (let i = 0; i < copyLen; i++) {
      mono[i] = sanitizeSample(src[i]);
    }
    return { mono, peakSignal: mono };
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  const channelPeak = new Float32Array(length);
  const invChannels = 1 / numberOfChannels;

  for (let i = 0; i < length; i++) {
    let sum = 0;
    let maxAbs = 0;
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const chData = channels[ch];
      const sample = i < chData.length ? sanitizeSample(chData[i]) : 0;
      sum += sample;
      const absSample = Math.abs(sample);
      if (absSample > maxAbs) maxAbs = absSample;
    }
    mono[i] = sum * invChannels;
    channelPeak[i] = maxAbs;
  }

  return { mono, peakSignal: channelPeak };
}

function fftInPlace(re: Float64Array, im: Float64Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = BIT_REVERSAL[i];
    if (i < j) {
      const tmpRe = re[i];
      const tmpIm = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tmpRe;
      im[j] = tmpIm;
    }
  }

  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k++) {
        const angle = k * angleStep;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const tRe = wr * re[oddIdx] - wi * im[oddIdx];
        const tIm = wr * im[oddIdx] + wi * re[oddIdx];
        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;
      }
    }
  }
}

function computeHarshBandRatio(
  mono: Float32Array,
  winStart: number,
  winEnd: number,
  sampleRate: number,
  re: Float64Array,
  im: Float64Array
): number {
  const halfBins = FFT_SIZE >> 1;
  const binLow = Math.max(1, Math.ceil((HARSH_LOW_HZ * FFT_SIZE) / sampleRate));
  const binHigh = Math.min(halfBins, Math.floor((HARSH_HIGH_HZ * FFT_SIZE) / sampleRate));
  if (binLow > binHigh) {
    return 0;
  }

  const center = Math.floor((winStart + winEnd) / 2);
  const maxStart = Math.max(0, mono.length - FFT_SIZE);
  const fftStart = mono.length >= FFT_SIZE ? clamp(center - (FFT_SIZE >> 1), 0, maxStart) : 0;

  for (let n = 0; n < FFT_SIZE; n++) {
    const sampleIdx = fftStart + n;
    const sample = sampleIdx < mono.length ? mono[sampleIdx] : 0;
    re[n] = sample * HANN_WINDOW[n];
    im[n] = 0;
  }

  fftInPlace(re, im);

  let totalEnergy = 0;
  let harshEnergy = 0;
  for (let k = 1; k <= halfBins; k++) {
    const power = re[k] * re[k] + im[k] * im[k];
    totalEnergy += power;
    if (k >= binLow && k <= binHigh) {
      harshEnergy += power;
    }
  }

  if (totalEnergy <= 1e-18) {
    return 0;
  }
  return harshEnergy / totalEnergy;
}

function computeWindowMetrics(
  mono: Float32Array,
  peakSignal: Float32Array,
  sampleRate: number
): { windows: WindowMetrics[]; peakDb: number; rmsDb: number } {
  const windowSize = Math.max(1, Math.round(sampleRate * WINDOW_DURATION_SEC));
  const windows: WindowMetrics[] = [];
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);

  let globalPeak = 0;
  let globalSumSq = 0;
  let idx = 0;

  for (let start = 0; start < mono.length; start += windowSize) {
    const end = Math.min(mono.length, start + windowSize);
    const count = end - start;
    let winPeak = 0;
    let winSumSq = 0;

    for (let i = start; i < end; i++) {
      const sample = mono[i];
      const absPeak = Math.abs(peakSignal[i]);
      if (absPeak > winPeak) winPeak = absPeak;
      winSumSq += sample * sample;
    }

    if (winPeak > globalPeak) globalPeak = winPeak;
    globalSumSq += winSumSq;

    const rms = Math.sqrt(winSumSq / count);
    const harshRatio = computeHarshBandRatio(mono, start, end, sampleRate, re, im);

    windows.push({
      index: idx++,
      startSample: start,
      endSample: end,
      startSec: start / sampleRate,
      endSec: end / sampleRate,
      peakDb: amplitudeToDb(winPeak),
      rmsDb: amplitudeToDb(rms),
      harshRatio,
    });
  }

  return {
    windows,
    peakDb: amplitudeToDb(globalPeak),
    rmsDb: amplitudeToDb(Math.sqrt(globalSumSq / mono.length)),
  };
}

function mergeSpans(spans: RawTriggerSpan[], mergeGapSec: number): RawTriggerSpan[] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => a.startSec - b.startSec);
  const merged: RawTriggerSpan[] = [{ ...sorted[0] }];

  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const prev = merged[merged.length - 1];
    if (current.startSec - prev.endSec <= mergeGapSec) {
      prev.endSec = Math.max(prev.endSec, current.endSec);
      prev.measuredValue = Math.max(prev.measuredValue, current.measuredValue);
      prev.secondaryValue = Math.max(prev.secondaryValue, current.secondaryValue);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

function detectSpikeEvents(
  windows: WindowMetrics[],
  thresholds: ProfileThresholds
): SensoryEvent[] {
  const rawSpans: RawTriggerSpan[] = [];

  for (let i = 2; i < windows.length; i++) {
    const win = windows[i];
    if (win.peakDb < SPIKE_AUDIBILITY_FLOOR_DB) continue;

    const baseStart = Math.max(0, i - BASELINE_WINDOW_COUNT);
    const trailingPeaks: number[] = [];
    for (let j = baseStart; j < i; j++) {
      trailingPeaks.push(windows[j].peakDb);
    }

    const baselineDb = Math.max(median(trailingPeaks), SPIKE_BASELINE_FLOOR_DB);
    const deltaDb = win.peakDb - baselineDb;
    if (deltaDb > thresholds.maxSpikeDeltaDb) {
      rawSpans.push({
        type: 'audio_spike',
        startSec: win.startSec,
        endSec: win.endSec,
        measuredValue: deltaDb,
        secondaryValue: win.peakDb,
      });
    }
  }

  return mergeSpans(rawSpans, EVENT_MERGE_GAP_SEC).map((span, idx) => {
    const measured = roundTo(span.measuredValue, 1);
    const peak = roundTo(span.secondaryValue, 1);
    return {
      id: `audio_spike-${idx + 1}`,
      type: 'audio_spike',
      startSec: roundTo(span.startSec, 3),
      endSec: roundTo(span.endSec, 3),
      severity: measured >= thresholds.maxSpikeDeltaDb + 5 ? 'high' : 'medium',
      measuredValue: measured,
      unit: 'dB',
      description: `Sudden audio spike (+${measured.toFixed(1)} dB over baseline, peak ${peak.toFixed(1)} dBFS)`,
    };
  });
}

function detectHarshFrequencyEvents(
  windows: WindowMetrics[],
  thresholds: ProfileThresholds
): SensoryEvent[] {
  const ratioThreshold = clamp(0.55 + thresholds.harshFreqCutDb * 0.02, 0.32, 0.65);
  const flaggedRuns: WindowMetrics[][] = [];
  let currentRun: WindowMetrics[] = [];

  for (const win of windows) {
    if (win.rmsDb >= HARSH_AUDIBILITY_FLOOR_DB && win.harshRatio >= ratioThreshold) {
      currentRun.push(win);
    } else {
      if (currentRun.length >= MIN_HARSH_CONSECUTIVE_WINDOWS) {
        flaggedRuns.push(currentRun);
      }
      currentRun = [];
    }
  }
  if (currentRun.length >= MIN_HARSH_CONSECUTIVE_WINDOWS) {
    flaggedRuns.push(currentRun);
  }

  const rawSpans: RawTriggerSpan[] = flaggedRuns.flatMap((run) =>
    run.map((win) => ({
      type: 'harsh_frequency' as const,
      startSec: win.startSec,
      endSec: win.endSec,
      measuredValue: win.harshRatio,
      secondaryValue: win.rmsDb,
    }))
  );

  return mergeSpans(rawSpans, EVENT_MERGE_GAP_SEC).map((span, idx) => {
    const measured = roundTo(span.measuredValue, 3);
    return {
      id: `harsh_frequency-${idx + 1}`,
      type: 'harsh_frequency',
      startSec: roundTo(span.startSec, 3),
      endSec: roundTo(span.endSec, 3),
      severity: measured >= 0.65 ? 'high' : 'medium',
      measuredValue: measured,
      unit: 'kHz_ratio',
      description: `Sustained 2-6 kHz harsh energy (${Math.round(measured * 100)}% spectral ratio)`,
    };
  });
}

function detectNoiseFloorEvents(
  windows: WindowMetrics[],
  noiseFloorDb: number,
  thresholds: ProfileThresholds
): SensoryEvent[] {
  const noiseFloorThresholdDb = clamp(-19 + thresholds.limiterCeilingDb, -28, -16);
  if (noiseFloorDb < noiseFloorThresholdDb) {
    return [];
  }

  const rawSpans: RawTriggerSpan[] = [];
  for (const win of windows) {
    if (win.rmsDb >= noiseFloorThresholdDb) {
      rawSpans.push({
        type: 'high_noise_floor',
        startSec: win.startSec,
        endSec: win.endSec,
        measuredValue: noiseFloorDb,
        secondaryValue: win.rmsDb,
      });
    }
  }

  return mergeSpans(rawSpans, EVENT_MERGE_GAP_SEC * 2).map((span, idx) => {
    const measured = roundTo(noiseFloorDb, 1);
    return {
      id: `high_noise_floor-${idx + 1}`,
      type: 'high_noise_floor',
      startSec: roundTo(span.startSec, 3),
      endSec: roundTo(span.endSec, 3),
      severity: noiseFloorDb >= noiseFloorThresholdDb + 6 ? 'high' : 'medium',
      measuredValue: measured,
      unit: 'dB',
      description: `Sustained high background noise floor (${measured.toFixed(1)} dBFS)`,
    };
  });
}

function buildWaveformBuckets(
  peakSignal: Float32Array,
  sampleRate: number,
  events: SensoryEvent[],
  requestedBucketCount?: number
): WaveformBucket[] {
  const targetCount = requestedBucketCount ?? DEFAULT_BUCKET_COUNT;
  const count = Math.max(1, Math.min(Math.floor(targetCount), peakSignal.length));
  const buckets: WaveformBucket[] = new Array(count);

  for (let b = 0; b < count; b++) {
    const start = Math.floor((b * peakSignal.length) / count);
    const end = Math.max(start + 1, Math.floor(((b + 1) * peakSignal.length) / count));
    let peak = 0;

    for (let i = start; i < end; i++) {
      const absSample = Math.abs(peakSignal[i]);
      if (absSample > peak) peak = absSample;
    }

    const normalizedPeak = roundTo(clamp(peak, 0, 1), 4);
    const bucketStartSec = start / sampleRate;
    const bucketEndSec = end / sampleRate;
    const hasTrigger = events.some(
      (evt) => bucketEndSec > evt.startSec && bucketStartSec < evt.endSec
    );

    buckets[b] = {
      timeSec: roundTo(bucketStartSec, 4),
      rawPeak: normalizedPeak,
      stabilizedPeak: normalizedPeak,
      hasTrigger,
    };
  }

  return buckets;
}

/**
 * Deterministically analyzes an audio buffer for sudden spikes, 2-6 kHz harshness,
 * and elevated sustained noise floor using 50 ms windows and a 1024-point Hann FFT.
 */
export function analyzeAudioBuffer(
  buffer: AudioBufferLike,
  thresholds: ProfileThresholds,
  options?: AcousticAnalysisOptions
): AcousticAnalysisResult {
  const startTimeMs = performance.now();

  if (
    !Number.isFinite(buffer.length) ||
    !Number.isFinite(buffer.numberOfChannels) ||
    !Number.isFinite(buffer.sampleRate) ||
    buffer.length <= 0 ||
    buffer.numberOfChannels <= 0 ||
    buffer.sampleRate <= 0
  ) {
    return {
      durationSec: 0,
      peakDb: MIN_DBFS,
      rmsDb: MIN_DBFS,
      noiseFloorDb: MIN_DBFS,
      events: [],
      waveform: [],
      analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
    };
  }

  const { mono, peakSignal } = prepareAnalysisSignals(buffer);
  const rawDuration =
    Number.isFinite(buffer.duration) && buffer.duration > 0
      ? buffer.duration
      : buffer.length / buffer.sampleRate;
  const durationSec = roundTo(rawDuration, 3);

  const { windows, peakDb, rmsDb } = computeWindowMetrics(
    mono,
    peakSignal,
    buffer.sampleRate
  );
  const noiseFloorDb = percentile(
    windows.map((w) => w.rmsDb),
    NOISE_FLOOR_PERCENTILE
  );

  const spikeEvents = detectSpikeEvents(windows, thresholds);
  const harshEvents = detectHarshFrequencyEvents(windows, thresholds);
  const noiseEvents = detectNoiseFloorEvents(windows, noiseFloorDb, thresholds);

  const events = [...spikeEvents, ...harshEvents, ...noiseEvents].sort((a, b) =>
    a.startSec !== b.startSec ? a.startSec - b.startSec : a.type.localeCompare(b.type)
  );

  const waveform = buildWaveformBuckets(
    peakSignal,
    buffer.sampleRate,
    events,
    options?.bucketCount
  );

  return {
    durationSec,
    peakDb: roundTo(peakDb, 2),
    rmsDb: roundTo(rmsDb, 2),
    noiseFloorDb: roundTo(noiseFloorDb, 2),
    events,
    waveform,
    analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
  };
}
