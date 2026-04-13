'use client';

/**
 * SourcePanel — NotebookLM-style multi-source input.
 *
 * Supports:
 *  - URLs (fetched server-side, HTML stripped to text)
 *  - PDFs (stored via storePdfBlob, processed in generation pipeline)
 *  - Images (base64 inline, sent as vision context)
 *  - Plain text (direct paste)
 */

import { useState, useRef, useCallback } from 'react';
import {
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Plus,
  Text,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Check,
  BookOpen,
  RefreshCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { createLogger } from '@/lib/logger';

const log = createLogger('SourcePanel');

// ─── Types ───────────────────────────────────────────────────────────────────

export type SourceType = 'url' | 'pdf' | 'image' | 'text';

export interface Source {
  id: string;
  type: SourceType;
  title: string;
  /** Extracted text content (for URL / text sources) */
  text?: string;
  /** For PDFs: the File object (processed during generation) */
  file?: File;
  /** For images: base64 data URL */
  imageData?: string;
  /** Original URL (for url type) */
  url?: string;
  charCount: number;
  status: 'fetching' | 'ready' | 'error';
  error?: string;
}

export interface SourcePanelProps {
  sources: Source[];
  onSourcesChange: (sources: Source[]) => void;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const MAX_TOTAL_CHARS = 120_000;
const MAX_TEXT_CHARS = 20_000;
const MAX_IMAGE_SIZE_MB = 5;
const MAX_PDF_SIZE_MB = 50;

const SOURCE_ICONS: Record<SourceType, React.ComponentType<{ className?: string }>> = {
  url: Globe,
  pdf: FileText,
  image: ImageIcon,
  text: Text,
};

const SOURCE_COLORS: Record<SourceType, string> = {
  url: 'text-blue-500 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/30',
  pdf: 'text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-950/30',
  image: 'text-emerald-500 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30',
  text: 'text-amber-500 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function nanoid() {
  return `src-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatChars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k chars`;
  return `${n} chars`;
}

function totalChars(sources: Source[]): number {
  return sources.filter((s) => s.status === 'ready').reduce((sum, s) => sum + s.charCount, 0);
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function TokenBudgetBar({ sources }: { sources: Source[] }) {
  const used = totalChars(sources);
  const pct = Math.min(100, (used / MAX_TOTAL_CHARS) * 100);
  const isWarning = pct > 80;
  const isCritical = pct > 95;

  if (sources.length === 0) return null;

  return (
    <div className="flex items-center gap-2 mt-2 px-1">
      <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
        <motion.div
          className={cn(
            'h-full rounded-full transition-colors',
            isCritical
              ? 'bg-red-500'
              : isWarning
                ? 'bg-amber-500'
                : 'bg-violet-500',
          )}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        />
      </div>
      <span
        className={cn(
          'text-[10px] shrink-0 tabular-nums',
          isCritical
            ? 'text-red-500'
            : isWarning
              ? 'text-amber-500'
              : 'text-muted-foreground/60',
        )}
      >
        {formatChars(used)} / {formatChars(MAX_TOTAL_CHARS)}
      </span>
    </div>
  );
}

function SourceCard({
  source,
  onRemove,
  onRefetch,
}: {
  source: Source;
  onRemove: (id: string) => void;
  onRefetch?: (id: string) => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const Icon = SOURCE_ICONS[source.type];
  const canRefetch = source.type === 'url' && !!source.url;
  const canPreview = source.status === 'ready' && !!source.text;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: -20, scale: 0.95 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={cn(
        'group rounded-xl border transition-all',
        source.status === 'error'
          ? 'border-red-200/60 dark:border-red-800/40 bg-red-50/50 dark:bg-red-950/20'
          : 'border-border/50 bg-card hover:border-border hover:shadow-sm',
      )}
    >
      {/* Main row */}
      <div className="flex items-start gap-2.5 p-2.5">
        {/* Icon */}
        <div
          className={cn(
            'mt-0.5 size-7 rounded-lg flex items-center justify-center shrink-0',
            SOURCE_COLORS[source.type],
          )}
        >
          {source.status === 'fetching' ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : source.status === 'error' ? (
            <AlertCircle className="size-3.5 text-red-500" />
          ) : (
            <Icon className="size-3.5" />
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium truncate leading-tight">{source.title}</p>
          {source.status === 'error' ? (
            <p className="text-[10px] text-red-500 mt-0.5 line-clamp-2">{source.error}</p>
          ) : source.status === 'fetching' ? (
            <p className="text-[10px] text-muted-foreground/60 mt-0.5">Fetching content...</p>
          ) : (
            <p className="text-[10px] text-muted-foreground/60 mt-0.5">
              {source.type === 'pdf'
                ? 'PDF document'
                : source.type === 'image'
                  ? 'Image'
                  : formatChars(source.charCount)}
            </p>
          )}
          {source.url && (
            <p className="text-[10px] text-muted-foreground/40 truncate mt-0.5">{source.url}</p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {canPreview && (
            <button
              onClick={() => setPreviewOpen((v) => !v)}
              className="size-5 rounded-md flex items-center justify-center text-muted-foreground/50 hover:text-foreground hover:bg-muted/60 transition-colors opacity-0 group-hover:opacity-100"
              title={previewOpen ? 'Hide preview' : 'Preview extracted text'}
            >
              {previewOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
          )}
          {canRefetch && (
            <button
              onClick={() => onRefetch?.(source.id)}
              disabled={source.status === 'fetching'}
              className="size-5 rounded-md flex items-center justify-center text-muted-foreground/50 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors opacity-0 group-hover:opacity-100 disabled:opacity-30 disabled:cursor-not-allowed"
              title="Re-fetch content"
            >
              <RefreshCw className="size-3" />
            </button>
          )}
          <button
            onClick={() => onRemove(source.id)}
            className="size-5 rounded-md flex items-center justify-center text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 transition-colors opacity-0 group-hover:opacity-100"
            title="Remove source"
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      </div>

      {/* Extracted text preview */}
      <AnimatePresence>
        {previewOpen && source.text && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.15 }}
            className="overflow-hidden"
          >
            <div className="mx-2.5 mb-2.5 rounded-lg bg-muted/40 p-2.5 max-h-40 overflow-y-auto">
              <p className="text-[10px] text-muted-foreground/70 leading-relaxed whitespace-pre-wrap break-words">
                {source.text.slice(0, 1000)}
                {source.text.length > 1000 && (
                  <span className="text-muted-foreground/40">
                    {' '}… ({formatChars(source.text.length)} total)
                  </span>
                )}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ─── Add Source Popover ───────────────────────────────────────────────────────

function AddSourcePopover({
  onAddUrl,
  onAddText,
  onAddFile,
  onClose,
}: {
  onAddUrl: (url: string) => void;
  onAddText: (text: string) => void;
  onAddFile: (file: File) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'url' | 'text' | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [fileInputKey, setFileInputKey] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleUrlSubmit = () => {
    const validUrls: string[] = [];
    for (const line of urlInput.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const normalized = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
        new URL(normalized);
        validUrls.push(normalized);
      } catch {
        // skip malformed lines
      }
    }
    if (validUrls.length === 0) return;
    validUrls.forEach((url) => onAddUrl(url));
    onClose();
  };

  const handleTextSubmit = () => {
    const text = textInput.trim();
    if (text.length < 10) return;
    onAddText(text.slice(0, MAX_TEXT_CHARS));
    onClose();
  };

  if (tab === 'url') {
    const urlCount = urlInput.split('\n').filter((l) => l.trim()).length;
    return (
      <div className="space-y-2">
        <button
          onClick={() => setTab(null)}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          ← Back
        </button>
        <p className="text-xs font-semibold">Add URLs</p>
        <textarea
          autoFocus
          placeholder={'https://en.wikipedia.org/wiki/...\nhttps://youtube.com/watch?v=...\nhttps://...'}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleUrlSubmit();
            if (e.key === 'Escape') onClose();
          }}
          rows={4}
          className="w-full text-xs rounded-lg border border-border/60 bg-background px-3 py-2 focus:outline-none focus:ring-1 focus:ring-violet-400/60 placeholder:text-muted-foreground/40 resize-none leading-relaxed"
        />
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground/50">
            One URL per line · YouTube supported · ⌘↵ to fetch
          </span>
          <button
            onClick={handleUrlSubmit}
            disabled={urlCount === 0}
            className="text-xs bg-violet-600 hover:bg-violet-700 text-white rounded-lg px-3 py-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed font-medium shrink-0"
          >
            Fetch {urlCount > 1 ? `${urlCount} URLs` : 'Content'}
          </button>
        </div>
      </div>
    );
  }

  if (tab === 'text') {
    return (
      <div className="space-y-2">
        <button
          onClick={() => setTab(null)}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
        >
          ← Back
        </button>
        <p className="text-xs font-semibold">Paste Text</p>
        <textarea
          autoFocus
          placeholder="Paste any text content here — notes, articles, transcripts..."
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
          rows={6}
          className="w-full text-xs rounded-lg border border-border/60 bg-background px-3 py-2 focus:outline-none focus:ring-1 focus:ring-violet-400/60 placeholder:text-muted-foreground/40 resize-none"
        />
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground/50 tabular-nums">
            {textInput.length.toLocaleString()} / {MAX_TEXT_CHARS.toLocaleString()} chars
          </span>
          <button
            onClick={handleTextSubmit}
            disabled={textInput.trim().length < 10}
            className="text-xs bg-violet-600 hover:bg-violet-700 text-white rounded-lg px-3 py-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed font-medium"
          >
            Add Text
          </button>
        </div>
      </div>
    );
  }

  // Source type picker
  const options = [
    {
      label: 'Website URL',
      desc: 'Fetch any webpage or article',
      icon: Globe,
      color: 'text-blue-500',
      action: () => setTab('url'),
    },
    {
      label: 'PDF Document',
      desc: 'Upload a PDF file',
      icon: FileText,
      color: 'text-red-500',
      action: () => fileInputRef.current?.click(),
    },
    {
      label: 'Image',
      desc: 'Upload an image for vision context',
      icon: ImageIcon,
      color: 'text-emerald-500',
      action: () => imageInputRef.current?.click(),
    },
    {
      label: 'Paste Text',
      desc: 'Notes, transcripts, or any text',
      icon: Text,
      color: 'text-amber-500',
      action: () => setTab('text'),
    },
  ];

  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-muted-foreground mb-2">Add source</p>
      {options.map((opt) => {
        const Icon = opt.icon;
        return (
          <button
            key={opt.label}
            onClick={opt.action}
            className="w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-muted/60 transition-colors group"
          >
            <Icon className={cn('size-4 shrink-0', opt.color)} />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium">{opt.label}</p>
              <p className="text-[10px] text-muted-foreground/60">{opt.desc}</p>
            </div>
          </button>
        );
      })}
      <input
        key={`pdf-${fileInputKey}`}
        ref={fileInputRef}
        type="file"
        accept=".pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) { onAddFile(f); onClose(); }
          setFileInputKey((k) => k + 1);
        }}
      />
      <input
        key={`img-${fileInputKey}`}
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) { onAddFile(f); onClose(); }
          setFileInputKey((k) => k + 1);
        }}
      />
    </div>
  );
}

// ─── Main SourcePanel ─────────────────────────────────────────────────────────

export function SourcePanel({ sources, onSourcesChange }: SourcePanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  // Keep a ref so async callbacks always see the latest sources without stale closures
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  const addSource = useCallback(
    (partial: Omit<Source, 'id'>) => {
      const newSource: Source = { ...partial, id: nanoid() };
      onSourcesChange([...sourcesRef.current, newSource]);
      return newSource.id;
    },
    [onSourcesChange],
  );

  const updateSource = useCallback(
    (id: string, updates: Partial<Source>) => {
      onSourcesChange(sourcesRef.current.map((s) => (s.id === id ? { ...s, ...updates } : s)));
    },
    [onSourcesChange],
  );

  const removeSource = useCallback(
    (id: string) => {
      onSourcesChange(sourcesRef.current.filter((s) => s.id !== id));
    },
    [onSourcesChange],
  );

  const handleAddUrl = useCallback(
    async (url: string) => {
      const id = addSource({
        type: 'url',
        title: url,
        url,
        charCount: 0,
        status: 'fetching',
      });

      try {
        const res = await fetch('/api/fetch-source', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({ error: 'Failed to fetch' }))) as { error?: string };
          updateSource(id, {
            status: 'error',
            error: err.error || `HTTP ${res.status}`,
          });
          return;
        }

        const data = (await res.json()) as { title: string; text: string; charCount: number; url: string };
        updateSource(id, {
          title: data.title,
          text: data.text,
          charCount: data.charCount,
          status: 'ready',
        });
      } catch (err) {
        log.error('[SourcePanel] URL fetch failed:', err);
        updateSource(id, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Network error',
        });
      }
    },
    [addSource, updateSource],
  );

  const handleAddText = useCallback(
    (text: string) => {
      addSource({
        type: 'text',
        title: `Text — ${text.slice(0, 40).trim()}${text.length > 40 ? '...' : ''}`,
        text,
        charCount: text.length,
        status: 'ready',
      });
    },
    [addSource],
  );

  const handleAddFile = useCallback(
    async (file: File) => {
      const isPdf = file.type === 'application/pdf';
      const isImage = file.type.startsWith('image/');

      if (!isPdf && !isImage) return;

      if (isPdf && file.size > MAX_PDF_SIZE_MB * 1024 * 1024) {
        addSource({
          type: 'pdf',
          title: file.name,
          charCount: 0,
          status: 'error',
          error: `PDF must be under ${MAX_PDF_SIZE_MB} MB`,
        });
        return;
      }

      if (isImage) {
        if (file.size > MAX_IMAGE_SIZE_MB * 1024 * 1024) {
          addSource({
            type: 'image',
            title: file.name,
            charCount: 0,
            status: 'error',
            error: `Image must be under ${MAX_IMAGE_SIZE_MB} MB`,
          });
          return;
        }

        // Convert image to base64
        const reader = new FileReader();
        reader.onload = (e) => {
          const imageData = e.target?.result as string;
          addSource({
            type: 'image',
            title: file.name,
            imageData,
            charCount: 0,
            status: 'ready',
          });
        };
        reader.readAsDataURL(file);
        return;
      }

      // PDF
      addSource({
        type: 'pdf',
        title: file.name,
        file,
        charCount: 0,
        status: 'ready',
      });
    },
    [addSource],
  );

  const handleRefetch = useCallback(
    async (id: string) => {
      const source = sourcesRef.current.find((s) => s.id === id);
      if (!source?.url) return;

      updateSource(id, { status: 'fetching', error: undefined });

      try {
        const res = await fetch('/api/fetch-source', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: source.url }),
        });

        if (!res.ok) {
          const err = (await res.json().catch(() => ({ error: 'Failed to fetch' }))) as { error?: string };
          updateSource(id, { status: 'error', error: err.error || `HTTP ${res.status}` });
          return;
        }

        const data = (await res.json()) as { title: string; text: string; charCount: number; url: string };
        updateSource(id, {
          title: data.title,
          text: data.text,
          charCount: data.charCount,
          status: 'ready',
          error: undefined,
        });
      } catch (err) {
        log.error('[SourcePanel] Refetch failed:', err);
        updateSource(id, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Network error',
        });
      }
    },
    [updateSource],
  );

  const readySources = sources.filter((s) => s.status === 'ready');
  const hasError = sources.some((s) => s.status === 'error');
  const isFetching = sources.some((s) => s.status === 'fetching');

  return (
    <div className="w-full">
      {/* Collapsed trigger */}
      <button
        onClick={() => {
          setExpanded(!expanded);
          setAddOpen(false);
        }}
        className={cn(
          'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all border',
          sources.length > 0
            ? 'border-violet-200/60 dark:border-violet-700/50 bg-violet-100/80 dark:bg-violet-900/20 text-violet-700 dark:text-violet-300'
            : 'border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/60 border-transparent hover:border-border/50',
        )}
      >
        <BookOpen className="size-3.5" />
        {sources.length > 0 ? (
          <>
            <span>{readySources.length} source{readySources.length !== 1 ? 's' : ''}</span>
            {isFetching && <Loader2 className="size-3 animate-spin ml-0.5" />}
            {hasError && <AlertCircle className="size-3 text-red-400 ml-0.5" />}
          </>
        ) : (
          <span>Sources</span>
        )}
        {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
      </button>

      {/* Expanded panel */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0, y: -4 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: -4 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="mt-2 overflow-hidden"
          >
            <div className="rounded-2xl border border-border/60 bg-card/80 backdrop-blur-sm shadow-sm p-3 space-y-2">
              {/* Header */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold">Sources</p>
                  <p className="text-[10px] text-muted-foreground/60 leading-tight mt-0.5">
                    Ground course generation in your content
                  </p>
                </div>
                <button
                  onClick={() => setAddOpen(!addOpen)}
                  className={cn(
                    'flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-all',
                    addOpen
                      ? 'bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300'
                      : 'bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {addOpen ? <X className="size-3" /> : <Plus className="size-3" />}
                  {addOpen ? 'Cancel' : 'Add'}
                </button>
              </div>

              {/* Add source inline panel */}
              <AnimatePresence>
                {addOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.15 }}
                    className="overflow-hidden"
                  >
                    <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                      <AddSourcePopover
                        onAddUrl={handleAddUrl}
                        onAddText={handleAddText}
                        onAddFile={handleAddFile}
                        onClose={() => setAddOpen(false)}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Source list */}
              <AnimatePresence mode="popLayout">
                {sources.length === 0 && !addOpen && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="py-4 text-center"
                  >
                    <BookOpen className="size-6 text-muted-foreground/30 mx-auto mb-1.5" />
                    <p className="text-xs text-muted-foreground/50">No sources added yet</p>
                    <p className="text-[10px] text-muted-foreground/35 mt-0.5">
                      Add URLs, PDFs, images or text to ground the AI
                    </p>
                  </motion.div>
                )}
                {sources.map((source) => (
                  <SourceCard key={source.id} source={source} onRemove={removeSource} onRefetch={handleRefetch} />
                ))}
              </AnimatePresence>

              {/* Token budget bar */}
              <TokenBudgetBar sources={sources} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Utility: aggregate source text for prompt injection ─────────────────────

/**
 * Aggregate all ready text sources into a single string for injection
 * into the outline generator prompt.
 */
export function aggregateSourceText(sources: Source[]): string {
  const parts: string[] = [];

  for (const source of sources) {
    if (source.status !== 'ready') continue;
    if (source.type === 'url' && source.text) {
      parts.push(`[Source: ${source.title} — ${source.url || ''}]\n${source.text}`);
    } else if (source.type === 'text' && source.text) {
      parts.push(`[Source: ${source.title}]\n${source.text}`);
    }
    // PDFs and images are handled separately via their own pipelines
  }

  return parts.join('\n\n---\n\n').slice(0, 120_000);
}

/**
 * Get the primary PDF file from sources (used to replace the old single PDF field).
 */
export function getPrimaryPdfFile(sources: Source[]): File | null {
  return sources.find((s) => s.type === 'pdf' && s.status === 'ready' && s.file)?.file ?? null;
}

/**
 * Get all image sources as base64 data URLs.
 */
export function getImageSources(sources: Source[]): string[] {
  return sources
    .filter((s) => s.type === 'image' && s.status === 'ready' && s.imageData)
    .map((s) => s.imageData!);
}
