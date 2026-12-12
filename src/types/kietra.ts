export type SensoryTriggerType =
  | 'audio_spike'
  | 'harsh_frequency'
  | 'high_noise_floor'
  | 'rapid_cuts'
  | 'luminance_flash';

export interface SensoryEvent {
  id: string;
  type: SensoryTriggerType;
  startSec: number;
  endSec: number;
  severity: 'high' | 'medium';
  measuredValue: number;
  unit: 'dB' | 'kHz_ratio' | 'cuts_per_10s' | 'luma_delta';
  description: string;
}

export interface ProfileThresholds {
  presetName: 'autism_spd' | 'hyperacusis' | 'adhd_focus' | 'custom';
  maxSpikeDeltaDb: number;
  harshFreqCutDb: number;
  limiterCeilingDb: number;
  maxCutsPer10Sec: number;
  dimVisualContrastPct: number;
}

export interface WaveformBucket {
  timeSec: number;
  rawPeak: number;
  stabilizedPeak: number;
  hasTrigger: boolean;
}

export interface SensoryAuditReport {
  durationSec: number;
  beforeScore: number;
  afterScore: number;
  peakReductionDb: number;
  triggerCountBefore: number;
  triggerCountAfter: number;
  events: SensoryEvent[];
  waveform: WaveformBucket[];
  analysisTimeMs: number;
}

export interface LiteralCompanionOutput {
  preWatchBrief: string;
  literalSegments: Array<{
    timeSec: number;
    originalText: string;
    literalText: string;
    sensoryNote?: string;
  }>;
}

export type SensoryPresetKey = Exclude<ProfileThresholds['presetName'], 'custom'>;

export const SENSORY_PROFILES: Record<SensoryPresetKey, ProfileThresholds> = {
  autism_spd: {
    presetName: 'autism_spd',
    maxSpikeDeltaDb: 12,
    harshFreqCutDb: -6,
    limiterCeilingDb: -3,
    maxCutsPer10Sec: 5,
    dimVisualContrastPct: 85,
  },
  hyperacusis: {
    presetName: 'hyperacusis',
    maxSpikeDeltaDb: 8,
    harshFreqCutDb: -9,
    limiterCeilingDb: -6,
    maxCutsPer10Sec: 6,
    dimVisualContrastPct: 90,
  },
  adhd_focus: {
    presetName: 'adhd_focus',
    maxSpikeDeltaDb: 14,
    harshFreqCutDb: -4,
    limiterCeilingDb: -2,
    maxCutsPer10Sec: 4,
    dimVisualContrastPct: 80,
  },
};
