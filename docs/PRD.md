# PRD: Kietra — Sensory Load Auditor & Audio-Visual Stabilizer

**Nama Produk:** Kietra  
**Target Arena:** Hack4Service: AccessHack (Accessibility, Inclusion & Neurodiversity)  
**Model Arsitektur:** Model A — Mesin Analisis Sinyal Deterministik (Web Audio DSP + Canvas Frame Analysis) + AI Literal Transcript & Sensory Briefing  

---

## 1. Ringkasan Produk & Akar Masalah

* **One-Liner:** Auditor dan stabilisator beban sensori berbasis browser yang memetakan lonjakan suara, frekuensi tajam, dan potongan visual cepat pada video belajar/rapat, lalu meredamnya secara matematis agar aman bagi penyandang Autisme, ADHD, SPD, Hyperacusis, dan APD.
* **Masalah Nyata:** Video kuliah rekaman, tutorial daring, dan rekaman rapat kerja penuh dengan pemicu sensori tak terduga: lonjakan mikrofon mendadak (*audio spikes*), dengungan frekuensi tinggi yang menyakitkan telinga, suara latar bising yang menumpuk ucapan pembicara, serta pergantian potongan gambar cepat (*scene-cut density*) atau kilatan kontras. Bagi pelajar dan pekerja neurodivergent, rangsangan ini sering memicu kecemasan akut, kelelahan sensori, hingga *shutdown*—dan mereka baru mengetahuinya setelah telinga serta otaknya telanjur terpapar.
* **Cakupan Jujur (Honest Scope):** Kietra memfokuskan deteksi pada **pemicu akustik dan visual yang terukur secara objektif** (lonjakan desibel mendadak, energi frekuensi tinggi/menyengat, rasio sinyal-ke-bising, kepadatan potongan adegan, dan kilatan luminansi). Kietra secara eksplisit tidak mengklaim mendeteksi seluruh pemicu misophonia semantik bervolume pelan (seperti suara kunyahan halus) yang memerlukan klasifikasi audio khusus.

---

## 2. Batas Keras Arsitektur (Deterministic DSP vs AI)

Prinsip inti **Kietra** adalah **nol tebakan AI pada pengukuran sinyal dan pemrosesan media**:

| Komponen | Pelaksana | Tanggung Jawab |
| :--- | :--- | :--- |
| **Acoustic Analyzer** | **100% Deterministik** (Web Audio API `AudioBuffer` + FFT) | Menghitung *short-term RMS*, *peak dBFS*, lonjakan desibel mendadak ($\Delta\text{dB}$), energi pita frekuensi tajam (2–6 kHz), dan estimasi *noise floor*. |
| **Visual Stress Analyzer** | **100% Deterministik** (HTML5 Canvas Frame Sampling) | Menghitung perubahan luminansi relatif antar-frame (*flash detection*) dan *scene-cut density* (jumlah perpindahan adegan per jendela 10 detik). |
| **Sensory Stabilizer (DSP)** | **100% Deterministik** (Web Audio `OfflineAudioContext` / Real-Time Graph) | Menjalankan rantai filter nyata: *Dynamic Range Compressor / Limiter*, *Biquad High-Shelf / Notch Filter* untuk meredam frekuensi menyengat, dan *High-Pass* untuk membuang dengung rendah, plus *CSS/Canvas Visual Dampener* (peredam kontras & saturasi). |
| **Sensory Verdict Engine** | **100% Deterministik** (TypeScript Threshold Rules) | Menghitung **Sensory Stress Score (0–100)** dan membandingkan metrik *Before vs After* secara objektif (penurunan puncak dB, pengurangan pemicu merah). |
| **APD Literal Companion** | **LLM (Structured JSON + Zod)** | **Hanya** menerima daftar stempel waktu pemicu dari mesin deterministik + transkrip mentah untuk menyusun: (1) *Timestamped Sensory Warnings* yang ramah dibaca, dan (2) *Literal Transcript* (membersihkan sarkasme, idiom membingungkan, dan pengisi suara agar jelas bagi penyandang *Auditory Processing Disorder*). **LLM dilarang mengukur dB, frekuensi, atau menentukan skor sensori.** |

---

## 3. Alur Data & Pipeline DSP

