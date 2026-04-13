'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Circle,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  PlayCircle,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Trash2,
  X,
  Check,
  ArrowRight,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import type { InterviewConfig, ExpertType } from '@/app/interview/page';
import { INTERVIEW_CONFIG_KEY, EXPERTS } from '@/app/interview/page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { listStages, renameStage, deleteStageData } from '@/lib/utils/stage-storage';
import type { StageListItem } from '@/lib/utils/stage-storage';
import { db } from '@/lib/utils/database';
import type { PlaybackStateRecord, QuizResultRecord } from '@/lib/utils/database';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea as UITextarea } from '@/components/ui/textarea';

const EXPERT_DISPLAY: Record<ExpertType, { name: string; title: string }> = {
  generalist:   { name: 'Chris',    title: 'Talent Partner' },
  swe:          { name: 'Jordan',   title: 'Software Engineer' },
  ds:           { name: 'Riley',    title: 'Data Scientist' },
  cybersecurity:{ name: 'Reese',    title: 'Security Engineer' },
  pm:           { name: 'Taylor',   title: 'Product Manager' },
  ux:           { name: 'Morgan',   title: 'UX Designer' },
  marketing:    { name: 'Avery',    title: 'Marketing Manager' },
  consultant:   { name: 'Alex',     title: 'Management Consultant' },
  finance:      { name: 'Cameron',  title: 'Investment Analyst' },
  entrepreneur: { name: 'Casey',    title: 'Startup Founder' },
  sales:        { name: 'Blake',    title: 'Sales Manager' },
  research:     { name: 'Sam',      title: 'Research Scientist' },
  healthcare:   { name: 'Dr. Jamie',title: 'Physician' },
  biotech:      { name: 'Dr. Lee',  title: 'Biotech Researcher' },
  hr:           { name: 'Quinn',    title: 'HR Business Partner' },
  legal:        { name: 'Parker',   title: 'Attorney' },
  operations:   { name: 'Drew',     title: 'Operations Manager' },
};

function inferExpertType(courseName: string): ExpertType {
  const n = courseName.toLowerCase();
  if (/\b(security|cybersecurity|cryptograph|penetration|infosec|hacking|vulnerabilit)\b/.test(n)) return 'cybersecurity';
  if (/\b(machine learning|deep learning|neural|nlp|data science|statistic|regression|ml\b|artificial intelligence|data analysis)\b/.test(n)) return 'ds';
  if (/\b(software|programming|algorithm|data structure|computer science|\bcs\s*\d|web dev|javascript|python|java\b|c\+\+|operating system|database)\b/.test(n)) return 'swe';
  if (/\b(ux|ui|user experience|user interface|interaction design|usability|hci|human.computer)\b/.test(n)) return 'ux';
  if (/\b(product manage|product strategy|product design)\b/.test(n)) return 'pm';
  if (/\b(marketing|brand|advertising|campaign|growth|seo|social media|content strategy)\b/.test(n)) return 'marketing';
  if (/\b(consult|strategy|mba|business strategy)\b/.test(n)) return 'consultant';
  if (/\b(financ|investment|accounting|economics|valuation|equity|portfolio|corporate finance|\becon\s*\d)\b/.test(n)) return 'finance';
  if (/\b(entrepreneur|startup|venture|innovation|business model)\b/.test(n)) return 'entrepreneur';
  if (/\b(sales|business development|revenue|negotiation)\b/.test(n)) return 'sales';
  if (/\b(medicine|medical|clinical|health|nursing|pharmacy|anatomy|physiology|pathology|pre.med)\b/.test(n)) return 'healthcare';
  if (/\b(biotech|molecular biology|genetics|genomics|cell biology|microbiology)\b/.test(n)) return 'biotech';
  if (/\b(biochem|organic chemistry|chemistry|\bchem\s*\d|biology|\bbio\s*\d)\b/.test(n)) return 'research';
  if (/\b(law|legal|contract|constitutional|criminal|civil|tort|litigation|paralegal)\b/.test(n)) return 'legal';
  if (/\b(human resource|\bhr\b|talent|organizational behavior|leadership)\b/.test(n)) return 'hr';
  if (/\b(operations|supply chain|logistics|manufacturing|process|lean|six sigma|project manage)\b/.test(n)) return 'operations';
  if (/\b(research method|experimental|scientific writing|thesis|dissertation)\b/.test(n)) return 'research';
  return 'generalist';
}

