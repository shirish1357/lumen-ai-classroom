/**
 * Generate Course Plan API
 *
 * Given a topic and a desired number of weeks, produces a meaningful
 * week-by-week course breakdown using the configured LLM.
 */

import { NextRequest } from 'next/server';
import { callLLM } from '@/lib/ai/llm';
import { createLogger } from '@/lib/logger';
import { apiError, apiSuccess } from '@/lib/server/api-response';
import { resolveModelFromHeaders } from '@/lib/server/resolve-model';
import type { SyllabusWeek } from '@/lib/types/syllabus';

const log = createLogger('GenerateCoursePlan');

export const maxDuration = 60;

function stripCodeFences(text: string): string {
  let cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '');
  }
  return cleaned.trim();
}

export async function POST(req: NextRequest) {
  let modelString: string | undefined;
  try {
    const body = await req.json() as { topic: string; weekCount: number; programContext?: string };
    const { topic, weekCount, programContext } = body;

    if (!topic || topic.trim().length < 2) {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'topic is required');
    }
    if (!weekCount || weekCount < 1 || weekCount > 52) {
      return apiError('INVALID_REQUEST', 400, 'weekCount must be between 1 and 52');
    }

    const { model: languageModel, modelString: _modelString } = resolveModelFromHeaders(req);
    modelString = _modelString;

    const programSection = programContext
      ? `\nProgram context (use learning outcomes and course codes to inform week topics where relevant):\n${programContext}\n`
      : '';

    const systemPrompt = `You are an expert curriculum designer. Design a ${weekCount}-week course plan for the given topic. Return ONLY valid JSON, no markdown or explanation.`;

    const userPrompt = `Design a ${weekCount}-week course plan for: "${topic.trim()}"
${programSection}
Requirements:
- Progress logically from fundamentals to advanced topics
- Each week should be a distinct, self-contained topic
- Topics should be specific and meaningful (not generic like "Introduction" or "Core Concepts")
- Week 1 should ground students in motivation and foundational concepts
- Final week(s) should cover synthesis, real-world applications, or advanced extensions

Return a JSON object with this exact structure:
{
  "courseName": "string (clear, descriptive course title)",
  "weeks": [
    {
      "week": 1,
      "topic": "string (concise topic, 3-7 words)",
      "description": "string (1-2 sentences on what is covered and why it matters)"
    }
  ]
}`;

    log.info(`Generating ${weekCount}-week course plan for "${topic}" [model=${modelString}]`);

    const result = await callLLM(
      {
        model: languageModel,
        system: systemPrompt,
        prompt: userPrompt,
      },
      'generate-course-plan',
    );

    const rawText = stripCodeFences(result.text);
    let parsed: { courseName: string; weeks: SyllabusWeek[] };

    try {
      parsed = JSON.parse(rawText);
    } catch {
      log.error('Failed to parse LLM response as JSON:', rawText.substring(0, 500));
      return apiError('PARSE_FAILED', 500, 'Failed to generate course plan');
    }

    if (!parsed.weeks || !Array.isArray(parsed.weeks) || parsed.weeks.length === 0) {
      return apiError('PARSE_FAILED', 500, 'No weeks generated');
    }

    const weeks: SyllabusWeek[] = parsed.weeks.map((w, i) => ({
      week: i + 1,
      topic: String(w.topic || '').trim(),
      description: w.description ? String(w.description).trim() : undefined,
    })).filter(w => w.topic.length > 0);

    return apiSuccess({
      courseName: String(parsed.courseName || topic).trim(),
      weeks,
    });
  } catch (error) {
    log.error(`Course plan generation failed [model=${modelString ?? 'unknown'}]:`, error);
    return apiError(
      'INTERNAL_ERROR',
      500,
      'Failed to generate course plan',
      error instanceof Error ? error.message : 'Unknown error',
    );
  }
}