```text
[1. Input: Upload Video/Audio (MP4/WEBM/MP3/WAV) atau 3 Preset Kasus Nyata]
                 |
                 v
[2. Media Decoder (Client-Side, Zero-Upload Latency)]
    ├── Audio Track -> Web Audio API decodeAudioData() -> Float32Array PCM
    └── Video Track -> Offscreen/Hidden Canvas Sampler (2–4 fps) -> ImageData
                 |
                 v
[3. Deterministic Sensory Analyzers (src/lib/dsp/ & src/lib/visual/)]
    ├── Acoustic: Windowed RMS & Peak (50ms), Delta-dB Spike Detector, FFT Harshness (2–6kHz)
    └── Visual: Relative Luminance Delta (Flash), Histogram Diff (Scene-Cut Density)
                 |
                 v
[4. Sensory Stress Timeline & Verdict (Before)]
    Output: Waveform + Marker Merah Pemicu + Stress Score (0–100) + Daftar Event Timestamp
                 |
                 v
[5. Deterministic DSP Stabilizer (src/lib/dsp/stabilizer.ts)]
    - Chain: HighPass (80Hz) -> Peaking Cut (3.5kHz, -6dB) -> DynamicsCompressor -> Peak Limiter
    - Visual: Contrast & Luminance Softener Filter + Warning Overlay sebelum detik pemicu
    - Re-Run Analyzer pada Audio Hasil Stabilisasi -> Verifikasi Penurunan dB (Before vs After)
                 |
                 v
[6. AI Literal Companion (/api/sensory-brief)]
    - Input: SensoryEvent[] terukur + Teks Transkrip
    - Output: Ringkasan peringatan sensori + Transkrip Literal bebas idiom/sarkasme (Zod)
```

---

## 4. Skema Data Inti (`src/types/kietra.ts`)

```typescript
export type SensoryTriggerType =
  | 'audio_spike'
  | 'harsh_frequency'
  | 'high_noise_floor'
  | 'rapid_cuts'
  | 'luminance_flash';

export interface SensoryEvent {
  id: string;
  type: SensoryTriggerType;
  startSec: number;
  endSec: number;
  severity: 'high' | 'medium';
  measuredValue: number;      // Misal: +18.4 (dB jump) atau 7 (cuts / 10s)
  unit: 'dB' | 'kHz_ratio' | 'cuts_per_10s' | 'luma_delta';
  description: string;        // Dihasilkan deterministik oleh mesin
}

export interface ProfileThresholds {
  presetName: 'autism_spd' | 'hyperacusis' | 'adhd_focus' | 'custom';
  maxSpikeDeltaDb: number;    // Misal: 12 dB
  harshFreqCutDb: number;     // Misal: -6 dB pada 2.5–5.5 kHz
  limiterCeilingDb: number;   // Misal: -3 dBFS
  maxCutsPer10Sec: number;    // Misal: 5 potongan
  dimVisualContrastPct: number; // Misal: 85%
}

export interface WaveformBucket {
  timeSec: number;
  rawPeak: number;            // 0.0 - 1.0 (Before)
  stabilizedPeak: number;     // 0.0 - 1.0 (After)
  hasTrigger: boolean;
}

export interface SensoryAuditReport {
  durationSec: number;
  beforeScore: number;        // 0 (tenang) - 100 (sangat memicu)
  afterScore: number;         // Dihitung ulang setelah DSP Stabilizer
  peakReductionDb: number;    // Bukti matematis penurunan puncak suara
  triggerCountBefore: number;
  triggerCountAfter: number;
  events: SensoryEvent[];
  waveform: WaveformBucket[];
  analysisTimeMs: number;
}

export interface LiteralCompanionOutput {
  preWatchBrief: string;      // 2 kalimat ringkas kondisi sensori media
  literalSegments: Array<{
    timeSec: number;
    originalText: string;
    literalText: string;      // Bebas idiom/sarkasme untuk APD
    sensoryNote?: string;     // Terikat ke SensoryEvent terdekat
  }>;
}
```

---

## 5. Tata Letak Aplikasi (App-First, Zero-Login, Sensory-Safe)

URL utama (`/`) langsung membuka **Sensory Audit Workspace** tanpa halaman login dan tanpa animasi mencolok.

* **Top Bar (52px):** Logo **Kietra** | 3 Tab (`Audit Workspace`, `Benchmark (6 Media)`, `Architecture`) | Pemilih Profil Sensori (`Autism/SPD`, `Hyperacusis`, `ADHD Focus`) + Link GitHub.
* **Workspace (3 Area Utama yang Tenang):**
  * **Panel Kiri (Input & Profil, ~25%):** Dropzone upload MP4/MP3/WAV, **3 Tombol 1-Click Sample** (1. *Noisy Lecture with Mic Spike*, 2. *Fast-Cut Tutorial Video*, 3. *Calm Baseline Audio* untuk bukti nol false-positive), dan slider kustomisasi ambang batas DSP.
  * **Panel Tengah (Player & Dual Waveform Timeline, ~48%):**
    * Pemutar media dengan toggle instan **`Original`** vs **`Kietra Stabilized`** (user dan juri bisa langsung mendengar dan melihat perbedaan real-time saat diputar).
    * **Sensory Stress Timeline (Visual Utama Screenshot):** Grafik gelombang suara *Before (Merah/Oranye di titik lonjakan)* ditumpuk/dibandingkan langsung dengan *After (Hijau/Teal rata)*, lengkap dengan penanda vertikal di detik pemicu yang bisa diklik untuk melompat ke momen tersebut.
  * **Panel Kanan (Verdict, Export & APD Literal Companion, ~27%):**
    * Kartu metrik objektif: **Stress Score (`78 -> 14`)**, **Peak Reduction (`-11.4 dB`)**, **Triggers Resolved (`6 -> 0`)**, dan waktu analisis (`ms`).
    * Daftar *Sensory Events* berstempel waktu.
    * Tab **APD Literal Transcript** (hasil AI Companion).
    * Tombol **`Export Stabilized Audio (.WAV)`** (dirender murni dari `OfflineAudioContext` di browser).
