import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFrameSequence,
  analyzeVideoElement,
  type SampledFrame,
} from './frameAnalyzer';
import {
  analyzeAudioBuffer,
  type AudioBufferLike,
} from '../dsp/acousticAnalyzer';
import { stabilizeAudioBuffer } from '../dsp/audioStabilizer';
import { buildSensoryAuditReport } from '../scoring/sensoryScorer';
import { SENSORY_PROFILES } from '../../types/kietra';

const TEST_WIDTH = 32;
const TEST_HEIGHT = 18;
const SAMPLE_RATE = 44100;

function createSolidFrame(
  timeSec: number,
  r: number,
  g: number,
  b: number,
  width = TEST_WIDTH,
  height = TEST_HEIGHT
): SampledFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const offset = p * 4;
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
    data[offset + 3] = 255;
  }
  return { timeSec, width, height, data };
}

function createGradientFrame(
  timeSec: number,
  baseOffset: number,
  width = TEST_WIDTH,
  height = TEST_HEIGHT
): SampledFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const ramp = Math.round((x / Math.max(1, width - 1)) * 120);
      data[offset] = Math.min(255, Math.max(0, baseOffset + ramp));
      data[offset + 1] = Math.min(255, Math.max(0, baseOffset + 10 + ramp));
      data[offset + 2] = Math.min(255, Math.max(0, baseOffset + 20 + ramp));
      data[offset + 3] = 255;
    }
  }
  return { timeSec, width, height, data };
}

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

test('Test 1 (Calm baseline video): 30 frames over 10s with gradual brightness shift produce 0 visual triggers', () => {
  const frames: SampledFrame[] = [];
  for (let i = 0; i < 30; i++) {
    const timeSec = (i * 10) / 30;
    const baseOffset = 35 + i; // +1 RGB unit per frame across 10s
    frames.push(createGradientFrame(timeSec, baseOffset));
  }

  const result = analyzeFrameSequence(frames, SENSORY_PROFILES.autism_spd);

  assert.equal(result.framesAnalyzed, 30);
  assert.equal(result.cutTimestampsSec.length, 0);
  assert.equal(result.maxCutsIn10Sec, 0);
  assert.ok(
    result.maxLuminanceDelta < 0.05,
    `Expected tiny calm luminance delta < 0.05, got ${result.maxLuminanceDelta}`
  );
  assert.equal(result.events.filter((e) => e.type === 'luminance_flash').length, 0);
  assert.equal(result.events.filter((e) => e.type === 'rapid_cuts').length, 0);
  assert.equal(result.events.length, 0);
});

test('Test 2 (Luminance flash): abrupt bright flash at t=3.0s triggers luminance_flash with luma_delta >= 0.5', () => {
  const frames: SampledFrame[] = [];
  for (let i = 0; i < 20; i++) {
    const timeSec = Number((i * 0.3).toFixed(2));
    const isFlashFrame = Math.abs(timeSec - 3.0) < 0.01;
    frames.push(
      isFlashFrame
        ? createSolidFrame(timeSec, 245, 245, 245)
        : createSolidFrame(timeSec, 18, 18, 18)
    );
  }

  const result = analyzeFrameSequence(frames, SENSORY_PROFILES.autism_spd);
  const flashEvents = result.events.filter((e) => e.type === 'luminance_flash');

  assert.equal(flashEvents.length, 1, `Expected 1 merged flash event, got ${flashEvents.length}`);
  const flash = flashEvents[0];
  assert.ok(
    flash.startSec >= 2.9 && flash.startSec <= 3.1,
    `Expected flash startSec near 3.0s, got ${flash.startSec}`
  );
  assert.ok(
    flash.measuredValue >= 0.5,
    `Expected measuredValue >= 0.5, got ${flash.measuredValue}`
  );
  assert.equal(flash.unit, 'luma_delta');
  assert.equal(flash.severity, 'high');
  assert.ok(result.maxLuminanceDelta >= 0.5);

  console.log(
    `[visual-flash] startSec=${flash.startSec} endSec=${flash.endSec} measuredValue=${flash.measuredValue} maxLuminanceDelta=${result.maxLuminanceDelta}`
  );
});

