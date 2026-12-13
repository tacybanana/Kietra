'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertTriangle,
  AudioLines,
  Eye,
  Film,
  Pause,
  Play,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import type { SensoryEvent } from '@/types/kietra';

export interface MediaPlayerStageProps {
  mediaUrl: string | null;
  stabilizedAudioUrl: string | null;
  mediaKind: 'audio' | 'video' | null;
  mediaTitle?: string | null;
  playbackMode: 'original' | 'stabilized';
  onPlaybackModeChange: (mode: 'original' | 'stabilized') => void;
  dimVisualContrastPct: number;
  events: SensoryEvent[];
  currentTimeSec: number;
  durationSec: number;
  onTimeUpdate: (timeSec: number) => void;
  seekRequestSec?: number | null;
  onSeekHandled?: () => void;
  isAnalyzing?: boolean;
}

const PRE_WARNING_WINDOW_SEC = 2.0;

function formatTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSecs = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSecs) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSecs).padStart(2, '0')}.${tenths}`;
}

function getTriggerLabel(type: SensoryEvent['type']): string {
  switch (type) {
    case 'audio_spike':
      return 'Sudden audio spike';
    case 'harsh_frequency':
      return 'Harsh 2-6 kHz energy';
    case 'high_noise_floor':
      return 'Elevated noise floor';
    case 'rapid_cuts':
      return 'Rapid scene cuts';
    case 'luminance_flash':
      return 'Abrupt luminance flash';
  }
}

export function MediaPlayerStage({
  mediaUrl,
  stabilizedAudioUrl,
  mediaKind,
  mediaTitle,
  playbackMode,
  onPlaybackModeChange,
  dimVisualContrastPct,
  events,
  currentTimeSec,
  durationSec,
  onTimeUpdate,
  seekRequestSec,
  onSeekHandled,
  isAnalyzing = false,
}: MediaPlayerStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const companionAudioRef = useRef<HTMLAudioElement | null>(null);

  const [playingForUrl, setPlayingForUrl] = useState<{
    url: string | null;
    playing: boolean;
  }>({ url: mediaUrl, playing: false });
  const [durationForUrl, setDurationForUrl] = useState<{
    url: string | null;
    duration: number;
  }>({ url: mediaUrl, duration: 0 });

  const isPlaying = playingForUrl.url === mediaUrl && playingForUrl.playing;
  const mediaDurationSec =
    durationForUrl.url === mediaUrl ? durationForUrl.duration : 0;

  // Track last known position & play state so A/B and re-audit src switches preserve them seamlessly.
  const lastTimeRef = useRef(0);
  const isPlayingRef = useRef(false);
  const prevSourceRef = useRef<{
    mediaUrl: string | null;
    mediaKind: 'audio' | 'video' | null;
    stabilizedAudioUrl: string | null;
  }>({ mediaUrl, mediaKind, stabilizedAudioUrl });
  const pendingRestoreRef = useRef<{ timeSec: number; shouldPlay: boolean } | null>(
    null
  );

  const effectiveMode: 'original' | 'stabilized' =
    playbackMode === 'stabilized' && stabilizedAudioUrl ? 'stabilized' : 'original';

  const activeAudioSrc =
    mediaKind === 'audio'
      ? effectiveMode === 'stabilized'
        ? stabilizedAudioUrl
        : mediaUrl
      : undefined;

  const effectiveDuration =
    mediaDurationSec > 0 ? mediaDurationSec : Math.max(0, durationSec);

  const upcomingWarning = useMemo(() => {
    let best: { event: SensoryEvent; countdownSec: number } | null = null;
    for (const evt of events) {
      const delta = evt.startSec - currentTimeSec;
      if (delta > 0 && delta <= PRE_WARNING_WINDOW_SEC) {
        if (!best || delta < best.countdownSec) {
          best = { event: evt, countdownSec: delta };
        }
      }
    }
    return best;
  }, [currentTimeSec, events]);

  const getPrimaryElement = useCallback((): HTMLMediaElement | null => {
    if (mediaKind === 'video') return videoRef.current;
    if (mediaKind === 'audio') return audioRef.current;
    return null;
  }, [mediaKind]);

  // Reset playback refs on media change and preserve position/play-state across stabilizedUrl updates.
  useLayoutEffect(() => {
    const prev = prevSourceRef.current;
    const mediaChanged =
      prev.mediaUrl !== mediaUrl || prev.mediaKind !== mediaKind;
    const stabilizedChanged = prev.stabilizedAudioUrl !== stabilizedAudioUrl;
    prevSourceRef.current = { mediaUrl, mediaKind, stabilizedAudioUrl };

    if (mediaChanged) {
      lastTimeRef.current = 0;
      isPlayingRef.current = false;
      pendingRestoreRef.current = null;
      return;
    }

    if (
      stabilizedChanged &&
      stabilizedAudioUrl &&
      mediaKind === 'audio' &&
      effectiveMode === 'stabilized'
    ) {
      pendingRestoreRef.current = {
        timeSec: lastTimeRef.current,
        shouldPlay: isPlayingRef.current,
      };
    }
  }, [effectiveMode, mediaKind, mediaUrl, stabilizedAudioUrl]);

  // Sync mute & companion stabilized WAV playback when mediaKind === 'video'.
  useEffect(() => {
    if (mediaKind !== 'video') return;
    const video = videoRef.current;
    const companion = companionAudioRef.current;
    if (!video) return;

    const useStabilized = effectiveMode === 'stabilized' && Boolean(stabilizedAudioUrl);
    video.muted = useStabilized;

    if (!companion) return;
    if (useStabilized) {
      if (Math.abs(companion.currentTime - video.currentTime) > 0.1) {
        companion.currentTime = video.currentTime;
      }
      if (!video.paused) {
        companion.play().catch(() => {});
      } else {
        companion.pause();
      }
    } else {
      companion.pause();
    }
  }, [effectiveMode, mediaKind, stabilizedAudioUrl]);

  // Handle explicit external seek requests (e.g. clicking timeline markers).
  useEffect(() => {
    if (seekRequestSec === null || seekRequestSec === undefined) return;
    const primary = getPrimaryElement();
    if (!primary) {
      onSeekHandled?.();
      return;
    }

    const maxDur = Number.isFinite(primary.duration) && primary.duration > 0
      ? primary.duration
      : effectiveDuration;
    const clamped = Math.max(0, maxDur > 0 ? Math.min(seekRequestSec, maxDur) : seekRequestSec);

    primary.currentTime = clamped;
    lastTimeRef.current = clamped;
    if (
      mediaKind === 'video' &&
      effectiveMode === 'stabilized' &&
      companionAudioRef.current
    ) {
      companionAudioRef.current.currentTime = clamped;
    }
    onTimeUpdate(clamped);
    onSeekHandled?.();
  }, [
    effectiveDuration,
    effectiveMode,
    getPrimaryElement,
    mediaKind,
    onSeekHandled,
    onTimeUpdate,
    seekRequestSec,
  ]);

  const togglePlayPause = useCallback(() => {
    const primary = getPrimaryElement();
    if (!primary || !mediaUrl) return;

    if (primary.paused) {
      primary.play().catch(() => {});
      if (
        mediaKind === 'video' &&
        effectiveMode === 'stabilized' &&
        companionAudioRef.current
      ) {
        companionAudioRef.current.currentTime = primary.currentTime;
        companionAudioRef.current.play().catch(() => {});
      }
    } else {
      primary.pause();
      if (mediaKind === 'video' && companionAudioRef.current) {
        companionAudioRef.current.pause();
      }
    }
  }, [effectiveMode, getPrimaryElement, mediaKind, mediaUrl]);

  const handleModeSwitch = useCallback(
    (nextMode: 'original' | 'stabilized') => {
      if (nextMode === 'stabilized' && (isAnalyzing || !stabilizedAudioUrl)) {
        return;
      }
      if (nextMode === effectiveMode) return;

      if (mediaKind === 'audio' && audioRef.current) {
        pendingRestoreRef.current = {
          timeSec: audioRef.current.currentTime || lastTimeRef.current,
          shouldPlay: !audioRef.current.paused || isPlayingRef.current,
        };
      }
      onPlaybackModeChange(nextMode);
    },
    [
      effectiveMode,
      isAnalyzing,
      mediaKind,
      onPlaybackModeChange,
      stabilizedAudioUrl,
    ]
  );

  // Global keyboard shortcuts: Space (Play/Pause) & T (Toggle Original/Stabilized).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
        if (event.code === 'Space' && (tag === 'BUTTON' || tag === 'A')) {
          return;
        }
      }

      if (event.code === 'Space') {
        if (!mediaUrl) return;
        event.preventDefault();
        togglePlayPause();
      } else if (event.key === 't' || event.key === 'T') {
        if (isAnalyzing || !stabilizedAudioUrl) return;
        event.preventDefault();
        handleModeSwitch(effectiveMode === 'original' ? 'stabilized' : 'original');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    effectiveMode,
    handleModeSwitch,
    isAnalyzing,
    mediaUrl,
    stabilizedAudioUrl,
    togglePlayPause,
  ]);

  const handleAudioLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDurationForUrl({ url: mediaUrl, duration: audio.duration });
    }

    const restore = pendingRestoreRef.current;
    if (restore) {
      pendingRestoreRef.current = null;
      const targetTime =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.min(restore.timeSec, audio.duration)
          : restore.timeSec;
      audio.currentTime = Math.max(0, targetTime);
      lastTimeRef.current = audio.currentTime;
      onTimeUpdate(audio.currentTime);
      if (restore.shouldPlay) {
        audio.play().catch(() => {});
      }
    }
  }, [mediaUrl, onTimeUpdate]);

  const handleScrub = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const targetSec = Number(event.target.value);
      const primary = getPrimaryElement();
      if (!primary) return;

      primary.currentTime = targetSec;
      lastTimeRef.current = targetSec;
      if (
        mediaKind === 'video' &&
        effectiveMode === 'stabilized' &&
        companionAudioRef.current
      ) {
        companionAudioRef.current.currentTime = targetSec;
      }
      onTimeUpdate(targetSec);
    },
    [effectiveMode, getPrimaryElement, mediaKind, onTimeUpdate]
  );

  const videoFilterStyle =
    effectiveMode === 'stabilized'
      ? { filter: `contrast(${dimVisualContrastPct}%) saturate(90%)` }
      : undefined;

  return (
    <section
      aria-label="Media player stage and A/B stabilizer toggle"
      className="flex flex-col gap-3"
    >
      {/* Header + Instant A/B Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-crisp)] pb-3">
        <div className="flex items-center gap-2 min-w-0">
          {mediaKind === 'video' ? (
            <Film
              className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
              aria-hidden="true"
            />
          ) : (
            <AudioLines
              className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
              aria-hidden="true"
            />
          )}
          <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
            {mediaTitle ?? 'Media Player Stage'}
          </h2>
        </div>

        {/* Instant Original vs Kietra Stabilized Toggle */}
        <div
          role="group"
          aria-label="Audio and visual stabilization A/B toggle"
          className="inline-flex items-center rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-0.5"
        >
          <button
            type="button"
            disabled={!mediaUrl}
            onClick={() => handleModeSwitch('original')}
            aria-pressed={effectiveMode === 'original'}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ease-out cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              effectiveMode === 'original'
                ? 'bg-[var(--signal-trigger-soft)] text-[var(--signal-trigger)] font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Original
          </button>
          <button
            type="button"
            disabled={!stabilizedAudioUrl || isAnalyzing}
            onClick={() => handleModeSwitch('stabilized')}
            aria-pressed={effectiveMode === 'stabilized'}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ease-out cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              effectiveMode === 'stabilized'
                ? 'bg-[var(--signal-calm-soft)] text-[var(--signal-calm)] font-bold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kietra Stabilized</span>
          </button>
        </div>
      </div>

      {/* Screen-reader pre-warning announcement (updates only when active event ID changes) */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {upcomingWarning
          ? `Pre-Warning: ${getTriggerLabel(upcomingWarning.event.type)} approaching at ${formatTime(upcomingWarning.event.startSec)}`
          : ''}
      </div>

      {/* Upcoming Sensory Pre-Warning Banner (within 2s before event) */}
      {upcomingWarning && (
        <div className="rounded-lg border border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)] px-3 py-2 flex items-center justify-between gap-2 text-xs text-[var(--signal-trigger)]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Pre-Warning:</strong>{' '}
              {getTriggerLabel(upcomingWarning.event.type)} approaching
            </span>
          </div>
          <span className="font-telemetry font-semibold">
            in {upcomingWarning.countdownSec.toFixed(1)}s
          </span>
        </div>
      )}

      {/* Stage Viewport */}
      <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-subtle)]/40 overflow-hidden">
        {!mediaUrl ? (
          <div className="min-h-[168px] flex flex-col items-center justify-center p-6 text-center">
            <Volume2
              className="h-6 w-6 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
              Select a 1-click sample or drop an MP4/WEBM/MP3/WAV file
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Shortcuts: <span className="font-telemetry">Space</span> Play/Pause
              {' · '}
              <span className="font-telemetry">T</span> Original / Stabilized
            </p>
          </div>
        ) : mediaKind === 'video' ? (
          <div className="relative flex flex-col items-center justify-center bg-[var(--bg-canvas)]">
            <video
              ref={videoRef}
              src={mediaUrl}
              playsInline
              style={videoFilterStyle}
              onLoadedMetadata={(event) => {
                const dur = event.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  setDurationForUrl({ url: mediaUrl, duration: dur });
                }
              }}
              onTimeUpdate={(event) => {
                const t = event.currentTarget.currentTime;
                lastTimeRef.current = t;
                onTimeUpdate(t);
                if (
                  effectiveMode === 'stabilized' &&
                  companionAudioRef.current &&
                  Math.abs(companionAudioRef.current.currentTime - t) > 0.15
                ) {
                  companionAudioRef.current.currentTime = t;
                }
              }}
              onPlay={() => {
                isPlayingRef.current = true;
                setPlayingForUrl({ url: mediaUrl, playing: true });
                if (
                  effectiveMode === 'stabilized' &&
                  companionAudioRef.current &&
                  videoRef.current
                ) {
                  companionAudioRef.current.currentTime =
                    videoRef.current.currentTime;
                  companionAudioRef.current.play().catch(() => {});
                }
              }}
              onPause={() => {
                isPlayingRef.current = false;
                setPlayingForUrl({ url: mediaUrl, playing: false });
                companionAudioRef.current?.pause();
              }}
              onEnded={() => {
                isPlayingRef.current = false;
                setPlayingForUrl({ url: mediaUrl, playing: false });
                companionAudioRef.current?.pause();
              }}
              onSeeked={(event) => {
                if (companionAudioRef.current) {
                  companionAudioRef.current.currentTime =
                    event.currentTarget.currentTime;
                }
              }}
              className="max-h-[260px] w-full object-contain transition-[filter] duration-150 ease-out"
            />
            {stabilizedAudioUrl && (
              <audio
                ref={companionAudioRef}
                src={stabilizedAudioUrl}
                preload="auto"
                onLoadedMetadata={(event) => {
                  const video = videoRef.current;
                  if (!video || effectiveMode !== 'stabilized') return;
                  event.currentTarget.currentTime = video.currentTime;
                  if (!video.paused) {
                    event.currentTarget.play().catch(() => {});
                  }
                }}
                className="hidden"
              />
            )}
            {effectiveMode === 'stabilized' && (
              <div className="w-full border-t border-[var(--border-crisp)] bg-[var(--bg-surface)] px-3 py-1.5 flex items-center justify-between text-[11px] text-[var(--signal-calm)]">
                <span className="flex items-center gap-1.5 font-medium">
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  Visual contrast dampener active
                </span>
                <span className="font-telemetry">
                  contrast({dimVisualContrastPct}%) saturate(90%)
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="min-h-[140px] p-5 flex flex-col items-center justify-center gap-2 text-center">
            <audio
              ref={audioRef}
              src={activeAudioSrc ?? undefined}
              preload="auto"
              onLoadedMetadata={handleAudioLoadedMetadata}
              onTimeUpdate={(event) => {
                if (pendingRestoreRef.current) return;
                const t = event.currentTarget.currentTime;
                lastTimeRef.current = t;
                onTimeUpdate(t);
              }}
              onPlay={() => {
                isPlayingRef.current = true;
                setPlayingForUrl({ url: mediaUrl, playing: true });
              }}
              onPause={() => {
                isPlayingRef.current = false;
                setPlayingForUrl({ url: mediaUrl, playing: false });
              }}
              onEnded={() => {
                isPlayingRef.current = false;
                setPlayingForUrl({ url: mediaUrl, playing: false });
              }}
              className="hidden"
            />
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                effectiveMode === 'stabilized'
                  ? 'border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] text-[var(--signal-calm)]'
                  : 'border-[var(--border-crisp)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {effectiveMode === 'stabilized' ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Playing Kietra Stabilized WAV</span>
                </>
              ) : (
                <>
                  <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Playing Original Unprocessed Source</span>
                </>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Toggle <span className="font-telemetry">[T]</span> during playback
              to compare Original vs Stabilized without losing your place.
            </p>
          </div>
        )}
      </div>

      {/* Calm Transport Bar */}
      <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-3 py-2 flex items-center gap-3">
        <button
          type="button"
          disabled={!mediaUrl}
          onClick={togglePlayPause}
          aria-label={isPlaying ? 'Pause media' : 'Play media'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-crisp)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors duration-150 ease-out cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        <input
          type="range"
          min={0}
          max={effectiveDuration > 0 ? effectiveDuration : 1}
          step={0.05}
          value={Math.min(currentTimeSec, effectiveDuration || 1)}
          disabled={!mediaUrl || effectiveDuration <= 0}
          onChange={handleScrub}
          aria-label="Media playback position"
          className="flex-1 accent-[var(--signal-calm)] cursor-pointer disabled:cursor-not-allowed"
        />

        <span className="font-telemetry shrink-0 text-xs text-[var(--text-secondary)]">
          {formatTime(currentTimeSec)} / {formatTime(effectiveDuration)}
        </span>
      </div>
    </section>
  );
}
