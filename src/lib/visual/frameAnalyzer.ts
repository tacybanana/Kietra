import type {
  ProfileThresholds,
  SensoryEvent,
} from '../../types/kietra';

/**
 * Deterministic Visual Frame Analyzer (Zero LLM, Zero External CV Libraries)
 *
 * Explicit Mathematical Assumptions & Signal Constants:
 * 1. Mean Relative Luminance (sRGB / Rec. 709):
 *    L = (1 / N) * sum_{p=0}^{N-1} ((0.2126 * R_p + 0.7152 * G_p + 0.0722 * B_p) / 255),
 *    where N = width * height and alpha is ignored. L is normalized to [0, 1].
 * 2. Luminance Flash Detection (`luminance_flash`):
 *    - Consecutive frame delta: delta_i = |L_i - L_{i-1}| for time-sorted frames.
 *    - Triggers when delta_i >= LUMINANCE_FLASH_THRESHOLD (0.25).
 *    - Adjacent triggers within FLASH_MERGE_GAP_SEC (0.6 s) merge into one SensoryEvent,
 *      keeping the maximum luma delta rounded to 3 decimal places.
 *    - Severity is 'high' when measuredValue >= LUMINANCE_FLASH_HIGH_THRESHOLD (0.45), else 'medium'.
 * 3. Scene-Cut Detection (`cutTimestampsSec`):
 *    - 16-bin per-channel RGB histogram (48 bins total: 16 R + 16 G + 16 B), bin = value >> 4.
 *    - Each channel histogram is normalized by N so each channel sums to 1.0 (total 48-bin sum = 3.0).
 *    - Consecutive L1 histogram difference:
 *      diff_i = (sum_{b=0}^{47} |H_i[b] - H_{i-1}[b]|) / 6.0.
 *      Since each channel's L1 difference lies in [0, 2], the 3-channel sum lies in [0, 6]
 *      and dividing by 6.0 normalizes diff_i to [0, 1].
 *    - Records a scene cut at frame_i.timeSec when diff_i >= SCENE_CUT_DIFF_THRESHOLD (0.35)
 *      and elapsed time since the previous cut is >= SCENE_CUT_COOLDOWN_SEC (0.25 s).
 * 4. Rapid Scene-Cut Density (`rapid_cuts`):
 *    - 10-second sliding window (RAPID_CUT_WINDOW_SEC = 10.0 s) over sorted cutTimestampsSec.
 *    - Emits spans whenever window cut count > thresholds.maxCutsPer10Sec.
 *    - Overlapping or adjacent windows (gap <= RAPID_CUT_MERGE_GAP_SEC = 1.0 s) merge into one
 *      SensoryEvent with measuredValue = peakCount (max cuts in any 10 s window in the burst).
 *    - Severity is 'high' when peakCount >= thresholds.maxCutsPer10Sec + 3, else 'medium'.
 * 5. Video Sampling (`analyzeVideoElement`):
 *    - Samples frames at sampleFps (default 3 fps, clamped to [2, 4] fps) onto an offscreen
 *      canvas downscaled to maxWidth (default 160 px), then restores video.currentTime.
 */