// Stage names from course-generation follow: "CourseName — Week N: Topic"
const WEEK_PATTERN = /^(.+) — Week (\d+): (.+)$/;

interface WeekItem {
  stageId: string;
  weekNum: number;
  topic: string;
  sceneCount: number;
  createdAt: number;
  playback: { sceneIndex: number } | null;
  quizScore: { score: number; total: number } | null;
}

interface CourseGroup {
  courseName: string;
  weeks: WeekItem[];
  expanded: boolean;
}

type WeekStatus = 'done' | 'in-progress' | 'not-started';

function getWeekStatus(item: WeekItem): WeekStatus {
  if (!item.playback) return 'not-started';
  if (item.sceneCount > 0 && item.playback.sceneIndex >= item.sceneCount - 1) return 'done';
  return 'in-progress';
}

function openClassroom(stageId: string, router: ReturnType<typeof useRouter>) {
  try {
    const genParams = localStorage.getItem(`genParams_${stageId}`);
    if (genParams) {
      sessionStorage.setItem('generationParams', genParams);
      localStorage.removeItem(`genParams_${stageId}`);
    }
  } catch {
    // ignore storage errors
  }
  router.push(`/classroom/${stageId}`);
}

const QUESTION_COUNTS = [3, 5, 7] as const;
const EXPERT_GROUPS = ['General', 'Tech', 'Product & Design', 'Business', 'Research & Health', 'People & Legal'] as const;

