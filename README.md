# Kietra

**Kietra** is an app-first, zero-login **Sensory Load Auditor & Audio-Visual Stabilizer** built for neurodivergent learners and workers (Autism, ADHD, SPD, Hyperacusis, and Auditory Processing Disorder). It deterministically detects sudden decibel spikes, harsh 2–6 kHz spectral energy, elevated noise floors, rapid scene cuts, and luminance flashes directly in the browser, stabilizes the audio track via a Web Audio `OfflineAudioContext` DSP chain, and re-audits the stabilized output in a closed loop—paired with a strictly bounded AI literal transcript companion.

## Architecture Overview

Kietra enforces a strict separation between **deterministic signal processing** and **bounded language assistance**:

1. **Deterministic Signal & Visual Engine (Zero LLM)**
   - **`src/lib/dsp/acousticAnalyzer.ts` (`analyzeAudioBuffer`):** Splits PCM audio into 50 ms non-overlapping windows and computes a 1024-point Hann-windowed radix-2 FFT to detect `audio_spike`, `harsh_frequency` (2–6 kHz energy ratio), and `high_noise_floor` (20th percentile window RMS).
   - **`src/lib/visual/frameAnalyzer.ts` (`analyzeVideoElement` / `analyzeFrameSequence`):** Samples video frames at 2–4 fps onto an offscreen HTML5 `<canvas>` (max 160 px width) to detect Rec. 709 `luminance_flash` deltas and 48-bin RGB histogram `rapid_cuts` density per 10 s window.
   - **`src/lib/dsp/audioStabilizer.ts` (`stabilizeAndVerifyAudio`):** Renders the Web Audio `OfflineAudioContext` stabilization chain (with pure-TS deterministic fallback `stabilizePcmDeterministic`), clamps output peaks to `limiterCeilingDb`, and re-runs `analyzeAudioBuffer` on the stabilized buffer so `afterScore`, `peakReductionDb`, and `triggerCountAfter` are measured directly from the processed signal.
   - **`src/lib/dsp/wavEncoder.ts` (`encodeAudioBufferToWavBlob`):** Exports the stabilized `AudioBuffer` as a downloadable 16-bit PCM `.WAV` file.
   - **`src/lib/scoring/sensoryScorer.ts` (`buildSensoryAuditReport`):** Computes deterministic 0–100 `beforeScore` and `afterScore` metrics and merges dual-waveform buckets.

2. **DSP Stabilization Chain**
   ```text
   AudioBuffer -> High-Pass Biquad (80 Hz, Q=0.707)
               -> Peaking EQ Cut (3500 Hz, Q=1.2, profile harshFreqCutDb)
               -> Dynamics Compressor (8:1, 6 dB knee, 3 ms attack / 150 ms release)
               -> Peak Limiter (20:1, 1 ms attack / 50 ms release) + Per-Channel Hard Clamp
               -> Re-run analyzeAudioBuffer (Closed-Loop Verification)
   ```

3. **AI APD Literal Companion (`POST /api/sensory-brief`)**
   - Strictly bounded to `LiteralCompanionOutput` (`preWatchBrief` + `literalSegments`) via `zod` schemas (`SensoryBriefRequestSchema`, `LiteralCompanionOutputSchema`) in `src/lib/ai/literalPrompt.ts`.
   - `groundLiteralCompanionOutput` snaps timestamps within 0.5 s to input transcript segments, drops fabricated timestamps, and replaces any `sensoryNote` containing digits with a deterministic event note.
   - Uses `gemini-2.5-flash` when `GEMINI_API_KEY` is configured and falls back cleanly to `buildDeterministicLiteralFallback`. The LLM never estimates decibels, frequencies, or sensory stress scores.

4. **Honest Scope & Known Limitations**
   - Kietra targets measurable acoustic and visual triggers (`audio_spike` >= -30 dBFS, `harsh_frequency` >= -38 dBFS RMS, `high_noise_floor`, `rapid_cuts`, `luminance_flash`).
   - Low-volume semantic misophonia triggers (such as soft chewing or quiet tapping at -38 dBFS) are **out of scope** and intentionally not flagged without specialized audio classification.
   - Visual stabilization dims contrast (`dimVisualContrastPct`) to soften flashes, while structural `rapid_cuts` remain counted in `afterScore`.

## 6-Media Deterministic Benchmark (`autism_spd`)

All metrics below are measured directly from `stabilizeAndVerifyAudio` and `analyzeFrameSequence` (`src/data/benchmarkData.ts`):

| Media | Before → After Score | Peak Reduction | Triggers (Before → After) | Latency | Outcome / Scope |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Noisy Lecture + Mic Spike (`WAV Preset`, 9.0s) | `86 → 0` | `-16.54 dB` | `4 → 0` | `210.3 ms` | Stabilized (All Triggers Resolved) |
| Fast-Cut Tutorial (`WAV + Visual Frames`, 9.0s) | `100 → 31` | `-16.07 dB` | `5 → 2` | `122.0 ms` | Audio Stabilized / Visual Flagged |
| Calm Baseline Audio (`WAV Preset`, 8.0s) | `0 → 0` | `+0.55 dB` | `0 → 0` | `104.7 ms` | 0 False Positives |
| Harsh Sibilance Demo 3.5 kHz (`Synthetic`, 4.0s) | `36 → 24` | `-6.69 dB` | `2 → 2` | `85.9 ms` | Peak Attenuated / Severity Reduced |
| Broadband HVAC Noise Floor (`Synthetic`, 4.0s) | `15 → 0` | `-1.39 dB` | `1 → 0` | `91.6 ms` | Stabilized (Noise Floor Resolved) |
| Quiet Misophonia -38 dBFS (`Synthetic`, 4.0s) | `0 → 0` | `-0.24 dB` | `0 → 0` | `63.3 ms` | Out of Scope / Not Detected |

## Keyboard Shortcuts (Audit Workspace)

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause active media |
| `T` | Toggle playback between **Original** and **Kietra Stabilized** |
| `[` | Jump to previous `SensoryEvent` |
| `]` | Jump to next `SensoryEvent` |

## Local Development & Verification

```bash
npm install
npm run dev
```

Optional environment variable for Gemini-backed APD literal transcript generation (falls back deterministically when unset):

```bash
GEMINI_API_KEY=your_api_key_here
```

Verification suite:

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

## Documentation

- [Product Requirements & Technical Architecture](docs/PRD.md)
- [Sensory-Safe Design System & Tokens](docs/DESIGN.md)
- [Execution Task Board](docs/TASKS.md)
