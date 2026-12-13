'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, BarChart3, Layers } from 'lucide-react';
import { TopNav, type WorkspaceTab } from '@/components/layout/TopNav';
import { InputProfilePanel } from '@/components/workspace/InputProfilePanel';
import { MediaPlayerStage } from '@/components/workspace/MediaPlayerStage';
import { SensoryTimeline } from '@/components/workspace/SensoryTimeline';
import { VerdictCompanionPanel } from '@/components/workspace/VerdictCompanionPanel';
import {
  SAMPLE_PRESETS,
  type SamplePreset,
  type SampleTranscriptSegment,
} from '@/data/samplePresets';
import type { AcousticAnalysisResult } from '@/lib/dsp/acousticAnalyzer';
import { stabilizeAndVerifyAudio } from '@/lib/dsp/audioStabilizer';
import { encodeAudioBufferToWavBlob } from '@/lib/dsp/wavEncoder';
import { buildSensoryAuditReport } from '@/lib/scoring/sensoryScorer';
import {
  analyzeFrameSequence,
  analyzeVideoElement,
  type SampledFrame,
} from '@/lib/visual/frameAnalyzer';
import {
  SENSORY_PROFILES,
  type LiteralCompanionOutput,
  type ProfileThresholds,
  type SensoryAuditReport,
} from '@/types/kietra';

interface MediaSourceState {
  url: string;
  fileName: string;
  isVideo: boolean;
  durationSec: number;
}

interface LiteralCompanionState {
  data: LiteralCompanionOutput;
  source: 'gemini' | 'deterministic_fallback';
}

interface CachedMediaContext {
  fileName: string;
  isVideo: boolean;
  mediaUrl: string;
  audioBuffer: AudioBuffer | null;
  syntheticFrames: SampledFrame[] | null;
  transcriptSegments: SampleTranscriptSegment[];
}

const EMPTY_ACOUSTIC_RESULT: AcousticAnalysisResult = {
  durationSec: 0,
  peakDb: -120,
  rmsDb: -120,
  noiseFloorDb: -120,
  events: [],
  waveform: [],
  analysisTimeMs: 0,
};

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  const lower = file.name.toLowerCase();
  return lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.mov');
}

function toDownloadWavName(fileName: string): string {
  const base = fileName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9-_]+/g, '-');
  return `kietra-stabilized-${base || 'audio'}.wav`;
}

function createEmptyAcousticForDuration(durationSec: number): AcousticAnalysisResult {
  return {
    ...EMPTY_ACOUSTIC_RESULT,
    durationSec,
  };
}

