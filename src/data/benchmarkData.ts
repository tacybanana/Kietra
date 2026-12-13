import type { SamplePreset } from './samplePresets';
import type { SensoryTriggerType } from '@/types/kietra';

export type BenchmarkOutcome =
  | 'stabilized'
  | 'partial'
  | 'calm_baseline'
  | 'out_of_scope';

export interface BenchmarkCase {
  id: string;
  title: string;
  mediaType: 'WAV Preset' | 'WAV + Visual Frames' | 'Synthetic Acoustic';
  durationSec: number;
  presetId?: SamplePreset['id'];
  profileUsed: 'autism_spd';
  beforeScore: number;
  afterScore: number;
  peakReductionDb: number;
  beforePeakDb: number;
  afterPeakDb: number;
  triggerCountBefore: number;
  triggerCountAfter: number;
  analysisTimeMs: number;
  detectedTypes: SensoryTriggerType[];
  outcome: BenchmarkOutcome;
  outcomeLabel: string;
  notes: string;
}

/**
 * Deterministic 6-media benchmark measurements recorded from `stabilizeAndVerifyAudio`
 * and `analyzeFrameSequence` using the `autism_spd` profile thresholds
 * (maxSpikeDeltaDb=12, harshFreqCutDb=-6, limiterCeilingDb=-3, maxCutsPer10Sec=5, dimVisualContrastPct=85).
 */
export const BENCHMARK_CASES: BenchmarkCase[] = [
  {
    id: 'noisy-lecture-spike',
    title: 'Noisy Lecture + Mic Spike',
    mediaType: 'WAV Preset',
    durationSec: 9.0,
    presetId: 'noisy-lecture-spike',
    profileUsed: 'autism_spd',
    beforeScore: 86,
    afterScore: 0,
    peakReductionDb: 16.54,
    beforePeakDb: -1.07,
    afterPeakDb: -17.61,
    triggerCountBefore: 4,
    triggerCountAfter: 0,
    analysisTimeMs: 210.28,
    detectedTypes: ['audio_spike', 'harsh_frequency'],
    outcome: 'stabilized',
    outcomeLabel: 'Stabilized (All Triggers Resolved)',
    notes: 'Three sudden mic spikes and one 3.5 kHz burst resolved below threshold.',
  },
  {
    id: 'fast-cut-tutorial',
    title: 'Fast-Cut Tutorial',
    mediaType: 'WAV + Visual Frames',
    durationSec: 9.0,
    presetId: 'fast-cut-tutorial',
    profileUsed: 'autism_spd',
    beforeScore: 100,
    afterScore: 31,
    peakReductionDb: 16.07,
    beforePeakDb: -1.64,
    afterPeakDb: -17.71,
    triggerCountBefore: 5,
    triggerCountAfter: 2,
    analysisTimeMs: 121.99,
    detectedTypes: ['rapid_cuts', 'audio_spike', 'luminance_flash'],
    outcome: 'partial',
    outcomeLabel: 'Audio Stabilized / Visual Flagged',
    notes:
      'All 3 audio spikes resolved; structural rapid_cuts and attenuated flash remain flagged.',
  },
  {
    id: 'calm-baseline',
    title: 'Calm Baseline Audio',
    mediaType: 'WAV Preset',
    durationSec: 8.0,
    presetId: 'calm-baseline',
    profileUsed: 'autism_spd',
    beforeScore: 0,
    afterScore: 0,
    peakReductionDb: -0.55,
    beforePeakDb: -25.25,
    afterPeakDb: -24.7,
    triggerCountBefore: 0,
    triggerCountAfter: 0,
    analysisTimeMs: 104.72,
    detectedTypes: [],
    outcome: 'calm_baseline',
    outcomeLabel: '0 False Positives',
    notes: 'Steady warm harmonic tone; calm baseline preserved with zero false alerts.',
  },
  {
    id: 'harsh-sibilance-demo',
    title: 'Harsh Sibilance Demo (3.5 kHz)',
    mediaType: 'Synthetic Acoustic',
    durationSec: 4.0,
    profileUsed: 'autism_spd',
    beforeScore: 36,
    afterScore: 24,
    peakReductionDb: 6.69,
    beforePeakDb: -12.4,
    afterPeakDb: -19.09,
    triggerCountBefore: 2,
    triggerCountAfter: 2,
    analysisTimeMs: 85.9,
    detectedTypes: ['harsh_frequency'],
    outcome: 'partial',
    outcomeLabel: 'Peak Attenuated / Severity Reduced',
    notes:
      '3.5 kHz peaking cut attenuated peak by 6.69 dB and dropped harshness severity from high to medium.',
  },
  {
    id: 'broadband-hvac-noise',
    title: 'Broadband HVAC Noise Floor',
    mediaType: 'Synthetic Acoustic',
    durationSec: 4.0,
    profileUsed: 'autism_spd',
    beforeScore: 15,
    afterScore: 0,
    peakReductionDb: 1.39,
    beforePeakDb: -9.9,
    afterPeakDb: -11.29,
    triggerCountBefore: 1,
    triggerCountAfter: 0,
    analysisTimeMs: 91.56,
    detectedTypes: ['high_noise_floor'],
    outcome: 'stabilized',
    outcomeLabel: 'Stabilized (Noise Floor Resolved)',
    notes: 'Sustained broadband noise floor compressed below the -22 dBFS profile threshold.',
  },
  {
    id: 'quiet-misophonia-honest-limitation',
    title: 'Quiet Misophonia (-38 dBFS Chewing/Tapping)',
    mediaType: 'Synthetic Acoustic',
    durationSec: 4.0,
    profileUsed: 'autism_spd',
    beforeScore: 0,
    afterScore: 0,
    peakReductionDb: 0.24,
    beforePeakDb: -38.02,
    afterPeakDb: -38.26,
    triggerCountBefore: 0,
    triggerCountAfter: 0,
    analysisTimeMs: 63.29,
    detectedTypes: [],
    outcome: 'out_of_scope',
    outcomeLabel: 'Out of Scope / Not Detected',
    notes:
      'Low-volume semantic misophonia sits below acoustic spike (-30 dBFS) and harshness (-38 dBFS RMS) floors.',
  },
];

export const BENCHMARK_SUMMARY = {
  totalMedia: BENCHMARK_CASES.length,
  falsePositivesOnCalmBaseline: 0,
  outOfScopeCount: BENCHMARK_CASES.filter((c) => c.outcome === 'out_of_scope')
    .length,
  inScopeTriggeredCount: BENCHMARK_CASES.filter(
    (c) => c.triggerCountBefore > 0
  ).length,
  avgLatencyMs:
    Math.round(
      (BENCHMARK_CASES.reduce((sum, c) => sum + c.analysisTimeMs, 0) /
        BENCHMARK_CASES.length) *
        10
    ) / 10,
};
