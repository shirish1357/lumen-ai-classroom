'use client';

import { useState, useEffect, useRef } from 'react';
import { GraduationCap, X, Search, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { loadPrograms, searchPrograms, buildProgramContext } from '@/lib/data/programs';
import type { Program } from '@/lib/data/programs';

interface ProgramPickerProps {
  selectedProgram: Program | null;
  onSelect: (program: Program | null, context: string | null) => void;
}

const DEGREE_BADGE_COLORS: Record<string, string> = {
  'Bachelor': 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  'Master': 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
  'Doctor': 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  'Graduate Certificate': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  'Undergraduate Certificate': 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  'Minor': 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
};

function degreeBadgeClass(degreeType: string): string {
  for (const [key, cls] of Object.entries(DEGREE_BADGE_COLORS)) {
    if (degreeType.startsWith(key)) return cls;
  }
  return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400';
}

function shortDegree(degreeType: string): string {
  const map: Record<string, string> = {
    'Bachelor of Arts/Bachelor of Science': 'BA/BS',
    'Bachelor of Science': 'BS',
    'Bachelor of Arts': 'BA',
    'Bachelor of Fine Arts': 'BFA',
    'Master of Science': 'MS',
    'Master of Arts': 'MA',
    'Master of Arts/Master of Science': 'MA/MS',
    'Doctor of Philosophy': 'PhD',
    'Graduate Certificate': 'Grad Cert',
    'Undergraduate Certificate': 'UG Cert',
    'Minor': 'Minor',
  };
  return map[degreeType] ?? degreeType.split(' ').slice(0, 2).join(' ');
}

export function ProgramPicker({ selectedProgram, onSelect }: ProgramPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [programs, setPrograms] = useState<Program[]>([]);
  const [results, setResults] = useState<Program[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Load catalog once
  useEffect(() => {
    if (programs.length > 0) return;
    setLoading(true);
    loadPrograms().then((data) => {
      setPrograms(data);
      setResults(data.slice(0, 20));
      setLoading(false);
    });
  }, []);

  // Search on query change
  useEffect(() => {
    if (programs.length === 0) return;
    setResults(searchPrograms(programs, query, 30));
  }, [query, programs]);

  // Focus input when popover opens
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
    }
  }, [open]);

  function handleSelect(program: Program) {
    onSelect(program, buildProgramContext(program));
    setOpen(false);
  }

  function handleClear(e: React.MouseEvent) {
    e.stopPropagation();
    onSelect(null, null);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            {selectedProgram ? (
              <button
                type="button"
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                  'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100',
                  'dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/50 dark:hover:bg-red-900/40',
                )}
              >
                <GraduationCap className="size-3 shrink-0" />
                <span className="max-w-[140px] truncate">{selectedProgram.name}</span>
                <span className="opacity-60 text-[10px]">{shortDegree(selectedProgram.degree_type)}</span>
                <X
                  className="size-3 shrink-0 opacity-50 hover:opacity-100"
                  onClick={handleClear}
                />
              </button>
            ) : (
              <button
                type="button"
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors',
                  'text-muted-foreground hover:text-foreground hover:bg-muted/60 border border-transparent hover:border-border/50',
                )}
              >
                <GraduationCap className="size-3.5" />
                Program
                <ChevronDown className="size-3 opacity-50" />
              </button>
            )}
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          {selectedProgram
            ? 'Change or remove program context'
            : 'Add program context (optional — skip for self-directed topics)'}
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        className="w-[380px] p-0 shadow-xl"
        align="start"
        side="top"
        sideOffset={8}
      >
        {/* Search header */}
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border">
          <Search className="size-3.5 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search programs or course codes..."
            className="flex-1 text-sm bg-transparent outline-none placeholder:text-muted-foreground/50"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')}>
              <X className="size-3.5 text-muted-foreground hover:text-foreground" />
            </button>
          )}
        </div>

        {/* Results */}
        <div className="max-h-[320px] overflow-y-auto">
          {loading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Loading catalog...
            </div>
          ) : results.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No programs found
            </div>
          ) : (
            <div className="py-1">
              {results.map((program, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSelect(program)}
                  className={cn(
                    'w-full flex items-start gap-3 px-3 py-2.5 text-left transition-colors',
                    'hover:bg-accent',
                    selectedProgram?.name === program.name &&
                      selectedProgram?.degree_type === program.degree_type &&
                      'bg-accent',
                  )}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{program.name}</p>
                    {program.required_courses.length > 0 && (
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {program.required_courses.slice(0, 3).map(c => c.split(' - ')[0]).join(' · ')}
                        {program.required_courses.length > 3 && ` +${program.required_courses.length - 3}`}
                      </p>
                    )}
                  </div>
                  <span className={cn(
                    'shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded mt-0.5',
                    degreeBadgeClass(program.degree_type),
                  )}>
                    {shortDegree(program.degree_type)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-2 border-t border-border text-[10px] text-muted-foreground/60">
          {programs.length} ULI programs · {results.length} shown
        </div>
      </PopoverContent>
    </Popover>
  );
}