* **Tab Benchmark (6 Media):** Tabel hasil uji pada 6 sampel audio/video berbeda (latensi analisis, puncak dB sebelum/sesudah, jumlah pemicu terdeteksi, serta 1 kasus jujur yang tidak terdeteksi—misal pemicu misophonia pelan—untuk transparansi teknis).

---

## 6. Tech Stack & Struktur Folder

* **Framework:** Next.js (App Router) + React + TypeScript
* **Styling:** Tailwind CSS + Lucide Icons
* **DSP & Visual Engine:** Native Web Audio API (`AudioContext`, `OfflineAudioContext`, `AnalyserNode`, `BiquadFilterNode`, `DynamicsCompressorNode`) + HTML5 Canvas API (100% berjalan lokal di browser tanpa server berat)
* **AI & Schema:** Gemini API (Structured JSON Output) + `zod`
* **Deploy:** Vercel (`main` -> Production, `dev` -> Preview)

```text
Kietra/
├── public/
│   └── samples/                 # 3 preset media ringan (audio/video) untuk 1-click demo
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   └── sensory-brief/route.ts    # AI APD Literal Companion (Zod)
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx             # App-First Sensory Workspace
│   ├── components/
│   │   ├── layout/TopNav.tsx
│   │   ├── workspace/
│   │   │   ├── InputProfilePanel.tsx     # Upload, 3 Samples, DSP Threshold Sliders
│   │   │   ├── MediaPlayerStage.tsx      # Video/Audio Player + Original/Stabilized Toggle
│   │   │   ├── SensoryTimeline.tsx       # Dual Waveform Canvas (Before vs After) + Markers
│   │   │   └── VerdictCompanionPanel.tsx # Metrics, Event List, Export WAV, APD Transcript
│   │   ├── benchmark/BenchmarkView.tsx
│   │   └── architecture/ArchitectureView.tsx
│   ├── lib/
│   │   ├── dsp/
│   │   │   ├── acousticAnalyzer.ts       # Windowed RMS, Peak dBFS, Delta-dB, FFT Harshness
│   │   │   ├── audioStabilizer.ts        # OfflineAudioContext DSP Chain + Re-Verification
│   │   │   └── wavEncoder.ts             # Konversi AudioBuffer -> Blob .WAV siap unduh
│   │   ├── visual/
│   │   │   └── frameAnalyzer.ts          # Canvas Luminance Flash & Scene-Cut Density
│   │   ├── scoring/
│   │   │   └── sensoryScorer.ts          # Kalkulasi skor deterministik 0-100 Before vs After
│   │   └── ai/
│   │       └── literalPrompt.ts          # Prompt ketat + Zod schema APD Literal Companion
│   ├── data/benchmarkData.ts
│   └── types/kietra.ts
├── AGENTS.md
├── DESIGN.md
├── PRD.md
└── TASKS.md
```

---

## 7. Strategi Git & Branching (3-Layer Lean Solo Git)

1. **`main` (Production / Link Juri):** Terhubung langsung ke Vercel Production. **Dilarang push kode mentah langsung ke `main`.** Hanya terima *merge* dari `dev` setelah lolos `npx tsc --noEmit`, `npm run build`, dan uji playback stabil.
2. **`dev` (Integration / Staging):** Branch kerja harian dengan Vercel Preview URL otomatis.
3. **`exp/<nama-eksperimen>` (Branch Eksperimen):** Buat dari `dev` untuk modul berisiko:
   * `exp/web-audio-dsp` (uji akurasi deteksi lonjakan dB, FFT 2–6 kHz, dan rantai `OfflineAudioContext`)
   * `exp/canvas-frame-audit` (uji ekstraksi frame video untuk *scene-cut density* & *luminance flash*)
   * `exp/dual-waveform-ui` (uji rendering grafik gelombang *Before vs After* yang tajam untuk screenshot)
   * Jika sukses, *squash merge* ke `dev`.

### Konvensi Commit
Gunakan **Conventional Commits**:
`chore:`, `feat(dsp):`, `feat(visual):`, `feat(ui):`, `feat(ai):`, `fix(audio):`, `bench:`, `docs:`