import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LiteralCompanionOutputSchema,
  SensoryBriefRequestSchema,
  buildDeterministicLiteralFallback,
  buildLiteralCompanionPrompt,
  groundLiteralCompanionOutput,
  type SensoryBriefRequest,
} from './literalPrompt';

const validRequest: SensoryBriefRequest = {
  durationSec: 60,
  profileName: 'hyperacusis',
  events: [
    {
      id: 'spike-1',
      type: 'audio_spike',
      startSec: 12,
      endSec: 12.5,
      severity: 'high',
      measuredValue: 14.2,
      unit: 'dB',
      description: 'Sudden audio spike (+14.2 dB over baseline, peak -1.0 dBFS)',
    },
    {
      id: 'flash-1',
      type: 'luminance_flash',
      startSec: 40,
      endSec: 40.2,
      severity: 'medium',
      measuredValue: 0.42,
      unit: 'luma_delta',
      description: 'Abrupt luminance flash (42% relative brightness shift)',
    },
  ],
  transcriptSegments: [
    { timeSec: 2, text: 'Um, so today we will, you know, break the ice.' },
    { timeSec: 10, text: 'Uh, yeah, great, another fire drill.' },
    { timeSec: 25, text: 'This topic is a piece of cake.' },
    { timeSec: 42, text: 'Hmm, let us wrap it up.' },
  ],
};

test('SensoryBriefRequestSchema accepts valid payload and rejects malformed inputs', () => {
  assert.equal(SensoryBriefRequestSchema.safeParse(validRequest).success, true);

  const negativeTime = structuredClone(validRequest);
  negativeTime.transcriptSegments[0].timeSec = -1;
  assert.equal(SensoryBriefRequestSchema.safeParse(negativeTime).success, false);

  const badTrigger = structuredClone(validRequest) as unknown as { events: Array<{ type: string }> };
  badTrigger.events[0].type = 'misophonia';
  assert.equal(SensoryBriefRequestSchema.safeParse(badTrigger).success, false);

  assert.equal(
    SensoryBriefRequestSchema.safeParse({ ...validRequest, transcriptSegments: [] }).success,
    false
  );

  const invertedEvent = structuredClone(validRequest);
  invertedEvent.events[0].endSec = 5;
  assert.equal(SensoryBriefRequestSchema.safeParse(invertedEvent).success, false);
});

test('LiteralCompanionOutputSchema validates compliant output and rejects malformed output', () => {
  const compliant = {
    preWatchBrief: 'One loud spike at 0:12. One bright flash at 0:40.',
    literalSegments: [
      { timeSec: 10, originalText: 'Great, another fire drill.', literalText: 'This is annoying.', sensoryNote: 'Loud sound soon.' },
      { timeSec: 25, originalText: 'A piece of cake.', literalText: 'This is easy.' },
    ],
  };
  assert.equal(LiteralCompanionOutputSchema.safeParse(compliant).success, true);

  assert.equal(LiteralCompanionOutputSchema.safeParse({ literalSegments: [] }).success, false);
  assert.equal(
    LiteralCompanionOutputSchema.safeParse({ ...compliant, preWatchBrief: '   ' }).success,
    false
  );
  assert.equal(
    LiteralCompanionOutputSchema.safeParse({
      ...compliant,
      literalSegments: [{ timeSec: -3, originalText: 'x', literalText: 'y' }],
    }).success,
    false
  );
  assert.equal(
    LiteralCompanionOutputSchema.safeParse({
      ...compliant,
      literalSegments: [{ timeSec: 'soon', originalText: 'x', literalText: 'y' }],
    }).success,
    false
  );
});

