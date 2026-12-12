import test from 'node:test';
import assert from 'node:assert/strict';
import { SENSORY_PROFILES } from '../../types/kietra';
import type { AudioBufferLike } from './acousticAnalyzer';
import { stabilizeAndVerifyAudio } from './audioStabilizer';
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
