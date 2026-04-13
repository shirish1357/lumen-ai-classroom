/**
 * Parse Syllabus API
 *
 * Accepts raw PDF text from a syllabus and uses the configured LLM to extract
 * a structured week-by-week course plan (course name + array of SyllabusWeek).
 */

import { NextRequest } from 'next/server';
import { callLLM } from '@/lib/ai/llm';
import { createLogger } from '@/lib/logger';
import { apiError, apiSuccess } from '@/lib/server/api-response';
import { resolveModelFromHeaders } from '@/lib/server/resolve-model';
import type { SyllabusWeek } from '@/lib/types/syllabus';

const log = createLogger('Parse Syllabus API');

export const maxDuration = 120;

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
    const body = await req.json() as { syllabusText: string };
    const { syllabusText } = body;

    if (!syllabusText || syllabusText.trim().length < 50) {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'syllabusText is required');
    }

    const { model: languageModel, modelString: _modelString } = resolveModelFromHeaders(req);
    modelString = _modelString;

    const systemPrompt = `You are an expert academic curriculum analyst. Extract a structured week-by-week course plan from the provided syllabus text. Return ONLY valid JSON, no markdown or explanation.`;

    const userPrompt = `Analyze the following course syllabus and extract:
1. The course name (or a concise descriptive title if not explicit)
2. A week-by-week list of topics

Syllabus text:
---
${syllabusText.substring(0, 8000)}
---

Return a JSON object with this exact structure:
{
  "courseName": "string (e.g. 'Introduction to Computer Science', 'CS 1410', 'Organic Chemistry I')",
  "weeks": [
    {
      "week": 1,
      "topic": "string (concise topic name, e.g. 'Introduction & Course Overview')",
      "description": "string (optional, 1-2 sentences on what is covered)"
    }
  ]
}

Rules:
- If the syllabus uses units/modules instead of weeks, number them sequentially as weeks
- Include all topics found (typically 10-16 for a semester course)
- Keep topic names concise (3-8 words)
- If week numbers are not explicit, infer them from the order of topics
- Do not include administrative weeks like "Midterm Exam" or "Final Exam" as separate topics unless they have instructional content`;

    log.info(`Parsing syllabus [model=${modelString}, textLen=${syllabusText.length}]`);

    const result = await callLLM(
      {
        model: languageModel,
        system: systemPrompt,
        prompt: userPrompt,
      },
      'parse-syllabus',
    );

    const rawText = stripCodeFences(result.text);
    let parsed: { courseName: string; weeks: SyllabusWeek[] };

    try {
      parsed = JSON.parse(rawText);
    } catch {
      log.error('Failed to parse LLM response as JSON:', rawText.substring(0, 500));
      return apiError('PARSE_FAILED', 500, 'Failed to parse syllabus from LLM response');
    }

    if (!parsed.weeks || !Array.isArray(parsed.weeks) || parsed.weeks.length === 0) {
      return apiError('PARSE_FAILED', 500, 'No weeks extracted from syllabus');
    }

    // Ensure week numbers are sequential
    const weeks: SyllabusWeek[] = parsed.weeks.map((w, i) => ({
      week: w.week ?? i + 1,
      topic: String(w.topic || '').trim(),
      description: w.description ? String(w.description).trim() : undefined,
    })).filter(w => w.topic.length > 0);

    return apiSuccess({
      courseName: String(parsed.courseName || 'Course').trim(),
      weeks,
    });
  } catch (error) {
    log.error(`Syllabus parsing failed [model=${modelString ?? 'unknown'}]:`, error);
    return apiError(
      'INTERNAL_ERROR',
      500,
      'Failed to parse syllabus',
      error instanceof Error ? error.message : 'Unknown error',
    );
  }
}
