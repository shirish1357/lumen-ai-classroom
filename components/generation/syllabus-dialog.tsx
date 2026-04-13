'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Upload,
  Trash2,
  Loader2,
  ChevronDown,
  ChevronUp,
  GripVertical,
  AlertCircle,
  Plus,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getCurrentModelConfig } from '@/lib/utils/model-config';
import { useSettingsStore } from '@/lib/store/settings';
import { nanoid } from 'nanoid';
import type { SyllabusWeek, CoursePlan } from '@/lib/types/syllabus';
import { COURSE_PLAN_STORAGE_KEY } from '@/lib/types/syllabus';

type Step = 'upload' | 'analyzing' | 'review';

interface SyllabusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  topic?: string;
  language: 'zh-CN' | 'en-US';
  programContext?: string | null;
}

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

export function SyllabusDialog({ open, onOpenChange, topic: _topic, language, programContext }: SyllabusDialogProps) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('upload');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [courseName, setCourseName] = useState('');
  const [weeks, setWeeks] = useState<SyllabusWeek[]>([]);
  const [expandedWeek, setExpandedWeek] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setStep('upload');
    setPdfFile(null);
    setError(null);
    setCourseName('');
    setWeeks([]);
    setExpandedWeek(null);
  }

  function handleClose() {
    reset();
    onOpenChange(false);
  }

  function handleFileSelect(file: File) {
    if (file.type !== 'application/pdf') {
      setError('Please upload a PDF file.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError('File too large (max 50 MB).');
      return;
    }
    setError(null);
    setPdfFile(file);
  }

  async function handleAnalyzePdf() {
    if (!pdfFile) return;
    setStep('analyzing');
    setError(null);

    try {
      const settings = useSettingsStore.getState();
      const pdfProviderId = settings.pdfProviderId || 'unpdf';
      const pdfCfg = settings.pdfProvidersConfig?.[pdfProviderId];

      const formData = new FormData();
      formData.append('pdf', pdfFile);
      formData.append('providerId', pdfProviderId);
      if (pdfCfg?.apiKey) formData.append('apiKey', pdfCfg.apiKey);
      if (pdfCfg?.baseUrl) formData.append('baseUrl', pdfCfg.baseUrl);

      const parseResp = await fetch('/api/parse-pdf', { method: 'POST', body: formData });
      if (!parseResp.ok) {
        const d = await parseResp.json().catch(() => ({ error: 'PDF parsing failed' }));
        throw new Error(d.error || 'Failed to parse PDF');
      }
      const parseData = await parseResp.json();
      if (!parseData.success || !parseData.data?.text) {
        throw new Error('Could not extract text from this PDF.');
      }

      const syllabusResp = await fetch('/api/parse-syllabus', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({ syllabusText: parseData.data.text }),
      });
      if (!syllabusResp.ok) {
        const d = await syllabusResp.json().catch(() => ({ error: 'Syllabus analysis failed' }));
        throw new Error(d.error || 'Failed to analyze syllabus');
      }
      const syllabusData = await syllabusResp.json();
      if (!syllabusData.success || !syllabusData.data?.weeks?.length) {
        throw new Error('Could not extract course structure from this PDF.');
      }

      setCourseName(syllabusData.data.courseName || pdfFile.name.replace(/\.pdf$/i, ''));
      setWeeks(syllabusData.data.weeks);
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred. Please try again.');
      setStep('upload');
    }
  }

  function addWeek() {
    setWeeks((prev) => {
      const nextNum = prev.length > 0 ? Math.max(...prev.map((w) => w.week)) + 1 : 1;
      return [...prev, { week: nextNum, topic: '' }];
    });
  }

  function removeWeek(weekNum: number) {
    setWeeks((prev) => prev.filter((w) => w.week !== weekNum));
  }

  function updateWeekTopic(weekNum: number, topic: string) {
    setWeeks((prev) => prev.map((w) => (w.week === weekNum ? { ...w, topic } : w)));
  }

  function updateWeekDescription(weekNum: number, description: string) {
    setWeeks((prev) => prev.map((w) => (w.week === weekNum ? { ...w, description } : w)));
  }

  function handleGenerate() {
    const filledWeeks = weeks.filter((w) => w.topic.trim());
    if (!filledWeeks.length) return;

    const plan: CoursePlan = {
      id: nanoid(),
      courseName: courseName.trim() || 'My Course',
      weeks: filledWeeks.map((w, i) => ({ ...w, week: i + 1 })),
      language,
      programContext: programContext || undefined,
    };

    try {
      localStorage.setItem(COURSE_PLAN_STORAGE_KEY, JSON.stringify(plan));
    } catch {
      setError('Could not save course plan. Please check your browser storage settings.');
      return;
    }

    handleClose();
    router.push('/course-generation');
  }

  const filledWeekCount = weeks.filter((w) => w.topic.trim()).length;
  const canGenerate = filledWeekCount > 0 && courseName.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="size-4 text-red-600 dark:text-red-400" />
            Import Syllabus PDF
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto">

          {/* Upload */}
          {step === 'upload' && (
            <div className="p-6 space-y-4">
              <p className="text-sm text-muted-foreground">
                Upload a syllabus PDF — Lumen will extract the week-by-week topics automatically.
              </p>

              <div className={cn(
                'rounded-xl border-2 transition-all',
                isDragging ? 'border-slate-400 bg-slate-50 dark:bg-slate-800/30' : 'border-dashed border-muted-foreground/20',
              )}>
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelect(f);
                    e.target.value = '';
                  }}
                />
                <div
                  className="p-6 flex flex-col items-center gap-3 cursor-pointer text-center"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleFileSelect(f);
                  }}
                >
                  <div className="size-10 rounded-lg bg-muted flex items-center justify-center">
                    <Upload className="size-4 text-muted-foreground" />
                  </div>
                  {pdfFile ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{pdfFile.name}</span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setPdfFile(null); }}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div>
                      <p className="text-sm font-medium">Drop PDF here or click to browse</p>
                      <p className="text-xs text-muted-foreground mt-0.5">Max 50 MB</p>
                    </div>
                  )}
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          )}

          {/* Analyzing */}
          {step === 'analyzing' && (
            <div className="p-8 flex flex-col items-center gap-4 text-center">
              <div className="size-14 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                <Loader2 className="size-7 text-red-600 dark:text-red-400 animate-spin" />
              </div>
              <div>
                <p className="font-medium">Analyzing syllabus...</p>
                <p className="text-sm text-muted-foreground mt-1">Extracting weekly topics with AI</p>
              </div>
            </div>
          )}

          {/* Review */}
          {step === 'review' && (
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5 block">
                  Course Name
                </label>
                <input
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  autoFocus
                  className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  placeholder="e.g. Introduction to Machine Learning"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    {weeks.length} {weeks.length === 1 ? 'Week' : 'Weeks'}
                  </label>
                  <span className="text-xs text-muted-foreground">Edit topics below</span>
                </div>

                <div className="space-y-1.5 max-h-[280px] overflow-y-auto pr-1">
                  {weeks.map((week, idx) => (
                    <div key={week.week} className="rounded-lg border border-border bg-background">
                      <div className="flex items-center gap-2 px-3 py-2">
                        <GripVertical className="size-3.5 text-muted-foreground/30 shrink-0" />
                        <span className="text-xs text-muted-foreground shrink-0 w-12">
                          Week {idx + 1}
                        </span>
                        <input
                          value={week.topic}
                          onChange={(e) => updateWeekTopic(week.week, e.target.value)}
                          className="flex-1 text-sm bg-transparent outline-none min-w-0"
                          placeholder="Week topic"
                        />
                        <button
                          type="button"
                          onClick={() => setExpandedWeek(expandedWeek === week.week ? null : week.week)}
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                        >
                          {expandedWeek === week.week ? (
                            <ChevronUp className="size-3.5" />
                          ) : (
                            <ChevronDown className="size-3.5 opacity-40" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeWeek(week.week)}
                          className="shrink-0 text-muted-foreground hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      {expandedWeek === week.week && (
                        <div className="px-3 pb-2">
                          <input
                            value={week.description || ''}
                            onChange={(e) => updateWeekDescription(week.week, e.target.value)}
                            className="w-full text-xs bg-muted/40 rounded px-2 py-1.5 outline-none focus:ring-1 focus:ring-red-500/30 placeholder:text-muted-foreground/50"
                            placeholder="Optional: brief description of what's covered this week"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={addWeek}
                  className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-border py-2 text-xs text-muted-foreground hover:text-foreground hover:border-border/80 transition-colors"
                >
                  <Plus className="size-3.5" />
                  Add week
                </button>
              </div>

              <p className="text-xs text-muted-foreground">
                {filledWeekCount > 0
                  ? `${filledWeekCount} classroom${filledWeekCount !== 1 ? 's' : ''} will be generated using your current AI agents and settings.`
                  : 'Fill in at least one week topic to continue.'}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t shrink-0 flex items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={handleClose}>
            Cancel
          </Button>

          {step === 'upload' && (
            <Button
              size="sm"
              disabled={!pdfFile}
              onClick={handleAnalyzePdf}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <BookOpen className="size-3.5 mr-1.5" />
              Analyze Syllabus
            </Button>
          )}

          {step === 'review' && (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => { setStep('upload'); setError(null); }}>
                Back
              </Button>
              <Button
                size="sm"
                disabled={!canGenerate}
                onClick={handleGenerate}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Generate {filledWeekCount > 0 ? `${filledWeekCount} ` : ''}Classroom{filledWeekCount !== 1 ? 's' : ''}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
