'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  BookOpen,
  ExternalLink,
  Lock,
  Sparkles,
  Circle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { nanoid } from 'nanoid';
import { useSettingsStore } from '@/lib/store/settings';
import { useAgentRegistry } from '@/lib/orchestration/registry/store';
import { getCurrentModelConfig } from '@/lib/utils/model-config';
import { saveStageData } from '@/lib/utils/stage-storage';
import { db } from '@/lib/utils/database';
import type { CoursePlan, SyllabusWeek } from '@/lib/types/syllabus';
import type { SceneOutline } from '@/lib/types/generation';
import type { Stage, Scene } from '@/lib/types/stage';
import { COURSE_PLAN_STORAGE_KEY } from '@/lib/types/syllabus';
import { createLogger } from '@/lib/logger';

const log = createLogger('CourseGeneration');

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type WeekPhase = 'upcoming' | 'generating' | 'available' | 'completed' | 'error';

interface WeekState {
  week: SyllabusWeek;
  phase: WeekPhase;
  stageId?: string;
  sceneCount?: number;
  error?: string;
}

interface CourseProgress {
  courseId: string;
  courseName: string;
  language: string;
  programContext?: string;
  weeks: Array<SyllabusWeek & { stageId?: string; sceneCount?: number }>;
}

const CURRENT_COURSE_KEY = 'currentCourseId';

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function getApiHeaders() {
  const modelConfig = getCurrentModelConfig();
  return {
    'Content-Type': 'application/json',
    'x-model': modelConfig.modelString,
    'x-api-key': modelConfig.apiKey,
    'x-base-url': modelConfig.baseUrl,
    'x-provider-type': modelConfig.providerType || '',
  };
}

function getPresetAgents() {
  const settings = useSettingsStore.getState();
  const registry = useAgentRegistry.getState();
  return settings.selectedAgentIds
    .map((id) => registry.getAgent(id))
    .filter(Boolean)
    .filter((a) => !a!.isGenerated)
    .map((a) => ({ id: a!.id, name: a!.name, role: a!.role, persona: a!.persona }));
}

function progressKey(courseId: string) {
  return `courseProgress_${courseId}`;
}

