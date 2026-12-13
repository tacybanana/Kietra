import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  LITERAL_COMPANION_SYSTEM_PROMPT,
  LiteralCompanionOutputSchema,
  SensoryBriefRequestSchema,
  buildDeterministicLiteralFallback,
  buildLiteralCompanionPrompt,
  groundLiteralCompanionOutput,
  type SensoryBriefRequest,
} from '@/lib/ai/literalPrompt';
import type { LiteralCompanionOutput } from '@/types/kietra';

const FALLBACK_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
] as const;
const GEMINI_ATTEMPT_TIMEOUT_MS = 12_000;
const GEMINI_TOTAL_BUDGET_MS = 24_000;

function getCandidateModels(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  const candidates = configured ? [configured, ...FALLBACK_GEMINI_MODELS] : [...FALLBACK_GEMINI_MODELS];
  return [...new Set(candidates)];
}

const { $schema: _ignored, ...outputJsonSchema } = z.toJSONSchema(LiteralCompanionOutputSchema);
void _ignored;

async function generateWithGemini(
  apiKey: string,
  input: SensoryBriefRequest
): Promise<{ model: string; data: LiteralCompanionOutput } | null> {
  const ai = new GoogleGenAI({ apiKey });
  const deadline = Date.now() + GEMINI_TOTAL_BUDGET_MS;

  for (const model of getCandidateModels()) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;

    try {
      const response = await ai.models.generateContent({
        model,
        contents: buildLiteralCompanionPrompt(input),
        config: {
          systemInstruction: LITERAL_COMPANION_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseJsonSchema: outputJsonSchema,
          temperature: 0.2,
          abortSignal: AbortSignal.timeout(Math.min(GEMINI_ATTEMPT_TIMEOUT_MS, remainingMs)),
        },
      });
      const parsed = LiteralCompanionOutputSchema.safeParse(JSON.parse(response.text ?? ''));
      if (!parsed.success) continue;
      const grounded = groundLiteralCompanionOutput(parsed.data, input);
      // Grounding can drop every fabricated segment; an empty transcript is not a useful answer.
      if (grounded.literalSegments.length > 0) {
        return { model, data: grounded };
      }
    } catch {
      // Never surface provider errors (they may echo request details); try next fallback model.
      console.error(`sensory-brief: Gemini model ${model} failed, trying next fallback`);
    }
  }

  console.error('sensory-brief: all Gemini models failed, using deterministic fallback');
  return null;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = SensoryBriefRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: 'Invalid sensory brief request.',
        issues: parsed.error.issues.slice(0, 10).map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }
  const input = parsed.data;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    const result = await generateWithGemini(apiKey, input);
    if (result) {
      return Response.json({ ok: true, source: 'gemini', model: result.model, data: result.data });
    }
  }

  const data = LiteralCompanionOutputSchema.parse(buildDeterministicLiteralFallback(input));
  return Response.json({ ok: true, source: 'deterministic_fallback', data });
}
