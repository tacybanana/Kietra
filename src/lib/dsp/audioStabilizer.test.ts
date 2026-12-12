import test from 'node:test';
import assert from 'node:assert/strict';
import { SENSORY_PROFILES } from '../../types/kietra';
import type { AudioBufferLike } from './acousticAnalyzer';
import { stabilizeAndVerifyAudio, stabilizeAudioBuffer } from './audioStabilizer';
import { encodeAudioBufferToWav, encodeAudioBufferToWavBlob } from './wavEncoder';
import { calculateSensoryStressScore } from '../scoring/sensoryScorer';

const SAMPLE_RATE = 44100;

function createMonoBuffer(samples: Float32Array, sampleRate = SAMPLE_RATE): AudioBufferLike {
  return {
    sampleRate,
    length: samples.length,
    duration: samples.length / sampleRate,
    numberOfChannels: 1,
    getChannelData(channel: number): Float32Array {
      if (channel !== 0) {
        throw new RangeError(`Invalid channel index ${channel}`);
      }
      return samples;
    },
  };
}

function createStereoBuffer(
  left: Float32Array,
  right: Float32Array,
  sampleRate = SAMPLE_RATE
): AudioBufferLike {
  return {
    sampleRate,
    length: left.length,
    duration: left.length / sampleRate,
    numberOfChannels: 2,
    getChannelData(channel: number): Float32Array {
      if (channel === 0) return left;
      if (channel === 1) return right;
      throw new RangeError(`Invalid channel index ${channel}`);
    },
  };
}

