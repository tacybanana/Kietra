import {
  Activity,
  AudioLines,
  BarChart3,
  FileAudio,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { SENSORY_PROFILES } from "@/types/kietra";

export default function Home() {
  const activeProfile = SENSORY_PROFILES.autism_spd;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="h-[52px] shrink-0 border-b border-[var(--border-crisp)] bg-[var(--bg-surface)] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <AudioLines
            className="h-4 w-4 text-[var(--signal-calm)]"
            aria-hidden="true"
          />
          <span className="font-bold tracking-tight text-[15px]">Kietra</span>
        </div>

        <nav
          aria-label="Workspace sections"
          className="hidden sm:flex items-center gap-1"
        >
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)]">
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Audit Workspace
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-[var(--text-muted)]">
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Benchmark (6 Media)
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-[var(--text-muted)]">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Architecture
          </span>
        </nav>

        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <ShieldCheck
            className="h-3.5 w-3.5 text-[var(--signal-calm)]"
            aria-hidden="true"
          />
          <span>Autism / SPD</span>
          <span className="font-telemetry rounded bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
            {activeProfile.limiterCeilingDb} dBFS
          </span>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        <section
          aria-label="Input and profile"
          className="kietra-panel lg:col-span-3 p-4 flex flex-col gap-4"
        >
          <div className="flex items-center gap-2 border-b border-[var(--border-crisp)] pb-3">
            <FileAudio
              className="h-4 w-4 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <h1 className="text-sm font-bold">Media Input</h1>
          </div>

          <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/50 p-4 text-center">
            <p className="text-xs font-bold text-[var(--text-primary)]">
              MP4, WEBM, MP3, WAV
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Workspace input slot ready
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <h2 className="text-xs font-bold text-[var(--text-secondary)]">
              Profile Thresholds
            </h2>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-[var(--text-muted)]">Spike limit</dt>
              <dd className="font-telemetry text-right">
                +{activeProfile.maxSpikeDeltaDb} dB
              </dd>
              <dt className="text-[var(--text-muted)]">2.5-5.5 kHz cut</dt>
              <dd className="font-telemetry text-right">
                {activeProfile.harshFreqCutDb} dB
              </dd>
              <dt className="text-[var(--text-muted)]">Scene cuts / 10s</dt>
              <dd className="font-telemetry text-right">
                {activeProfile.maxCutsPer10Sec}
              </dd>
              <dt className="text-[var(--text-muted)]">Visual contrast</dt>
              <dd className="font-telemetry text-right">
                {activeProfile.dimVisualContrastPct}%
              </dd>
            </dl>
          </div>
        </section>

        <section
          aria-label="Media player and waveform timeline"
          className="kietra-panel lg:col-span-6 p-4 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-crisp)] pb-3">
            <div className="flex items-center gap-2">
              <Activity
                className="h-4 w-4 text-[var(--signal-calm)]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-bold">Sensory Timeline</h2>
            </div>
            <span className="font-telemetry text-xs text-[var(--text-muted)]">
              00:00.0 / 00:00.0
            </span>
          </div>

          <div className="flex-1 min-h-[220px] rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-subtle)]/40 flex items-center justify-center p-6">
            <p className="text-xs text-[var(--text-muted)]">
              Select a sample or media file to render Before / After waveforms.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-md border border-[var(--border-crisp)] px-3 py-2 flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Raw signal</span>
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-trigger)]"
                aria-hidden="true"
              />
            </div>
            <div className="rounded-md border border-[var(--border-crisp)] px-3 py-2 flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">
                Stabilized DSP
              </span>
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--signal-calm)]"
                aria-hidden="true"
              />
            </div>
          </div>
        </section>

        <section
          aria-label="Verdict and literal companion"
          className="kietra-panel lg:col-span-3 p-4 flex flex-col gap-4"
        >
          <div className="flex items-center gap-2 border-b border-[var(--border-crisp)] pb-3">
            <ShieldCheck
              className="h-4 w-4 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold">Sensory Verdict</h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                Stress Score
              </p>
              <p className="font-telemetry mt-1 text-base font-semibold">
                -- / --
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                Peak Reduction
              </p>
              <p className="font-telemetry mt-1 text-base font-semibold">
                -- dB
              </p>
            </div>
          </div>

          <div className="flex-1 rounded-lg border border-[var(--border-crisp)] bg-[var(--bg-canvas)] p-3">
            <p className="text-xs font-bold text-[var(--text-secondary)]">
              Detected Events & Literal Brief
            </p>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              No media audited yet.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
