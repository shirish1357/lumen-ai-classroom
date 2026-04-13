'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BarChart2,
  Brain,
  Briefcase,
  Code2,
  FlaskConical,
  Gavel,
  Handshake,
  HeartPulse,
  Lightbulb,
  Microscope,
  Paintbrush,
  Rocket,
  Settings2,
  Shield,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea as UITextarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { nanoid } from 'nanoid';

export type ExpertType =
  | 'generalist'
  | 'swe' | 'ds' | 'cybersecurity'
  | 'pm' | 'ux' | 'marketing'
  | 'consultant' | 'finance' | 'entrepreneur' | 'sales'
  | 'research' | 'healthcare' | 'biotech'
  | 'hr' | 'legal' | 'operations';

export interface InterviewConfig {
  topic: string;
  expertType: ExpertType;
  questionCount: number;
  expertName: string;
  expertTitle: string;
}

export const INTERVIEW_CONFIG_KEY = 'interviewConfig';

export const EXPERTS: {
  type: ExpertType;
  name: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  color: string;
  group: string;
}[] = [
  // General
  { type: 'generalist', name: 'Chris', title: 'Talent Partner', description: 'Any topic — communication, problem-solving, adaptability', icon: <Briefcase className="size-4" />, color: 'text-neutral-600 dark:text-neutral-400', group: 'General' },
  // Tech
  { type: 'swe', name: 'Jordan', title: 'Software Engineer', description: 'System design, algorithms, engineering tradeoffs', icon: <Code2 className="size-4" />, color: 'text-blue-600 dark:text-blue-400', group: 'Tech' },
  { type: 'ds', name: 'Riley', title: 'Data Scientist', description: 'ML concepts, model evaluation, statistics', icon: <Brain className="size-4" />, color: 'text-emerald-600 dark:text-emerald-400', group: 'Tech' },
  { type: 'cybersecurity', name: 'Reese', title: 'Security Engineer', description: 'Threat modeling, incident response, security architecture', icon: <Shield className="size-4" />, color: 'text-rose-600 dark:text-rose-400', group: 'Tech' },
  // Product & Design
  { type: 'pm', name: 'Taylor', title: 'Product Manager', description: 'Product thinking, metrics, prioritization', icon: <BarChart2 className="size-4" />, color: 'text-violet-600 dark:text-violet-400', group: 'Product & Design' },
  { type: 'ux', name: 'Morgan', title: 'UX Designer', description: 'Design process, user research, critique', icon: <Paintbrush className="size-4" />, color: 'text-pink-600 dark:text-pink-400', group: 'Product & Design' },
  { type: 'marketing', name: 'Avery', title: 'Marketing Manager', description: 'Campaign strategy, growth, brand metrics', icon: <Target className="size-4" />, color: 'text-orange-600 dark:text-orange-400', group: 'Product & Design' },
  // Business
  { type: 'consultant', name: 'Alex', title: 'Consultant', description: 'Case interviews, MECE, business frameworks', icon: <Lightbulb className="size-4" />, color: 'text-amber-600 dark:text-amber-400', group: 'Business' },
  { type: 'finance', name: 'Cameron', title: 'Investment Analyst', description: 'Valuation, financial modeling, market analysis', icon: <TrendingUp className="size-4" />, color: 'text-green-600 dark:text-green-400', group: 'Business' },
  { type: 'entrepreneur', name: 'Casey', title: 'Startup Founder', description: 'Pitch, market validation, business model', icon: <Rocket className="size-4" />, color: 'text-yellow-600 dark:text-yellow-500', group: 'Business' },
  { type: 'sales', name: 'Blake', title: 'Sales Manager', description: 'Objection handling, pipeline, discovery calls', icon: <Handshake className="size-4" />, color: 'text-cyan-600 dark:text-cyan-400', group: 'Business' },
  // Research & Health
  { type: 'research', name: 'Sam', title: 'Research Scientist', description: 'Experimental design, methodology, publications', icon: <FlaskConical className="size-4" />, color: 'text-indigo-600 dark:text-indigo-400', group: 'Research & Health' },
  { type: 'healthcare', name: 'Dr. Jamie', title: 'Physician', description: 'Clinical reasoning, differential diagnosis, ethics', icon: <HeartPulse className="size-4" />, color: 'text-teal-600 dark:text-teal-400', group: 'Research & Health' },
  { type: 'biotech', name: 'Dr. Lee', title: 'Biotech Researcher', description: 'Lab techniques, drug development, regulatory', icon: <Microscope className="size-4" />, color: 'text-sky-600 dark:text-sky-400', group: 'Research & Health' },
  // People & Legal
  { type: 'hr', name: 'Quinn', title: 'HR Business Partner', description: 'Behavioral competencies, culture, leadership', icon: <Users className="size-4" />, color: 'text-purple-600 dark:text-purple-400', group: 'People & Legal' },
  { type: 'legal', name: 'Parker', title: 'Attorney', description: 'Legal reasoning, issue spotting, hypotheticals', icon: <Gavel className="size-4" />, color: 'text-slate-600 dark:text-slate-400', group: 'People & Legal' },
  { type: 'operations', name: 'Drew', title: 'Operations Manager', description: 'Process optimization, supply chain, Six Sigma', icon: <Settings2 className="size-4" />, color: 'text-gray-600 dark:text-gray-400', group: 'People & Legal' },
];