function generateSine(
  durationSec: number,
  freqHz: number,
  amplitude: number,
  sampleRate = SAMPLE_RATE
): Float32Array {
  const length = Math.round(durationSec * sampleRate);
  const out = new Float32Array(length);
  const angularFreq = (2 * Math.PI * freqHz) / sampleRate;
  for (let i = 0; i < length; i++) {
    out[i] = amplitude * Math.sin(angularFreq * i);
  }
  return out;
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

test('Test 1 (Spike reduction closed-loop): detects audio_spike, reduces peak dB, score, triggers, and waveform peak', async () => {
  const samples = generateSine(4.0, 440, 0.05);
  const spikeGain = 10 ** (18 / 20);
  const spikeStart = Math.round(2.0 * SAMPLE_RATE);
  const spikeEnd = Math.round(2.2 * SAMPLE_RATE);
  for (let i = spikeStart; i < spikeEnd; i++) {
    samples[i] *= spikeGain;
  }

  const result = await stabilizeAndVerifyAudio(
    createMonoBuffer(samples),
    SENSORY_PROFILES.autism_spd,
    { bucketCount: 80 }
  );

  const { report, beforeAnalysis, afterAnalysis } = result;
  assert.ok(
    beforeAnalysis.events.some((evt) => evt.type === 'audio_spike'),
    'Expected audio_spike before stabilization'
  );
  assert.ok(
    report.peakReductionDb > 0,
    `Expected peakReductionDb > 0, got ${report.peakReductionDb}`
  );
  assert.ok(
    afterAnalysis.peakDb < beforeAnalysis.peakDb,
    `Expected after peakDb (${afterAnalysis.peakDb}) < before peakDb (${beforeAnalysis.peakDb})`
  );
  assert.ok(
    report.afterScore < report.beforeScore,
    `Expected afterScore (${report.afterScore}) < beforeScore (${report.beforeScore})`
  );
  assert.ok(
    report.triggerCountAfter < report.triggerCountBefore,
    `Expected triggerCountAfter (${report.triggerCountAfter}) < triggerCountBefore (${report.triggerCountBefore})`
  );

  const spikeBuckets = report.waveform.filter((b) => b.timeSec >= 1.95 && b.timeSec <= 2.2);
  assert.ok(spikeBuckets.length > 0, 'Expected buckets in spike region');
  assert.ok(
    spikeBuckets.some((b) => b.hasTrigger),
    'Expected triggered waveform buckets at spike region'
  );
  assert.ok(
    spikeBuckets.some((b) => b.stabilizedPeak < b.rawPeak),
    'Expected stabilizedPeak < rawPeak in spike region'
  );

  console.log(
    `[closed-loop-spike] beforeScore=${report.beforeScore} afterScore=${report.afterScore} peakReductionDb=${report.peakReductionDb} triggerCountBefore=${report.triggerCountBefore} triggerCountAfter=${report.triggerCountAfter}`
  );
});

test('Test 2 (Harsh frequency attenuation): 3.5 kHz harsh burst is attenuated and stress score decreases', async () => {
  const samples = generateSine(3.0, 440, 0.1);
  const burstStart = Math.round(1.0 * SAMPLE_RATE);
  const burstEnd = Math.round(1.6 * SAMPLE_RATE);
  const angularFreq = (2 * Math.PI * 3500) / SAMPLE_RATE;
  for (let i = burstStart; i < burstEnd; i++) {
    samples[i] += 0.14 * Math.sin(angularFreq * i);
  }

  const result = await stabilizeAndVerifyAudio(
    createMonoBuffer(samples),
    SENSORY_PROFILES.autism_spd
  );

  const beforeHarsh = result.beforeAnalysis.events.filter((e) => e.type === 'harsh_frequency');
  const afterHarsh = result.afterAnalysis.events.filter((e) => e.type === 'harsh_frequency');

  assert.ok(beforeHarsh.length >= 1, 'Expected harsh_frequency event before stabilization');
  assert.ok(
    afterHarsh.length < beforeHarsh.length,
    `Expected harsh_frequency count to drop (${beforeHarsh.length} -> ${afterHarsh.length})`
  );
  assert.ok(
    result.report.peakReductionDb > 0,
    `Expected measurable attenuation (peakReductionDb > 0), got ${result.report.peakReductionDb}`
  );
  assert.ok(
    result.report.afterScore < result.report.beforeScore,
    `Expected afterScore (${result.report.afterScore}) < beforeScore (${result.report.beforeScore})`
  );
});

test('Test 3 (Calm baseline preservation): calm 440 Hz baseline remains calm with zero false triggers', async () => {
  const samples = generateSine(3.0, 440, 0.05);
  const result = await stabilizeAndVerifyAudio(
    createMonoBuffer(samples),
    SENSORY_PROFILES.autism_spd
  );

  assert.equal(result.report.triggerCountBefore, 0);
  assert.equal(result.report.triggerCountAfter, 0);
  assert.equal(result.report.beforeScore, 0);
  assert.equal(result.report.afterScore, 0);
  assert.equal(result.afterAnalysis.events.length, 0);
  assert.equal(calculateSensoryStressScore([]), 0);
});

test('Test 4 (WAV encoder validation): writes valid RIFF/WAVE 16-bit PCM header, byte length, and clamped samples', () => {
  const left = new Float32Array([0, 0.5, 1.5, -1.5]);
  const right = new Float32Array([-0.25, 0.25, -1.0, 1.0]);
  const stereo = createStereoBuffer(left, right, 48000);

  const wavBuffer = encodeAudioBufferToWav(stereo);
  const expectedByteLength = 44 + 4 * 2 * 2;
  assert.equal(wavBuffer.byteLength, expectedByteLength);

  const view = new DataView(wavBuffer);
  assert.equal(readAscii(view, 0, 4), 'RIFF');
  assert.equal(view.getUint32(4, true), expectedByteLength - 8);
  assert.equal(readAscii(view, 8, 4), 'WAVE');
  assert.equal(readAscii(view, 12, 4), 'fmt ');
  assert.equal(view.getUint32(16, true), 16);
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 2); // stereo
  assert.equal(view.getUint32(24, true), 48000); // sampleRate
  assert.equal(view.getUint32(28, true), 48000 * 2 * 2); // byteRate
  assert.equal(view.getUint16(32, true), 4); // blockAlign
  assert.equal(view.getUint16(34, true), 16); // bitsPerSample
  assert.equal(readAscii(view, 36, 4), 'data');
  assert.equal(view.getUint32(40, true), 4 * 2 * 2);

  // Verify sample clamping at frame 2 (left=+1.5 -> +32767, right=-1.0 -> -32768)
  assert.equal(view.getInt16(44 + 8, true), 32767);
  assert.equal(view.getInt16(44 + 10, true), -32768);
  // Frame 3 (left=-1.5 -> -32768, right=+1.0 -> +32767)
  assert.equal(view.getInt16(44 + 12, true), -32768);
  assert.equal(view.getInt16(44 + 14, true), 32767);

  const wavBlob = encodeAudioBufferToWavBlob(stereo);
  assert.equal(wavBlob.size, expectedByteLength);
  assert.equal(wavBlob.type, 'audio/wav');
});

