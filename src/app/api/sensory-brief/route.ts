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

const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_TIMEOUT_MS = 20_000;

const { $schema: _ignored, ...outputJsonSchema } = z.toJSONSchema(LiteralCompanionOutputSchema);
void _ignored;

async function generateWithGemini(
  apiKey: string,
  input: SensoryBriefRequest
): Promise<LiteralCompanionOutput | null> {
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: buildLiteralCompanionPrompt(input),
      config: {
        systemInstruction: LITERAL_COMPANION_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseJsonSchema: outputJsonSchema,
        temperature: 0.2,
        abortSignal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      },
    });
    const parsed = LiteralCompanionOutputSchema.safeParse(JSON.parse(response.text ?? ''));
    if (!parsed.success) return null;
    const grounded = groundLiteralCompanionOutput(parsed.data, input);
    // Grounding can drop every fabricated segment; an empty transcript is not a useful answer.
    return grounded.literalSegments.length > 0 ? grounded : null;
  } catch {
    // Never surface provider errors (they may echo request details); fall back instead.
    console.error('sensory-brief: Gemini request failed, using deterministic fallback');
    return null;
  }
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

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    const data = await generateWithGemini(apiKey, input);
    if (data) return Response.json({ ok: true, source: 'gemini', data });
  }

  const data = LiteralCompanionOutputSchema.parse(buildDeterministicLiteralFallback(input));
  return Response.json({ ok: true, source: 'deterministic_fallback', data });
}
