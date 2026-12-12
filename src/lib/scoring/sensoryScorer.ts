import type {
  SensoryAuditReport,
  SensoryEvent,
  SensoryTriggerType,
  WaveformBucket,
} from '../../types/kietra';
import type { AcousticAnalysisResult } from '../dsp/acousticAnalyzer';

/**
 * Deterministic Sensory Stress Scorer & Audit Report Builder (Zero LLM)
 *
 * Explicit Scoring Assumptions:
 * 1. Base trigger weights (per detected SensoryEvent):
 *    - audio_spike:      16 pts (startle/pain from sudden loudness jumps)
 *    - luminance_flash:  16 pts (visual flash stress)
 *    - harsh_frequency:  12 pts (2-6 kHz piercing spectral energy)
 *    - rapid_cuts:       10 pts (fast scene-cut visual overload)
 *    - high_noise_floor: 10 pts (sustained background noise fatigue)
 * 2. Severity multiplier:
 *    - 'high':   1.5x
 *    - 'medium': 1.0x
 * 3. Optional acoustic headroom penalty (only when clearly elevated):
 *    - peakDb > -3 dBFS:       +2 pts per dB above -3 dBFS (max 6 pts)
 *    - noiseFloorDb > -22 dBFS: +1 pt per dB above -22 dBFS (max 10 pts)
 * 4. Final score is rounded and clamped to integer [0, 100], where 0 = calm and 100 = severe load.
 */

export interface StressScoreMetrics {
  peakDb?: number;
  noiseFloorDb?: number;
}

export interface BuildSensoryAuditReportInput {
  beforeAcoustic: AcousticAnalysisResult;
  afterAcoustic: AcousticAnalysisResult;
  visualEvents?: SensoryEvent[];
  afterVisualEvents?: SensoryEvent[];
  dimVisualContrastPct?: number;
  analysisTimeMs?: number;
}

const TRIGGER_BASE_WEIGHTS: Record<SensoryTriggerType, number> = {
  audio_spike: 16,
  luminance_flash: 16,
  harsh_frequency: 12,
  rapid_cuts: 10,
  high_noise_floor: 10,
};