test('Test 5 (NaN/Infinity closed-loop sanitization): produces finite report metrics and waveforms', async () => {
  const samples = generateSine(3.0, 440, 0.05);
  const spikeGain = 10 ** (18 / 20);
  const spikeStart = Math.round(1.5 * SAMPLE_RATE);
  const spikeEnd = Math.round(1.65 * SAMPLE_RATE);
  for (let i = spikeStart; i < spikeEnd; i++) {
    samples[i] *= spikeGain;
  }
  samples[250] = Number.NaN;
  samples[5000] = Number.POSITIVE_INFINITY;
  samples[40000] = Number.NEGATIVE_INFINITY;

  const result = await stabilizeAndVerifyAudio(
    createMonoBuffer(samples),
    SENSORY_PROFILES.autism_spd,
    { bucketCount: 60 }
  );

  const { report, beforeAnalysis, afterAnalysis } = result;
  assert.ok(Number.isFinite(beforeAnalysis.peakDb));
  assert.ok(Number.isFinite(beforeAnalysis.rmsDb));
  assert.ok(Number.isFinite(beforeAnalysis.noiseFloorDb));
  assert.ok(Number.isFinite(afterAnalysis.peakDb));
  assert.ok(Number.isFinite(afterAnalysis.rmsDb));
  assert.ok(Number.isFinite(afterAnalysis.noiseFloorDb));
  assert.ok(Number.isFinite(report.beforeScore));
  assert.ok(Number.isFinite(report.afterScore));
  assert.ok(Number.isFinite(report.peakReductionDb));
  assert.ok(
    report.waveform.every(
      (b) => Number.isFinite(b.rawPeak) && Number.isFinite(b.stabilizedPeak) && Number.isFinite(b.timeSec)
    )
  );
});

test('Test 6 (Anti-phase stereo peak detection & stabilization): per-channel peak is measured and reduced', async () => {
  const left = generateSine(3.0, 440, 0.05);
  const spikeGain = 10 ** (24 / 20); // ~ 0.79 peak (> -3 dBFS)
  const spikeStart = Math.round(1.5 * SAMPLE_RATE);
  const spikeEnd = Math.round(1.7 * SAMPLE_RATE);
  for (let i = spikeStart; i < spikeEnd; i++) {
    left[i] *= spikeGain;
  }
  const right = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) {
    right[i] = -left[i];
  }

  const thresholds = SENSORY_PROFILES.autism_spd;
  const result = await stabilizeAndVerifyAudio(createStereoBuffer(left, right), thresholds, {
    bucketCount: 60,
  });

  assert.ok(
    result.beforeAnalysis.peakDb > -3,
    `Expected loud anti-phase peakDb > -3 dBFS, got ${result.beforeAnalysis.peakDb}`
  );
  assert.ok(
    result.report.peakReductionDb > 0,
    `Expected peakReductionDb > 0 on anti-phase stereo, got ${result.report.peakReductionDb}`
  );
  assert.ok(
    result.afterAnalysis.peakDb <= thresholds.limiterCeilingDb + 0.05,
    `Expected stabilized peakDb <= ${thresholds.limiterCeilingDb} dBFS, got ${result.afterAnalysis.peakDb}`
  );
});

