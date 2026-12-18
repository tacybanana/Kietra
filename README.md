# Kietra

**App-first, zero-login Sensory Load Auditor & Audio-Visual Stabilizer for neurodivergent learners and workers.**

Kietra helps neurodivergent learners and workers audit educational and workplace media for sudden volume spikes, piercing 2–6 kHz energy, elevated noise floors, rapid scene cuts, and luminance flashes. It analyzes audio and video in the browser, stabilizes and re-checks the audio, and reduces video contrast during stabilized playback. For Auditory Processing Disorder (APD), the transcript companion uses Gemini when available to clarify idioms and sarcasm. The deterministic fallback limits transcript edits to filler-word removal and basic formatting cleanup.

## Project Overview

| Attribute | Details |
| :--- | :--- |
| **Category / Focus** | Web Application (Accessibility, Inclusion & Neurodiversity) |
| **Architecture** | Deterministic Browser DSP + Canvas Visual Analysis + Bounded AI Literal Companion |
| **Author** | Ilyas Nur Rohman (Solo) |
| **Repository** | [tacybanana/Kietra](https://github.com/tacybanana/Kietra) |

## Key Features & Workspace Workflow

- Open the three-panel Audit Workspace directly without signing in.
- Select `Autism / SPD`, `Hyperacusis`, or `ADHD Focus`, or use the `Custom` sliders for spike delta, frequency cut, limiter ceiling, scene-cut density, and visual contrast.
- Load `Noisy Lecture + Mic Spike`, `Fast-Cut Tutorial`, or `Calm Baseline Audio` from `public/samples/` in one click, or open a local `MP4`, `WEBM`, `MP3`, or `WAV` file.
- Compare before and after amplitude envelopes on the Canvas timeline. Click a trigger marker or scrub the waveform to seek to that time.
- Switch between `Original` and `Kietra Stabilized` during playback with `T`. Stabilized video playback applies `contrast(...) saturate(90%)` alongside the processed audio.
- Export the stabilized audio as a 16-bit PCM `.WAV`, or open `APD Literal Transcript` for pre-watch warnings and plain-language dialogue. Bundled presets include transcripts, and custom uploads accept a pasted transcript.
- Use `Benchmark (6 Media)` to inspect recorded results and `Architecture` to review how the checks work and where their coverage ends.
- Use the low-arousal light (`#f6f5f1`) or dark (`#14171a`) palette with Atkinson Hyperlegible, JetBrains Mono, and `prefers-reduced-motion` support.

## Architecture Overview

Kietra enforces a strict separation between **deterministic signal processing** and **bounded language assistance**:

1. **Deterministic Signal & Visual Engine (Zero LLM)**
   - **`src/lib/dsp/acousticAnalyzer.ts` (`analyzeAudioBuffer`):** Splits PCM audio into 50 ms non-overlapping windows and computes a 1024-point Hann-windowed radix-2 FFT to detect `audio_spike`, `harsh_frequency` (2–6 kHz energy ratio), and `high_noise_floor` (20th percentile window RMS).
   - **`src/lib/visual/frameAnalyzer.ts` (`analyzeVideoElement` / `analyzeFrameSequence`):** Samples video frames at 2–4 fps onto an offscreen HTML5 `<canvas>` (max 160 px width) to detect Rec. 709 `luminance_flash` deltas and 48-bin RGB histogram `rapid_cuts` density per 10 s window.
   - **`src/lib/dsp/audioStabilizer.ts` (`stabilizeAndVerifyAudio`):** Runs `analyzeAudioBuffer` on both the original and stabilized buffers. The second pass supplies the measured audio inputs for `afterScore`, `peakReductionDb`, and `triggerCountAfter`.
   - **`src/lib/dsp/wavEncoder.ts` (`encodeAudioBufferToWavBlob`):** Exports the stabilized `AudioBuffer` as a downloadable 16-bit PCM `.WAV` file.
   - **`src/lib/scoring/sensoryScorer.ts` (`buildSensoryAuditReport`):** Computes deterministic 0–100 `beforeScore` and `afterScore` metrics and merges dual-waveform buckets.

2. **DSP Stabilization Chain**

   `OfflineAudioContext` renders the 80 Hz high-pass and 3.5 kHz peaking EQ `BiquadFilterNode` stages. TypeScript then applies deterministic, channel-linked compression and lookahead limiting with zero makeup gain, bypassing the automatic makeup gain of Web Audio's `DynamicsCompressorNode`. A per-channel hard clamp enforces `limiterCeilingDb`.

   ```text
   AudioBuffer -> OfflineAudioContext High-Pass Biquad (80 Hz, Q=0.707)
               -> OfflineAudioContext Peaking EQ Cut (3500 Hz, Q=1.2, profile harshFreqCutDb)
               -> Zero-Makeup Linked Dynamics Compressor (8:1, 6 dB knee, 3 ms attack / 150 ms release, 5 ms lookahead)
               -> Linked Peak Limiter (20:1, 0 dB knee, 1 ms attack / 50 ms release, 2 ms lookahead) + Per-Channel Hard Clamp
               -> Re-run analyzeAudioBuffer (Closed-Loop Verification)

   Pure TypeScript fallback when offline rendering is unavailable or fails: stabilizePcmDeterministic
   ```

3. **AI APD Literal Companion (`POST /api/sensory-brief`)**
   - Strictly bounded to `LiteralCompanionOutput` (`preWatchBrief` + `literalSegments`) via `zod` schemas (`SensoryBriefRequestSchema`, `LiteralCompanionOutputSchema`) in `src/lib/ai/literalPrompt.ts`.
   - `groundLiteralCompanionOutput` snaps timestamps within 0.5 s to input transcript segments and drops unmatched timestamps. It keeps sensory notes only near a measured event and replaces notes containing digits with a deterministic event note.
   - `src/app/api/sensory-brief/route.ts` uses `GEMINI_API_KEY` and tries the optional `GEMINI_MODEL` override before its built-in chain of `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-2.5-flash`. Gemini is prompted to clarify idioms and sarcasm. If the key is missing or no model returns a usable result within the time budget, `buildDeterministicLiteralFallback` limits transcript edits to filler-word removal and basic formatting cleanup. Decibels, frequencies, and sensory stress scores come from the deterministic engine.

4. **Honest Scope & Known Limitations**
   - Kietra targets measurable acoustic and visual triggers (`audio_spike` >= -30 dBFS, `harsh_frequency` >= -38 dBFS RMS, `high_noise_floor`, `rapid_cuts`, `luminance_flash`).
   - Low-volume semantic misophonia triggers (such as soft chewing or quiet tapping at -38 dBFS) are **out of scope** and intentionally not flagged without specialized audio classification.
   - Stabilized playback dims contrast (`dimVisualContrastPct`) to soften flashes. The after score models the effect on `luminance_flash` events and retains structural `rapid_cuts`.

## 6-Media Deterministic Benchmark (`autism_spd`)

`src/data/benchmarkData.ts` records results from `stabilizeAndVerifyAudio` and `analyzeFrameSequence`. The fast-cut case combines a bundled WAV with synthetic frames. Peak change is after minus before, so negative values indicate attenuation.

| Media | Before → After Score | Peak Change | Triggers (Before → After) | Latency | Outcome / Scope |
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

## Project Structure

```text
Kietra/
├── brand/
│   └── logo/                 # Kietra vector brand symbols, favicons, and rendered exports
├── docs/
│   ├── DESIGN.md             # Sensory-safe color, typography, and motion specification
│   ├── PRD.md                # Product requirements and technical architecture
│   └── TASKS.md              # Execution task board
├── public/
│   └── samples/              # Bundled WAV presets (noisy-lecture-spike, fast-cut-tutorial, calm-baseline)
└── src/
    ├── app/                  # Next.js App Router entry, layout, global theme CSS, and POST /api/sensory-brief
    ├── components/           # Workspace panels, dual-waveform timeline, Benchmark view, and Architecture view
    ├── data/                 # Sample presets and 6-media deterministic benchmark dataset
    ├── lib/                  # Deterministic acoustic DSP, Canvas frame analyzer, scoring, WAV encoder, and AI literal grounding
    └── types/                # Core TypeScript types and sensory profile presets
```

## Local Development & Verification

```bash
npm install
npm run dev
```

To enable Gemini-backed APD transcript generation, set `GEMINI_API_KEY` in `.env.local`. Leave `GEMINI_MODEL` unset to use the built-in order. Without a key or a usable model response, the route uses `buildDeterministicLiteralFallback`.

```bash
GEMINI_API_KEY=your_api_key_here
# Optional primary model override prepended ahead of:
# gemini-3.8-flash -> gemini-3.5-flash-lite -> gemini-2.5-flash
# GEMINI_MODEL=gemini-3.8-flash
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

## Assets, Attribution & Third-Party Libraries

### Project Assets & Typography

| Asset / Font | Source / Location | Notes |
| :--- | :--- | :--- |
| **Kietra Brand Symbol & App Icons** | `brand/logo/kietra-symbol.svg` and `src/app/` (`icon.svg`, `apple-icon.png`, `favicon.ico`) | SVG brand symbol and browser and device icons |
| **Bundled Audio Samples** | `public/samples/` (`noisy-lecture-spike.wav`, `fast-cut-tutorial.wav`, `calm-baseline.wav`) | WAV clips available as workspace presets |
| **Atkinson Hyperlegible** | Loaded via `next/font/google` in `src/app/layout.tsx` | Primary UI sans-serif typeface for high character-shape legibility |
| **JetBrains Mono** | Loaded via `next/font/google` in `src/app/layout.tsx` | Tabular telemetry and timestamp monospace typeface |

### Third-Party Libraries & Services

- **Next.js (`next`):** React full-stack framework and App Router runtime
- **React (`react`, `react-dom`):** UI rendering and state primitives
- **TypeScript (`typescript`):** Static type checking for DSP, visual analysis, and API routes
- **Tailwind CSS (`tailwindcss`, `@tailwindcss/turbopack`):** Utility-first styling with CSS custom property tokens
- **Lucide (`lucide-react`):** Accessible vector icon components
- **Zod (`zod`):** Strict runtime request/response schema validation and JSON schema generation for `/api/sensory-brief`
- **Google GenAI SDK (`@google/genai`):** Optional Gemini API client for literal transcript companion generation
- **ESLint (`eslint`, `eslint-config-next`):** Static code quality and Next.js lint rules
- **Vercel:** Deployment platform target for the Next.js web application

Direct dependency versions are listed in `package.json`, transitive dependencies are locked in `package-lock.json`, and third-party copyrights and licenses remain with their respective owners.