export interface SampledFrame {
  timeSec: number;
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface VisualAnalysisResult {
  durationSec: number;
  framesAnalyzed: number;
  cutTimestampsSec: number[];
  maxCutsIn10Sec: number;
  maxLuminanceDelta: number;
  events: SensoryEvent[];
  analysisTimeMs: number;
}

export interface AnalyzeVideoOptions {
  sampleFps?: number;
  maxWidth?: number;
  onProgress?: (pct: number) => void;
}

interface FrameFeatures {
  timeSec: number;
  meanLuminance: number;
  histogram: Float64Array;
}

interface RawFlashSpan {
  startSec: number;
  endSec: number;
  maxDelta: number;
}

interface RawCutSpan {
  startSec: number;
  endSec: number;
  peakCount: number;
}

const BINS_PER_CHANNEL = 16;
const TOTAL_HIST_BINS = BINS_PER_CHANNEL * 3;
const LUMINANCE_FLASH_THRESHOLD = 0.25;
const LUMINANCE_FLASH_HIGH_THRESHOLD = 0.45;
const FLASH_MERGE_GAP_SEC = 0.6;
const SCENE_CUT_DIFF_THRESHOLD = 0.35;
const SCENE_CUT_COOLDOWN_SEC = 0.25;
const RAPID_CUT_WINDOW_SEC = 10.0;
const RAPID_CUT_MERGE_GAP_SEC = 1.0;

const DEFAULT_SAMPLE_FPS = 3;
const MIN_SAMPLE_FPS = 2;
const MAX_SAMPLE_FPS = 4;
const DEFAULT_MAX_WIDTH = 160;
const SEEK_TIMEOUT_MS = 2000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function isValidFrame(frame: SampledFrame): boolean {
  if (
    !Number.isFinite(frame.timeSec) ||
    !Number.isFinite(frame.width) ||
    !Number.isFinite(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0
  ) {
    return false;
  }
  const requiredBytes = Math.floor(frame.width) * Math.floor(frame.height) * 4;
  return frame.data != null && frame.data.length >= requiredBytes;
}

function extractFrameFeatures(frame: SampledFrame): FrameFeatures {
  const width = Math.floor(frame.width);
  const height = Math.floor(frame.height);
  const pixelCount = width * height;
  const data = frame.data;

  const counts = new Uint32Array(TOTAL_HIST_BINS);
  let lumaSum = 0;

  for (let p = 0; p < pixelCount; p++) {
    const offset = p * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];

    lumaSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;

    const rBin = Math.min(BINS_PER_CHANNEL - 1, r >> 4);
    const gBin = Math.min(BINS_PER_CHANNEL - 1, g >> 4);
    const bBin = Math.min(BINS_PER_CHANNEL - 1, b >> 4);
    counts[rBin]++;
    counts[BINS_PER_CHANNEL + gBin]++;
    counts[BINS_PER_CHANNEL * 2 + bBin]++;
  }

  const histogram = new Float64Array(TOTAL_HIST_BINS);
  const invPixels = 1 / pixelCount;
  for (let i = 0; i < TOTAL_HIST_BINS; i++) {
    histogram[i] = counts[i] * invPixels;
  }

  return {
    timeSec: Math.max(0, frame.timeSec),
    meanLuminance: lumaSum / (255 * pixelCount),
    histogram,
  };
}

function computeNormalizedHistogramDiff(a: Float64Array, b: Float64Array): number {
  let l1Sum = 0;
  for (let i = 0; i < TOTAL_HIST_BINS; i++) {
    l1Sum += Math.abs(a[i] - b[i]);
  }
  return l1Sum / 6;
}

function buildFlashEvents(rawFlashes: RawFlashSpan[]): SensoryEvent[] {
  if (rawFlashes.length === 0) return [];

  const merged: RawFlashSpan[] = [{ ...rawFlashes[0] }];
  for (let i = 1; i < rawFlashes.length; i++) {
    const next = rawFlashes[i];
    const current = merged[merged.length - 1];
    if (next.startSec - current.endSec <= FLASH_MERGE_GAP_SEC) {
      current.endSec = Math.max(current.endSec, next.endSec);
      current.maxDelta = Math.max(current.maxDelta, next.maxDelta);
    } else {
      merged.push({ ...next });
    }
  }

  return merged.map((span, idx) => {
    const measuredValue = roundTo(span.maxDelta, 3);
    const severity = measuredValue >= LUMINANCE_FLASH_HIGH_THRESHOLD ? 'high' : 'medium';
    return {
      id: `luminance_flash-${idx + 1}`,
      type: 'luminance_flash',
      startSec: roundTo(span.startSec, 3),
      endSec: roundTo(span.endSec, 3),
      severity,
      measuredValue,
      unit: 'luma_delta',
      description: `Abrupt luminance flash (${Math.round(measuredValue * 100)}% relative brightness shift)`,
    };
  });
}

function detectRapidCutEvents(
  cutTimestampsSec: number[],
  maxCutsPer10Sec: number
): { maxCutsIn10Sec: number; events: SensoryEvent[] } {
  if (cutTimestampsSec.length === 0) {
    return { maxCutsIn10Sec: 0, events: [] };
  }

  let left = 0;
  let maxCutsIn10Sec = 0;
  const rawSpans: RawCutSpan[] = [];

  for (let right = 0; right < cutTimestampsSec.length; right++) {
    while (cutTimestampsSec[right] - cutTimestampsSec[left] > RAPID_CUT_WINDOW_SEC) {
      left++;
    }
    const windowCount = right - left + 1;
    if (windowCount > maxCutsIn10Sec) {
      maxCutsIn10Sec = windowCount;
    }
    if (windowCount > maxCutsPer10Sec) {
      rawSpans.push({
        startSec: cutTimestampsSec[left],
        endSec: cutTimestampsSec[right],
        peakCount: windowCount,
      });
    }
  }

  if (rawSpans.length === 0) {
    return { maxCutsIn10Sec, events: [] };
  }

  const merged: RawCutSpan[] = [{ ...rawSpans[0] }];
  for (let i = 1; i < rawSpans.length; i++) {
    const next = rawSpans[i];
    const current = merged[merged.length - 1];
    if (next.startSec - current.endSec <= RAPID_CUT_MERGE_GAP_SEC) {
      current.endSec = Math.max(current.endSec, next.endSec);
      current.peakCount = Math.max(current.peakCount, next.peakCount);
    } else {
      merged.push({ ...next });
    }
  }

  const events: SensoryEvent[] = merged.map((span, idx) => {
    const severity = span.peakCount >= maxCutsPer10Sec + 3 ? 'high' : 'medium';
    return {
      id: `rapid_cuts-${idx + 1}`,
      type: 'rapid_cuts',
      startSec: roundTo(span.startSec, 3),
      endSec: roundTo(span.endSec, 3),
      severity,
      measuredValue: span.peakCount,
      unit: 'cuts_per_10s',
      description: `Rapid visual pacing (${span.peakCount} scene cuts in 10s; limit ${maxCutsPer10Sec})`,
    };
  });

  return { maxCutsIn10Sec, events };
}

/**
 * Pure TypeScript visual analyzer for sampled RGBA video frames.
 * Computes Rec.709 relative luminance flash deltas and 48-bin RGB histogram scene cuts.
 */
export function analyzeFrameSequence(
  frames: SampledFrame[],
  thresholds: ProfileThresholds
): VisualAnalysisResult {
  const startTimeMs = performance.now();
  const validFrames = frames.filter(isValidFrame).sort((a, b) => a.timeSec - b.timeSec);

  if (validFrames.length === 0) {
    return {
      durationSec: 0,
      framesAnalyzed: 0,
      cutTimestampsSec: [],
      maxCutsIn10Sec: 0,
      maxLuminanceDelta: 0,
      events: [],
      analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
    };
  }

  const features = validFrames.map(extractFrameFeatures);
  const durationSec = roundTo(Math.max(0, features[features.length - 1].timeSec), 3);

  let maxLuminanceDelta = 0;
  const rawFlashes: RawFlashSpan[] = [];
  const cutTimestampsSec: number[] = [];
  let lastCutSec = Number.NEGATIVE_INFINITY;

  for (let i = 1; i < features.length; i++) {
    const prev = features[i - 1];
    const curr = features[i];

    const lumaDelta = Math.abs(curr.meanLuminance - prev.meanLuminance);
    if (lumaDelta > maxLuminanceDelta) {
      maxLuminanceDelta = lumaDelta;
    }
    if (lumaDelta >= LUMINANCE_FLASH_THRESHOLD) {
      rawFlashes.push({
        startSec: curr.timeSec,
        endSec: curr.timeSec,
        maxDelta: lumaDelta,
      });
    }

    const histDiff = computeNormalizedHistogramDiff(prev.histogram, curr.histogram);
    if (
      histDiff >= SCENE_CUT_DIFF_THRESHOLD &&
      curr.timeSec - lastCutSec >= SCENE_CUT_COOLDOWN_SEC
    ) {
      const cutTime = roundTo(curr.timeSec, 3);
      cutTimestampsSec.push(cutTime);
      lastCutSec = curr.timeSec;
    }
  }

  const flashEvents = buildFlashEvents(rawFlashes);
  const { maxCutsIn10Sec, events: cutEvents } = detectRapidCutEvents(
    cutTimestampsSec,
    thresholds.maxCutsPer10Sec
  );

  const events = [...flashEvents, ...cutEvents].sort((a, b) =>
    a.startSec !== b.startSec ? a.startSec - b.startSec : a.type.localeCompare(b.type)
  );

  return {
    durationSec,
    framesAnalyzed: validFrames.length,
    cutTimestampsSec,
    maxCutsIn10Sec,
    maxLuminanceDelta: roundTo(maxLuminanceDelta, 3),
    events,
    analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
  };
}

function seekVideoToTime(video: HTMLVideoElement, targetTimeSec: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - targetTimeSec) < 0.001 && video.readyState >= 2) {
      resolve(true);
      return;
    }

    let settled = false;
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      clearTimeout(timer);
    };

    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(true);
    };

    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    }, SEEK_TIMEOUT_MS);

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });

    try {
      video.currentTime = targetTimeSec;
    } catch {
      onError();
    }
  });
}

