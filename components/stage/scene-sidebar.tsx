'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  PanelLeftClose,
  PanelRightOpen,
  PieChart,
  Cpu,
  MousePointer2,
  BookOpen,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Lock,
  Circle,
  GraduationCap,
  Loader2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStageStore } from '@/lib/store';
import { useI18n } from '@/lib/hooks/use-i18n';
import type { SceneType } from '@/lib/types/stage';
import { PENDING_SCENE_ID } from '@/lib/store/stage';
import { db } from '@/lib/utils/database';

interface SceneSidebarProps {
  readonly collapsed: boolean;
  readonly onCollapseChange: (collapsed: boolean) => void;
  readonly onSceneSelect?: (sceneId: string) => void;
  readonly onRetryOutline?: (outlineId: string) => Promise<void>;
}

interface CourseWeekItem {
  weekNum: number;
  topic: string;
  stageId?: string;
  isCurrent: boolean;
  phase: 'upcoming' | 'available' | 'completed';
}

interface StoredCourseProgress {
  courseId: string;
  courseName: string;
  weeks: Array<{ week: number; topic: string; stageId?: string; sceneCount?: number }>;
}

/** Parse stage name like "CourseName — Week 3: Topic" → { courseName, weekNum } */
function parseStageName(name: string): { courseName: string; weekNum: number } | null {
  const match = name.match(/^(.+?) — Week (\d+):/);
  if (!match) return null;
  return { courseName: match[1], weekNum: parseInt(match[2], 10) };
}

/** Scan localStorage for all courseProgress_* entries and find one matching courseName */
function findCourseProgress(courseName: string): StoredCourseProgress | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith('courseProgress_')) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredCourseProgress;
      if (parsed.courseName === courseName) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

const DEFAULT_WIDTH = 240;
const MIN_WIDTH = 190;
const MAX_WIDTH = 400;

