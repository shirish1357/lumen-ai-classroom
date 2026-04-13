'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Loader2,
  CheckCircle2,
  XCircle,
  ChevronRight,
  Trophy,
  RotateCcw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getCurrentModelConfig } from '@/lib/utils/model-config';
import { db } from '@/lib/utils/database';
import { createLogger } from '@/lib/logger';
import type { QuizQuestion } from '@/lib/types/stage';

const log = createLogger('EndQuizOverlay');

// ─── Types ────────────────────────────────────────────────────────────────────

type Phase = 'loading' | 'answering' | 'grading' | 'results';

interface QuestionResult {
  questionId: string;
  correct: boolean | null;
  earned: number;
  aiComment?: string;
}

interface EndQuizOverlayProps {
  stageId: string;
  stageName: string;
  sceneTitles: string[];
  language?: string;
  onClose: () => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return [...a].sort().every((v, i) => [...b].sort()[i] === v);
}

function toArray(v: string | string[] | undefined): string[] {
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}

function isShortAnswer(q: QuizQuestion): boolean {
  return q.type === 'short_answer' || (!q.hasAnswer && (!q.answer || q.answer.length === 0));
}

function scoreLabel(score: number, total: number): string {
  const pct = total > 0 ? score / total : 0;
  if (pct >= 0.8) return 'Great work!';
  if (pct >= 0.6) return 'Good effort!';
  return 'Keep practicing!';
}

// ─── Component ────────────────────────────────────────────────────────────────

