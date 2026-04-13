/**
 * Lesson Summary Generation API
 *
 * POST: Receives recent agent messages from a completed QA/discussion session,
 * calls LLM to produce a 2–3 sentence lesson summary (≤300 chars).
 * Called fire-and-forget from the client after each session ends.
 */

import { NextRequest } from 'next/server';
import { callLLM } from '@/lib/ai/llm';
import { createLogger } from '@/lib/logger';
import { apiError, apiSuccess } from '@/lib/server/api-response';
import { resolveModelFromHeaders } from '@/lib/server/resolve-model';

const log = createLogger('LessonSummary');

interface SummaryRequest {
  /** Last N agent message texts from the completed session */
  agentMessages: string[];
  /** Scene count covered so far (used for the stored record) */
  sceneCount?: number;
}

interface SummaryResponse {
  summary: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SummaryRequest;
    const { agentMessages } = body;

    if (!agentMessages || agentMessages.length === 0) {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'agentMessages is required');
    }

    const { model: languageModel } = resolveModelFromHeaders(req);

    const content = agentMessages
      .slice(-10)
      .map((m, i) => `[${i + 1}] ${m}`)
      .join('\n');

    const result = await callLLM(
      {
        model: languageModel,
        system:
          'You are an educational summarizer. Summarize the lesson content in 2–3 sentences (max 300 characters). ' +
          'Focus on: key concepts introduced, student confusions noticed, and conclusions reached. ' +
          'Be concise — this summary is injected into future lessons as prior context.',
        prompt: `Summarize the following lesson transcript:\n\n${content}`,
      },
      'lesson-summary',
      { retries: 1, validate: (t) => t.trim().length > 20 },
      { enabled: false },
    );

    const summary = result.text.trim().slice(0, 350);
    log.info(`[LessonSummary] Generated: ${summary.slice(0, 80)}...`);

    return apiSuccess({ summary });
  } catch (error) {
    log.error('[LessonSummary] Error:', error);
    return apiError(
      'INTERNAL_ERROR',
      500,
      error instanceof Error ? error.message : 'Failed to generate summary',
    );
  }
}
