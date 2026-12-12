import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeAudioBuffer,
  type AudioBufferLike,
} from './acousticAnalyzer';
import { SENSORY_PROFILES } from '../../types/kietra';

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

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('Test 1: calm 440 Hz baseline produces zero sensory triggers', () => {
  const samples = generateSine(4.0, 440, 0.05);
  const buffer = createMonoBuffer(samples);
  const result = analyzeAudioBuffer(buffer, SENSORY_PROFILES.autism_spd);

  assert.equal(result.events.length, 0);
  assert.ok(result.peakDb < -25, `Expected calm peakDb < -25, got ${result.peakDb}`);
  assert.ok(result.noiseFloorDb < -25, `Expected calm noiseFloorDb < -25, got ${result.noiseFloorDb}`);
  assert.ok(
    result.waveform.every((bucket) => bucket.hasTrigger === false),
    'Calm baseline waveform should have no triggered buckets'
  );
});

test('Test 2: sudden +18 dB jump at t=2.0s triggers audio_spike', () => {
  const samples = generateSine(4.0, 440, 0.05);
  const spikeGain = 10 ** (18 / 20);
  const spikeStart = Math.round(2.0 * SAMPLE_RATE);
  const spikeEnd = Math.round(2.15 * SAMPLE_RATE);
  for (let i = spikeStart; i < spikeEnd; i++) {
    samples[i] *= spikeGain;
  }

  const thresholds = SENSORY_PROFILES.autism_spd;
  const result = analyzeAudioBuffer(createMonoBuffer(samples), thresholds);
  const spikeEvents = result.events.filter((evt) => evt.type === 'audio_spike');

  assert.equal(spikeEvents.length, 1, `Expected 1 audio_spike, got ${spikeEvents.length}`);
  const spike = spikeEvents[0];
  assert.ok(
    spike.startSec >= 1.95 && spike.startSec <= 2.05,
    `Expected spike near t=2.0s, got startSec=${spike.startSec}`
  );
  assert.ok(
    spike.measuredValue >= thresholds.maxSpikeDeltaDb,
    `Expected measuredValue >= ${thresholds.maxSpikeDeltaDb}, got ${spike.measuredValue}`
  );
  assert.equal(spike.unit, 'dB');
});

test('Test 3: harsh 3.5 kHz tone burst triggers harsh_frequency', () => {
  const samples = generateSine(3.0, 440, 0.05);
  const burstStart = Math.round(1.0 * SAMPLE_RATE);
  const burstEnd = Math.round(1.5 * SAMPLE_RATE);
  const angularFreq = (2 * Math.PI * 3500) / SAMPLE_RATE;
  for (let i = burstStart; i < burstEnd; i++) {
    samples[i] += 0.2 * Math.sin(angularFreq * i);
  }

  const result = analyzeAudioBuffer(createMonoBuffer(samples), SENSORY_PROFILES.autism_spd);
  const harshEvents = result.events.filter((evt) => evt.type === 'harsh_frequency');

  assert.ok(harshEvents.length >= 1, 'Expected at least 1 harsh_frequency event');
  const harsh = harshEvents[0];
  assert.ok(
    harsh.startSec >= 0.95 && harsh.startSec <= 1.1,
    `Expected harsh event near t=1.0s, got startSec=${harsh.startSec}`
  );
  assert.ok(harsh.endSec >= 1.4, `Expected harsh event to cover burst, got endSec=${harsh.endSec}`);
  assert.equal(harsh.unit, 'kHz_ratio');
  assert.ok(harsh.measuredValue > 0.43, `Expected ratio > 0.43, got ${harsh.measuredValue}`);
});

test('Test 4: high sustained broadband noise floor triggers high_noise_floor', () => {
  const length = Math.round(3.0 * SAMPLE_RATE);
  const samples = new Float32Array(length);
  const nextRand = createMulberry32(1337);
  for (let i = 0; i < length; i++) {
    samples[i] = (nextRand() * 2 - 1) * 0.35;
  }

  const result = analyzeAudioBuffer(createMonoBuffer(samples), SENSORY_PROFILES.autism_spd);
  const noiseEvents = result.events.filter((evt) => evt.type === 'high_noise_floor');

  assert.ok(noiseEvents.length >= 1, 'Expected high_noise_floor event');
  assert.ok(
    result.noiseFloorDb > -20,
    `Expected elevated noiseFloorDb > -20 dBFS, got ${result.noiseFloorDb}`
  );
  assert.equal(noiseEvents[0].unit, 'dB');
  assert.ok(noiseEvents[0].measuredValue > -20);
});

