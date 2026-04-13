/**
 * Quiz Generate API
 *
 * POST: Given a stage name and scene titles, generates 5 comprehension questions.
 * Returns QuizQuestion[] ready for the end-of-classroom quiz overlay.
 */

import { NextRequest } from 'next/server';
import { callLLM } from '@/lib/ai/llm';
import { createLogger } from '@/lib/logger';
import { apiError, apiSuccess } from '@/lib/server/api-response';
import { resolveModelFromHeaders } from '@/lib/server/resolve-model';
import type { QuizQuestion } from '@/lib/types/stage';
import { nanoid } from 'nanoid';

const log = createLogger('Quiz Generate');

interface GenerateRequest {
  stageName: string;
  sceneTitles: string[];
  language?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as GenerateRequest;
    const { stageName, sceneTitles, language } = body;

    if (!stageName || !sceneTitles?.length) {
      return apiError('MISSING_REQUIRED_FIELD', 400, 'stageName and sceneTitles are required');
    }

    const { model } = resolveModelFromHeaders(req);
    const isZh = language === 'zh-CN';

    const topicList = sceneTitles.map((t, i) => `${i + 1}. ${t}`).join('\n');

    const systemPrompt = isZh
      ? `你是一位专业的教育评估专家。根据提供的课程内容生成5道理解性测验题。
必须以如下 JSON 数组格式回复（不要包含其他内容）：
[
  {
    "type": "single",
    "question": "问题文本",
    "options": [{"label": "A. 选项文本", "value": "A"}, ...],
    "answer": ["A"],
    "analysis": "解析说明",
    "points": 1
  },
  ...
]
规则：
- 共5道题：3道单选题（type: "single"），1道多选题（type: "multiple"），1道简答题（type: "short_answer"）
- 选择题每题4个选项（A/B/C/D），多选题有2个正确答案
- 简答题不需要 options 和 answer 字段，需要 commentPrompt 字段说明评分要点
- 每道题 points 均为 1
- 问题要基于课程内容，考察关键概念的理解`
      : `You are a professional educational assessment expert. Generate 5 comprehension quiz questions based on the provided lesson content.
You must reply in the following JSON array format only (no other content):
[
  {
    "type": "single",
    "question": "Question text",
    "options": [{"label": "A. Option text", "value": "A"}, ...],
    "answer": ["A"],
    "analysis": "Explanation shown after grading",
    "points": 1
  },
  ...
]
Rules:
- Exactly 5 questions: 3 single-choice (type: "single"), 1 multiple-choice (type: "multiple"), 1 short answer (type: "short_answer")
- Choice questions have 4 options (A/B/C/D); the multiple-choice question has exactly 2 correct answers
- Short-answer questions omit options and answer fields; include a "commentPrompt" field with grading guidance
- All questions use points: 1
- Questions must be grounded in the lesson content and test understanding of key concepts`;

    const userPrompt = isZh
      ? `课程名称：${stageName}\n\n课程章节：\n${topicList}`
      : `Course: ${stageName}\n\nTopics covered:\n${topicList}`;

    const result = await callLLM(
      { model, system: systemPrompt, prompt: userPrompt },
      'quiz-generate',
    );

    const text = result.text.trim();
    let questions: QuizQuestion[];

    try {
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) throw new Error('No JSON array found');
      const parsed = JSON.parse(jsonMatch[0]) as Omit<QuizQuestion, 'id'>[];
      questions = parsed.map((q) => ({ ...q, id: nanoid(8) }));
      if (!questions.length) throw new Error('Empty questions array');
    } catch (err) {
      log.error('Failed to parse quiz questions:', err, '\nRaw text:', text.substring(0, 500));
      return apiError('PARSE_FAILED', 500, 'Failed to parse generated questions');
    }

    return apiSuccess({ questions });
  } catch (error) {
    log.error('Quiz generation failed:', error);
    return apiError('INTERNAL_ERROR', 500, 'Failed to generate quiz');
  }
}
