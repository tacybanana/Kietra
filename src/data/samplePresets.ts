import type { SampledFrame } from '../lib/visual/frameAnalyzer';

export interface SampleTranscriptSegment {
  timeSec: number;
  text: string;
}

export interface SamplePreset {
  id: 'noisy-lecture-spike' | 'fast-cut-tutorial' | 'calm-baseline';
  title: string;
  subtitle: string;
  category: 'lecture' | 'tutorial' | 'baseline';
  audioUrl: string;
  durationSec: number;
  transcriptSegments: SampleTranscriptSegment[];
  createSyntheticFrames?: () => SampledFrame[];
}

const SYNTHETIC_FRAME_WIDTH = 8;
const SYNTHETIC_FRAME_HEIGHT = 8;

function makeSolidFrame(
  timeSec: number,
  r: number,
  g: number,
  b: number
): SampledFrame {
  const pixelCount = SYNTHETIC_FRAME_WIDTH * SYNTHETIC_FRAME_HEIGHT;
  const data = new Uint8ClampedArray(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4;
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
    data[offset + 3] = 255;
  }
  return {
    timeSec,
    width: SYNTHETIC_FRAME_WIDTH,
    height: SYNTHETIC_FRAME_HEIGHT,
    data,
  };
}

/**
 * Generates a lightweight 3 fps deterministic 8x8 RGBA frame sequence for the
 * Fast-Cut Tutorial preset when loaded without an external MP4/WEBM track.
 * Produces 7 distinct histogram scene cuts within 10s and 1 luminance flash at 4.67s.
 */
function createFastCutSyntheticFrames(): SampledFrame[] {
  // Distinct RGB bins (separated by >16 per channel so 48-bin histogram diff = 1.0)
  // while keeping moderate luminance except for the deliberate flash around 4.67s.
  const calmSceneColors: Array<[number, number, number]> = [
    [64, 96, 112],
    [112, 80, 64],
    [48, 112, 96],
    [96, 64, 128],
    [80, 112, 48],
    [128, 96, 80],
    [64, 128, 112],
    [112, 48, 96],
  ];

  // Switch scene at 7 cut timestamps within [0.67s .. 7.33s], plus 1 bright flash at 4.67s.
  const frames: SampledFrame[] = [];
  const totalFrames = 28; // 0.0s .. 9.0s at 3 fps

  for (let i = 0; i < totalFrames; i++) {
    const timeSec = Math.round((i / 3) * 1000) / 1000;
    if (i === 14) {
      // Abrupt bright luminance flash at ~4.67s (L ~ 0.90 vs ~0.35 -> delta > 0.50)
      frames.push(makeSolidFrame(timeSec, 232, 230, 224));
      continue;
    }

    const sceneIndex = Math.min(
      calmSceneColors.length - 1,
      Math.floor(i / 3)
    );
    const [r, g, b] = calmSceneColors[sceneIndex];
    frames.push(makeSolidFrame(timeSec, r, g, b));
  }

  return frames;
}

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'noisy-lecture-spike',
    title: 'Noisy Lecture + Mic Spike',
    subtitle: '9.0s lecture clip with sudden +19 dB mic pop and 3.5 kHz harsh burst',
    category: 'lecture',
    audioUrl: '/samples/noisy-lecture-spike.wav',
    durationSec: 9.0,
    transcriptSegments: [
      {
        timeSec: 0.4,
        text: 'Um, alright folks, let us break the ice before we dive into the signal lab.',
      },
      {
        timeSec: 2.5,
        text: 'Whoa, sorry about that mic bump—uh, do not jump the gun on the calibration step.',
      },
      {
        timeSec: 5.2,
        text: 'Oh great, another feedback whistle, just what my ears needed today.',
      },
      {
        timeSec: 7.3,
        text: 'Keep your ducks in a row and, you know, test the baseline before exporting.',
      },
    ],
  },
  {
    id: 'fast-cut-tutorial',
    title: 'Fast-Cut Tutorial',
    subtitle: '9.0s tutorial with 3 abrupt audio stingers, 8 rapid scene cuts, and 1 flash',
    category: 'tutorial',
    audioUrl: '/samples/fast-cut-tutorial.wav',
    durationSec: 9.0,
    transcriptSegments: [
      {
        timeSec: 0.5,
        text: 'Let us hit the ground running and open the timeline panel right away.',
      },
      {
        timeSec: 1.5,
        text: 'Piece of cake, right? Well, uh, watch out for the sudden transition chime here.',
      },
      {
        timeSec: 3.6,
        text: 'Bite the bullet on the second jump cut and, I mean, notice how fast the slides swap.',
      },
      {
        timeSec: 6.2,
        text: 'Long story short, we are not reinventing the wheel—just smoothing the edges.',
      },
    ],
    createSyntheticFrames: createFastCutSyntheticFrames,
  },
  {
    id: 'calm-baseline',
    title: 'Calm Baseline Audio',
    subtitle: '8.0s steady warm harmonic chord proving zero false-positive triggers',
    category: 'baseline',
    audioUrl: '/samples/calm-baseline.wav',
    durationSec: 8.0,
    transcriptSegments: [
      {
        timeSec: 0.6,
        text: 'This baseline tone stays steady so you can hear a calm reference level.',
      },
      {
        timeSec: 4.0,
        text: 'There are no sudden spikes, harsh frequencies, or rapid cuts in this recording.',
      },
    ],
  },
];
