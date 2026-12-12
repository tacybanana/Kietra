import { z } from 'zod';
import type { LiteralCompanionOutput, SensoryEvent } from '../../types/kietra';

// Assumptions: a sensory event is "nearby" a transcript segment when the
// segment timestamp lies within 3 s of the event's [startSec, endSec] span; an
// LLM timestamp is snapped to the closest input transcript timestamp only when
// it lies within 0.5 s of it, otherwise the segment is dropped as fabricated.
export const SENSORY_NOTE_WINDOW_SEC = 3;
export const TIMESTAMP_SNAP_TOLERANCE_SEC = 0.5;

export const SensoryEventSchema = z
  .object({
    id: z.string().min(1),
    type: z.enum([
      'audio_spike',
      'harsh_frequency',
      'high_noise_floor',
      'rapid_cuts',
      'luminance_flash',
    ]),
    startSec: z.number().nonnegative(),
    endSec: z.number().nonnegative(),
    severity: z.enum(['high', 'medium']),
    measuredValue: z.number(),
    unit: z.enum(['dB', 'kHz_ratio', 'cuts_per_10s', 'luma_delta']),
    description: z.string().min(1).max(500),
  })
  .refine((event) => event.endSec >= event.startSec, {
    message: 'endSec must be >= startSec',
    path: ['endSec'],
  });

export const TranscriptSegmentInputSchema = z.object({
  timeSec: z.number().nonnegative(),
  text: z.string().trim().min(1).max(2000),
});

// ponytail: max() caps bound prompt size at the trust boundary; raise if long lectures need more.
export const SensoryBriefRequestSchema = z.object({
  durationSec: z.number().nonnegative(),
  profileName: z.enum(['autism_spd', 'hyperacusis', 'adhd_focus', 'custom']).optional(),
  events: z.array(SensoryEventSchema).max(1000),
  transcriptSegments: z.array(TranscriptSegmentInputSchema).min(1).max(500),
});

export type SensoryBriefRequest = z.infer<typeof SensoryBriefRequestSchema>;

export const LiteralCompanionOutputSchema = z.object({
  preWatchBrief: z.string().trim().min(1).max(800),
  literalSegments: z.array(
    z.object({
      timeSec: z.number().nonnegative(),
      originalText: z.string().trim().min(1),
      literalText: z.string().trim().min(1),
      sensoryNote: z.string().trim().min(1).optional(),
    })
  ),
});

// Compile-time guard: the schema must stay assignable to the shared type.
const _schemaMatchesType: LiteralCompanionOutput = {} as z.infer<typeof LiteralCompanionOutputSchema>;
void _schemaMatchesType;

export const LITERAL_COMPANION_SYSTEM_PROMPT = [
  'You are the Kietra APD Literal Companion. You help people with Auditory Processing Disorder read a media transcript literally.',
  'Rules you must follow:',
  '1. preWatchBrief: exactly 2 short, calm sentences summarising the measured sensory events you are given. If no events are given, say no measured triggers were found.',
  '2. literalSegments: one entry per input transcript segment you clarify. timeSec MUST be copied exactly from an input transcript segment. Never invent, shift, or interpolate timestamps.',
  '3. originalText: copy the input text exactly. literalText: rewrite it in plain literal language; explain idioms, state the real meaning of sarcasm, and remove filler words (um, uh, you know, I mean). Do not add facts that are not in the text.',
  '4. sensoryNote: include only when an input sensory event starts or ends within 3 seconds of that segment. Describe it in plain words using the event description given. Otherwise omit the field.',
  '5. Never calculate, estimate, or invent decibel levels, frequencies, scores, or any other number. Only repeat numbers that appear in the input.',
  '6. Respond with JSON only, matching the provided schema.',
].join('\n');

export function buildLiteralCompanionPrompt(input: SensoryBriefRequest): string {
  const events = input.events.map((event) => ({
    id: event.id,
    type: event.type,
    startSec: event.startSec,
    endSec: event.endSec,
    severity: event.severity,
    description: event.description,
  }));
  return [
    `Media duration (seconds): ${input.durationSec}`,
    `Sensory profile: ${input.profileName ?? 'not specified'}`,
    `Measured sensory events (deterministic, do not recalculate): ${JSON.stringify(events)}`,
    `Transcript segments (the only allowed timeSec values): ${JSON.stringify(input.transcriptSegments)}`,
    'Return the LiteralCompanionOutput JSON now.',
  ].join('\n');
}

function distanceToEvent(timeSec: number, event: SensoryEvent): number {
  if (timeSec < event.startSec) return event.startSec - timeSec;
  if (timeSec > event.endSec) return timeSec - event.endSec;
  return 0;
}

