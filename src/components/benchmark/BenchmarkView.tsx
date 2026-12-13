'use client';

import {
  AlertTriangle,
  AudioLines,
  BarChart3,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BENCHMARK_CASES,
  BENCHMARK_SUMMARY,
  type BenchmarkOutcome,
} from '@/data/benchmarkData';
import type { SamplePreset } from '@/data/samplePresets';
import type { SensoryTriggerType } from '@/types/kietra';

export interface BenchmarkViewProps {
  onLoadPreset: (presetId: SamplePreset['id']) => void;
  activePresetId?: SamplePreset['id'] | null;
}

const TRIGGER_LABELS: Record<SensoryTriggerType, string> = {
  audio_spike: 'Audio Spike',
  harsh_frequency: 'Harsh 2-6 kHz',
  high_noise_floor: 'Noise Floor',
  rapid_cuts: 'Rapid Cuts',
  luminance_flash: 'Luma Flash',
};

function formatPeakReduction(peakReductionDb: number): string {
  if (Math.abs(peakReductionDb) < 0.05) return '0.00 dB';
  if (peakReductionDb > 0) return `-${peakReductionDb.toFixed(2)} dB`;
  return `+${Math.abs(peakReductionDb).toFixed(2)} dB`;
}

function getOutcomeBadgeClass(outcome: BenchmarkOutcome): string {
  switch (outcome) {
    case 'stabilized':
    case 'calm_baseline':
      return 'border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] text-[var(--signal-calm)]';
    case 'partial':
      return 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]';
    case 'out_of_scope':
      return 'border-[var(--signal-trigger)] bg-[var(--signal-trigger-soft)] text-[var(--signal-trigger)]';
  }
}

function OutcomeIcon({ outcome }: { outcome: BenchmarkOutcome }) {
  switch (outcome) {
    case 'stabilized':
    case 'calm_baseline':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'partial':
      return <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'out_of_scope':
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function BenchmarkView({
  onLoadPreset,
  activePresetId,
}: BenchmarkViewProps) {
  return (
    <main className="flex-1 p-4 max-w-6xl w-full mx-auto flex flex-col gap-4">
      <section
        aria-label="Deterministic benchmark summary"
        className="kietra-panel p-4 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-crisp)] pb-3">
          <div className="flex items-center gap-2">
            <BarChart3
              className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
              aria-hidden="true"
            />
            <h1 className="text-sm font-bold text-[var(--text-primary)]">
              Closed-Loop Deterministic Benchmark (6 Media)
            </h1>
          </div>
          <span className="font-telemetry rounded-md border border-[var(--border-crisp)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
            Profile: autism_spd
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <AudioLines className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Media Audited</span>
            </div>
            <div className="font-telemetry text-lg font-semibold text-[var(--text-primary)]">
              {BENCHMARK_SUMMARY.totalMedia} cases
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              3 playable presets + 3 synthetic edge cases
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <CheckCircle2
                className="h-3.5 w-3.5 text-[var(--signal-calm)] shrink-0"
                aria-hidden="true"
              />
              <span>Calm Baseline False Positives</span>
            </div>
            <div className="font-telemetry text-lg font-semibold text-[var(--signal-calm)]">
              {BENCHMARK_SUMMARY.falsePositivesOnCalmBaseline} / 1
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              0 triggers emitted on steady 8.0s baseline
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Mean Audit Latency</span>
            </div>
            <div className="font-telemetry text-lg font-semibold text-[var(--text-primary)]">
              {BENCHMARK_SUMMARY.avgLatencyMs.toFixed(1)} ms
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Analyze + DSP stabilize + re-verify loop
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              <ShieldAlert
                className="h-3.5 w-3.5 text-[var(--signal-trigger)] shrink-0"
                aria-hidden="true"
              />
              <span>Honest Scope Boundary</span>
            </div>
            <div className="font-telemetry text-lg font-semibold text-[var(--signal-trigger)]">
              {BENCHMARK_SUMMARY.outOfScopeCount} out-of-scope
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Soft -38 dBFS misophonia not flagged as spike
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="Benchmark measurements table"
        className="kietra-panel p-4 flex flex-col gap-3"
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-crisp)] text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
                <th scope="col" className="py-2.5 pr-3">
                  Media
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Before → After Score
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Peak Reduction
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Triggers
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Latency
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Outcome / Scope
                </th>
                <th scope="col" className="py-2.5 pl-3 text-right">
                  Workspace
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-crisp)]">
              {BENCHMARK_CASES.map((row) => {
                const isActivePreset =
                  row.presetId !== undefined && activePresetId === row.presetId;

                return (
                  <tr
                    key={row.id}
                    className="align-top transition-colors duration-150 ease-out hover:bg-[var(--bg-subtle)]/40"
                  >
                    <td className="py-3 pr-3 min-w-[220px]">
                      <div className="font-bold text-[var(--text-primary)]">
                        {row.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <span className="font-telemetry">{row.mediaType}</span>
                        <span>·</span>
                        <span className="font-telemetry">
                          {row.durationSec.toFixed(1)}s
                        </span>
                      </div>
                      {row.detectedTypes.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {row.detectedTypes.map((type) => (
                            <span
                              key={type}
                              className="rounded border border-[var(--border-crisp)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]"
                            >
                              {TRIGGER_LABELS[type]}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="mt-1.5 text-[11px] leading-[1.5] text-[var(--text-secondary)]">
                        {row.notes}
                      </p>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-telemetry text-sm font-semibold text-[var(--text-primary)]">
                        {row.beforeScore} → {row.afterScore}
                      </div>
                      <div className="font-telemetry text-[11px] text-[var(--text-muted)]">
                        / 100 stress
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div
                        className={`font-telemetry text-sm font-semibold ${
                          row.peakReductionDb > 0.5
                            ? 'text-[var(--signal-calm)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {formatPeakReduction(row.peakReductionDb)}
                      </div>
                      <div className="font-telemetry text-[11px] text-[var(--text-muted)]">
                        {row.beforePeakDb.toFixed(1)} → {row.afterPeakDb.toFixed(1)}{' '}
                        dBFS
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-telemetry text-sm font-semibold text-[var(--text-primary)]">
                        {row.triggerCountBefore} → {row.triggerCountAfter}
                      </div>
                      <div className="font-telemetry text-[11px] text-[var(--text-muted)]">
                        events
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-telemetry text-sm text-[var(--text-primary)]">
                        {row.analysisTimeMs.toFixed(1)} ms
                      </div>
                    </td>

                    <td className="py-3 px-3 min-w-[190px]">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-bold ${getOutcomeBadgeClass(
                          row.outcome
                        )}`}
                      >
                        <OutcomeIcon outcome={row.outcome} />
                        <span>{row.outcomeLabel}</span>
                      </span>
                    </td>

                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      {row.presetId ? (
                        <button
                          type="button"
                          onClick={() => onLoadPreset(row.presetId!)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-bold transition-colors duration-150 ease-out cursor-pointer ${
                            isActivePreset
                              ? 'border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] text-[var(--signal-calm)]'
                              : 'border-[var(--border-crisp)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--signal-calm)] hover:bg-[var(--signal-calm-soft)] hover:text-[var(--signal-calm)]'
                          }`}
                        >
                          <SlidersHorizontal
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Load in Workspace</span>
                        </button>
                      ) : (
                        <span className="font-telemetry text-[11px] text-[var(--text-muted)]">
                          Synthetic case
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