test('Test 3 (Rapid scene cuts): 7 abrupt scene cuts within 10s trigger rapid_cuts with measuredValue >= 6', () => {
  // Eight distinct RGB palettes with similar Rec.709 luminance (~0.29..0.41) so consecutive cuts
  // isolate histogram scene-cut detection without triggering luminance_flash.
  const scenes: Array<[number, number, number]> = [
    [90, 90, 90],
    [200, 30, 120],
    [20, 120, 220],
    [150, 80, 10],
    [30, 110, 40],
    [180, 40, 230],
    [70, 100, 180],
    [220, 50, 40],
  ];

  // Cut timestamps inside 10s: 1.0, 2.2, 3.4, 4.6, 5.8, 7.0, 8.2 (7 cuts)
  const cutTimes = [1.0, 2.2, 3.4, 4.6, 5.8, 7.0, 8.2];
  const frames: SampledFrame[] = [];
  for (let i = 0; i <= 25; i++) {
    const timeSec = Number((i * 0.4).toFixed(2));
    let sceneIdx = 0;
    for (const cutTime of cutTimes) {
      if (timeSec >= cutTime) sceneIdx++;
    }
    const [r, g, b] = scenes[sceneIdx];
    frames.push(createSolidFrame(timeSec, r, g, b));
  }

  const thresholds = SENSORY_PROFILES.autism_spd; // maxCutsPer10Sec = 5
  const result = analyzeFrameSequence(frames, thresholds);
  const rapidCutEvents = result.events.filter((e) => e.type === 'rapid_cuts');

  assert.equal(result.cutTimestampsSec.length, 7);
  assert.equal(result.maxCutsIn10Sec, 7);
  assert.equal(rapidCutEvents.length, 1);

  const rapid = rapidCutEvents[0];
  assert.ok(rapid.measuredValue >= 6, `Expected measuredValue >= 6, got ${rapid.measuredValue}`);
  assert.equal(rapid.measuredValue, 7);
  assert.equal(rapid.unit, 'cuts_per_10s');
  assert.ok(
    rapid.startSec >= 0.8 && rapid.startSec <= 1.25,
    `Expected rapid_cuts startSec near 1.2s, got ${rapid.startSec}`
  );
  assert.ok(
    rapid.endSec >= 8.0 && rapid.endSec <= 8.5,
    `Expected rapid_cuts endSec near 8.4s, got ${rapid.endSec}`
  );

  console.log(
    `[visual-rapid-cuts] cuts=${result.cutTimestampsSec.length} maxCutsIn10Sec=${result.maxCutsIn10Sec} startSec=${rapid.startSec} endSec=${rapid.endSec} measuredValue=${rapid.measuredValue}`
  );
});

test('Test 4 (Unified report integration): combines acoustic + visual events into sorted SensoryAuditReport', async () => {
  const thresholds = SENSORY_PROFILES.autism_spd;

  // Acoustic stream with sudden +18 dB spike at t=2.0s
  const samples = generateSine(4.0, 440, 0.05);
  const spikeGain = 10 ** (18 / 20);
  for (let i = Math.round(2.0 * SAMPLE_RATE); i < Math.round(2.2 * SAMPLE_RATE); i++) {
    samples[i] *= spikeGain;
  }
  const rawAudio = createMonoBuffer(samples);
  const beforeAcoustic = analyzeAudioBuffer(rawAudio, thresholds, { bucketCount: 80 });
  const stabilizedAudio = await stabilizeAudioBuffer(rawAudio, thresholds);
  const afterAcoustic = analyzeAudioBuffer(stabilizedAudio, thresholds, { bucketCount: 80 });

  // Visual stream with a marginal luminance flash at t=1.2s (delta ~0.275) and bright flash at t=3.0s
  const frames: SampledFrame[] = [
    createSolidFrame(0.0, 20, 20, 20),
    createSolidFrame(0.6, 20, 20, 20),
    createSolidFrame(1.2, 90, 90, 90), // delta = 70/255 = 0.275; * 0.85 = 0.234 (< 0.25)
    createSolidFrame(1.6, 65, 65, 65), // gentle dim step (delta = 0.098)
    createSolidFrame(2.0, 40, 40, 40), // gentle dim step (delta = 0.098)
    createSolidFrame(2.4, 20, 20, 20), // gentle dim step (delta = 0.078)
    createSolidFrame(3.0, 230, 230, 230), // strong flash delta = 0.824
    createSolidFrame(3.8, 230, 230, 230),
  ];
  const visualResult = analyzeFrameSequence(frames, thresholds);

  const report = buildSensoryAuditReport({
    beforeAcoustic,
    afterAcoustic,
    visualEvents: visualResult.events,
    dimVisualContrastPct: thresholds.dimVisualContrastPct,
  });

  assert.ok(
    report.events.some((e) => e.type === 'audio_spike'),
    'Expected audio_spike in unified report'
  );
  assert.ok(
    report.events.some((e) => e.type === 'luminance_flash'),
    'Expected luminance_flash in unified report'
  );
  assert.equal(
    report.triggerCountBefore,
    beforeAcoustic.events.length + visualResult.events.length
  );
  assert.ok(
    report.triggerCountAfter < report.triggerCountBefore,
    `Expected triggerCountAfter (${report.triggerCountAfter}) < triggerCountBefore (${report.triggerCountBefore})`
  );
  assert.ok(report.afterScore < report.beforeScore);
  assert.ok(report.peakReductionDb > 0);

  for (let i = 1; i < report.events.length; i++) {
    assert.ok(
      report.events[i].startSec >= report.events[i - 1].startSec,
      'Expected unified report events sorted chronologically'
    );
  }

  // Graceful fallback when video element metadata is unavailable/invalid
  const invalidVideoResult = await analyzeVideoElement(
    {
      duration: 0,
      videoWidth: 0,
      videoHeight: 0,
      currentTime: 0,
      paused: true,
      readyState: 0,
    } as unknown as HTMLVideoElement,
    thresholds
  );
  assert.equal(invalidVideoResult.framesAnalyzed, 0);
  assert.equal(invalidVideoResult.events.length, 0);
});