function loadProgress(courseId: string): CourseProgress | null {
  try {
    const raw = localStorage.getItem(progressKey(courseId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveProgress(progress: CourseProgress) {
  try {
    localStorage.setItem(progressKey(progress.courseId), JSON.stringify(progress));
  } catch {
    // ignore
  }
}

async function checkCompletedStageIds(stageIds: string[]): Promise<Set<string>> {
  if (stageIds.length === 0) return new Set();
  try {
    const records = await db.playbackState.where('stageId').anyOf(stageIds).toArray();
    const completed = new Set<string>();
    for (const r of records) {
      const sceneCount = await db.scenes.where('stageId').equals(r.stageId).count();
      if (sceneCount > 0 && r.sceneIndex >= sceneCount - 1) {
        completed.add(r.stageId);
      }
    }
    return completed;
  } catch {
    return new Set();
  }
}

async function generateWeekClassroom(
  week: SyllabusWeek,
  coursePlan: { courseName: string; language: string; programContext?: string },
  signal: AbortSignal,
  onStatus: (s: 'generating-outlines' | 'generating-scene') => void,
): Promise<{ stageId: string; sceneCount: number }> {
  const stageId = nanoid(10);
  const stageName = `${coursePlan.courseName} — Week ${week.week}: ${week.topic}`;
  const agents = getPresetAgents();

  const stageInfo = {
    name: stageName,
    description: week.description || '',
    language: coursePlan.language,
    style: 'professional',
  };

  const requirement = week.description
    ? `Week ${week.week}: ${week.topic}. ${week.description}. This is part of the course: ${coursePlan.courseName}.`
    : `Week ${week.week}: ${week.topic}. This is part of the course: ${coursePlan.courseName}.`;

  // Step 1: outlines
  onStatus('generating-outlines');
  const outlines = await new Promise<SceneOutline[]>((resolve, reject) => {
    const collected: SceneOutline[] = [];
    fetch('/api/generate/scene-outlines-stream', {
      method: 'POST',
      headers: getApiHeaders(),
      body: JSON.stringify({
        requirements: { requirement, language: coursePlan.language, programContext: coursePlan.programContext },
        pdfText: undefined, pdfImages: undefined, imageMapping: undefined, researchContext: undefined,
        agents,
      }),
      signal,
    }).then((res) => {
      if (!res.ok) return res.json().then((d) => reject(new Error(d.error || 'Outline failed')));
      const reader = res.body?.getReader();
      if (!reader) return reject(new Error('Stream not readable'));
      const decoder = new TextDecoder();
      let buf = '';
      const pump = (): Promise<void> => reader.read().then(({ done, value }) => {
        if (value) {
          buf += decoder.decode(value, { stream: !done });
          const lines = buf.split('\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            try {
              const evt = JSON.parse(line.slice(6));
              if (evt.type === 'outline') collected.push(evt.data);
              else if (evt.type === 'done') { resolve(evt.outlines || collected); return; }
              else if (evt.type === 'error') { reject(new Error(evt.error)); return; }
            } catch { /* skip */ }
          }
        }
        if (done) { collected.length > 0 ? resolve(collected) : reject(new Error('No outlines')); return; }
        return pump();
      });
      pump().catch(reject);
    }).catch(reject);
  });

  // Step 2: scene content
  onStatus('generating-scene');
  const contentResp = await fetch('/api/generate/scene-content', {
    method: 'POST',
    headers: getApiHeaders(),
    body: JSON.stringify({ outline: outlines[0], allOutlines: outlines, pdfImages: undefined, imageMapping: undefined, stageInfo, stageId, agents }),
    signal,
  });
  if (!contentResp.ok) {
    const d = await contentResp.json().catch(() => ({ error: 'Scene content failed' }));
    throw new Error(d.error || 'Scene content generation failed');
  }
  const contentData = await contentResp.json();
  if (!contentData.success || !contentData.content) throw new Error('Scene content generation failed');

  // Step 3: scene actions
  const actionsResp = await fetch('/api/generate/scene-actions', {
    method: 'POST',
    headers: getApiHeaders(),
    body: JSON.stringify({ outline: contentData.effectiveOutline || outlines[0], allOutlines: outlines, content: contentData.content, stageId, agents, previousSpeeches: [], userProfile: undefined }),
    signal,
  });
  if (!actionsResp.ok) {
    const d = await actionsResp.json().catch(() => ({ error: 'Scene actions failed' }));
    throw new Error(d.error || 'Scene actions generation failed');
  }
  const actionsData = await actionsResp.json();
  if (!actionsData.success || !actionsData.scene) throw new Error('Scene actions generation failed');

  const firstScene: Scene = actionsData.scene;

  // Step 4: save to IndexedDB
  const stage: Stage = {
    id: stageId,
    name: stageName,
    description: week.description || '',
    language: coursePlan.language,
    style: 'professional',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    agentIds: agents.map((a) => a.id),
  };
  await saveStageData(stageId, { stage, scenes: [firstScene], currentSceneId: firstScene.id, chats: [] });

  const now = Date.now();
  await db.stageOutlines.put({ stageId, outlines, createdAt: now, updatedAt: now });

  try {
    localStorage.setItem(`genParams_${stageId}`, JSON.stringify({ pdfImages: [], agents, userProfile: undefined }));
  } catch { /* ignore */ }

  return { stageId, sceneCount: outlines.length };
}

// ─────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────

export default function CourseGenerationPage() {
  const router = useRouter();
  const [coursePlan, setCoursePlan] = useState<CourseProgress | null>(null);
  const [weekStates, setWeekStates] = useState<WeekState[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const generatingRef = useRef<Set<number>>(new Set());
  const hasInitRef = useRef(false);

  // ── Refresh completion status from IndexedDB ──
  const refreshCompletion = useCallback(async (states: WeekState[]) => {
    const stageIds = states.filter((w) => w.stageId).map((w) => w.stageId!);
    const completed = await checkCompletedStageIds(stageIds);
    setWeekStates((prev) =>
      prev.map((w) => {
        if (!w.stageId) return w;
        if (completed.has(w.stageId) && w.phase === 'available') {
          return { ...w, phase: 'completed' };
        }
        return w;
      }),
    );
  }, []);

  // ── Generate a single week ──
  const generateWeek = useCallback(async (idx: number, plan: CourseProgress) => {
    if (generatingRef.current.has(idx)) return;
    generatingRef.current.add(idx);

    const controller = new AbortController();
    abortRef.current = controller;
    const week = plan.weeks[idx];

    setWeekStates((prev) =>
      prev.map((w, i) => (i === idx ? { ...w, phase: 'generating' } : w)),
    );

    try {
      const { stageId, sceneCount } = await generateWeekClassroom(
        week,
        plan,
        controller.signal,
        () => {}, // status sub-phases not shown separately
      );

      // Persist stageId in localStorage
      const updated = { ...plan };
      updated.weeks = updated.weeks.map((w, i) =>
        i === idx ? { ...w, stageId, sceneCount } : w,
      );
      saveProgress(updated);
      setCoursePlan(updated);

      setWeekStates((prev) =>
        prev.map((w, i) =>
          i === idx ? { ...w, phase: 'available', stageId, sceneCount } : w,
        ),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : String(err);
      log.error(`Week ${week.week} generation failed:`, err);
      setWeekStates((prev) =>
        prev.map((w, i) => (i === idx ? { ...w, phase: 'error', error: msg } : w)),
      );
    } finally {
      generatingRef.current.delete(idx);
    }
  }, []);

  // ── Init: load or restore course plan ──
  useEffect(() => {
    if (hasInitRef.current) return;
    hasInitRef.current = true;

    let progress: CourseProgress | null = null;

    // Try restoring from an existing session
    const existingId = sessionStorage.getItem(CURRENT_COURSE_KEY);
    if (existingId) {
      progress = loadProgress(existingId);
    }

    // Otherwise bootstrap from the pending plan set by home page
    if (!progress) {
      try {
        const raw = localStorage.getItem(COURSE_PLAN_STORAGE_KEY);
        if (!raw) return;
        const plan = JSON.parse(raw) as CoursePlan;
        localStorage.removeItem(COURSE_PLAN_STORAGE_KEY);

        progress = {
          courseId: plan.id,
          courseName: plan.courseName,
          language: plan.language,
          programContext: plan.programContext,
          weeks: plan.weeks,
        };
        saveProgress(progress);
        sessionStorage.setItem(CURRENT_COURSE_KEY, plan.id);
      } catch {
        log.error('Failed to load course plan');
        return;
      }
    }

    if (!progress) return;

    setCoursePlan(progress);

    // Build initial week states from stored progress
    const states: WeekState[] = progress.weeks.map((w) => ({
      week: w,
      phase: w.stageId ? 'available' : 'upcoming',
      stageId: w.stageId,
      sceneCount: w.sceneCount,
    }));
    setWeekStates(states);

    // Refresh completion from IndexedDB
    refreshCompletion(states).then(() => {
      // Generate Week 1 if not yet generated
      if (!progress!.weeks[0]?.stageId) {
        generateWeek(0, progress!);
      }
    });
  }, [generateWeek, refreshCompletion]);

  // ── Re-check completion when tab becomes visible (user returns from classroom) ──
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setWeekStates((prev) => {
          refreshCompletion(prev);
          return prev;
        });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshCompletion]);

  function openClassroom(stageId: string) {
    try {
      const genParams = localStorage.getItem(`genParams_${stageId}`);
      if (genParams) {
        sessionStorage.setItem('generationParams', genParams);
        localStorage.removeItem(`genParams_${stageId}`);
      }
    } catch { /* ignore */ }
    router.push(`/classroom/${stageId}`);
  }

  if (!coursePlan) {
    return (
      <div className="min-h-[100dvh] w-full bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900 flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-sm">
          <AlertCircle className="size-10 text-muted-foreground mx-auto" />
          <p className="text-sm text-muted-foreground">No course found. Please go back and start a new course.</p>
          <button
            onClick={() => router.push('/')}
            className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1.5 mx-auto"
          >
            <ArrowLeft className="size-3.5" /> Back to Home
          </button>
        </div>
      </div>
    );
  }

  const completedCount = weekStates.filter((w) => w.phase === 'completed').length;
  const availableCount = weekStates.filter((w) => w.phase === 'available').length;

  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900 flex flex-col items-center p-4 pt-12 md:pt-16">
      {/* Back */}
      <div className="w-full max-w-2xl mb-6">
        <button
          onClick={() => router.push('/')}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Back to Home
        </button>
      </div>

      {/* Header */}
      <div className="w-full max-w-2xl mb-8 text-center">
        <div className="inline-flex items-center justify-center size-12 rounded-full bg-red-100 dark:bg-red-900/30 mb-4">
          <BookOpen className="size-6 text-red-600 dark:text-red-400" />
        </div>
        <h1 className="text-2xl font-bold mb-1">{coursePlan.courseName}</h1>
        <p className="text-sm text-muted-foreground">
          {completedCount > 0
            ? `${completedCount} of ${weekStates.length} weeks completed`
            : availableCount > 0
            ? `Week ${availableCount} ready · ${weekStates.length - availableCount} upcoming`
            : 'Preparing your course...'}
        </p>

        {/* Progress bar */}
        <div className="mt-4 h-1.5 w-full bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-red-500 transition-all duration-500 rounded-full"
            style={{ width: `${weekStates.length > 0 ? (completedCount / weekStates.length) * 100 : 0}%` }}
          />
        </div>
      </div>

      {/* Week list */}
      <div className="w-full max-w-2xl space-y-2">
        {weekStates.map((weekState, idx) => {
          const prevDone = idx === 0 || weekStates[idx - 1].phase === 'completed';
          const isNextToGenerate = weekState.phase === 'upcoming' && prevDone;

          return (
            <div
              key={idx}
              className={cn(
                'flex items-center gap-3 rounded-xl border p-4 transition-all',
                weekState.phase === 'completed' && 'bg-green-50 border-green-200 dark:bg-green-950/20 dark:border-green-900/50',
                weekState.phase === 'error' && 'bg-red-50 border-red-200 dark:bg-red-950/20 dark:border-red-900/50',
                weekState.phase === 'generating' && 'bg-blue-50 border-blue-200 dark:bg-blue-950/20 dark:border-blue-900/50',
                weekState.phase === 'available' && 'bg-white dark:bg-slate-900 border-border',
                weekState.phase === 'upcoming' && 'bg-white/50 dark:bg-slate-900/50 border-border/40 opacity-70',
              )}
            >
              {/* Status icon */}
              <div className="shrink-0">
                {weekState.phase === 'completed' && <CheckCircle2 className="size-5 text-green-600 dark:text-green-400" />}
                {weekState.phase === 'error' && <AlertCircle className="size-5 text-red-600 dark:text-red-400" />}
                {weekState.phase === 'generating' && <Loader2 className="size-5 text-blue-600 dark:text-blue-400 animate-spin" />}
                {weekState.phase === 'available' && <Circle className="size-5 text-muted-foreground/40" />}
                {weekState.phase === 'upcoming' && <Lock className="size-4 text-muted-foreground/30" />}
              </div>

              {/* Week info */}
              <div className="flex-1 min-w-0">
                <p className={cn('text-sm font-medium', weekState.phase === 'upcoming' && 'text-muted-foreground')}>
                  <span className="text-muted-foreground mr-1.5">Week {weekState.week.week}</span>
                  {weekState.week.topic}
                </p>
                {weekState.week.description && weekState.phase !== 'upcoming' && (
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{weekState.week.description}</p>
                )}
                {weekState.phase === 'generating' && (
                  <p className="text-xs text-blue-600 dark:text-blue-400 mt-0.5">Generating classroom...</p>
                )}
                {weekState.phase === 'completed' && (
                  <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">Completed</p>
                )}
                {weekState.phase === 'available' && weekState.sceneCount && (
                  <p className="text-xs text-muted-foreground mt-0.5">{weekState.sceneCount} scenes ready</p>
                )}
                {weekState.phase === 'error' && weekState.error && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-0.5 truncate">{weekState.error}</p>
                )}
              </div>

              {/* Actions */}
              <div className="shrink-0 flex items-center gap-2">
                {/* Retry on error */}
                {weekState.phase === 'error' && (
                  <button
                    onClick={() => coursePlan && generateWeek(idx, coursePlan)}
                    className="text-xs text-red-600 dark:text-red-400 hover:underline"
                  >
                    Retry
                  </button>
                )}

                {/* Generate next week button */}
                {isNextToGenerate && (
                  <button
                    onClick={() => coursePlan && generateWeek(idx, coursePlan)}
                    className="flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                  >
                    <Sparkles className="size-3.5" />
                    Generate
                  </button>
                )}

                {/* Open classroom */}
                {(weekState.phase === 'available' || weekState.phase === 'completed') && weekState.stageId && (
                  <button
                    onClick={() => openClassroom(weekState.stageId!)}
                    className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    {weekState.phase === 'completed' ? 'Review' : 'Start'}
                    <ExternalLink className="size-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-8 text-xs text-muted-foreground text-center max-w-sm">
        Each week unlocks after you complete the previous one. Come back here anytime to continue your course.
      </p>
    </div>
  );
}