const SEVERITY_MULTIPLIER: Record<SensoryEvent['severity'], number> = {
  high: 1.5,
  medium: 1.0,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Deterministically computes a 0..100 Sensory Stress Score from detected events
 * and optional acoustic level metrics.
 */
export function calculateSensoryStressScore(
  events: SensoryEvent[],
  metrics?: StressScoreMetrics
): number {
  let score = 0;

  for (const event of events) {
    const baseWeight = TRIGGER_BASE_WEIGHTS[event.type] ?? 10;
    const multiplier = SEVERITY_MULTIPLIER[event.severity] ?? 1.0;
    score += baseWeight * multiplier;
  }

  if (metrics?.peakDb !== undefined && Number.isFinite(metrics.peakDb) && metrics.peakDb > -3) {
    score += Math.min(6, (metrics.peakDb - -3) * 2);
  }

  if (
    metrics?.noiseFloorDb !== undefined &&
    Number.isFinite(metrics.noiseFloorDb) &&
    metrics.noiseFloorDb > -22
  ) {
    score += Math.min(10, metrics.noiseFloorDb - -22);
  }

  return Math.round(clamp(score, 0, 100));
}

const LUMINANCE_FLASH_THRESHOLD = 0.25;
const LUMINANCE_FLASH_HIGH_THRESHOLD = 0.45;

function sortEventsChronologically(events: SensoryEvent[]): SensoryEvent[] {
  return [...events].sort((a, b) =>
    a.startSec !== b.startSec ? a.startSec - b.startSec : a.type.localeCompare(b.type)
  );
}

/**
 * Deterministically models visual contrast dampening (`dimVisualContrastPct`) on visual events.
 * Marginal `luminance_flash` deltas attenuated below 0.25 are resolved; structural `rapid_cuts`
 * remain unchanged because dimming contrast does not remove scene cuts.
 */
export function attenuateVisualEvents(
  visualEvents: SensoryEvent[],
  dimVisualContrastPct?: number
): SensoryEvent[] {
  if (dimVisualContrastPct === undefined || !Number.isFinite(dimVisualContrastPct)) {
    return visualEvents;
  }

  const contrastScale = clamp(dimVisualContrastPct, 0, 100) / 100;
  const attenuated: SensoryEvent[] = [];

  for (const event of visualEvents) {
    if (event.type !== 'luminance_flash') {
      attenuated.push(event);
      continue;
    }

    const scaledDelta = roundTo(event.measuredValue * contrastScale, 3);
    if (scaledDelta < LUMINANCE_FLASH_THRESHOLD) {
      continue;
    }

    attenuated.push({
      ...event,
      measuredValue: scaledDelta,
      severity: scaledDelta >= LUMINANCE_FLASH_HIGH_THRESHOLD ? 'high' : 'medium',
      description: `Abrupt luminance flash (${Math.round(scaledDelta * 100)}% relative brightness shift after contrast dampening)`,
    });
  }

  return attenuated;
}

/**
 * Combines Before and After waveform buckets into a single dual-waveform timeline.
 * `rawPeak` and `hasTrigger` reflect the original audio (plus any overlapping visual events);
 * `stabilizedPeak` reflects the measured peak of the stabilized audio at the aligned bucket index.
 */
export function mergeWaveformBuckets(
  before: WaveformBucket[],
  after: WaveformBucket[],
  visualEvents: SensoryEvent[] = [],
  durationSec?: number
): WaveformBucket[] {
  if (before.length === 0) return [];
  const hasVisual = visualEvents.length > 0;
  if (after.length === 0 && !hasVisual) {
    return before.map((bucket) => ({ ...bucket }));
  }

  return before.map((bucket, idx) => {
    const mappedIdx =
      after.length === 0
        ? idx
        : before.length === after.length
          ? idx
          : Math.min(after.length - 1, Math.floor((idx * after.length) / before.length));
    const stabilizedPeak = after.length === 0 ? bucket.stabilizedPeak : after[mappedIdx].rawPeak;

    let hasVisualTrigger = false;
    if (hasVisual) {
      const bucketStart = bucket.timeSec;
      const bucketEnd =
        idx + 1 < before.length
          ? before[idx + 1].timeSec
          : Math.max(bucketStart + 0.05, durationSec ?? bucketStart + 0.05);
      hasVisualTrigger = visualEvents.some((evt) =>
        evt.endSec > evt.startSec
          ? bucketEnd > evt.startSec && bucketStart < evt.endSec
          : evt.startSec >= bucketStart && evt.startSec <= bucketEnd
      );
    }

    return {
      timeSec: bucket.timeSec,
      rawPeak: bucket.rawPeak,
      stabilizedPeak,
      hasTrigger: bucket.hasTrigger || hasVisualTrigger,
    };
  });
}

/**
 * Builds a complete closed-loop SensoryAuditReport comparing real Before and After analyses.
 */
export function buildSensoryAuditReport({
  beforeAcoustic,
  afterAcoustic,
  visualEvents = [],
  afterVisualEvents,
  dimVisualContrastPct,
  analysisTimeMs,
}: BuildSensoryAuditReportInput): SensoryAuditReport {
  const beforeEvents = sortEventsChronologically([...beforeAcoustic.events, ...visualEvents]);
  const resolvedAfterVisualEvents =
    afterVisualEvents ?? attenuateVisualEvents(visualEvents, dimVisualContrastPct);
  const afterEvents = sortEventsChronologically([
    ...afterAcoustic.events,
    ...resolvedAfterVisualEvents,
  ]);

  const beforeScore = calculateSensoryStressScore(beforeEvents, {
    peakDb: beforeAcoustic.peakDb,
    noiseFloorDb: beforeAcoustic.noiseFloorDb,
  });
  const afterScore = calculateSensoryStressScore(afterEvents, {
    peakDb: afterAcoustic.peakDb,
    noiseFloorDb: afterAcoustic.noiseFloorDb,
  });

  const peakReductionDb = roundTo(beforeAcoustic.peakDb - afterAcoustic.peakDb, 2);
  const totalTimeMs =
    analysisTimeMs ?? beforeAcoustic.analysisTimeMs + afterAcoustic.analysisTimeMs;
  const durationSec =
    beforeAcoustic.durationSec > 0
      ? beforeAcoustic.durationSec
      : roundTo(
          visualEvents.reduce((maxEnd, evt) => Math.max(maxEnd, evt.endSec), 0),
          3
        );

  return {
    durationSec,
    beforeScore,
    afterScore,
    peakReductionDb,
    triggerCountBefore: beforeEvents.length,
    triggerCountAfter: afterEvents.length,
    events: beforeEvents,
    waveform: mergeWaveformBuckets(
      beforeAcoustic.waveform,
      afterAcoustic.waveform,
      visualEvents,
      durationSec
    ),
    analysisTimeMs: roundTo(Math.max(0, totalTimeMs), 2),
  };
}
