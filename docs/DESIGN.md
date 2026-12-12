# DESIGN.md — Sistem Desain *Sensory-Safe* & `globals.css` untuk Kietra

## 1. Filosofi Visual: Low-Arousal Studio Instrument (Calm Precision)

Karena **Kietra** dibuat untuk penyandang Autisme, ADHD, SPD, dan Hyperacusis, **antarmuka aplikasinya sendiri wajib mematuhi prinsip desain rendah rangsangan (*low-arousal neuro-inclusive design*)**:
* **Dilarang keras** menggunakan putih murni menyilaukan (`#FFFFFF`), hitam pekat kontras brutal (`#000000`), animasi berdenyut/berkedip, atau gradien neon "AI SaaS".
* Gunakan palet **Warm Stone / Muted Sage / Soft Slate** yang menenangkan mata, dipadukan dengan presisi instrumen studio audio (seperti *Ableton / Teenage Engineering* versi tenang).

### Referensi Desain Utama
1. **Neuro-Inclusive Low-Arousal Palette:** Permukaan hangat *off-white* (`#F6F5F1`) untuk mode terang dan *soft charcoal* (`#16191D`) untuk mode gelap, mengurangi silau (*visual stress*) saat membaca gelombang suara dan transkrip.
2. **Audio Mastering Studio Telemetry (iZotope / Logic Pro Clean):** Grafik gelombang suara (*Dual Waveform*) menjadi pusat layar. Warna semantik hanya muncul pada sinyal yang bermasalah vs yang sudah ditenangkan:
   * **Raw Trigger / Spike (`#C2410C` / `#DC2626` muted):** Menandai titik lonjakan desibel atau kilatan visual pada sinyal asli.
   * **Stabilized Calm (`#0D9488` / `#0F766E`):** Menandai sinyal yang sudah melewati rantai DSP Kietra.
   * **Focus & Structure (`#334155`):** Garis pemisah tipis `1px solid`, tanpa bayangan berlebihan.
3. **Zero Unwanted Motion:** Hormati `@media (prefers-reduced-motion: reduce)` secara ketat; seluruh transisi UI dibuat tenang (`150ms ease-out`) atau instan tanpa efek memantul (*bounce*).

---

## 2. Tipografi & Aksesibilitas

* **UI Sans:** `Inter` atau `Atkinson Hyperlegible` (sangat direkomendasikan untuk aksesibilitas disleksia/neurodiversity) dengan `line-height: 1.6` untuk panel transkrip literal.
* **Acoustic Telemetry Mono:** `JetBrains Mono` dengan `font-variant-numeric: tabular-nums` wajib untuk seluruh angka desibel (`-11.4 dB`), frekuensi (`3.5 kHz`), stempel waktu (`01:24.5`), dan skor sensori (`78 -> 14`).
* **Kontrol Keyboard Wajib:**
  * `Space`: Play / Pause media.
  * `T`: Toggle instan antara audio **`Original`** dan **`Kietra Stabilized`**.
  * `[` / `]`: Lompat ke *Sensory Event* sebelumnya / berikutnya.

---

## 3. File `src/app/globals.css` (Siap Pakai — Sensory-Safe Tokens)

Salin langsung ke `src/app/globals.css`:

```css
@import "tailwindcss";

:root {
  /* Low-Arousal Warm Paper Surfaces (No Pure #FFF Glare) */
  --bg-canvas: #f6f5f1;
  --bg-surface: #fcfbf9;
  --bg-subtle: #eceae2;
  --border-crisp: #d6d3c8;
  --border-strong: #a8a29e;

  /* High-Legibility Muted Ink */
  --text-primary: #1c1917;
  --text-secondary: #44403c;
  --text-muted: #78716c;

  /* Functional Acoustic & Visual Signal Tokens */
  --signal-calm: #0f766e;
  --signal-calm-soft: #ccfbf1;
  --signal-trigger: #c2410c;
  --signal-trigger-soft: #ffedd5;
  --signal-critical: #b91c1c;
  --signal-wave-raw: #94a3b8;

  /* Accessible Focus */
  --focus-ring: #0f766e;
}

.dark {
  /* Low-Arousal Matte Charcoal (No Pure #000 Harshness) */
  --bg-canvas: #14171a;
  --bg-surface: #1c2024;
  --bg-subtle: #252a30;
  --border-crisp: #323942;
  --border-strong: #4b5563;

  --text-primary: #eceae4;
  --text-secondary: #cbd5e1;
  --text-muted: #94a3b8;

  --signal-calm: #2dd4bf;
  --signal-calm-soft: rgba(45, 212, 191, 0.14);
  --signal-trigger: #fb923c;
  --signal-trigger-soft: rgba(251, 146, 60, 0.16);
  --signal-critical: #f87171;
  --signal-wave-raw: #64748b;

  --focus-ring: #2dd4bf;
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  padding: 0;
  background-color: var(--bg-canvas);
  color: var(--text-primary);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}

/* Telemetry & Acoustic Metrics */
.font-telemetry {
  font-family: var(--font-mono, "JetBrains Mono", ui-monospace, SFMono-Regular, monospace);
  font-variant-numeric: tabular-nums;
}

/* Calm Studio Panel */
.kietra-panel {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-crisp);
  border-radius: 10px;
}

/* Strict Keyboard Focus */
:focus-visible {
  outline: 2.5px solid var(--focus-ring);
  outline-offset: 2px;
}

/* Respect Reduced Motion Strictly */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```