/**
 * Browser video sampler: seeks an HTMLVideoElement at 2-4 fps onto a downscaled
 * offscreen HTML5 <canvas>, extracts ImageData, and runs deterministic frame analysis.
 */
export async function analyzeVideoElement(
  video: HTMLVideoElement,
  thresholds: ProfileThresholds,
  options?: AnalyzeVideoOptions
): Promise<VisualAnalysisResult> {
  const startTimeMs = performance.now();

  if (
    typeof document === 'undefined' ||
    !Number.isFinite(video.duration) ||
    video.duration <= 0 ||
    !Number.isFinite(video.videoWidth) ||
    !Number.isFinite(video.videoHeight) ||
    video.videoWidth <= 0 ||
    video.videoHeight <= 0
  ) {
    return {
      durationSec: 0,
      framesAnalyzed: 0,
      cutTimestampsSec: [],
      maxCutsIn10Sec: 0,
      maxLuminanceDelta: 0,
      events: [],
      analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
    };
  }

  const sampleFps = clamp(options?.sampleFps ?? DEFAULT_SAMPLE_FPS, MIN_SAMPLE_FPS, MAX_SAMPLE_FPS);
  const maxWidth = Math.max(16, Math.round(options?.maxWidth ?? DEFAULT_MAX_WIDTH));
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const targetWidth = Math.max(1, Math.round(video.videoWidth * scale));
  const targetHeight = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      durationSec: roundTo(video.duration, 3),
      framesAnalyzed: 0,
      cutTimestampsSec: [],
      maxCutsIn10Sec: 0,
      maxLuminanceDelta: 0,
      events: [],
      analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
    };
  }

  const stepSec = 1 / sampleFps;
  const maxSampleTime = Math.max(0, video.duration - 0.02);
  const timestamps: number[] = [];
  for (let t = 0; t <= maxSampleTime + 1e-6; t += stepSec) {
    timestamps.push(Math.min(maxSampleTime, t));
  }
  if (timestamps.length === 0) {
    timestamps.push(0);
  }

  const originalTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  const wasPaused = video.paused;
  if (!wasPaused) {
    video.pause();
  }

  const sampledFrames: SampledFrame[] = [];

  try {
    for (let i = 0; i < timestamps.length; i++) {
      const targetTime = timestamps[i];
      const ok = await seekVideoToTime(video, targetTime);
      if (ok) {
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        sampledFrames.push({
          timeSec: targetTime,
          width: targetWidth,
          height: targetHeight,
          data: imageData.data,
        });
      }
      if (options?.onProgress) {
        const pct = Math.round(((i + 1) / timestamps.length) * 100);
        options.onProgress(clamp(pct, 0, 100));
      }
    }
  } finally {
    try {
      video.currentTime = originalTime;
    } catch {
      // Ignore restore errors if media element was detached
    }
  }

  const result = analyzeFrameSequence(sampledFrames, thresholds);
  return {
    ...result,
    durationSec: roundTo(video.duration, 3),
    analysisTimeMs: roundTo(Math.max(0, performance.now() - startTimeMs), 2),
  };
}
