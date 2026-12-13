'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Activity, AlertCircle } from 'lucide-react';
import type { SensoryEvent, WaveformBucket } from '@/types/kietra';

export interface SensoryTimelineProps {
  waveform: WaveformBucket[];
  events: SensoryEvent[];
  durationSec: number;
  currentTimeSec: number;
  onSeek: (timeSec: number) => void;
  playbackMode?: 'original' | 'stabilized';
  isAnalyzing?: boolean;
}

interface ThemeColors {
  bgCanvas: string;
  bgSurface: string;
  bgSubtle: string;
  borderCrisp: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  signalCalm: string;
  signalCalmSoft: string;
  signalTrigger: string;
  signalCritical: string;
  signalWaveRaw: string;
}

const DEFAULT_COLORS: ThemeColors = {
  bgCanvas: '#f6f5f1',
  bgSurface: '#fcfbf9',
  bgSubtle: '#eceae2',
  borderCrisp: '#d6d3c8',
  textPrimary: '#1c1917',
  textSecondary: '#44403c',
  textMuted: '#6b645f',
  signalCalm: '#0f766e',
  signalCalmSoft: '#ccfbf1',
  signalTrigger: '#c2410c',
  signalCritical: '#b91c1c',
  signalWaveRaw: '#94a3b8',
};

const TOP_GUTTER_PX = 20;
const BOTTOM_GUTTER_PX = 20;
const HORIZONTAL_PAD_PX = 10;
const MARKER_SNAP_RADIUS_PX = 7;

function subscribeDarkMode(onStoreChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const observer = new MutationObserver(() => onStoreChange());
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
  return () => observer.disconnect();
}

function getDarkModeSnapshot(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark');
}

function getDarkModeServerSnapshot(): boolean {
  return false;
}

function readThemeColors(): ThemeColors {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return DEFAULT_COLORS;
  }
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;

  return {
    bgCanvas: read('--bg-canvas', DEFAULT_COLORS.bgCanvas),
    bgSurface: read('--bg-surface', DEFAULT_COLORS.bgSurface),
    bgSubtle: read('--bg-subtle', DEFAULT_COLORS.bgSubtle),
    borderCrisp: read('--border-crisp', DEFAULT_COLORS.borderCrisp),
    textPrimary: read('--text-primary', DEFAULT_COLORS.textPrimary),
    textSecondary: read('--text-secondary', DEFAULT_COLORS.textSecondary),
    textMuted: read('--text-muted', DEFAULT_COLORS.textMuted),
    signalCalm: read('--signal-calm', DEFAULT_COLORS.signalCalm),
    signalCalmSoft: read('--signal-calm-soft', DEFAULT_COLORS.signalCalmSoft),
    signalTrigger: read('--signal-trigger', DEFAULT_COLORS.signalTrigger),
    signalCritical: read('--signal-critical', DEFAULT_COLORS.signalCritical),
    signalWaveRaw: read('--signal-wave-raw', DEFAULT_COLORS.signalWaveRaw),
  };
}

function readCanvasFonts(canvas: HTMLCanvasElement): {
  sans: string;
  mono: string;
} {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      sans: '"Atkinson Hyperlegible", system-ui, sans-serif',
      mono: '"JetBrains Mono", ui-monospace, monospace',
    };
  }
  const rootStyles = getComputedStyle(document.documentElement);
  const canvasFont = getComputedStyle(canvas).fontFamily.trim();
  const sansVar = rootStyles.getPropertyValue('--font-sans').trim();
  const monoVar = rootStyles.getPropertyValue('--font-mono').trim();

  return {
    sans:
      (sansVar && !sansVar.includes('var(') ? sansVar : canvasFont) ||
      '"Atkinson Hyperlegible", system-ui, sans-serif',
    mono:
      monoVar && !monoVar.includes('var(')
        ? `${monoVar}, ui-monospace, monospace`
        : '"JetBrains Mono", ui-monospace, monospace',
  };
}

function formatTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSecs = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSecs) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSecs).padStart(2, '0')}.${tenths}`;
}

export function SensoryTimeline({
  waveform,
  events,
  durationSec,
  currentTimeSec,
  onSeek,
  playbackMode = 'original',
  isAnalyzing = false,
}: SensoryTimelineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDraggingRef = useRef(false);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [hoverInfo, setHoverInfo] = useState<{
    timeSec: number;
    nearEvent?: SensoryEvent;
  } | null>(null);

  const isDark = useSyncExternalStore(
    subscribeDarkMode,
    getDarkModeSnapshot,
    getDarkModeServerSnapshot
  );

  const effectiveDuration = useMemo(() => {
    if (Number.isFinite(durationSec) && durationSec > 0) return durationSec;
    const lastBucket = waveform[waveform.length - 1]?.timeSec ?? 0;
    const lastEvent = events.reduce((max, evt) => Math.max(max, evt.endSec), 0);
    return Math.max(lastBucket, lastEvent, 0);
  }, [durationSec, events, waveform]);

  // Track container dimensions cleanly via ResizeObserver for crisp HiDPI rendering.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const nextWidth = Math.max(0, Math.floor(rect.width));
      const nextHeight = Math.max(0, Math.floor(rect.height));
      setSize((prev) =>
        prev.width === nextWidth && prev.height === nextHeight
          ? prev
          : { width: nextWidth, height: nextHeight }
      );
    };

    updateSize();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Draw Dual Waveform (Before rawPeak vs After stabilizedPeak) + trigger markers + playhead.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const colors = readThemeColors();
    const fonts = readCanvasFonts(canvas);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(size.width * dpr);
    const targetH = Math.round(size.height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const plotLeft = HORIZONTAL_PAD_PX;
    const plotRight = Math.max(plotLeft + 1, size.width - HORIZONTAL_PAD_PX);
    const plotWidth = plotRight - plotLeft;
    const plotTop = TOP_GUTTER_PX;
    const plotBottom = Math.max(plotTop + 20, size.height - BOTTOM_GUTTER_PX);
    const plotHeight = plotBottom - plotTop;
    const midY = plotTop + plotHeight / 2;
    const maxHalfBar = Math.max(8, plotHeight / 2 - 4);

    // Subtle canvas background & horizontal rule lines
    ctx.fillStyle = colors.bgCanvas;
    ctx.fillRect(0, 0, size.width, size.height);

    ctx.strokeStyle = colors.borderCrisp;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotLeft, midY);
    ctx.lineTo(plotRight, midY);
    ctx.stroke();

    // Subtle reference lines at +/- 50% amplitude
    ctx.save();
    ctx.strokeStyle = colors.borderCrisp;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(plotLeft, midY - maxHalfBar * 0.5);
    ctx.lineTo(plotRight, midY - maxHalfBar * 0.5);
    ctx.moveTo(plotLeft, midY + maxHalfBar * 0.5);
    ctx.lineTo(plotRight, midY + maxHalfBar * 0.5);
    ctx.stroke();
    ctx.restore();

    if (waveform.length === 0 || effectiveDuration <= 0) {
      ctx.fillStyle = colors.textMuted;
      ctx.font = `12px ${fonts.sans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isAnalyzing
          ? 'Analyzing acoustic & visual signal...'
          : 'Load a sample or media file to render Dual Waveform',
        size.width / 2,
        midY - 12
      );
      return;
    }

    // Highlight trigger spans lightly in the plot lane
    for (const evt of events) {
      const startX =
        plotLeft + Math.min(1, Math.max(0, evt.startSec / effectiveDuration)) * plotWidth;
      const endX =
        plotLeft + Math.min(1, Math.max(0, evt.endSec / effectiveDuration)) * plotWidth;
      const spanW = Math.max(4, endX - startX);
      ctx.save();
      ctx.fillStyle =
        evt.severity === 'high' ? colors.signalCritical : colors.signalTrigger;
      ctx.globalAlpha = 0.1;
      ctx.fillRect(startX, plotTop, spanW, plotHeight);
      ctx.restore();
    }

    const barPitch = plotWidth / waveform.length;
    const barWidth = Math.max(1.25, Math.min(4, barPitch * 0.72));

    // Pass 1: Original signal (rawPeak) in muted slate or trigger orange/red
    for (let i = 0; i < waveform.length; i++) {
      const bucket = waveform[i];
      const xRatio =
        effectiveDuration > 0
          ? Math.min(1, Math.max(0, bucket.timeSec / effectiveDuration))
          : i / Math.max(1, waveform.length - 1);
      const x = plotLeft + xRatio * plotWidth;
      const barH = Math.max(1.5, Math.min(1, bucket.rawPeak) * maxHalfBar);

      if (bucket.hasTrigger) {
        const isHighTrigger = events.some(
          (evt) =>
            evt.severity === 'high' &&
            bucket.timeSec >= evt.startSec - 0.08 &&
            bucket.timeSec <= evt.endSec + 0.08
        );
        ctx.fillStyle = isHighTrigger ? colors.signalCritical : colors.signalTrigger;
        ctx.globalAlpha = playbackMode === 'original' ? 0.85 : 0.65;
      } else {
        ctx.fillStyle = colors.signalWaveRaw;
        ctx.globalAlpha = playbackMode === 'original' ? 0.65 : 0.42;
      }

      ctx.fillRect(x, midY - barH, barWidth, barH * 2);
    }
    ctx.globalAlpha = 1;

    // Pass 2: Kietra Stabilized signal (stabilizedPeak) overlaid in calm teal
    for (let i = 0; i < waveform.length; i++) {
      const bucket = waveform[i];
      const xRatio =
        effectiveDuration > 0
          ? Math.min(1, Math.max(0, bucket.timeSec / effectiveDuration))
          : i / Math.max(1, waveform.length - 1);
      const x = plotLeft + xRatio * plotWidth;
      const stabBarH = Math.max(1, Math.min(1, bucket.stabilizedPeak) * maxHalfBar);

      ctx.fillStyle = colors.signalCalm;
      ctx.globalAlpha = playbackMode === 'stabilized' ? 0.92 : 0.75;
      const innerWidth = Math.max(1, barWidth * 0.78);
      ctx.fillRect(x + (barWidth - innerWidth) / 2, midY - stabBarH, innerWidth, stabBarH * 2);
    }
    ctx.globalAlpha = 1;

    // Pass 3: Vertical trigger markers at each SensoryEvent.startSec
    for (let idx = 0; idx < events.length; idx++) {
      const evt = events[idx];
      const x =
        plotLeft + Math.min(1, Math.max(0, evt.startSec / effectiveDuration)) * plotWidth;
      const markerColor =
        evt.severity === 'high' ? colors.signalCritical : colors.signalTrigger;

      ctx.save();
      ctx.strokeStyle = markerColor;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(x, plotTop - 4);
      ctx.lineTo(x, plotBottom);
      ctx.stroke();
      ctx.restore();

      // Top diamond marker badge
      ctx.fillStyle = markerColor;
      ctx.beginPath();
      ctx.moveTo(x, plotTop - 12);
      ctx.lineTo(x + 4.5, plotTop - 7.5);
      ctx.lineTo(x, plotTop - 3);
      ctx.lineTo(x - 4.5, plotTop - 7.5);
      ctx.closePath();
      ctx.fill();
    }

    // Pass 4: Time ruler ticks in bottom gutter
    const tickCount = Math.min(6, Math.max(2, Math.floor(plotWidth / 95)));
    ctx.fillStyle = colors.textMuted;
    ctx.font = `10px ${fonts.mono}`;
    ctx.textBaseline = 'top';

    for (let t = 0; t <= tickCount; t++) {
      const ratio = t / tickCount;
      const x = plotLeft + ratio * plotWidth;
      const label = formatTime(ratio * effectiveDuration);
      ctx.textAlign = t === 0 ? 'left' : t === tickCount ? 'right' : 'center';
      ctx.fillText(label, x, plotBottom + 4);
    }

    // Pass 5: Playhead line & indicator
    const clampedTime = Math.min(effectiveDuration, Math.max(0, currentTimeSec));
    const playheadX = plotLeft + (clampedTime / effectiveDuration) * plotWidth;

    ctx.strokeStyle = colors.textPrimary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playheadX, plotTop - 2);
    ctx.lineTo(playheadX, plotBottom + 1);
    ctx.stroke();

    ctx.fillStyle = colors.textPrimary;
    ctx.beginPath();
    ctx.moveTo(playheadX - 4, plotTop - 2);
    ctx.lineTo(playheadX + 4, plotTop - 2);
    ctx.lineTo(playheadX, plotTop + 4);
    ctx.closePath();
    ctx.fill();
  }, [
    currentTimeSec,
    effectiveDuration,
    events,
    isAnalyzing,
    isDark,
    playbackMode,
    size.height,
    size.width,
    waveform,
  ]);

  const resolveSeekTarget = useCallback(
    (clientX: number): { timeSec: number; nearEvent?: SensoryEvent } | null => {
      const canvas = canvasRef.current;
      if (!canvas || effectiveDuration <= 0) return null;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return null;

      const plotLeft = HORIZONTAL_PAD_PX;
      const plotWidth = Math.max(1, rect.width - HORIZONTAL_PAD_PX * 2);
      const localX = clientX - rect.left;
      const clampedX = Math.min(plotLeft + plotWidth, Math.max(plotLeft, localX));

      let nearest: SensoryEvent | undefined;
      let nearestDist = Infinity;
      for (const evt of events) {
        const evtX =
          plotLeft + Math.min(1, Math.max(0, evt.startSec / effectiveDuration)) * plotWidth;
        const dist = Math.abs(localX - evtX);
        if (dist <= MARKER_SNAP_RADIUS_PX && dist < nearestDist) {
          nearest = evt;
          nearestDist = dist;
        }
      }

      if (nearest) {
        return { timeSec: nearest.startSec, nearEvent: nearest };
      }

      const ratio = (clampedX - plotLeft) / plotWidth;
      return { timeSec: Math.round(ratio * effectiveDuration * 1000) / 1000 };
    },
    [effectiveDuration, events]
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (effectiveDuration <= 0) return;
      isDraggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      const resolved = resolveSeekTarget(event.clientX);
      if (resolved) {
        onSeek(resolved.timeSec);
      }
    },
    [effectiveDuration, onSeek, resolveSeekTarget]
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const resolved = resolveSeekTarget(event.clientX);
      setHoverInfo(resolved);
      if (isDraggingRef.current && resolved) {
        onSeek(resolved.timeSec);
      }
    },
    [onSeek, resolveSeekTarget]
  );

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  return (
    <section
      aria-label="Dual waveform sensory stress timeline"
      className="flex flex-col gap-2.5 border-t border-[var(--border-crisp)] pt-3"
    >
      {/* Header + Current Time / Hover Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity
            className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
            aria-hidden="true"
          />
          <h3 className="text-xs font-bold text-[var(--text-primary)]">
            Sensory Stress Timeline (Before vs After)
          </h3>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          {hoverInfo ? (
            <span className="font-telemetry text-[var(--text-secondary)]">
              {hoverInfo.nearEvent
                ? `Trigger @ ${formatTime(hoverInfo.nearEvent.startSec)}`
                : `Seek @ ${formatTime(hoverInfo.timeSec)}`}
            </span>
          ) : (
            <span className="font-telemetry">
              Playhead {formatTime(currentTimeSec)} / {formatTime(effectiveDuration)}
            </span>
          )}
        </div>
      </div>

      {/* Dual Waveform Canvas */}
      <div
        ref={containerRef}
        className="relative h-[180px] w-full rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] overflow-hidden"
      >
        <canvas
          ref={canvasRef}
          role="slider"
          tabIndex={0}
          aria-label="Dual waveform seek timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration * 10) / 10}
          aria-valuenow={Math.round(currentTimeSec * 10) / 10}
          aria-valuetext={`${formatTime(currentTimeSec)} of ${formatTime(effectiveDuration)}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            isDraggingRef.current = false;
            setHoverInfo(null);
          }}
          onKeyDown={(event) => {
            if (effectiveDuration <= 0) return;
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              onSeek(Math.max(0, currentTimeSec - 0.5));
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              onSeek(Math.min(effectiveDuration, currentTimeSec + 0.5));
            }
          }}
          className="block h-full w-full cursor-pointer touch-none"
        />
      </div>

      {/* Quick Clickable Trigger Jump Chips (when events exist) */}
      {events.length > 0 && (
        <div
          aria-label="Detected trigger markers"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] mr-1">
            <AlertCircle className="h-3 w-3 text-[var(--signal-trigger)]" aria-hidden="true" />
            <span>Markers:</span>
          </span>
          {events.map((evt) => {
            const isNearPlayhead =
              currentTimeSec >= evt.startSec - 0.15 && currentTimeSec <= evt.endSec + 0.25;
            return (
              <button
                key={evt.id}
                type="button"
                onClick={() => onSeek(evt.startSec)}
                title={evt.description}
                className={`font-telemetry inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-colors duration-150 ease-out cursor-pointer ${
                  isNearPlayhead
                    ? 'border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)] text-[var(--signal-trigger)] font-semibold'
                    : 'border-[var(--border-crisp)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    evt.severity === 'high'
                      ? 'bg-[var(--signal-critical)]'
                      : 'bg-[var(--signal-trigger)]'
                  }`}
                  aria-hidden="true"
                />
                <span>{formatTime(evt.startSec)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Legend & Keyboard Shortcut Hints */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm bg-[var(--signal-wave-raw)]"
              aria-hidden="true"
            />
            <span>Original Signal</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm bg-[var(--signal-trigger)]"
              aria-hidden="true"
            />
            <span>Trigger Zone</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm bg-[var(--signal-calm)]"
              aria-hidden="true"
            />
            <span>Kietra Stabilized</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span>
            <kbd className="font-telemetry rounded border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
              [
            </kbd>{' '}
            /{' '}
            <kbd className="font-telemetry rounded border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
              ]
            </kbd>{' '}
            Prev / Next Event
          </span>
        </div>
      </div>
    </section>
  );
}
