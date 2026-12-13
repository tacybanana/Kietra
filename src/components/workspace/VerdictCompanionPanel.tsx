'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  ListChecks,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  LiteralCompanionOutput,
  SensoryAuditReport,
  SensoryEvent,
  SensoryTriggerType,
} from '@/types/kietra';

export interface VerdictCompanionPanelProps {
  report: SensoryAuditReport | null;
  stabilizedWavUrl: string | null;
  downloadFileName?: string;
  isAnalyzing?: boolean;
  currentTimeSec?: number;
  onSeek: (timeSec: number) => void;
  literalCompanion: {
    data: LiteralCompanionOutput;
    source: 'gemini' | 'deterministic_fallback';
  } | null;
  isFetchingBrief?: boolean;
  briefError?: string | null;
  hasTranscript?: boolean;
  onRetryBrief?: () => void;
  onSubmitCustomTranscript?: (
    segments: Array<{ timeSec: number; text: string }>
  ) => void;
}

type CompanionTab = 'events' | 'transcript';

const TRIGGER_BADGE_LABELS: Record<SensoryTriggerType, string> = {
  audio_spike: 'Audio Spike',
  harsh_frequency: 'Harsh 2-6 kHz',
  high_noise_floor: 'Noise Floor',
  rapid_cuts: 'Rapid Cuts',
  luminance_flash: 'Luma Flash',
};

function formatTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSecs = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSecs) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSecs).padStart(2, '0')}.${tenths}`;
}

function formatMeasuredValue(event: SensoryEvent): string {
  switch (event.unit) {
    case 'dB':
      return event.type === 'audio_spike'
        ? `+${event.measuredValue.toFixed(1)} dB`
        : `${event.measuredValue.toFixed(1)} dBFS`;
    case 'kHz_ratio':
      return `${Math.round(event.measuredValue * 100)}% 2-6 kHz`;
    case 'cuts_per_10s':
      return `${event.measuredValue} cuts/10s`;
    case 'luma_delta':
      return `${Math.round(event.measuredValue * 100)}% luma`;
  }
}

function formatPeakReduction(peakReductionDb: number): string {
  if (!Number.isFinite(peakReductionDb) || Math.abs(peakReductionDb) < 0.05) {
    return '0.0 dB';
  }
  if (peakReductionDb > 0) {
    return `-${peakReductionDb.toFixed(1)} dB`;
  }
  return `+${Math.abs(peakReductionDb).toFixed(1)} dB`;
}

function parseTranscriptInput(
  rawText: string,
  durationSec: number
): Array<{ timeSec: number; text: string }> {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 500);

  if (lines.length === 0) return [];

  const timestampRegex = /^\[?(\d{1,2}):(\d{2}(?:\.\d+)?)\]?\s*[-–—:]?\s*(.+)$/;
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : lines.length * 4;
  const step = lines.length > 1 ? safeDuration / lines.length : 0;

  return lines
    .map((line, index) => {
      const match = line.match(timestampRegex);
      if (match) {
        const mins = Number(match[1]);
        const secs = Number(match[2]);
        const text = match[3].trim();
        if (Number.isFinite(mins) && Number.isFinite(secs) && text.length > 0) {
          return {
            timeSec: Math.round((mins * 60 + secs) * 10) / 10,
            text: text.slice(0, 2000),
          };
        }
      }
      return {
        timeSec: Math.round(index * step * 10) / 10,
        text: line.slice(0, 2000),
      };
    })
    .filter((seg) => seg.text.length > 0);
}

export function VerdictCompanionPanel({
  report,
  stabilizedWavUrl,
  downloadFileName = 'kietra-stabilized.wav',
  isAnalyzing = false,
  currentTimeSec = 0,
  onSeek,
  literalCompanion,
  isFetchingBrief = false,
  briefError = null,
  hasTranscript = false,
  onRetryBrief,
  onSubmitCustomTranscript,
}: VerdictCompanionPanelProps) {
  const [activeTab, setActiveTab] = useState<CompanionTab>('events');
  const [customTranscriptText, setCustomTranscriptText] = useState('');
  const [transcriptInputError, setTranscriptInputError] = useState<string | null>(
    null
  );

  const events = useMemo(() => report?.events ?? [], [report?.events]);

  const handleDownloadWav = useCallback(() => {
    if (!stabilizedWavUrl) return;
    const anchor = document.createElement('a');
    anchor.href = stabilizedWavUrl;
    anchor.download = downloadFileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }, [downloadFileName, stabilizedWavUrl]);

  const handleGenerateCustomBrief = useCallback(() => {
    if (!onSubmitCustomTranscript) return;
    const segments = parseTranscriptInput(
      customTranscriptText,
      report?.durationSec ?? 0
    );
    if (segments.length === 0) {
      setTranscriptInputError(
        'Enter at least one transcript line before generating a literal brief.'
      );
      return;
    }
    setTranscriptInputError(null);
    onSubmitCustomTranscript(segments);
  }, [customTranscriptText, onSubmitCustomTranscript, report?.durationSec]);

  return (
    <section
      aria-label="Sensory verdict, WAV export, and APD literal companion"
      className="kietra-panel p-4 flex flex-col gap-3.5"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-crisp)] pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck
            className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Sensory Verdict
          </h2>
        </div>
        {report && (
          <span className="font-telemetry rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
            {Math.round(report.analysisTimeMs)} ms
          </span>
        )}
      </div>

      {/* Objective Verdict Card */}
      <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-md border border-[var(--border-crisp)] bg-[var(--bg-surface)] p-2.5">
            <p className="text-[11px] text-[var(--text-muted)]">Stress Score</p>
            <div className="mt-1 flex items-center gap-1.5">
              {report ? (
                <span className="font-telemetry inline-flex items-center rounded bg-[var(--signal-calm-soft)] px-2 py-0.5 text-sm font-semibold text-[var(--signal-calm)]">
                  {report.beforeScore} {'->'} {report.afterScore}
                </span>
              ) : (
                <span className="font-telemetry text-sm font-semibold text-[var(--text-muted)]">
                  -- {'->'} --
                </span>
              )}
            </div>
          </div>

          <div className="rounded-md border border-[var(--border-crisp)] bg-[var(--bg-surface)] p-2.5">
            <p className="text-[11px] text-[var(--text-muted)]">Peak Reduction</p>
            <p className="font-telemetry mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {report ? formatPeakReduction(report.peakReductionDb) : '-- dB'}
            </p>
          </div>

          <div className="rounded-md border border-[var(--border-crisp)] bg-[var(--bg-surface)] p-2.5">
            <p className="text-[11px] text-[var(--text-muted)]">
              Triggers Resolved
            </p>
            <p className="font-telemetry mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {report
                ? `${report.triggerCountBefore} -> ${report.triggerCountAfter}`
                : '-- -> --'}
            </p>
          </div>

          <div className="rounded-md border border-[var(--border-crisp)] bg-[var(--bg-surface)] p-2.5">
            <p className="text-[11px] text-[var(--text-muted)]">Analysis Time</p>
            <p className="font-telemetry mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {report ? `${Math.round(report.analysisTimeMs)} ms` : '-- ms'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!stabilizedWavUrl || isAnalyzing}
          onClick={handleDownloadWav}
          className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] px-3 py-2 text-xs font-bold text-[var(--signal-calm)] hover:opacity-90 transition-opacity duration-150 ease-out cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Export Stabilized Audio (.WAV)</span>
        </button>
      </div>

      {/* Sub-Tabs: Sensory Events vs APD Literal Transcript */}
      <div
        role="tablist"
        aria-label="Verdict details and APD literal companion"
        className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'events'}
          onClick={() => setActiveTab('events')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors duration-150 ease-out cursor-pointer ${
            activeTab === 'events'
              ? 'bg-[var(--bg-surface)] border border-[var(--border-crisp)] font-bold text-[var(--text-primary)]'
              : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Sensory Events ({events.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'transcript'}
          onClick={() => setActiveTab('transcript')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors duration-150 ease-out cursor-pointer ${
            activeTab === 'transcript'
              ? 'bg-[var(--bg-surface)] border border-[var(--border-crisp)] font-bold text-[var(--text-primary)]'
              : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>APD Literal Transcript</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'events' ? (
        <div
          role="tabpanel"
          aria-label="Detected sensory events"
          className="flex flex-col gap-2 max-h-[380px] overflow-y-auto pr-0.5"
        >
          {!report ? (
            <p className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)]">
              {isAnalyzing
                ? 'Running deterministic acoustic and visual analyzers...'
                : 'Select a sample preset or upload media to audit sensory triggers.'}
            </p>
          ) : events.length === 0 ? (
            <div className="rounded-lg border border-[var(--signal-calm)]/40 bg-[var(--signal-calm-soft)] p-3 flex items-start gap-2 text-xs text-[var(--signal-calm)]">
              <CheckCircle2
                className="h-4 w-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="font-bold">Zero sensory triggers detected</p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  Audio peaks, 2-6 kHz harshness, and noise floor stay within your
                  selected profile thresholds.
                </p>
              </div>
            </div>
          ) : (
            events.map((evt) => {
              const isActive =
                currentTimeSec >= evt.startSec - 0.15 &&
                currentTimeSec <= evt.endSec + 0.25;
              return (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => onSeek(evt.startSec)}
                  className={`w-full text-left rounded-lg border p-2.5 transition-colors duration-150 ease-out cursor-pointer flex flex-col gap-1.5 ${
                    isActive
                      ? 'border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)]'
                      : 'border-[var(--border-crisp)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-telemetry text-[11px] font-semibold text-[var(--text-primary)]">
                      {formatTime(evt.startSec)} - {formatTime(evt.endSec)}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                        {TRIGGER_BADGE_LABELS[evt.type]}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          evt.severity === 'high'
                            ? 'bg-[var(--signal-trigger-soft)] text-[var(--signal-critical)] border border-[var(--signal-critical)]/30'
                            : 'bg-[var(--signal-trigger-soft)] text-[var(--signal-trigger)]'
                        }`}
                      >
                        {evt.severity}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                      {evt.description}
                    </p>
                    <span className="font-telemetry shrink-0 rounded border border-[var(--border-crisp)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                      {formatMeasuredValue(evt)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          aria-label="APD literal transcript"
          className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5"
        >
          {/* Honest Source Badge */}
          {literalCompanion && (
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                  literalCompanion.source === 'gemini'
                    ? 'bg-[var(--signal-calm-soft)] text-[var(--signal-calm)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-crisp)]'
                }`}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>
                  {literalCompanion.source === 'gemini'
                    ? 'Gemini Structured Brief'
                    : 'Deterministic Brief'}
                </span>
              </span>

              {onRetryBrief && hasTranscript && (
                <button
                  type="button"
                  disabled={isFetchingBrief}
                  onClick={onRetryBrief}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              )}
            </div>
          )}

          {isFetchingBrief && (
            <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)]">
              Generating literal transcript &amp; sensory pre-watch brief...
            </div>
          )}

          {briefError && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)] p-3 flex flex-col gap-2 text-xs text-[var(--signal-trigger)]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{briefError}</span>
              </div>
              {onRetryBrief && (
                <button
                  type="button"
                  onClick={onRetryBrief}
                  className="self-start inline-flex items-center gap-1 rounded border border-[var(--signal-trigger)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--signal-trigger)] cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry Brief</span>
                </button>
              )}
            </div>
          )}

          {literalCompanion && (
            <>
              <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                  Pre-Watch Brief
                </p>
                <p className="mt-1 text-xs leading-[1.6] text-[var(--text-primary)]">
                  {literalCompanion.data.preWatchBrief}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {literalCompanion.data.literalSegments.map((seg) => (
                  <div
                    key={`${seg.timeSec}-${seg.originalText.slice(0, 16)}`}
                    className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-2.5 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeek(seg.timeSec)}
                        className="font-telemetry rounded border border-[var(--border-crisp)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--signal-calm)] hover:bg-[var(--signal-calm-soft)] cursor-pointer"
                      >
                        {formatTime(seg.timeSec)}
                      </button>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                        Literal APD
                      </span>
                    </div>

                    <p className="text-xs leading-[1.6] font-medium text-[var(--text-primary)]">
                      {seg.literalText}
                    </p>

                    <p className="text-[11px] leading-[1.5] text-[var(--text-muted)] border-t border-[var(--border-crisp)]/70 pt-1">
                      Original: &ldquo;{seg.originalText}&rdquo;
                    </p>

                    {seg.sensoryNote && (
                      <p className="rounded bg-[var(--signal-trigger-soft)] px-2 py-1 text-[11px] text-[var(--signal-trigger)]">
                        {seg.sensoryNote}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Custom Upload Transcript Input Fallback */}
          {!hasTranscript && !isFetchingBrief && (
            <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-2">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Optional Transcript for Custom Upload
              </p>
              <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                Custom media files do not include captions automatically. Paste
                spoken lines below (optional{' '}
                <span className="font-telemetry">[MM:SS]</span> prefix) to run the
                APD Literal Companion.
              </p>

              <label htmlFor="custom-transcript-input" className="sr-only">
                Paste media transcript lines
              </label>
              <textarea
                id="custom-transcript-input"
                rows={4}
                value={customTranscriptText}
                onChange={(event) => setCustomTranscriptText(event.target.value)}
                placeholder="[00:01] Alright folks, let's break the ice.&#10;[00:05] Oh great, another loud mic bump."
                className="w-full rounded-md border border-[var(--border-crisp)] bg-[var(--bg-surface)] p-2 text-xs leading-[1.55] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />

              {transcriptInputError && (
                <p role="alert" className="text-[11px] text-[var(--signal-trigger)]">
                  {transcriptInputError}
                </p>
              )}

              <button
                type="button"
                disabled={!report || isAnalyzing || isFetchingBrief}
                onClick={handleGenerateCustomBrief}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] px-3 py-1.5 text-xs font-bold text-[var(--signal-calm)] hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Generate Literal Brief</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
