# TASKS.md — Daftar Tugas Eksekusi Kietra (Terstruktur per Fase)

Gunakan file ini bersama `AGENTS.md`, `PRD.md`, dan `DESIGN.md`. Selesaikan satu tugas per sesi dan centang hanya setelah lulus verifikasi (`npx tsc --noEmit` + tes fungsional).

## Fase 0: Setup Repositori & Pondasi Proyek

* \[ \] Init proyek Next.js (App Router, TypeScript, Tailwind CSS) + install dependensi minimal: `zod`, `lucide-react`, `@google/genai`.
* \[ \] Setup branch `main` (Vercel Production) dan `dev` (`git checkout -b dev && git push -u origin dev`).
* \[ \] Salin kontrak tipe data lengkap ke `src/types/kietra.ts`.
* \[ \] Terapkan sistem desain *low-arousal* dari `DESIGN.md` ke `src/app/globals.css` dan `src/app/layout.tsx` (load font sans + monospace).
* \[ \] Commit awal di `dev`: `chore: init kietra nextjs typescript project structure`.

## Fase 1: Mesin DSP Akustik & Stabilizer Deterministik

*Branch: `exp/web-audio-dsp` (dari `dev`) -> squash merge ke `dev`*

* \[ \] Buat `src/lib/dsp/acousticAnalyzer.ts`:
  * \[ \] Pecah `AudioBuffer` ke jendela 50ms untuk menghitung *RMS* dan *Peak dBFS*.
  * \[ \] Deteksi `audio_spike` (lonjakan $\Delta\text{dB}$ melebihi `maxSpikeDeltaDb` dibanding rata-rata jendela sebelumnya).
  * \[ \] Hitung rasio energi frekuensi tajam (pita 2–6 kHz) untuk mendeteksi `harsh_frequency` dan estimasi `high_noise_floor`.
  * \[ \] Hasilkan array `WaveformBucket[]` untuk visualisasi grafik.
* \[ \] Buat `src/lib/dsp/audioStabilizer.ts`:
  * \[ \] Rakit rantai `OfflineAudioContext`: `BiquadFilter (highpass 80Hz)` -> `BiquadFilter (peaking 3.5kHz, gain sesuai profil)` -> `DynamicsCompressorNode` (limiter puncak).
  * \[ \] Render `AudioBuffer` hasil stabilisasi, lalu **jalankan ulang `acousticAnalyzer.ts`** pada buffer baru tersebut untuk menghitung `peakReductionDb` dan data gelombang *After* secara nyata.
* \[ \] Buat `src/lib/dsp/wavEncoder.ts` untuk mengonversi `AudioBuffer` hasil stabilisasi menjadi file `.WAV` siap unduh.
* \[ \] Buat `src/lib/scoring/sensoryScorer.ts` untuk menghitung `beforeScore` dan `afterScore` (0–100) secara deterministik.
* \[ \] **Verifikasi Fase 1:** Uji pada 1 sampel audio dengan lonjakan suara mendadak; pastikan `audio_spike` terdeteksi, `afterScore < beforeScore`, `peakReductionDb > 0`, dan file `.WAV` dapat diputar normal.

## Fase 2: Mesin Analisis Visual (Video Frame Sampler)

*Branch: `exp/canvas-frame-audit` (dari `dev`) -> squash merge ke `dev`*

* \[ \] Buat `src/lib/visual/frameAnalyzer.ts`:
  * \[ \] Ekstrak frame video secara berkala (2–4 fps) ke offscreen `<canvas>`.
  * \[ \] Hitung perubahan luminansi relatif antar-frame untuk mendeteksi `luminance_flash`.
  * \[ \] Hitung perbedaan histogram antar-frame untuk mendeteksi pergantian adegan cepat (`rapid_cuts` per jendela 10 detik).
* \[ \] Gabungkan event visual dan akustik ke dalam `SensoryAuditReport` terpadu.
* \[ \] **Verifikasi Fase 2:** Uji pada klip video berpotongan cepat; pastikan event `rapid_cuts` tercatat dengan stempel waktu yang akurat.

## Fase 3: AI APD Literal Companion

*Branch: `dev`*

* \[ \] Buat `src/lib/ai/literalPrompt.ts` (system prompt ketat + Zod schema `LiteralCompanionOutput`).
* \[ \] Buat `src/app/api/sensory-brief/route.ts` yang menerima `SensoryEvent[]` + teks transkrip (atau sampel transkrip bawaan) dan mengembalikan `preWatchBrief` serta `literalSegments` bebas idiom/sarkasme.
* \[ \] **Verifikasi Fase 3:** Tes endpoint dengan payload event nyata; pastikan respons lolos validasi Zod dan tidak mengarang stempel waktu di luar input.

## Fase 4: Workspace UI (Sensory-Safe) & Dual Waveform Timeline

*Branch: `exp/dual-waveform-ui` (dari `dev`) -> squash merge ke `dev`*

* \[ \] Siapkan 3 file sampel media ringan di `public/samples/` (1. *Noisy Lecture with Mic Spike*, 2. *Fast-Cut Tutorial*, 3. *Calm Baseline*) agar juri bisa mengetes dalam 1 klik.
* \[ \] Bangun `TopNav.tsx` (Logo **Kietra**, 3 tab, pemilih profil sensori, link GitHub).
* \[ \] Bangun `InputProfilePanel.tsx` (Dropzone upload, 3 tombol 1-Click Sample, slider ambang DSP).
* \[ \] Bangun `MediaPlayerStage.tsx` (Player audio/video + tombol toggle instan **`Original`** vs **`Kietra Stabilized`** + filter peredam kontras visual + pintasan keyboard `Space` dan `T`).
* \[ \] Bangun `SensoryTimeline.tsx` (Kanvas *Dual Waveform Before vs After* yang tajam dengan penanda merah di titik pemicu; klik marker langsung *seek* ke detik tersebut).
* \[ \] Bangun `VerdictCompanionPanel.tsx` (Kartu skor `Before -> After`, penurunan dB, daftar event, tombol **`Export Stabilized .WAV`**, dan tab **APD Literal Transcript**).
* \[ \] **Verifikasi Fase 4:** Jalankan alur lengkap pada 3 sampel + 1 file unggahan bebas; pastikan toggle `Original` vs `Stabilized` terdengar jelas bedanya dan tidak ada error konsol.

## Fase 5: Tab Benchmark, Architecture, & Rilis Produksi

*Branch: `dev` -> `main` (Tag `v1.0-demo`)*

* \[ \] Uji 6 sampel media (termasuk 1 kasus jujur yang tidak terdeteksi—misal pemicu misophonia pelan) dan catat metrik nyatanya ke `src/data/benchmarkData.ts`.
* \[ \] Bangun `BenchmarkView.tsx` (tabel 6 kasus uji + tombol **`Load in Workspace`**).
* \[ \] Bangun `ArchitectureView.tsx` (diagram pemisahan Mesin DSP Deterministik vs AI Companion, penjelasan rantai filter Web Audio, dan batasan cakupan jujur).
* \[ \] Uji aplikasi di jendela *Incognito* (tanpa login, tes keyboard navigation, tes `prefers-reduced-motion`).
* \[ \] Merge `dev` ke `main`, deploy ke Vercel Production, dan buat tag `v1.0-demo`.
* \[ \] Lengkapi `README.md` (arsitektur, cara jalankan lokal, tabel benchmark, dan screenshot *Dual Waveform Before vs After*).