test('groundLiteralCompanionOutput drops fabricated timestamps and grounds sensoryNote to real events', () => {
  const hallucinated = {
    preWatchBrief: ' Two triggers measured. Stay calm. ',
    literalSegments: [
      { timeSec: 25.3, originalText: 'altered text', literalText: 'This topic is easy.', sensoryNote: 'Fake loud noise here.' },
      { timeSec: 99, originalText: 'invented', literalText: 'Invented line.' },
      { timeSec: 33, originalText: 'invented', literalText: 'Between segments.' },
      { timeSec: 10, originalText: 'Uh, yeah, great, another fire drill.', literalText: 'This is annoying.' },
      { timeSec: 10.1, originalText: 'dup', literalText: 'Duplicate.' },
      { timeSec: 42, originalText: 'Hmm, let us wrap it up.', literalText: 'Let us finish.', sensoryNote: 'A 120 dB flash.' },
    ],
  };
  const grounded = groundLiteralCompanionOutput(hallucinated, validRequest);
  const inputTimes = new Set(validRequest.transcriptSegments.map((s) => s.timeSec));

  assert.deepEqual(grounded.literalSegments.map((s) => s.timeSec), [10, 25, 42]);
  for (const segment of grounded.literalSegments) {
    assert.ok(inputTimes.has(segment.timeSec), `timestamp ${segment.timeSec} must come from input`);
    const source = validRequest.transcriptSegments.find((s) => s.timeSec === segment.timeSec);
    assert.equal(segment.originalText, source?.text);
  }
  assert.equal(grounded.preWatchBrief, 'Two triggers measured. Stay calm.');

  const [at10, at25, at42] = grounded.literalSegments;
  assert.equal(at10.literalText, 'This is annoying.');
  // 10 s is 2 s before the spike at 12 s: a deterministic note is attached.
  assert.match(at10.sensoryNote ?? '', /sudden loud sound/);
  // No event within 3 s of 25 s: the LLM note is removed.
  assert.equal(at25.sensoryNote, undefined);
  // LLM note with an invented number is replaced by the measured description.
  assert.match(at42.sensoryNote ?? '', /bright flash/);
  assert.doesNotMatch(at42.sensoryNote ?? '', /120 dB/);
  assert.equal(LiteralCompanionOutputSchema.safeParse(grounded).success, true);
});

test('buildDeterministicLiteralFallback returns Zod-valid grounded output with accurate event summary', () => {
  const fallback = buildDeterministicLiteralFallback(validRequest);
  assert.equal(LiteralCompanionOutputSchema.safeParse(fallback).success, true);

  assert.match(fallback.preWatchBrief, /2 sensory triggers \(1 high, 1 medium\)/);
  assert.match(fallback.preWatchBrief, /sudden loud sound, bright flash, the first at 0:12/);
  assert.equal(fallback.preWatchBrief.split(/(?<=\.)\s+/).length, 2);

  assert.deepEqual(
    fallback.literalSegments.map((s) => s.timeSec),
    validRequest.transcriptSegments.map((s) => s.timeSec)
  );
  assert.equal(fallback.literalSegments[0].literalText, 'So today we will break the ice.');
  assert.equal(fallback.literalSegments[1].literalText, 'Yeah, great, another fire drill.');
  assert.equal(fallback.literalSegments[2].literalText, 'This topic is a piece of cake.');
  assert.equal(fallback.literalSegments[3].literalText, 'Let us wrap it up.');
  assert.deepEqual(
    fallback.literalSegments.map((s) => s.sensoryNote !== undefined),
    [false, true, false, true]
  );

  const quiet = buildDeterministicLiteralFallback({ ...validRequest, events: [] });
  assert.match(quiet.preWatchBrief, /measured no sensory triggers/);
  assert.ok(quiet.literalSegments.every((s) => s.sensoryNote === undefined));
});

test('buildLiteralCompanionPrompt passes only deterministic timestamps and descriptions', () => {
  const prompt = buildLiteralCompanionPrompt(validRequest);
  assert.match(prompt, /"timeSec":10/);
  assert.match(prompt, /Sudden audio spike \(\+14\.2 dB/);
  assert.doesNotMatch(prompt, /measuredValue/);
});