async function analyzeVideoFromUrl(
  videoUrl: string,
  thresholds: ProfileThresholds,
  onProgress?: (pct: number) => void
) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('error', onError);
        clearTimeout(timer);
      };
      const onReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Unable to decode video frames in this browser.'));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Timed out while loading video metadata.'));
      }, 10_000);

      video.addEventListener('loadeddata', onReady, { once: true });
      video.addEventListener('error', onError, { once: true });
      video.load();
    });

    return await analyzeVideoElement(video, thresholds, { onProgress });
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workspace');
  const [profile, setProfile] = useState<ProfileThresholds>(
    SENSORY_PROFILES.autism_spd
  );
  const [selectedPresetId, setSelectedPresetId] = useState<
    SamplePreset['id'] | null
  >(SAMPLE_PRESETS[0].id);
  const [mediaSource, setMediaSource] = useState<MediaSourceState | null>(null);
  const [report, setReport] = useState<SensoryAuditReport | null>(null);
  const [stabilizedWavUrl, setStabilizedWavUrl] = useState<string | null>(null);
  const [literalCompanion, setLiteralCompanion] =
    useState<LiteralCompanionState | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackMode, setPlaybackMode] = useState<'original' | 'stabilized'>(
    'original'
  );
  const [seekRequestSec, setSeekRequestSec] = useState<number | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(true);
  const [analysisProgressPct, setAnalysisProgressPct] = useState<
    number | undefined
  >(undefined);
  const [isFetchingBrief, setIsFetchingBrief] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasTranscript, setHasTranscript] = useState(true);

  // Refs for lifecycle cleanup, debounced threshold re-audits, and race-safety
  const audioContextRef = useRef<AudioContext | null>(null);
  const stabilizedWavUrlRef = useRef<string | null>(null);
  const uploadedObjectUrlRef = useRef<string | null>(null);
  const cachedMediaRef = useRef<CachedMediaContext | null>(null);
  const profileRef = useRef<ProfileThresholds>(profile);
  const isMediaLoadingRef = useRef(false);
  const pendingReauditRef = useRef(false);
  const auditRunIdRef = useRef(0);
  const briefAbortRef = useRef<AbortController | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const reauditTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentTimeRef = useRef(0);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const getAudioContext = useCallback((): AudioContext => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
  }, []);

  const replaceStabilizedWavUrl = useCallback((nextUrl: string | null) => {
    if (stabilizedWavUrlRef.current) {
      URL.revokeObjectURL(stabilizedWavUrlRef.current);
    }
    stabilizedWavUrlRef.current = nextUrl;
    setStabilizedWavUrl(nextUrl);
  }, []);

  const replaceUploadedObjectUrl = useCallback((nextUrl: string | null) => {
    if (uploadedObjectUrlRef.current) {
      URL.revokeObjectURL(uploadedObjectUrlRef.current);
    }
    uploadedObjectUrlRef.current = nextUrl;
  }, []);

  const requestSensoryBrief = useCallback(
    async (
      auditReport: SensoryAuditReport,
      activeProfile: ProfileThresholds,
      segments: SampleTranscriptSegment[],
      runId: number
    ) => {
      briefAbortRef.current?.abort();
      if (segments.length === 0) {
        setLiteralCompanion(null);
        setIsFetchingBrief(false);
        setBriefError(null);
        return;
      }

      const controller = new AbortController();
      briefAbortRef.current = controller;
      setIsFetchingBrief(true);
      setBriefError(null);

      try {
        const res = await fetch('/api/sensory-brief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            durationSec: Math.max(0, auditReport.durationSec),
            profileName: activeProfile.presetName,
            events: auditReport.events.slice(0, 1000),
            transcriptSegments: segments.slice(0, 500),
          }),
        });

        const json = (await res.json()) as {
          ok: boolean;
          source?: 'gemini' | 'deterministic_fallback';
          data?: LiteralCompanionOutput;
          error?: string;
        };

        if (runId !== auditRunIdRef.current) return;
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error ?? 'Failed to generate APD sensory brief.');
        }

        setLiteralCompanion({
          data: json.data,
          source: json.source ?? 'deterministic_fallback',
        });
      } catch (err) {
        if (controller.signal.aborted || runId !== auditRunIdRef.current) return;
        setBriefError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch APD literal brief.'
        );
      } finally {
        if (runId === auditRunIdRef.current) {
          setIsFetchingBrief(false);
        }
      }
    },
    []
  );

  const runAuditOnCachedMedia = useCallback(
    async (
      cached: CachedMediaContext,
      activeProfile: ProfileThresholds,
      runId: number
    ) => {
      setIsAnalyzing(true);
      setError(null);
      setAnalysisProgressPct(cached.isVideo ? 10 : 35);

      try {
        let verifyResult: Awaited<ReturnType<typeof stabilizeAndVerifyAudio>> | null =
          null;
        let nextWavUrl: string | null = null;

        if (cached.audioBuffer) {
          verifyResult = await stabilizeAndVerifyAudio(
            cached.audioBuffer,
            activeProfile
          );
          if (runId !== auditRunIdRef.current) return;

          const wavBlob = encodeAudioBufferToWavBlob(
            verifyResult.stabilizedBuffer
          );
          nextWavUrl = URL.createObjectURL(wavBlob);
          setAnalysisProgressPct(cached.isVideo ? 50 : 85);
        }

        let visualResult: ReturnType<typeof analyzeFrameSequence> | null = null;
        if (cached.syntheticFrames) {
          visualResult = analyzeFrameSequence(
            cached.syntheticFrames,
            activeProfile
          );
        } else if (cached.isVideo) {
          visualResult = await analyzeVideoFromUrl(
            cached.mediaUrl,
            activeProfile,
            (pct) => {
              if (runId === auditRunIdRef.current) {
                setAnalysisProgressPct(50 + Math.round(pct * 0.45));
              }
            }
          );
        }

        if (runId !== auditRunIdRef.current) {
          if (nextWavUrl) URL.revokeObjectURL(nextWavUrl);
          return;
        }

        let finalReport: SensoryAuditReport;
        if (verifyResult && visualResult) {
          finalReport = buildSensoryAuditReport({
            beforeAcoustic: verifyResult.beforeAnalysis,
            afterAcoustic: verifyResult.afterAnalysis,
            visualEvents: visualResult.events,
            dimVisualContrastPct: activeProfile.dimVisualContrastPct,
            analysisTimeMs:
              verifyResult.report.analysisTimeMs + visualResult.analysisTimeMs,
          });
        } else if (verifyResult) {
          finalReport = verifyResult.report;
        } else if (visualResult) {
          const emptyAcoustic = createEmptyAcousticForDuration(
            visualResult.durationSec
          );
          finalReport = buildSensoryAuditReport({
            beforeAcoustic: emptyAcoustic,
            afterAcoustic: emptyAcoustic,
            visualEvents: visualResult.events,
            dimVisualContrastPct: activeProfile.dimVisualContrastPct,
            analysisTimeMs: visualResult.analysisTimeMs,
          });
        } else {
          throw new Error('No decodable audio or video track found in this file.');
        }

        replaceStabilizedWavUrl(nextWavUrl);
        setReport(finalReport);
        setMediaSource({
          url: cached.mediaUrl,
          fileName: cached.fileName,
          isVideo: cached.isVideo,
          durationSec: finalReport.durationSec,
        });
        setHasTranscript(cached.transcriptSegments.length > 0);
        setAnalysisProgressPct(100);
        setIsAnalyzing(false);

        if (!nextWavUrl) {
          setPlaybackMode('original');
        }

        void requestSensoryBrief(
          finalReport,
          activeProfile,
          cached.transcriptSegments,
          runId
        );
      } catch (err) {
        if (runId !== auditRunIdRef.current) return;
        setReport(null);
        replaceStabilizedWavUrl(null);
        setLiteralCompanion(null);
        setIsAnalyzing(false);
        setAnalysisProgressPct(undefined);
        setError(
          err instanceof Error
            ? err.message
            : 'Deterministic media audit failed.'
        );
      }
    },
    [replaceStabilizedWavUrl, requestSensoryBrief]
  );

  const loadPreset = useCallback(
    async (preset: SamplePreset, activeProfile: ProfileThresholds) => {
      if (reauditTimerRef.current) {
        clearTimeout(reauditTimerRef.current);
        reauditTimerRef.current = null;
      }

      const runId = ++auditRunIdRef.current;
      isMediaLoadingRef.current = true;
      pendingReauditRef.current = false;
      cachedMediaRef.current = null;
      fetchAbortRef.current?.abort();
      briefAbortRef.current?.abort();

      const controller = new AbortController();
      fetchAbortRef.current = controller;

      setSelectedPresetId(preset.id);
      setPlaybackMode('original');
      setCurrentTime(0);
      currentTimeRef.current = 0;
      setSeekRequestSec(0);
      setIsAnalyzing(true);
      setAnalysisProgressPct(15);
      setError(null);
      setBriefError(null);
      setReport(null);
      replaceStabilizedWavUrl(null);
      setLiteralCompanion(null);
      setHasTranscript(preset.transcriptSegments.length > 0);
      setMediaSource({
        url: preset.audioUrl,
        fileName: preset.title,
        isVideo: false,
        durationSec: preset.durationSec,
      });

      try {
        const res = await fetch(preset.audioUrl, { signal: controller.signal });
        if (!res.ok) {
          throw new Error(`Failed to fetch sample audio (${res.status}).`);
        }
        const rawBytes = await res.arrayBuffer();
        if (runId !== auditRunIdRef.current) return;

        const audioCtx = getAudioContext();
        const audioBuffer = await audioCtx.decodeAudioData(rawBytes.slice(0));
        if (runId !== auditRunIdRef.current) return;

        replaceUploadedObjectUrl(null);
        const syntheticFrames = preset.createSyntheticFrames
          ? preset.createSyntheticFrames()
          : null;

        const cached: CachedMediaContext = {
          fileName: preset.title,
          isVideo: false,
          mediaUrl: preset.audioUrl,
          audioBuffer,
          syntheticFrames,
          transcriptSegments: preset.transcriptSegments,
        };
        isMediaLoadingRef.current = false;
        const targetProfile = pendingReauditRef.current
          ? profileRef.current
          : activeProfile;
        pendingReauditRef.current = false;
        cachedMediaRef.current = cached;

        await runAuditOnCachedMedia(cached, targetProfile, runId);
      } catch (err) {
        if (controller.signal.aborted || runId !== auditRunIdRef.current) return;
        isMediaLoadingRef.current = false;
        pendingReauditRef.current = false;
        setReport(null);
        replaceStabilizedWavUrl(null);
        setLiteralCompanion(null);
        setIsAnalyzing(false);
        setAnalysisProgressPct(undefined);
        setError(
          err instanceof Error ? err.message : 'Unable to load sample preset.'
        );
      }
    },
    [
      getAudioContext,
      replaceStabilizedWavUrl,
      replaceUploadedObjectUrl,
      runAuditOnCachedMedia,
    ]
  );

  const handleFileSelect = useCallback(
    async (file: File) => {
      if (reauditTimerRef.current) {
        clearTimeout(reauditTimerRef.current);
        reauditTimerRef.current = null;
      }

      const runId = ++auditRunIdRef.current;
      isMediaLoadingRef.current = true;
      pendingReauditRef.current = false;
      cachedMediaRef.current = null;
      fetchAbortRef.current?.abort();
      briefAbortRef.current?.abort();

      const objectUrl = URL.createObjectURL(file);
      replaceUploadedObjectUrl(objectUrl);

      const isVideo = isVideoFile(file);
      setSelectedPresetId(null);
      setPlaybackMode('original');
      setCurrentTime(0);
      currentTimeRef.current = 0;
      setSeekRequestSec(0);
      setIsAnalyzing(true);
      setAnalysisProgressPct(10);
      setError(null);
      setBriefError(null);
      setReport(null);
      replaceStabilizedWavUrl(null);
      setLiteralCompanion(null);
      setHasTranscript(false);
      setMediaSource({
        url: objectUrl,
        fileName: file.name,
        isVideo,
        durationSec: 0,
      });

      try {
        const rawBytes = await file.arrayBuffer();
        if (runId !== auditRunIdRef.current) return;

        let audioBuffer: AudioBuffer | null = null;
        try {
          const audioCtx = getAudioContext();
          audioBuffer = await audioCtx.decodeAudioData(rawBytes.slice(0));
        } catch (decodeErr) {
          if (!isVideo) {
            throw new Error(
              decodeErr instanceof Error
                ? `Audio decode failed: ${decodeErr.message}`
                : 'Unable to decode audio track in this file.'
            );
          }
        }

        if (runId !== auditRunIdRef.current) return;

        const cached: CachedMediaContext = {
          fileName: file.name,
          isVideo,
          mediaUrl: objectUrl,
          audioBuffer,
          syntheticFrames: null,
          transcriptSegments: [],
        };
        isMediaLoadingRef.current = false;
        pendingReauditRef.current = false;
        cachedMediaRef.current = cached;

        await runAuditOnCachedMedia(cached, profileRef.current, runId);
      } catch (err) {
        if (runId !== auditRunIdRef.current) return;
        isMediaLoadingRef.current = false;
        pendingReauditRef.current = false;
        setReport(null);
        replaceStabilizedWavUrl(null);
        setLiteralCompanion(null);
        setIsAnalyzing(false);
        setAnalysisProgressPct(undefined);
        setError(
          err instanceof Error ? err.message : 'Unable to audit uploaded file.'
        );
      }
    },
    [
      getAudioContext,
      replaceStabilizedWavUrl,
      replaceUploadedObjectUrl,
      runAuditOnCachedMedia,
    ]
  );

  const scheduleReAudit = useCallback(
    () => {
      if (isMediaLoadingRef.current) {
        pendingReauditRef.current = true;
        if (reauditTimerRef.current) {
          clearTimeout(reauditTimerRef.current);
          reauditTimerRef.current = null;
        }
        return;
      }

      if (reauditTimerRef.current) {
        clearTimeout(reauditTimerRef.current);
      }
      reauditTimerRef.current = setTimeout(() => {
        reauditTimerRef.current = null;
        if (isMediaLoadingRef.current) {
          pendingReauditRef.current = true;
          return;
        }
        const cached = cachedMediaRef.current;
        if (!cached) return;
        const runId = ++auditRunIdRef.current;
        void runAuditOnCachedMedia(cached, profileRef.current, runId);
      }, 180);
    },
    [runAuditOnCachedMedia]
  );

  const handleProfilePresetChange = useCallback(
    (presetName: ProfileThresholds['presetName']) => {
      if (presetName === 'custom') {
        setProfile((prev) => {
          const next = { ...prev, presetName: 'custom' as const };
          profileRef.current = next;
          return next;
        });
        return;
      }
      const nextProfile = SENSORY_PROFILES[presetName];
      profileRef.current = nextProfile;
      setProfile(nextProfile);
      scheduleReAudit();
    },
    [scheduleReAudit]
  );

  const handleThresholdsChange = useCallback(
    (nextThresholds: ProfileThresholds) => {
      profileRef.current = nextThresholds;
      setProfile(nextThresholds);
      scheduleReAudit();
    },
    [scheduleReAudit]
  );

  const handleSeek = useCallback((timeSec: number) => {
    setSeekRequestSec(timeSec);
  }, []);

  const handleSeekHandled = useCallback(() => {
    setSeekRequestSec(null);
  }, []);

  const handleTimeUpdate = useCallback((timeSec: number) => {
    currentTimeRef.current = timeSec;
    setCurrentTime(timeSec);
  }, []);

  const handleRetryBrief = useCallback(() => {
    const cached = cachedMediaRef.current;
    if (!report || !cached || cached.transcriptSegments.length === 0) return;
    void requestSensoryBrief(
      report,
      profile,
      cached.transcriptSegments,
      auditRunIdRef.current
    );
  }, [profile, report, requestSensoryBrief]);

  const handleSubmitCustomTranscript = useCallback(
    (segments: SampleTranscriptSegment[]) => {
      if (!report) return;
      if (cachedMediaRef.current) {
        cachedMediaRef.current = {
          ...cachedMediaRef.current,
          transcriptSegments: segments,
        };
      }
      setHasTranscript(segments.length > 0);
      void requestSensoryBrief(
        report,
        profile,
        segments,
        auditRunIdRef.current
      );
    },
    [profile, report, requestSensoryBrief]
  );

  // Auto-load the first sample preset on initial mount & clean up resources on unmount.
  useEffect(() => {
    const firstPreset = SAMPLE_PRESETS[0];
    const timer = setTimeout(() => {
      void loadPreset(firstPreset, profileRef.current);
    }, 0);

    return () => {
      clearTimeout(timer);
      if (reauditTimerRef.current) clearTimeout(reauditTimerRef.current);
      fetchAbortRef.current?.abort();
      briefAbortRef.current?.abort();
      if (stabilizedWavUrlRef.current) {
        URL.revokeObjectURL(stabilizedWavUrlRef.current);
      }
      if (uploadedObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedObjectUrlRef.current);
      }
      if (audioContextRef.current) {
        void audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
    };
  }, [loadPreset]);

  // Global keyboard shortcuts: `[` / `]` jump to previous / next SensoryEvent.
  useEffect(() => {
    if (activeTab !== 'workspace' || !report?.events.length) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== '[' && event.key !== ']') return;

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
      }

      const events = report.events;
      if (events.length === 0) return;

      event.preventDefault();
      const now = currentTimeRef.current;
      if (event.key === '[') {
        let prevEvent = events[0];
        for (let i = events.length - 1; i >= 0; i--) {
          if (events[i].startSec < now - 0.15) {
            prevEvent = events[i];
            break;
          }
        }
        handleSeek(prevEvent.startSec);
      } else {
        let nextEvent = events[events.length - 1];
        for (let i = 0; i < events.length; i++) {
          if (events[i].startSec > now + 0.15) {
            nextEvent = events[i];
            break;
          }
        }
        handleSeek(nextEvent.startSec);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, handleSeek, report?.events]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <TopNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        profileName={profile.presetName}
        onProfileChange={handleProfilePresetChange}
        limiterCeilingDb={profile.limiterCeilingDb}
      />

      {activeTab === 'workspace' && (
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(250px,25fr)_minmax(0,48fr)_minmax(270px,27fr)] gap-4 p-4 items-start">
          <InputProfilePanel
            thresholds={profile}
            onThresholdsChange={handleThresholdsChange}
            onFileSelect={handleFileSelect}
            onSampleSelect={(preset) => void loadPreset(preset, profile)}
            activeSampleId={selectedPresetId}
            selectedFileName={mediaSource?.fileName ?? null}
            isAnalyzing={isAnalyzing}
            analysisProgressPct={analysisProgressPct}
          />

          <div className="kietra-panel p-4 flex flex-col gap-4">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)] px-3 py-2 flex items-start gap-2 text-xs text-[var(--signal-trigger)]"
              >
                <AlertTriangle
                  className="h-4 w-4 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            <MediaPlayerStage
              mediaUrl={mediaSource?.url ?? null}
              stabilizedAudioUrl={stabilizedWavUrl}
              mediaKind={
                mediaSource ? (mediaSource.isVideo ? 'video' : 'audio') : null
              }
              mediaTitle={mediaSource?.fileName ?? null}
              playbackMode={playbackMode}
              onPlaybackModeChange={setPlaybackMode}
              dimVisualContrastPct={profile.dimVisualContrastPct}
              events={report?.events ?? []}
              currentTimeSec={currentTime}
              durationSec={report?.durationSec ?? mediaSource?.durationSec ?? 0}
              onTimeUpdate={handleTimeUpdate}
              seekRequestSec={seekRequestSec}
              onSeekHandled={handleSeekHandled}
              isAnalyzing={isAnalyzing}
            />

            <SensoryTimeline
              waveform={report?.waveform ?? []}
              events={report?.events ?? []}
              durationSec={report?.durationSec ?? mediaSource?.durationSec ?? 0}
              currentTimeSec={currentTime}
              onSeek={handleSeek}
              playbackMode={playbackMode}
              isAnalyzing={isAnalyzing}
            />
          </div>

          <VerdictCompanionPanel
            report={report}
            stabilizedWavUrl={stabilizedWavUrl}
            downloadFileName={toDownloadWavName(
              mediaSource?.fileName ?? 'kietra-audio'
            )}
            isAnalyzing={isAnalyzing}
            currentTimeSec={currentTime}
            onSeek={handleSeek}
            literalCompanion={literalCompanion}
            isFetchingBrief={isFetchingBrief}
            briefError={briefError}
            hasTranscript={hasTranscript}
            onRetryBrief={handleRetryBrief}
            onSubmitCustomTranscript={handleSubmitCustomTranscript}
          />
        </main>
      )}

      {activeTab === 'benchmark' && (
        <main className="flex-1 p-4 max-w-5xl w-full mx-auto">
          <section
            aria-label="Benchmark view placeholder"
            className="kietra-panel p-6 flex flex-col gap-3"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border-crisp)] pb-3">
              <BarChart3
                className="h-4 w-4 text-[var(--signal-calm)]"
                aria-hidden="true"
              />
              <h1 className="text-sm font-bold text-[var(--text-primary)]">
                Benchmark (6 Media)
              </h1>
            </div>
            <p className="text-xs leading-[1.6] text-[var(--text-secondary)]">
              The 6-media deterministic benchmark suite (including measured peak
              dB reductions, trigger resolution counts, latency in ms, and 1
              honest out-of-scope low-volume misophonia case) will be wired in
              the Benchmark &amp; Architecture view (Slot 7).
            </p>
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('workspace')}
                className="rounded-md border border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] px-3 py-1.5 text-xs font-bold text-[var(--signal-calm)] cursor-pointer"
              >
                Return to Audit Workspace
              </button>
            </div>
          </section>
        </main>
      )}

      {activeTab === 'architecture' && (
        <main className="flex-1 p-4 max-w-5xl w-full mx-auto">
          <section
            aria-label="Architecture view placeholder"
            className="kietra-panel p-6 flex flex-col gap-3"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border-crisp)] pb-3">
              <Layers
                className="h-4 w-4 text-[var(--signal-calm)]"
                aria-hidden="true"
              />
              <h1 className="text-sm font-bold text-[var(--text-primary)]">
                Deterministic DSP &amp; AI Companion Architecture
              </h1>
            </div>
            <p className="text-xs leading-[1.6] text-[var(--text-secondary)]">
              Kietra measures acoustic spikes, 2-6 kHz harshness, noise floor,
              luminance flashes, and scene-cut density 100% deterministically in
              the browser using Web Audio API and HTML5 Canvas, then re-audits the{' '}
              <span className="font-telemetry">OfflineAudioContext</span>{' '}
              stabilized output to verify real Before vs After scores. Gemini is
              used strictly in{' '}
              <span className="font-telemetry">POST /api/sensory-brief</span> to
              produce a Zod-validated literal transcript for Auditory Processing
              Disorder. Full architecture diagrams and honest scope notes arrive
              in Slot 7.
            </p>
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('workspace')}
                className="rounded-md border border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] px-3 py-1.5 text-xs font-bold text-[var(--signal-calm)] cursor-pointer"
              >
                Return to Audit Workspace
              </button>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