function nearestEvent(timeSec: number, events: SensoryEvent[]): SensoryEvent | undefined {
  let best: SensoryEvent | undefined;
  let bestDistance = Infinity;
  for (const event of events) {
    const distance = distanceToEvent(timeSec, event);
    if (distance <= SENSORY_NOTE_WINDOW_SEC && distance < bestDistance) {
      best = event;
      bestDistance = distance;
    }
  }
  return best;
}

const TRIGGER_LABELS: Record<SensoryEvent['type'], string> = {
  audio_spike: 'sudden loud sound',
  harsh_frequency: 'harsh high-pitched sound',
  high_noise_floor: 'loud background noise',
  rapid_cuts: 'rapid scene cuts',
  luminance_flash: 'bright flash',
};

function formatTime(sec: number): string {
  const whole = Math.floor(sec);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function deterministicNote(event: SensoryEvent): string {
  return `Nearby ${event.severity} trigger at ${formatTime(event.startSec)}: ${TRIGGER_LABELS[event.type]}. ${event.description}`;
}

/**
 * Enforces grounding on any (LLM) output: timestamps snap to input transcript
 * timestamps or are dropped, originalText is restored from the input, at most
 * one segment per input timestamp, and sensoryNote survives only next to a real
 * measured event. Notes containing digits are replaced by the deterministic
 * note so the LLM cannot introduce invented numbers.
 */
export function groundLiteralCompanionOutput(
  output: LiteralCompanionOutput,
  input: SensoryBriefRequest
): LiteralCompanionOutput {
  const byTime = new Map<number, LiteralCompanionOutput['literalSegments'][number]>();

  for (const segment of output.literalSegments) {
    let source: SensoryBriefRequest['transcriptSegments'][number] | undefined;
    let bestDiff = Infinity;
    for (const candidate of input.transcriptSegments) {
      const diff = Math.abs(candidate.timeSec - segment.timeSec);
      if (diff <= TIMESTAMP_SNAP_TOLERANCE_SEC && diff < bestDiff) {
        source = candidate;
        bestDiff = diff;
      }
    }
    if (!source || byTime.has(source.timeSec)) continue;

    const event = nearestEvent(source.timeSec, input.events);
    const llmNote = segment.sensoryNote?.trim();
    const grounded: LiteralCompanionOutput['literalSegments'][number] = {
      timeSec: source.timeSec,
      originalText: source.text,
      literalText: segment.literalText.trim() || source.text,
    };
    if (event) {
      grounded.sensoryNote = llmNote && !/\d/.test(llmNote) ? llmNote : deterministicNote(event);
    }
    byTime.set(source.timeSec, grounded);
  }

  return {
    preWatchBrief: output.preWatchBrief.trim(),
    literalSegments: [...byTime.values()].sort((a, b) => a.timeSec - b.timeSec),
  };
}

// ponytail: small fixed filler list (EN + common ID); idioms/sarcasm need the LLM path.
const FILLER_PATTERN = /\b(?:u+m+|u+h+|uhm|erm|e+h+m*|hmm+|ah+|anu|you know|i mean)\b[,.]?\s*/gi;

function stripFillers(text: string): string {
  const cleaned = text
    .replace(FILLER_PATTERN, '')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,.]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return text;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function buildDeterministicLiteralFallback(input: SensoryBriefRequest): LiteralCompanionOutput {
  const events = [...input.events].sort((a, b) => a.startSec - b.startSec);
  const notice =
    'The transcript below only has filler words removed, because AI clarification of idioms and sarcasm is unavailable right now.';

  let preWatchBrief: string;
  if (events.length === 0) {
    preWatchBrief = `Kietra measured no sensory triggers in this media. ${notice}`;
  } else {
    const high = events.filter((e) => e.severity === 'high').length;
    const kinds = [...new Set(events.map((e) => TRIGGER_LABELS[e.type]))].join(', ');
    const count = events.length === 1 ? '1 sensory trigger' : `${events.length} sensory triggers`;
    preWatchBrief = `Kietra measured ${count} (${high} high, ${events.length - high} medium): ${kinds}, the first at ${formatTime(events[0].startSec)}. ${notice}`;
  }

  const literalSegments = [...input.transcriptSegments]
    .sort((a, b) => a.timeSec - b.timeSec)
    .filter((segment, i, all) => i === 0 || all[i - 1].timeSec !== segment.timeSec)
    .map((segment) => {
      const event = nearestEvent(segment.timeSec, events);
      return {
        timeSec: segment.timeSec,
        originalText: segment.text,
        literalText: stripFillers(segment.text),
        ...(event ? { sensoryNote: deterministicNote(event) } : {}),
      };
    });

  return { preWatchBrief, literalSegments };
}