const QUESTION_COUNTS = [3, 5, 7] as const;

export default function InterviewSetupPage() {
  const router = useRouter();
  const [topic, setTopic] = useState('');
  const [expertType, setExpertType] = useState<ExpertType>('generalist');
  const [questionCount, setQuestionCount] = useState<3 | 5 | 7>(5);

  function handleStart() {
    if (!topic.trim()) return;

    const expert = EXPERTS.find((e) => e.type === expertType)!;
    const config: InterviewConfig = {
      topic: topic.trim(),
      expertType,
      questionCount,
      expertName: expert.name,
      expertTitle: expert.title,
    };

    try {
      sessionStorage.setItem(INTERVIEW_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // ignore storage errors
    }

    router.push(`/interview/${nanoid(10)}`);
  }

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
        <h1 className="text-2xl font-bold mb-1">Practice Interview</h1>
        <p className="text-sm text-muted-foreground">
          An industry expert will ask questions and evaluate your answers.
        </p>
      </div>

      <div className="w-full max-w-2xl space-y-6">
        {/* Topic */}
        <div className="space-y-2">
          <label className="text-sm font-medium">What topic would you like to be interviewed on?</label>
          <UITextarea
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Data structures for CS 3500, React hooks, Machine learning fundamentals, Product strategy for a social app..."
            rows={3}
            className="resize-none"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleStart();
            }}
          />
        </div>

        {/* Expert type — grouped */}
        <div className="space-y-3">
          <label className="text-sm font-medium">Choose your interviewer</label>
          {(['General', 'Tech', 'Product & Design', 'Business', 'Research & Health', 'People & Legal'] as const).map((group) => (
            <div key={group}>
              <p className="text-xs font-medium text-muted-foreground/60 uppercase tracking-wider mb-2">{group}</p>
              <div className="grid grid-cols-3 gap-2">
                {EXPERTS.filter((e) => e.group === group).map((expert) => (
                  <button
                    key={expert.type}
                    onClick={() => setExpertType(expert.type)}
                    className={cn(
                      'flex items-start gap-2 p-2.5 rounded-xl border text-left transition-all',
                      expertType === expert.type
                        ? 'border-red-500 bg-red-50 dark:bg-red-900/20'
                        : 'border-border/60 bg-white dark:bg-slate-900 hover:border-border hover:bg-muted/30',
                    )}
                  >
                    <span className={cn('mt-0.5 shrink-0', expert.color)}>{expert.icon}</span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold leading-tight truncate">{expert.name}</p>
                      <p className="text-[11px] text-muted-foreground leading-tight truncate">{expert.title}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {/* Selected expert description */}
          {(() => {
            const selected = EXPERTS.find((e) => e.type === expertType);
            return selected ? (
              <p className="text-xs text-muted-foreground pl-1">
                <span className={cn('font-medium', selected.color)}>{selected.name}</span> · {selected.description}
              </p>
            ) : null;
          })()}
        </div>

        {/* Question count */}
        <div className="space-y-2">
          <label className="text-sm font-medium">How many questions?</label>
          <div className="flex gap-2">
            {QUESTION_COUNTS.map((n) => (
              <button
                key={n}
                onClick={() => setQuestionCount(n)}
                className={cn(
                  'flex-1 py-2 rounded-lg text-sm font-medium border transition-all',
                  questionCount === n
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-white dark:bg-slate-900 border-border/60 text-muted-foreground hover:border-border hover:text-foreground',
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {questionCount === 3 ? '~10 min' : questionCount === 5 ? '~15–20 min' : '~25–30 min'}
          </p>
        </div>

        {/* Start button */}
        <Button
          onClick={handleStart}
          disabled={!topic.trim()}
          className="w-full"
          size="lg"
        >
          Start Interview
          <ArrowRight className="size-4 ml-2" />
        </Button>
      </div>
    </div>
  );
}