test('Test 7 (OfflineAudioContext post-render clamp and error fallback)', async () => {
  const globalObj = globalThis as { OfflineAudioContext?: unknown };
  const originalOfflineCtx = globalObj.OfflineAudioContext;
  const thresholds = SENSORY_PROFILES.autism_spd; // limiterCeilingDb = -3
  const ceilingLinear = 10 ** (thresholds.limiterCeilingDb / 20);

  try {
    // Part A: mock OfflineAudioContext returning overshooting + non-finite samples
    class MockOvershootingOfflineAudioContext {
      destination = {};
      private numChannels: number;
      private len: number;
      private sr: number;

      constructor(numChannels: number, length: number, sampleRate: number) {
        this.numChannels = numChannels;
        this.len = length;
        this.sr = sampleRate;
      }

      createBuffer(channels: number, length: number, sampleRate: number) {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          sampleRate,
          length,
          duration: length / sampleRate,
          numberOfChannels: channels,
          getChannelData: (ch: number) => data[ch],
          copyToChannel: (src: Float32Array, ch: number) => {
            data[ch].set(src);
          },
        };
      }

      createBufferSource() {
        return {
          buffer: null as unknown,
          connect() {},
          start() {},
        };
      }

      createBiquadFilter() {
        return {
          type: 'lowpass',
          frequency: { value: 0 },
          Q: { value: 0 },
          gain: { value: 0 },
          connect() {},
        };
      }

      createDynamicsCompressor() {
        return {
          threshold: { value: 0 },
          knee: { value: 0 },
          ratio: { value: 0 },
          attack: { value: 0 },
          release: { value: 0 },
          connect() {},
        };
      }

      async startRendering(): Promise<AudioBufferLike> {
        const ch0 = new Float32Array(this.len);
        ch0[0] = 0.98;
        ch0[1] = -0.95;
        ch0[2] = Number.NaN;
        return createMonoBuffer(ch0, this.sr);
      }
    }

    globalObj.OfflineAudioContext = MockOvershootingOfflineAudioContext;
    const input = createMonoBuffer(generateSine(0.05, 440, 0.2));
    const clamped = await stabilizeAudioBuffer(input, thresholds);
    const outData = clamped.getChannelData(0);
    assert.ok(outData[0] <= ceilingLinear + 1e-6, `Expected positive sample clamped <= ${ceilingLinear}`);
    assert.ok(outData[1] >= -ceilingLinear - 1e-6, `Expected negative sample clamped >= -${ceilingLinear}`);
    assert.equal(outData[2], 0, 'Expected NaN rendered sample clamped to 0');

    // Part B: mock OfflineAudioContext rejecting constructor parameters -> fallback to deterministic PCM
    class MockRejectingOfflineAudioContext {
      constructor() {
        throw new RangeError('Unsupported sample rate');
      }
    }

    globalObj.OfflineAudioContext = MockRejectingOfflineAudioContext;
    const loudSamples = generateSine(0.5, 440, 0.95);
    const fallbackOut = await stabilizeAudioBuffer(createMonoBuffer(loudSamples), thresholds);
    const fallbackData = fallbackOut.getChannelData(0);
    let maxAbs = 0;
    for (let i = 0; i < fallbackData.length; i++) {
      const absVal = Math.abs(fallbackData[i]);
      if (absVal > maxAbs) maxAbs = absVal;
    }
    assert.ok(
      maxAbs <= ceilingLinear + 1e-6,
      `Expected deterministic fallback peak <= ${ceilingLinear}, got ${maxAbs}`
    );
  } finally {
    if (originalOfflineCtx === undefined) {
      delete globalObj.OfflineAudioContext;
    } else {
      globalObj.OfflineAudioContext = originalOfflineCtx;
    }
  }
});
