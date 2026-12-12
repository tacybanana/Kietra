# Kietra

**Kietra** is a browser-based **Sensory Load Auditor & Audio-Visual Stabilizer** built for neurodivergent learners and workers (Autism, ADHD, SPD, Hyperacusis, and Auditory Processing Disorder). It deterministically detects sudden decibel spikes, harsh high-frequency energy (2–6 kHz), high noise floors, rapid scene cuts, and luminance flashes in video/audio media, then mathematically stabilizes the audio track and softens visual contrast in-browser—paired with an AI-assisted literal transcript companion.

## Tech Stack

- **Framework:** Next.js (App Router), React, TypeScript
- **Styling & Icons:** Tailwind CSS v4, Lucide React
- **Deterministic Signal & Visual Engine:** Native Web Audio API (`AudioBuffer`, `OfflineAudioContext`, `BiquadFilterNode`, `DynamicsCompressorNode`, FFT) & HTML5 Canvas API
- **AI Companion & Validation:** `@google/genai` (Gemini API structured output) + `zod`

## Local Development

```bash
npm install
npm run dev
```

Verification commands:

```bash
npx tsc --noEmit
npm run build
npm run lint
```

## Documentation

- [Product Requirements & Technical Architecture](docs/PRD.md)
- [Sensory-Safe Design System & Tokens](docs/DESIGN.md)
- [Execution Task Board](docs/TASKS.md)