export default function LibraryPage() {
  const router = useRouter();
  const [courses, setCourses] = useState<CourseGroup[]>([]);
  const [standalone, setStandalone] = useState<(StageListItem & { playback: { sceneIndex: number } | null })[]>([]);
  const [loading, setLoading] = useState(true);

  // Rename state
  const [renamingCourse, setRenamingCourse] = useState<string | null>(null);
  const [renamingStageId, setRenamingStageId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);

  // Delete confirm state
  const [confirmDeleteCourse, setConfirmDeleteCourse] = useState<string | null>(null);
  const [confirmDeleteStageId, setConfirmDeleteStageId] = useState<string | null>(null);

  // Context menu state (which course/stage has the menu open)
  const [openMenuCourse, setOpenMenuCourse] = useState<string | null>(null);
  const [openMenuStageId, setOpenMenuStageId] = useState<string | null>(null);

  // Interview picker dialog
  const [interviewPickerCourse, setInterviewPickerCourse] = useState<CourseGroup | null>(null);
  const [pickerTopic, setPickerTopic] = useState('');
  const [pickerExpertType, setPickerExpertType] = useState<ExpertType>('generalist');
  const [pickerQuestionCount, setPickerQuestionCount] = useState<3 | 5 | 7>(5);

  async function loadData() {
    const [stages, playbackRecords, quizRecords] = await Promise.all([
      listStages(),
      db.playbackState.toArray() as Promise<PlaybackStateRecord[]>,
      db.quizResults.toArray() as Promise<QuizResultRecord[]>,
    ]);

    const playbackMap = new Map(playbackRecords.map((r) => [r.stageId, r]));
    const quizMap = new Map(quizRecords.map((r) => [r.stageId, r]));

    const courseMap = new Map<string, WeekItem[]>();
    const standaloneStages: typeof standalone = [];

    for (const stage of stages) {
      const match = WEEK_PATTERN.exec(stage.name);
      const pb = playbackMap.get(stage.id);
      const playback = pb ? { sceneIndex: pb.sceneIndex } : null;

      if (match) {
        const [, courseName, weekNumStr, topic] = match;
        const weekNum = parseInt(weekNumStr, 10);
        const qr = quizMap.get(stage.id);
        const weekItem: WeekItem = {
          stageId: stage.id,
          weekNum,
          topic,
          sceneCount: stage.sceneCount,
          createdAt: stage.createdAt,
          playback,
          quizScore: qr ? { score: qr.score, total: qr.total } : null,
        };
        if (!courseMap.has(courseName)) courseMap.set(courseName, []);
        courseMap.get(courseName)!.push(weekItem);
      } else {
        standaloneStages.push({ ...stage, playback });
      }
    }

    const courseGroups: CourseGroup[] = Array.from(courseMap.entries()).map(
      ([courseName, weeks]) => ({
        courseName,
        weeks: weeks.sort((a, b) => a.weekNum - b.weekNum),
        expanded: true,
      }),
    );

    courseGroups.sort((a, b) => {
      const aLast = Math.max(...a.weeks.map((w) => w.createdAt));
      const bLast = Math.max(...b.weeks.map((w) => w.createdAt));
      return bLast - aLast;
    });

    setCourses(courseGroups);
    setStandalone(standaloneStages);
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus rename input when it appears
  useEffect(() => {
    if ((renamingCourse !== null || renamingStageId !== null) && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingCourse, renamingStageId]);

  // Close menus when clicking outside
  useEffect(() => {
    function handleClick() {
      setOpenMenuCourse(null);
      setOpenMenuStageId(null);
    }
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  function toggleCourse(idx: number) {
    setCourses((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, expanded: !c.expanded } : c)),
    );
  }

  function getNextWeek(course: CourseGroup): WeekItem | null {
    const inProgress = course.weeks.find((w) => getWeekStatus(w) === 'in-progress');
    if (inProgress) return inProgress;
    return course.weeks.find((w) => getWeekStatus(w) === 'not-started') ?? null;
  }

  async function handleRenameCourse(oldName: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) {
      setRenamingCourse(null);
      return;
    }
    const group = courses.find((g) => g.courseName === oldName);
    if (!group) return;
    await Promise.all(
      group.weeks.map((w) =>
        renameStage(w.stageId, `${trimmed} — Week ${w.weekNum}: ${w.topic}`),
      ),
    );
    setRenamingCourse(null);
    await loadData();
  }

  async function handleDeleteCourse(courseName: string) {
    const group = courses.find((g) => g.courseName === courseName);
    if (!group) return;
    await Promise.all(group.weeks.map((w) => deleteStageData(w.stageId)));
    setConfirmDeleteCourse(null);
    await loadData();
  }

  async function handleRenameStage(stageId: string, newName: string) {
    const trimmed = newName.trim();
    if (!trimmed) {
      setRenamingStageId(null);
      return;
    }
    await renameStage(stageId, trimmed);
    setRenamingStageId(null);
    await loadData();
  }

  async function handleDeleteStage(stageId: string) {
    await deleteStageData(stageId);
    setConfirmDeleteStageId(null);
    await loadData();
  }

  function openInterviewPicker(course: CourseGroup) {
    setInterviewPickerCourse(course);
    setPickerTopic(course.courseName);
    setPickerExpertType(inferExpertType(course.courseName));
    setPickerQuestionCount(5);
  }

  function startInterview() {
    const expert = EXPERTS.find((e) => e.type === pickerExpertType)!;
    const config: InterviewConfig = {
      topic: pickerTopic.trim() || interviewPickerCourse!.courseName,
      expertType: pickerExpertType,
      questionCount: pickerQuestionCount,
      expertName: expert.name,
      expertTitle: expert.title,
    };
    try {
      sessionStorage.setItem(INTERVIEW_CONFIG_KEY, JSON.stringify(config));
    } catch { /* ignore */ }
    router.push(`/interview/${nanoid(10)}`);
  }

  const totalCourses = courses.length;
  const totalWeeks = courses.reduce((sum, c) => sum + c.weeks.length, 0) + standalone.length;
  const completedWeeks =
    courses.reduce(
      (sum, c) => sum + c.weeks.filter((w) => getWeekStatus(w) === 'done').length,
      0,
    ) + standalone.filter((s) => s.playback && s.sceneCount > 0 && s.playback.sceneIndex >= s.sceneCount - 1).length;

  if (loading) {
    return (
      <div className="min-h-[100dvh] w-full bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900 flex items-center justify-center">
        <div className="size-6 border-2 border-red-500/30 border-t-red-500 rounded-full animate-spin" />
      </div>
    );
  }

  const isEmpty = courses.length === 0 && standalone.length === 0;

  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900 flex flex-col items-center p-4 pt-12 md:pt-16 pb-16">
      {/* Back nav */}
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
      <div className="w-full max-w-2xl mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="inline-flex items-center justify-center size-10 rounded-full bg-red-100 dark:bg-red-900/30">
            <GraduationCap className="size-5 text-red-600 dark:text-red-400" />
          </div>
          <h1 className="text-2xl font-bold">My Courses</h1>
        </div>
        {!isEmpty && (
          <p className="text-sm text-muted-foreground ml-[52px]">
            {totalCourses > 0 && `${totalCourses} course${totalCourses !== 1 ? 's' : ''} · `}
            {completedWeeks} of {totalWeeks} classroom{totalWeeks !== 1 ? 's' : ''} completed
          </p>
        )}
      </div>

      {/* Empty state */}
      {isEmpty && (
        <div className="w-full max-w-2xl flex flex-col items-center justify-center py-20 text-center space-y-4">
          <BookOpen className="size-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">No courses yet.</p>
          <p className="text-xs text-muted-foreground/60">
            Generate a classroom from the home page, or upload a syllabus to create a multi-week course.
          </p>
          <Button variant="outline" size="sm" onClick={() => router.push('/')}>
            Go to Home
          </Button>
        </div>
      )}

      {/* Course groups */}
      <div className="w-full max-w-2xl space-y-4">
        {courses.map((course, courseIdx) => {
          const done = course.weeks.filter((w) => getWeekStatus(w) === 'done').length;
          const nextWeek = getNextWeek(course);
          const allDone = done === course.weeks.length;
          const isRenamingThis = renamingCourse === course.courseName;
          const isDeletingThis = confirmDeleteCourse === course.courseName;

          return (
            <div
              key={course.courseName}
              className="rounded-xl border border-border/60 bg-white dark:bg-slate-900 overflow-hidden shadow-sm"
            >
              {/* Course header */}
              {isDeletingThis ? (
                /* Delete confirm state */
                <div className="flex items-center gap-3 p-4 bg-red-50 dark:bg-red-950/30">
                  <Trash2 className="size-4 text-red-500 shrink-0" />
                  <p className="flex-1 text-sm text-red-700 dark:text-red-300">
                    Delete &ldquo;{course.courseName}&rdquo; and all {course.weeks.length} week{course.weeks.length !== 1 ? 's' : ''}?
                  </p>
                  <button
                    onClick={() => setConfirmDeleteCourse(null)}
                    className="text-xs px-2.5 py-1 rounded-lg border border-border/60 hover:bg-muted transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleDeleteCourse(course.courseName)}
                    className="text-xs px-2.5 py-1 rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors"
                  >
                    Delete
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3 p-4">
                  {/* Name / rename input — clicking this area toggles expand */}
                  <button
                    onClick={() => {
                      if (!isRenamingThis) toggleCourse(courseIdx);
                    }}
                    className="flex-1 min-w-0 text-left flex items-center gap-2 hover:opacity-80 transition-opacity"
                  >
                    {isRenamingThis ? (
                      <input
                        ref={renameInputRef}
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleRenameCourse(course.courseName, renameValue);
                          if (e.key === 'Escape') setRenamingCourse(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 text-sm font-semibold bg-transparent border-b border-red-400 outline-none py-0.5 min-w-0"
                      />
                    ) : (
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-sm truncate">{course.courseName}</p>
                          {allDone && (
                            <span className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400">
                              Complete
                            </span>
                          )}
                          {done >= 1 && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openInterviewPicker(course);
                              }}
                              title="Practice Interview on this course"
                              className="shrink-0 flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                            >
                              <MessageCircle className="size-2.5" />
                              Interview
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {course.weeks.length} week{course.weeks.length !== 1 ? 's' : ''} ·{' '}
                          {done} of {course.weeks.length} done
                        </p>
                      </div>
                    )}
                  </button>

                  {isRenamingThis ? (
                    /* Save / cancel icons when renaming */
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleRenameCourse(course.courseName, renameValue)}
                        className="p-1 rounded hover:bg-green-100 dark:hover:bg-green-900/30 text-green-600"
                      >
                        <Check className="size-3.5" />
                      </button>
                      <button
                        onClick={() => setRenamingCourse(null)}
                        className="p-1 rounded hover:bg-muted text-muted-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Progress bar */}
                      <div className="hidden sm:block w-24 h-1.5 bg-muted rounded-full overflow-hidden shrink-0">
                        <div
                          className="h-full bg-red-500 rounded-full transition-all"
                          style={{ width: `${(done / course.weeks.length) * 100}%` }}
                        />
                      </div>

                      {/* Kebab menu */}
                      <div className="relative shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuCourse(openMenuCourse === course.courseName ? null : course.courseName);
                          }}
                          className="p-1 rounded hover:bg-muted text-muted-foreground transition-colors"
                        >
                          <MoreHorizontal className="size-4" />
                        </button>
                        {openMenuCourse === course.courseName && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-7 z-10 min-w-[150px] rounded-lg border border-border/60 bg-white dark:bg-slate-900 shadow-md py-1"
                          >
                            <button
                              onClick={() => {
                                setRenameValue(course.courseName);
                                setRenamingCourse(course.courseName);
                                setOpenMenuCourse(null);
                              }}
                              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted transition-colors text-left"
                            >
                              <Pencil className="size-3.5 text-muted-foreground" />
                              Rename
                            </button>
                            <button
                              onClick={() => {
                                setConfirmDeleteCourse(course.courseName);
                                setOpenMenuCourse(null);
                              }}
                              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 transition-colors text-left"
                            >
                              <Trash2 className="size-3.5" />
                              Delete all weeks
                            </button>
                          </div>
                        )}
                      </div>

                      {course.expanded ? (
                        <button onClick={() => toggleCourse(courseIdx)}>
                          <ChevronUp className="size-4 text-muted-foreground shrink-0" />
                        </button>
                      ) : (
                        <button onClick={() => toggleCourse(courseIdx)}>
                          <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Continue shortcut (only when collapsed and there's a next week) */}
              {!course.expanded && nextWeek && !isDeletingThis && (
                <div className="px-4 pb-3 flex items-center gap-2">
                  <button
                    onClick={() => openClassroom(nextWeek.stageId, router)}
                    className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline flex items-center gap-1"
                  >
                    <PlayCircle className="size-3.5" />
                    {getWeekStatus(nextWeek) === 'in-progress'
                      ? `Continue Week ${nextWeek.weekNum}`
                      : `Start Week ${nextWeek.weekNum}`}
                    : {nextWeek.topic}
                  </button>
                </div>
              )}

              {/* Week list */}
              {course.expanded && (
                <div className="border-t border-border/40 divide-y divide-border/30">
                  {course.weeks.map((week) => {
                    const status = getWeekStatus(week);
                    const isConfirmingDeleteThis = confirmDeleteStageId === week.stageId;

                    return (
                      <div
                        key={week.stageId}
                        className="group flex items-center gap-3 px-4 py-3"
                      >
                        {/* Status icon */}
                        <div className="shrink-0">
                          {status === 'done' && <CheckCircle2 className="size-4 text-green-500" />}
                          {status === 'in-progress' && <PlayCircle className="size-4 text-red-500" />}
                          {status === 'not-started' && <Circle className="size-4 text-muted-foreground/40" />}
                        </div>

                        {/* Week info */}
                        <div className="flex-1 min-w-0">
                          <p
                            className={cn(
                              'text-sm',
                              status === 'done' && 'text-muted-foreground line-through',
                            )}
                          >
                            <span className="text-muted-foreground mr-1.5 no-underline" style={{ textDecoration: 'none' }}>
                              Week {week.weekNum}
                            </span>
                            {week.topic}
                          </p>
                          {status === 'in-progress' && week.sceneCount > 0 && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Scene {week.playback!.sceneIndex + 1} of {week.sceneCount}
                            </p>
                          )}
                          {status === 'not-started' && (
                            <p className="text-xs text-muted-foreground/50 mt-0.5">
                              {week.sceneCount} scene{week.sceneCount !== 1 ? 's' : ''}
                            </p>
                          )}
                          {week.quizScore && (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Quiz:{' '}
                              <span className={cn(
                                'font-medium',
                                week.quizScore.score / week.quizScore.total >= 0.8
                                  ? 'text-green-600 dark:text-green-400'
                                  : week.quizScore.score / week.quizScore.total >= 0.6
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400',
                              )}>
                                {week.quizScore.score}/{week.quizScore.total}
                              </span>
                            </p>
                          )}
                        </div>

                        {isConfirmingDeleteThis ? (
                          /* Inline delete confirm for this week */
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs text-red-600 dark:text-red-400">Delete?</span>
                            <button
                              onClick={() => setConfirmDeleteStageId(null)}
                              className="text-xs px-2 py-0.5 rounded border border-border/60 hover:bg-muted transition-colors"
                            >
                              No
                            </button>
                            <button
                              onClick={() => handleDeleteStage(week.stageId)}
                              className="text-xs px-2 py-0.5 rounded bg-red-600 text-white hover:bg-red-700 transition-colors"
                            >
                              Delete
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 shrink-0">
                            {/* Delete week icon — visible on hover */}
                            <button
                              onClick={() => setConfirmDeleteStageId(week.stageId)}
                              title="Delete this week"
                              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/30 text-muted-foreground hover:text-red-500 transition-all"
                            >
                              <Trash2 className="size-3.5" />
                            </button>

                            {/* Action button */}
                            <button
                              onClick={() => openClassroom(week.stageId, router)}
                              className={cn(
                                'text-xs font-medium px-2.5 py-1 rounded-lg transition-colors',
                                status === 'done'
                                  ? 'text-muted-foreground hover:text-foreground hover:bg-muted'
                                  : status === 'in-progress'
                                  ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40'
                                  : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground',
                              )}
                            >
                              {status === 'done' ? 'Review' : status === 'in-progress' ? 'Continue' : 'Start'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Standalone classrooms */}
        {standalone.length > 0 && (
          <div className="mt-2">
            {courses.length > 0 && (
              <p className="text-xs font-medium text-muted-foreground/60 uppercase tracking-wider mb-3 px-1">
                Standalone Classrooms
              </p>
            )}
            <div className="rounded-xl border border-border/60 bg-white dark:bg-slate-900 overflow-hidden shadow-sm divide-y divide-border/30">
              {standalone.map((stage) => {
                const isDone =
                  stage.playback !== null &&
                  stage.sceneCount > 0 &&
                  stage.playback.sceneIndex >= stage.sceneCount - 1;
                const isInProgress = stage.playback !== null && !isDone;
                const status: WeekStatus = isDone ? 'done' : isInProgress ? 'in-progress' : 'not-started';
                const isRenamingThis = renamingStageId === stage.id;
                const isDeletingThis = confirmDeleteStageId === stage.id;

                return (
                  <div key={stage.id} className="group flex items-center gap-3 px-4 py-3">
                    <div className="shrink-0">
                      {status === 'done' && <CheckCircle2 className="size-4 text-green-500" />}
                      {status === 'in-progress' && <PlayCircle className="size-4 text-red-500" />}
                      {status === 'not-started' && <Circle className="size-4 text-muted-foreground/40" />}
                    </div>

                    <div className="flex-1 min-w-0">
                      {isRenamingThis ? (
                        <input
                          ref={renameInputRef}
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameStage(stage.id, renameValue);
                            if (e.key === 'Escape') setRenamingStageId(null);
                          }}
                          className="w-full text-sm bg-transparent border-b border-red-400 outline-none py-0.5"
                        />
                      ) : (
                        <p className={cn('text-sm truncate', status === 'done' && 'text-muted-foreground line-through')}>
                          {stage.name}
                        </p>
                      )}
                      {status === 'in-progress' && stage.sceneCount > 0 && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Scene {stage.playback!.sceneIndex + 1} of {stage.sceneCount}
                        </p>
                      )}
                    </div>

                    {isRenamingThis ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => handleRenameStage(stage.id, renameValue)}
                          className="p-1 rounded hover:bg-green-100 dark:hover:bg-green-900/30 text-green-600"
                        >
                          <Check className="size-3.5" />
                        </button>
                        <button
                          onClick={() => setRenamingStageId(null)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ) : isDeletingThis ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs text-red-600 dark:text-red-400">Delete?</span>
                        <button
                          onClick={() => setConfirmDeleteStageId(null)}
                          className="text-xs px-2 py-0.5 rounded border border-border/60 hover:bg-muted transition-colors"
                        >
                          No
                        </button>
                        <button
                          onClick={() => handleDeleteStage(stage.id)}
                          className="text-xs px-2 py-0.5 rounded bg-red-600 text-white hover:bg-red-700 transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Kebab menu for standalone */}
                        <div className="relative">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuStageId(openMenuStageId === stage.id ? null : stage.id);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-muted text-muted-foreground transition-all"
                          >
                            <MoreHorizontal className="size-4" />
                          </button>
                          {openMenuStageId === stage.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-7 z-10 min-w-[130px] rounded-lg border border-border/60 bg-white dark:bg-slate-900 shadow-md py-1"
                            >
                              <button
                                onClick={() => {
                                  setRenameValue(stage.name);
                                  setRenamingStageId(stage.id);
                                  setOpenMenuStageId(null);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted transition-colors text-left"
                              >
                                <Pencil className="size-3.5 text-muted-foreground" />
                                Rename
                              </button>
                              <button
                                onClick={() => {
                                  setConfirmDeleteStageId(stage.id);
                                  setOpenMenuStageId(null);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 transition-colors text-left"
                              >
                                <Trash2 className="size-3.5" />
                                Delete
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => openClassroom(stage.id, router)}
                          className={cn(
                            'text-xs font-medium px-2.5 py-1 rounded-lg transition-colors',
                            status === 'done'
                              ? 'text-muted-foreground hover:text-foreground hover:bg-muted'
                              : status === 'in-progress'
                              ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40'
                              : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground',
                          )}
                        >
                          {status === 'done' ? 'Review' : status === 'in-progress' ? 'Continue' : 'Open'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Interview Picker Dialog */}
      <Dialog open={interviewPickerCourse !== null} onOpenChange={(open) => { if (!open) setInterviewPickerCourse(null); }}>
        <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Practice Interview</DialogTitle>
          </DialogHeader>

          <div className="space-y-5 mt-2">
            {/* Topic */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Topic</label>
              <UITextarea
                value={pickerTopic}
                onChange={(e) => setPickerTopic(e.target.value)}
                rows={2}
                className="resize-none text-sm"
              />
            </div>

            {/* Expert picker */}
            <div className="space-y-3">
              <label className="text-sm font-medium">Interviewer</label>
              {EXPERT_GROUPS.map((group) => (
                <div key={group}>
                  <p className="text-xs font-medium text-muted-foreground/60 uppercase tracking-wider mb-1.5">{group}</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {EXPERTS.filter((e) => e.group === group).map((expert) => (
                      <button
                        key={expert.type}
                        onClick={() => setPickerExpertType(expert.type)}
                        className={cn(
                          'flex items-start gap-2 p-2 rounded-lg border text-left transition-all',
                          pickerExpertType === expert.type
                            ? 'border-red-500 bg-red-50 dark:bg-red-900/20'
                            : 'border-border/60 bg-white dark:bg-slate-900 hover:border-border hover:bg-muted/30',
                        )}
                      >
                        <span className={cn('mt-0.5 shrink-0', expert.color)}>{expert.icon}</span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold leading-tight truncate">{expert.name}</p>
                          <p className="text-[10px] text-muted-foreground leading-tight truncate">{expert.title}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {/* Selected description */}
              {(() => {
                const selected = EXPERTS.find((e) => e.type === pickerExpertType);
                return selected ? (
                  <p className="text-xs text-muted-foreground pl-0.5">
                    <span className={cn('font-medium', selected.color)}>{selected.name}</span> · {selected.description}
                  </p>
                ) : null;
              })()}
            </div>

            {/* Question count */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Questions</label>
              <div className="flex gap-2">
                {QUESTION_COUNTS.map((n) => (
                  <button
                    key={n}
                    onClick={() => setPickerQuestionCount(n)}
                    className={cn(
                      'flex-1 py-1.5 rounded-lg text-sm font-medium border transition-all',
                      pickerQuestionCount === n
                        ? 'bg-red-600 text-white border-red-600'
                        : 'bg-white dark:bg-slate-900 border-border/60 text-muted-foreground hover:border-border hover:text-foreground',
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {pickerQuestionCount === 3 ? '~10 min' : pickerQuestionCount === 5 ? '~15–20 min' : '~25–30 min'}
              </p>
            </div>

            <Button onClick={startInterview} className="w-full" disabled={!pickerTopic.trim()}>
              Start Interview
              <ArrowRight className="size-4 ml-2" />
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