export function EndQuizOverlay({
  stageId,
  stageName,
  sceneTitles,
  language,
  onClose,
}: EndQuizOverlayProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [results, setResults] = useState<QuestionResult[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Generate questions on mount
  useEffect(() => {
    let cancelled = false;

    async function generate() {
      try {
        const config = getCurrentModelConfig();
        const res = await fetch('/api/quiz-generate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-model': config.modelString,
            'x-api-key': config.apiKey,
            ...(config.baseUrl ? { 'x-base-url': config.baseUrl } : {}),
          },
          body: JSON.stringify({ stageName, sceneTitles, language }),
        });

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`HTTP ${res.status}: ${text}`);
        }

        const json = await res.json();
        if (cancelled) return;

        if (!json.data?.questions?.length) throw new Error('No questions returned');
        setQuestions(json.data.questions);
        setPhase('answering');
      } catch (err) {
        if (cancelled) return;
        log.error('Failed to generate quiz:', err);
        setLoadError('Could not generate quiz. Please try again.');
      }
    }

    generate();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleChoice = useCallback((qId: string, value: string, multi: boolean) => {
    setAnswers((prev) => {
      if (!multi) return { ...prev, [qId]: value };
      const cur = toArray(prev[qId] as string | string[] | undefined);
      const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
      return { ...prev, [qId]: next };
    });
  }, []);

  const handleTextChange = useCallback((qId: string, text: string) => {
    setAnswers((prev) => ({ ...prev, [qId]: text }));
  }, []);

  const handleSubmit = useCallback(async () => {
    setPhase('grading');

    const config = getCurrentModelConfig();
    const localResults: QuestionResult[] = [];
    const shortAnswerPromises: Promise<void>[] = [];

    for (const q of questions) {
      if (isShortAnswer(q)) {
        const userAnswer = String(answers[q.id] ?? '').trim();
        const pts = q.points ?? 1;
        const promise = fetch('/api/quiz-grade', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-model': config.modelString,
            'x-api-key': config.apiKey,
            ...(config.baseUrl ? { 'x-base-url': config.baseUrl } : {}),
          },
          body: JSON.stringify({
            question: q.question,
            userAnswer: userAnswer || '(no answer)',
            points: pts,
            commentPrompt: q.commentPrompt,
            language,
          }),
        })
          .then((r) => r.json())
          .then((json) => {
            const score = Number(json.data?.score ?? Math.round(pts * 0.5));
            localResults.push({
              questionId: q.id,
              correct: score >= pts,
              earned: score,
              aiComment: json.data?.comment,
            });
          })
          .catch(() => {
            localResults.push({ questionId: q.id, correct: null, earned: 0 });
          });
        shortAnswerPromises.push(promise);
      } else {
        const pts = q.points ?? 1;
        const userAnswer = toArray(answers[q.id] as string | string[] | undefined);
        const correctAnswer = toArray(q.answer);
        const correct = arraysEqual(userAnswer, correctAnswer);
        localResults.push({ questionId: q.id, correct, earned: correct ? pts : 0 });
      }
    }

    await Promise.all(shortAnswerPromises);

    // Preserve original question order
    const ordered = questions.map((q) => localResults.find((r) => r.questionId === q.id)!);
    setResults(ordered);

    // Persist to IndexedDB
    const totalPoints = questions.reduce((s, q) => s + (q.points ?? 1), 0);
    const earnedPoints = ordered.reduce((s, r) => s + r.earned, 0);
    try {
      await db.quizResults.put({ stageId, score: earnedPoints, total: totalPoints, completedAt: Date.now() });
    } catch (err) {
      log.error('Failed to save quiz result:', err);
    }

    setPhase('results');
  }, [questions, answers, language, stageId]);

  const totalPoints = questions.reduce((s, q) => s + (q.points ?? 1), 0);
  const earnedPoints = results.reduce((s, r) => s + r.earned, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        transition={{ duration: 0.2 }}
        className="relative w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border/60 shrink-0">
          <div>
            <h2 className="text-base font-semibold">Comprehension Check</h2>
            <p className="text-xs text-muted-foreground mt-0.5 truncate max-w-sm">{stageName}</p>
          </div>
          <button
            onClick={onClose}
            className="size-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            {/* Loading */}
            {(phase === 'loading' || phase === 'grading') && (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center justify-center py-20 gap-3"
              >
                <Loader2 className="size-7 animate-spin text-red-500" />
                <p className="text-sm text-muted-foreground">
                  {phase === 'loading' ? 'Generating questions…' : 'Grading your answers…'}
                </p>
              </motion.div>
            )}

            {/* Load error */}
            {phase === 'loading' && loadError && (
              <motion.div
                key="error"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-20 gap-3"
              >
                <p className="text-sm text-destructive">{loadError}</p>
                <button
                  onClick={onClose}
                  className="text-xs text-muted-foreground underline underline-offset-2"
                >
                  Close
                </button>
              </motion.div>
            )}

            {/* Questions */}
            {phase === 'answering' && (
              <motion.div
                key="answering"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="px-6 py-5 space-y-6"
              >
                {questions.map((q, idx) => (
                  <QuestionCard
                    key={q.id}
                    index={idx}
                    question={q}
                    answer={answers[q.id]}
                    onToggleChoice={handleToggleChoice}
                    onTextChange={handleTextChange}
                  />
                ))}
              </motion.div>
            )}

            {/* Results */}
            {phase === 'results' && (
              <motion.div
                key="results"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="px-6 py-5 space-y-4"
              >
                {/* Score summary */}
                <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800">
                  <div className="size-12 rounded-full flex items-center justify-center bg-red-100 dark:bg-red-900/30 shrink-0">
                    <Trophy className="size-6 text-red-500" />
                  </div>
                  <div>
                    <p className="text-xl font-bold">
                      {earnedPoints} / {totalPoints}
                    </p>
                    <p className="text-sm text-muted-foreground">{scoreLabel(earnedPoints, totalPoints)}</p>
                  </div>
                </div>

                {/* Per-question review */}
                {questions.map((q, idx) => {
                  const result = results.find((r) => r.questionId === q.id);
                  return (
                    <ResultCard key={q.id} index={idx} question={q} result={result} answer={answers[q.id]} />
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer */}
        {(phase === 'answering' || phase === 'results') && (
          <div className="px-6 py-4 border-t border-border/60 shrink-0 flex justify-end gap-2">
            {phase === 'answering' && (
              <button
                onClick={handleSubmit}
                disabled={questions.length === 0}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                Submit
                <ChevronRight className="size-4" />
              </button>
            )}
            {phase === 'results' && (
              <>
                <button
                  onClick={() => {
                    setAnswers({});
                    setResults([]);
                    setPhase('loading');
                    setLoadError(null);
                    // Regenerate
                    const config = getCurrentModelConfig();
                    fetch('/api/quiz-generate', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        'x-model': config.modelString,
                        'x-api-key': config.apiKey,
                        ...(config.baseUrl ? { 'x-base-url': config.baseUrl } : {}),
                      },
                      body: JSON.stringify({ stageName, sceneTitles, language }),
                    })
                      .then((r) => r.json())
                      .then((json) => {
                        if (json.data?.questions?.length) {
                          setQuestions(json.data.questions);
                          setPhase('answering');
                        } else {
                          setLoadError('Could not generate quiz. Please try again.');
                        }
                      })
                      .catch(() => setLoadError('Could not generate quiz. Please try again.'));
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted transition-colors"
                >
                  <RotateCcw className="size-3.5" />
                  Retake
                </button>
                <button
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:opacity-90 transition-opacity"
                >
                  Done
                </button>
              </>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function QuestionCard({
  index,
  question,
  answer,
  onToggleChoice,
  onTextChange,
}: {
  index: number;
  question: QuizQuestion;
  answer: string | string[] | undefined;
  onToggleChoice: (id: string, value: string, multi: boolean) => void;
  onTextChange: (id: string, text: string) => void;
}) {
  const isMulti = question.type === 'multiple';
  const isText = isShortAnswer(question);
  const selected = toArray(answer as string | string[] | undefined);

  return (
    <div className="space-y-2.5">
      <p className="text-sm font-medium leading-snug">
        <span className="text-muted-foreground mr-1.5">{index + 1}.</span>
        {question.question}
      </p>

      {isText ? (
        <textarea
          rows={3}
          value={String(answer ?? '')}
          onChange={(e) => onTextChange(question.id, e.target.value)}
          placeholder="Type your answer…"
          className="w-full text-sm rounded-lg border border-border/60 bg-muted/30 px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-red-500"
        />
      ) : (
        <div className="space-y-1.5">
          {question.options?.map((opt) => {
            const active = selected.includes(opt.value);
            return (
              <button
                key={opt.value}
                onClick={() => onToggleChoice(question.id, opt.value, isMulti)}
                className={cn(
                  'w-full text-left text-sm px-3 py-2 rounded-lg border transition-colors',
                  active
                    ? 'border-red-500 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300'
                    : 'border-border/60 hover:border-border hover:bg-muted/40',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ResultCard({
  index,
  question,
  result,
  answer,
}: {
  index: number;
  question: QuizQuestion;
  result: QuestionResult | undefined;
  answer: string | string[] | undefined;
}) {
  const correct = result?.correct;
  const isText = isShortAnswer(question);

  return (
    <div
      className={cn(
        'rounded-xl border p-4 space-y-2',
        correct === true
          ? 'border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-900/10'
          : correct === false
            ? 'border-red-200 dark:border-red-800 bg-red-50/50 dark:bg-red-900/10'
            : 'border-border/60',
      )}
    >
      <div className="flex items-start gap-2">
        {correct === true ? (
          <CheckCircle2 className="size-4 text-green-500 mt-0.5 shrink-0" />
        ) : correct === false ? (
          <XCircle className="size-4 text-red-500 mt-0.5 shrink-0" />
        ) : (
          <div className="size-4 rounded-full border-2 border-muted mt-0.5 shrink-0" />
        )}
        <p className="text-sm font-medium leading-snug">
          <span className="text-muted-foreground mr-1.5">{index + 1}.</span>
          {question.question}
        </p>
      </div>

      {/* User answer */}
      <p className="text-xs text-muted-foreground pl-6">
        Your answer:{' '}
        <span className="font-medium text-foreground">
          {isText
            ? String(answer ?? '(blank)')
            : toArray(answer as string | string[] | undefined).join(', ') || '(blank)'}
        </span>
      </p>

      {/* Correct answer (choice only) */}
      {!isText && question.answer && (
        <p className="text-xs text-muted-foreground pl-6">
          Correct:{' '}
          <span className="font-medium text-foreground">
            {toArray(question.answer).join(', ')}
          </span>
        </p>
      )}

      {/* Analysis / AI comment */}
      {(question.analysis || result?.aiComment) && (
        <p className="text-xs text-muted-foreground pl-6 italic">
          {result?.aiComment ?? question.analysis}
        </p>
      )}

      {/* Points */}
      <p className="text-xs text-muted-foreground pl-6">
        Points: {result?.earned ?? 0} / {question.points ?? 1}
      </p>
    </div>
  );
}
