'use client';

import {
  Activity,
  AlertTriangle,
  Bot,
  Cpu,
  Eye,
  FileAudio,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';

export interface ArchitectureViewProps {
  onOpenWorkspace: () => void;
}

const DSP_STAGES = [
  {
    step: '01',
    name: 'High-Pass Biquad',
    spec: '80 Hz · Q = 0.707',
    detail: 'Removes sub-bass rumble and DC offset before dynamics processing.',
  },
  {
    step: '02',
    name: 'Peaking EQ Cut',
    spec: '3500 Hz · Q = 1.2 · Profile Gain',
    detail: 'Attenuates piercing 2-6 kHz sibilance and microphone harshness.',
  },
  {
    step: '03',
    name: 'Dynamics Compressor',
    spec: '8:1 · 6 dB knee · 3 ms / 150 ms',
    detail: 'Tames sudden transients above clamp(ceiling - 17, -24, -16) dBFS.',
  },
  {
    step: '04',
    name: 'Peak Limiter + Hard Clamp',
    spec: '20:1 · 1 ms / 50 ms · Ceiling Clamp',
    detail: 'Caps output peaks strictly at the profile limiterCeilingDb.',
  },
];

const DETERMINISTIC_MODULES = [
  {
    file: 'src/lib/dsp/acousticAnalyzer.ts',
    symbol: 'analyzeAudioBuffer',
    responsibility:
      '50 ms non-overlapping windows and 1024-point Hann FFT to measure RMS, Peak dBFS, audio_spike, harsh_frequency (2-6 kHz), and high_noise_floor.',
  },
  {
    file: 'src/lib/visual/frameAnalyzer.ts',
    symbol: 'analyzeVideoElement / analyzeFrameSequence',
    responsibility:
      '2-4 fps offscreen HTML5 Canvas sampling (max 160 px width) for Rec.709 luminance_flash (>= 0.25 delta) and 48-bin RGB histogram rapid_cuts.',
  },
  {
    file: 'src/lib/dsp/audioStabilizer.ts',
    symbol: 'stabilizeAndVerifyAudio',
    responsibility:
      'Renders OfflineAudioContext DSP chain (with pure-TS PCM fallback), then re-runs analyzeAudioBuffer on the stabilized output for closed-loop metrics.',
  },
  {
    file: 'src/lib/scoring/sensoryScorer.ts',
    symbol: 'buildSensoryAuditReport',
    responsibility:
      'Computes deterministic 0-100 Before vs After Stress Scores, real peakReductionDb, and dual-waveform buckets.',
  },
];

export function ArchitectureView({ onOpenWorkspace }: ArchitectureViewProps) {
  return (
    <main className="flex-1 p-4 max-w-6xl w-full mx-auto flex flex-col gap-4">
      <section
        aria-label="Architecture overview"
        className="kietra-panel p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2">
          <Layers
            className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
            aria-hidden="true"
          />
          <h1 className="text-sm font-bold text-[var(--text-primary)]">
            Deterministic DSP &amp; Bounded AI Architecture
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenWorkspace}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] px-3 py-1.5 text-xs font-bold text-[var(--signal-calm)] transition-colors duration-150 ease-out cursor-pointer"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Open Audit Workspace</span>
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section
          aria-label="Deterministic signal and visual engine"
          className="kietra-panel p-4 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-crisp)] pb-3">
            <div className="flex items-center gap-2">
              <Cpu
                className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                1. Deterministic Signal &amp; Visual Engine
              </h2>
            </div>
            <span className="font-telemetry rounded border border-[var(--signal-calm)] bg-[var(--signal-calm-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--signal-calm)]">
              Zero LLM
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            {DETERMINISTIC_MODULES.map((mod) => (
              <div
                key={mod.file}
                className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-telemetry text-xs font-semibold text-[var(--text-primary)]">
                    {mod.file}
                  </span>
                  <span className="font-telemetry text-[11px] text-[var(--signal-calm)]">
                    {mod.symbol}
                  </span>
                </div>
                <p className="text-xs leading-[1.55] text-[var(--text-secondary)]">
                  {mod.responsibility}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
              <Activity
                className="h-3.5 w-3.5 text-[var(--signal-calm)] shrink-0"
                aria-hidden="true"
              />
              <span>OfflineAudioContext DSP Stabilization Chain</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DSP_STAGES.map((stage) => (
                <div
                  key={stage.step}
                  className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {stage.name}
                    </span>
                    <span className="font-telemetry rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                      Stage {stage.step}
                    </span>
                  </div>
                  <div className="font-telemetry text-[11px] font-medium text-[var(--signal-calm)]">
                    {stage.spec}
                  </div>
                  <p className="text-[11px] leading-[1.5] text-[var(--text-secondary)]">
                    {stage.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-subtle)]/50 p-3 flex items-start gap-2.5">
            <ShieldCheck
              className="h-4 w-4 text-[var(--signal-calm)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="text-xs leading-[1.55] text-[var(--text-secondary)]">
              <span className="font-bold text-[var(--text-primary)]">
                Closed-Loop Verification:
              </span>{' '}
              After rendering the stabilized{' '}
              <span className="font-telemetry">AudioBuffer</span> (and writing
              16-bit PCM via <span className="font-telemetry">wavEncoder.ts</span>
              ), Kietra runs <span className="font-telemetry">analyzeAudioBuffer</span>{' '}
              again on the processed output so{' '}
              <span className="font-telemetry">afterScore</span> and{' '}
              <span className="font-telemetry">peakReductionDb</span> are measured
              directly from the output signal.
            </div>
          </div>
        </section>

        <div className="flex flex-col gap-4">
          <section
            aria-label="AI APD literal companion boundary"
            className="kietra-panel p-4 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-crisp)] pb-3">
              <div className="flex items-center gap-2">
                <Bot
                  className="h-4 w-4 text-[var(--signal-calm)] shrink-0"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  2. AI APD Literal Companion
                </h2>
              </div>
              <span className="font-telemetry rounded border border-[var(--border-crisp)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                POST /api/sensory-brief
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  Strict Zod Trust Boundary
                </div>
                <p className="text-xs leading-[1.55] text-[var(--text-secondary)]">
                  <span className="font-telemetry">SensoryBriefRequestSchema</span>{' '}
                  accepts only pre-measured{' '}
                  <span className="font-telemetry">SensoryEvent[]</span> and
                  transcript segments;{' '}
                  <span className="font-telemetry">LiteralCompanionOutputSchema</span>{' '}
                  validates the response structure.
                </p>
              </div>

              <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  Timestamp &amp; Number Grounding
                </div>
                <p className="text-xs leading-[1.55] text-[var(--text-secondary)]">
                  <span className="font-telemetry">groundLiteralCompanionOutput</span>{' '}
                  snaps timestamps within <span className="font-telemetry">0.5s</span>{' '}
                  to input segments, drops fabricated timestamps, and replaces any{' '}
                  <span className="font-telemetry">sensoryNote</span> containing digits
                  with a deterministic note.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                <FileAudio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Deterministic Fallback Guarantee</span>
              </div>
              <p className="text-xs leading-[1.55] text-[var(--text-secondary)]">
                When <span className="font-telemetry">GEMINI_API_KEY</span> is absent or
                the configured <span className="font-telemetry">GEMINI_MODEL</span>{' '}
                (with Gemini Flash fallback chain) fails, the route returns{' '}
                <span className="font-telemetry">buildDeterministicLiteralFallback</span>{' '}
                (filler stripping + measured event summary) without interrupting the
                workspace. The LLM never computes dB, frequency ratios, or stress scores.
              </p>
            </div>
          </section>

          <section
            aria-label="Honest scope and technical limitations"
            className="kietra-panel p-4 flex flex-col gap-3"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border-crisp)] pb-3">
              <AlertTriangle
                className="h-4 w-4 text-[var(--signal-trigger)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                3. Honest Scope &amp; Known Limitations
              </h2>
            </div>

            <div className="flex flex-col gap-2.5 text-xs leading-[1.55] text-[var(--text-secondary)]">
              <div className="rounded-lg border border-[var(--signal-trigger)]/40 bg-[var(--signal-trigger-soft)]/50 p-3">
                <div className="font-bold text-[var(--text-primary)]">
                  Quiet Semantic Misophonia Is Out of Scope
                </div>
                <p className="mt-1">
                  Kietra audits objective acoustic and visual load: sudden decibel
                  spikes above <span className="font-telemetry">-30 dBFS</span>,
                  sustained 2-6 kHz harshness above{' '}
                  <span className="font-telemetry">-38 dBFS</span> RMS, high noise
                  floors, luminance flashes, and rapid scene cuts. Low-volume semantic
                  triggers such as soft chewing, breathing, or quiet tapping are not
                  flagged without a dedicated audio-event classifier.
                </p>
              </div>

              <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3 flex items-start gap-2.5">
                <Eye
                  className="h-4 w-4 text-[var(--text-secondary)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <div className="font-bold text-[var(--text-primary)]">
                    Visual Stabilization Softens Contrast, Not Edit Pacing
                  </div>
                  <p className="mt-1">
                    Stabilized playback applies{' '}
                    <span className="font-telemetry">dimVisualContrastPct</span> CSS
                    contrast softening and pre-trigger warning banners. Structural{' '}
                    <span className="font-telemetry">rapid_cuts</span> remain counted in{' '}
                    <span className="font-telemetry">afterScore</span> because dimming
                    contrast does not remove scene transitions from the video stream.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