export function SceneSidebar({
  collapsed,
  onCollapseChange,
  onSceneSelect,
  onRetryOutline,
}: SceneSidebarProps) {
  const { t } = useI18n();
  const router = useRouter();
  const { scenes, currentSceneId, setCurrentSceneId, generatingOutlines, generationStatus, stage } =
    useStageStore();
  const failedOutlines = useStageStore.use.failedOutlines();

  const [retryingOutlineId, setRetryingOutlineId] = useState<string | null>(null);

  // Course week sidebar
  const [courseWeeks, setCourseWeeks] = useState<CourseWeekItem[] | null>(null);
  const [courseName, setCourseName] = useState<string | null>(null);

  useEffect(() => {
    if (!stage?.name) { setCourseWeeks(null); return; }
    const parsed = parseStageName(stage.name);
    if (!parsed) { setCourseWeeks(null); return; }

    const progress = findCourseProgress(parsed.courseName);
    if (!progress) { setCourseWeeks(null); return; }

    setCourseName(progress.courseName);

    const stageIds = progress.weeks.filter((w) => w.stageId).map((w) => w.stageId!);

    // Check which stageIds are completed via IndexedDB
    (async () => {
      const completedIds = new Set<string>();
      try {
        if (stageIds.length > 0) {
          const records = await db.playbackState.where('stageId').anyOf(stageIds).toArray();
          for (const r of records) {
            const sceneCount = await db.scenes.where('stageId').equals(r.stageId).count();
            if (sceneCount > 0 && r.sceneIndex >= sceneCount - 1) {
              completedIds.add(r.stageId);
            }
          }
        }
      } catch { /* ignore */ }

      const items: CourseWeekItem[] = progress.weeks.map((w) => ({
        weekNum: w.week,
        topic: w.topic,
        stageId: w.stageId,
        isCurrent: w.stageId === stage.id,
        phase: !w.stageId
          ? 'upcoming'
          : completedIds.has(w.stageId)
          ? 'completed'
          : 'available',
      }));
      setCourseWeeks(items);
    })();
  }, [stage?.name, stage?.id]);

  const handleRetryOutline = async (outlineId: string) => {
    if (!onRetryOutline) return;
    setRetryingOutlineId(outlineId);
    try {
      await onRetryOutline(outlineId);
    } finally {
      setRetryingOutlineId(null);
    }
  };

  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_WIDTH);
  const isDraggingRef = useRef(false);

  const handleDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isDraggingRef.current = true;
      const startX = e.clientX;
      const startWidth = sidebarWidth;

      const handleMouseMove = (me: MouseEvent) => {
        const delta = me.clientX - startX;
        const newWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + delta));
        setSidebarWidth(newWidth);
      };

      const handleMouseUp = () => {
        isDraggingRef.current = false;
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    },
    [sidebarWidth],
  );

  const getSceneTypeIcon = (type: SceneType) => {
    const icons = {
      slide: BookOpen,
      quiz: PieChart,
      interactive: MousePointer2,
      pbl: Cpu,
    };
    return icons[type] || BookOpen;
  };

  const displayWidth = collapsed ? 0 : sidebarWidth;

  return (
    <div
      style={{
        width: displayWidth,
        transition: isDraggingRef.current ? 'none' : 'width 0.3s ease',
      }}
      className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-r border-gray-100 dark:border-gray-800 shadow-[2px_0_24px_rgba(0,0,0,0.02)] flex flex-col shrink-0 z-20 relative overflow-visible"
    >
      {/* Drag handle */}
      {!collapsed && (
        <div
          onMouseDown={handleDragStart}
          className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize z-50 group hover:bg-purple-400/30 dark:hover:bg-purple-600/30 active:bg-purple-500/40 dark:active:bg-purple-500/40 transition-colors"
        >
          <div className="absolute right-0.5 top-1/2 -translate-y-1/2 w-0.5 h-8 rounded-full bg-gray-300 dark:bg-gray-600 group-hover:bg-purple-400 dark:group-hover:bg-purple-500 transition-colors" />
        </div>
      )}

      {/* Expand tab — visible at left edge of content area when sidebar is collapsed */}
      {collapsed && (
        <button
          onClick={() => onCollapseChange(false)}
          title="Show sidebar"
          className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-full z-50 flex items-center justify-center w-5 h-14 rounded-r-lg bg-white/90 dark:bg-slate-800/90 border border-l-0 border-gray-200 dark:border-gray-700 text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 hover:w-7 shadow-sm transition-all duration-200"
        >
          <PanelRightOpen className="w-3.5 h-3.5 shrink-0" />
        </button>
      )}

      <div className={cn('flex flex-col w-full h-full overflow-hidden', collapsed && 'hidden')}>
        {/* Logo Header */}
        <div className="h-10 flex items-center justify-between shrink-0 relative mt-3 mb-1 px-3">
          <button
            onClick={() => router.push('/')}
            className="flex items-center gap-2 cursor-pointer rounded-lg px-1.5 -mx-1.5 py-1 -my-1 hover:bg-gray-100/80 dark:hover:bg-gray-800/60 active:scale-[0.97] transition-all duration-150"
            title={t('generation.backToHome')}
          >
            <img src="/logo-horizontal.png" alt="OpenMAIC" className="h-6" />
          </button>
          <button
            onClick={() => onCollapseChange(true)}
            className="w-7 h-7 shrink-0 rounded-lg flex items-center justify-center bg-gray-100/80 dark:bg-gray-800/80 text-gray-500 dark:text-gray-400 ring-1 ring-black/[0.04] dark:ring-white/[0.06] hover:bg-gray-200/90 dark:hover:bg-gray-700/90 hover:text-gray-700 dark:hover:text-gray-200 active:scale-90 transition-all duration-200"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* Course Week Navigator — Coursera style */}
        {courseWeeks && courseWeeks.length > 0 && (() => {
          const completedCount = courseWeeks.filter((w) => w.phase === 'completed').length;
          const progressPct = Math.round((completedCount / courseWeeks.length) * 100);
          return (
            <div className="border-b border-gray-100 dark:border-gray-800">
              {/* Course header */}
              <div className="px-4 pt-3 pb-2">
                <div className="flex items-start gap-2 mb-2">
                  <GraduationCap className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <span className="text-xs font-semibold text-gray-800 dark:text-gray-100 leading-snug line-clamp-2">
                    {courseName}
                  </span>
                </div>
                {/* Progress bar + fraction */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-red-500 dark:bg-red-400 rounded-full transition-all duration-500"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                    {completedCount}/{courseWeeks.length}
                  </span>
                </div>
              </div>

              {/* Week list */}
              <div className="pb-2">
                {courseWeeks.map((w) => (
                  <button
                    key={w.weekNum}
                    disabled={!w.stageId || w.isCurrent}
                    onClick={() => {
                      if (!w.stageId || w.isCurrent) return;
                      try {
                        const genParams = localStorage.getItem(`genParams_${w.stageId}`);
                        if (genParams) {
                          sessionStorage.setItem('generationParams', genParams);
                          localStorage.removeItem(`genParams_${w.stageId}`);
                        }
                      } catch { /* ignore */ }
                      router.push(`/classroom/${w.stageId}`);
                    }}
                    className={cn(
                      'w-full flex items-start gap-3 px-4 py-2.5 text-left transition-colors',
                      w.isCurrent
                        ? 'bg-red-50 dark:bg-red-950/30 border-l-2 border-red-500 dark:border-red-400'
                        : w.phase === 'upcoming'
                        ? 'opacity-40 cursor-default'
                        : 'hover:bg-gray-50 dark:hover:bg-gray-800/50 cursor-pointer border-l-2 border-transparent',
                    )}
                  >
                    {/* Status dot / icon */}
                    <span className="mt-0.5 shrink-0">
                      {w.phase === 'completed' ? (
                        <CheckCircle2 className="w-4 h-4 text-green-500 dark:text-green-400" />
                      ) : w.phase === 'upcoming' ? (
                        <Lock className="w-4 h-4 text-muted-foreground/40" />
                      ) : w.isCurrent ? (
                        <div className="w-4 h-4 rounded-full border-2 border-red-500 dark:border-red-400 flex items-center justify-center">
                          <div className="w-1.5 h-1.5 rounded-full bg-red-500 dark:bg-red-400" />
                        </div>
                      ) : (
                        <Circle className="w-4 h-4 text-gray-300 dark:text-gray-600" />
                      )}
                    </span>

                    {/* Week label + topic */}
                    <span className="flex flex-col min-w-0">
                      <span className={cn(
                        'text-[10px] font-semibold uppercase tracking-wide mb-0.5',
                        w.isCurrent ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground',
                      )}>
                        Week {w.weekNum}
                      </span>
                      <span className={cn(
                        'text-xs leading-snug truncate',
                        w.isCurrent
                          ? 'text-red-700 dark:text-red-300 font-medium'
                          : w.phase === 'completed'
                          ? 'text-gray-600 dark:text-gray-300'
                          : 'text-gray-700 dark:text-gray-200',
                      )}>
                        {w.topic}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Scenes label — only shown when course nav is visible */}
        {courseWeeks && courseWeeks.length > 0 && (
          <div className="px-4 pt-3 pb-1 shrink-0">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
              This week&apos;s scenes
            </span>
          </div>
        )}

        {/* Scenes List */}
        <div
          data-testid="scene-list"
          className="flex-1 overflow-y-auto overflow-x-hidden scrollbar-hide py-1"
        >
          {scenes.map((scene, index) => {
            const isActive = currentSceneId === scene.id;
            const Icon = getSceneTypeIcon(scene.type);

            return (
              <div
                key={scene.id}
                data-testid="scene-item"
                onClick={() => {
                  if (onSceneSelect) {
                    onSceneSelect(scene.id);
                  } else {
                    setCurrentSceneId(scene.id);
                  }
                }}
                className={cn(
                  'group flex items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors border-l-2',
                  isActive
                    ? 'bg-purple-50 dark:bg-purple-900/20 border-purple-500 dark:border-purple-400'
                    : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-800/50',
                )}
              >
                <Icon
                  className={cn(
                    'w-4 h-4 shrink-0',
                    isActive
                      ? 'text-purple-600 dark:text-purple-400'
                      : 'text-gray-400 dark:text-gray-500',
                  )}
                />
                <span
                  data-testid="scene-title"
                  className={cn(
                    'text-xs leading-snug',
                    isActive
                      ? 'text-purple-700 dark:text-purple-300 font-medium'
                      : 'text-gray-700 dark:text-gray-300 group-hover:text-gray-900 dark:group-hover:text-gray-100',
                  )}
                >
                  {index + 1}. {scene.title}
                </span>
              </div>
            );
          })}

          {/* Generating placeholder */}
          {generatingOutlines.length > 0 &&
            (() => {
              const outline = generatingOutlines[0];
              const isFailed = failedOutlines.some((f) => f.id === outline.id);
              const isRetrying = retryingOutlineId === outline.id;
              const isPaused = generationStatus === 'paused';
              const isActive = currentSceneId === PENDING_SCENE_ID;

              return (
                <div
                  key={`generating-${outline.id}`}
                  onClick={() => {
                    if (isFailed) return;
                    if (onSceneSelect) {
                      onSceneSelect(PENDING_SCENE_ID);
                    } else {
                      setCurrentSceneId(PENDING_SCENE_ID);
                    }
                  }}
                  className={cn(
                    'flex items-center gap-3 px-4 py-2.5 border-l-2 transition-colors',
                    isFailed
                      ? 'border-transparent cursor-default'
                      : isActive
                      ? 'bg-purple-50 dark:bg-purple-900/20 border-purple-500 dark:border-purple-400 cursor-pointer'
                      : 'border-transparent opacity-50 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50',
                  )}
                >
                  {isFailed ? (
                    <>
                      {onRetryOutline ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRetryOutline(outline.id);
                          }}
                          disabled={isRetrying}
                          className="shrink-0 p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors disabled:opacity-50"
                          title={t('generation.retryScene')}
                        >
                          <RefreshCw className={cn('w-4 h-4 text-red-500', isRetrying && 'animate-spin')} />
                        </button>
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                      )}
                      <span className="text-xs text-red-600 dark:text-red-400">
                        {isRetrying ? t('generation.retryingScene') : t('stage.generationFailed')}
                      </span>
                    </>
                  ) : (
                    <>
                      <Loader2 className={cn('w-4 h-4 shrink-0 text-gray-400 dark:text-gray-500', !isPaused && 'animate-spin')} />
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        {scenes.length + 1}. {outline.title}
                      </span>
                    </>
                  )}
                </div>
              );
            })()}
        </div>

        {/* Spacer to push toggle button area */}
        <div className="mt-auto" />
      </div>
    </div>
  );
}