test('Test 5: waveform buckets are normalized [0, 1] and aligned with detected events', () => {
  const left = generateSine(4.0, 440, 0.05);
  const right = generateSine(4.0, 440, 0.05);
  const spikeGain = 10 ** (18 / 20);
  const spikeStart = Math.round(2.0 * SAMPLE_RATE);
  const spikeEnd = Math.round(2.15 * SAMPLE_RATE);
  for (let i = spikeStart; i < spikeEnd; i++) {
    left[i] *= spikeGain;
    right[i] *= spikeGain;
  }

  const bucketCount = 80;
  const result = analyzeAudioBuffer(
    createStereoBuffer(left, right),
    SENSORY_PROFILES.autism_spd,
    { bucketCount }
  );

  assert.equal(result.waveform.length, bucketCount);
  for (const bucket of result.waveform) {
    assert.ok(bucket.rawPeak >= 0 && bucket.rawPeak <= 1, `Invalid rawPeak ${bucket.rawPeak}`);
    assert.equal(bucket.stabilizedPeak, bucket.rawPeak);
    assert.ok(bucket.timeSec >= 0 && bucket.timeSec < result.durationSec);
  }

  const triggeredBuckets = result.waveform.filter((b) => b.hasTrigger);
  assert.ok(triggeredBuckets.length > 0, 'Expected triggered waveform buckets');
  assert.ok(
    triggeredBuckets.some((b) => b.timeSec >= 1.95 && b.timeSec <= 2.15),
    'Expected triggered bucket aligned with t=2.0s spike'
  );

  const calmRegionBuckets = result.waveform.filter((b) => b.timeSec >= 0.2 && b.timeSec <= 1.5);
  assert.ok(
    calmRegionBuckets.every((b) => b.hasTrigger === false),
    'Expected calm region buckets to have hasTrigger=false'
  );
});

test('Test 6: NaN and +/-Infinity PCM samples are sanitized without corrupting metrics', () => {
  const monoSamples = generateSine(2.0, 440, 0.1);
  monoSamples[100] = Number.NaN;
  monoSamples[12345] = Number.POSITIVE_INFINITY;
  monoSamples[54321] = Number.NEGATIVE_INFINITY;

  const monoResult = analyzeAudioBuffer(
    createMonoBuffer(monoSamples),
    SENSORY_PROFILES.autism_spd,
    { bucketCount: 60 }
  );

  assert.ok(Number.isFinite(monoResult.peakDb), `Expected finite peakDb, got ${monoResult.peakDb}`);
  assert.ok(Number.isFinite(monoResult.rmsDb), `Expected finite rmsDb, got ${monoResult.rmsDb}`);
  assert.ok(
    Number.isFinite(monoResult.noiseFloorDb),
    `Expected finite noiseFloorDb, got ${monoResult.noiseFloorDb}`
  );
  assert.ok(
    monoResult.peakDb > -21 && monoResult.peakDb < -19,
    `Expected peakDb near -20 dBFS, got ${monoResult.peakDb}`
  );
  assert.ok(
    monoResult.waveform.every(
      (b) => Number.isFinite(b.rawPeak) && b.rawPeak >= 0 && b.rawPeak <= 1 && Number.isFinite(b.timeSec)
    ),
    'Expected all waveform buckets to remain finite and normalized'
  );

  const left = generateSine(1.0, 440, 0.1);
  const right = generateSine(1.0, 440, 0.1);
  right[500] = Number.NaN;
  right[1000] = Number.POSITIVE_INFINITY;
  const stereoResult = analyzeAudioBuffer(
    createStereoBuffer(left, right),
    SENSORY_PROFILES.autism_spd,
    { bucketCount: 40 }
  );
  assert.ok(Number.isFinite(stereoResult.peakDb));
  assert.ok(Number.isFinite(stereoResult.rmsDb));
  assert.ok(Number.isFinite(stereoResult.noiseFloorDb));
});

test('Test 7: hard-panned and anti-phase stereo tracks report per-channel peakDb and rawPeak', () => {
  const amplitude = 0.8;
  const expectedPeakDb = 20 * Math.log10(amplitude); // ~ -1.94 dBFS

  // Hard-panned stereo: loud left channel, silent right channel
  const hardLeft = generateSine(1.0, 440, amplitude);
  const hardRight = new Float32Array(hardLeft.length);
  const hardPannedResult = analyzeAudioBuffer(
    createStereoBuffer(hardLeft, hardRight),
    SENSORY_PROFILES.autism_spd,
    { bucketCount: 40 }
  );

  assert.ok(
    Math.abs(hardPannedResult.peakDb - expectedPeakDb) < 0.2,
    `Expected hard-panned peakDb near ${expectedPeakDb.toFixed(2)} dBFS, got ${hardPannedResult.peakDb}`
  );
  const hardMaxRawPeak = Math.max(...hardPannedResult.waveform.map((b) => b.rawPeak));
  assert.ok(
    hardMaxRawPeak >= 0.78,
    `Expected hard-panned rawPeak near ${amplitude}, got ${hardMaxRawPeak}`
  );

  // Anti-phase stereo: L = +x, R = -x (mono downmix cancels to 0)
  const antiLeft = generateSine(1.0, 440, amplitude);
  const antiRight = new Float32Array(antiLeft.length);
  for (let i = 0; i < antiLeft.length; i++) {
    antiRight[i] = -antiLeft[i];
  }
  const antiPhaseResult = analyzeAudioBuffer(
    createStereoBuffer(antiLeft, antiRight),
    SENSORY_PROFILES.autism_spd,
    { bucketCount: 40 }
  );

  assert.ok(
    Math.abs(antiPhaseResult.peakDb - expectedPeakDb) < 0.2,
    `Expected anti-phase peakDb near ${expectedPeakDb.toFixed(2)} dBFS (not -120 dBFS), got ${antiPhaseResult.peakDb}`
  );
  const antiMaxRawPeak = Math.max(...antiPhaseResult.waveform.map((b) => b.rawPeak));
  assert.ok(
    antiMaxRawPeak >= 0.78,
    `Expected anti-phase rawPeak near ${amplitude} (not 0), got ${antiMaxRawPeak}`
  );
});
