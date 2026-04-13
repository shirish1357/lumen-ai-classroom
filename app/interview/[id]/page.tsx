'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Send, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getCurrentModelConfig } from '@/lib/utils/model-config';
import type { InterviewConfig } from '../page';
import { INTERVIEW_CONFIG_KEY } from '../page';
import type { InterviewEvent } from '@/app/api/interview/route';

// ── Types ────────────────────────────────────────────────────────────────────

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isEvaluation?: boolean;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function getApiHeaders() {
  const cfg = getCurrentModelConfig();
  return {
    'Content-Type': 'application/json',
    'x-model': cfg.modelString,
    'x-api-key': cfg.apiKey,
    'x-base-url': cfg.baseUrl,
    'x-provider-type': cfg.providerType || '',
  };
}

/** Parse the structured evaluation text into sections for styled rendering. */
function parseEvaluation(text: string): {
  strengths: string[];
  improvements: string[];
  overall: { score: string; summary: string } | null;
} | null {
  const strengthsMatch = text.match(/\*\*Strengths\*\*\n([\s\S]*?)(?=\*\*Areas to Improve\*\*)/);
  const improvementsMatch = text.match(
    /\*\*Areas to Improve\*\*\n([\s\S]*?)(?=\*\*Overall)/,
  );
  const overallMatch = text.match(/\*\*Overall:\s*(\d(?:\.\d)?\/5)\*\*\n(.*)/);

  if (!strengthsMatch && !improvementsMatch) return null;

  const parseBullets = (raw: string) =>
    raw
      .split('\n')
      .map((l) => l.replace(/^-\s*/, '').trim())
      .filter(Boolean);

  return {
    strengths: strengthsMatch ? parseBullets(strengthsMatch[1]) : [],
    improvements: improvementsMatch ? parseBullets(improvementsMatch[1]) : [],
    overall: overallMatch
      ? { score: overallMatch[1], summary: overallMatch[2].trim() }
      : null,
  };
}

// ── Expert initials avatar ───────────────────────────────────────────────────

function ExpertAvatar({ name }: { name: string }) {
  return (
    <div className="shrink-0 size-8 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center text-xs font-bold text-red-600 dark:text-red-400 select-none">
      {name[0]}
    </div>
  );
}

// ── Evaluation card ──────────────────────────────────────────────────────────

function EvaluationCard({ content }: { content: string }) {
  const parsed = parseEvaluation(content);

  if (!parsed) {
    // Fallback: render as preformatted text
    return (
      <div className="rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10 p-4 text-sm whitespace-pre-wrap text-foreground">
        {content.replace(/^## Evaluation\n\n?/, '').replace(/\*\*/g, '')}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10 overflow-hidden">
      <div className="px-4 py-3 border-b border-amber-200 dark:border-amber-800/40 bg-amber-100/50 dark:bg-amber-900/20">
        <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
          Interview Evaluation
        </p>
      </div>
      <div className="p-4 space-y-4">
        {parsed.strengths.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-green-700 dark:text-green-400 mb-2">
              Strengths
            </p>
            <ul className="space-y-1">
              {parsed.strengths.map((s, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-foreground">
                  <span className="mt-1 size-1.5 rounded-full bg-green-500 shrink-0" />
                  {s}
                </li>
              ))}
            </ul>
          </div>
        )}
        {parsed.improvements.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-orange-700 dark:text-orange-400 mb-2">
              Areas to Improve
            </p>
            <ul className="space-y-1">
              {parsed.improvements.map((s, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-foreground">
                  <span className="mt-1 size-1.5 rounded-full bg-orange-400 shrink-0" />
                  {s}
                </li>
              ))}
            </ul>
          </div>
        )}
        {parsed.overall && (
          <div className="pt-3 border-t border-amber-200 dark:border-amber-800/40 flex items-center gap-3">
            <span className="text-2xl font-bold text-amber-700 dark:text-amber-300">
              {parsed.overall.score}
            </span>
            <p className="text-sm text-muted-foreground">{parsed.overall.summary}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────────────────

export default function InterviewSessionPage() {
  const router = useRouter();
  const [config, setConfig] = useState<InterviewConfig | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streamingContent, setStreamingContent] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [input, setInput] = useState('');
  const [evaluationDone, setEvaluationDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const hasStarted = useRef(false);

  // Load config from sessionStorage
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(INTERVIEW_CONFIG_KEY);
      if (raw) setConfig(JSON.parse(raw) as InterviewConfig);
    } catch {
      // ignore
    }
  }, []);

  // Auto-scroll on new content
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  // Core: send messages to API and stream response
  const streamResponse = useCallback(
    async (history: Message[], isEvaluationRequest = false) => {
      if (!config) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsStreaming(true);
      setStreamingContent('');
      setError(null);

      try {
        const resp = await fetch('/api/interview', {
          method: 'POST',
          headers: getApiHeaders(),
          body: JSON.stringify({
            messages: history.map((m) => ({ role: m.role, content: m.content })),
            topic: config.topic,
            expertType: config.expertType,
            questionCount: config.questionCount,
            isEvaluationRequest,
          }),
          signal: controller.signal,
        });

        if (!resp.ok) {
          const d = await resp.json().catch(() => ({ error: 'Request failed' }));
          throw new Error(d.error || 'Interview request failed');
        }

        const reader = resp.body?.getReader();
        if (!reader) throw new Error('No response stream');

        const decoder = new TextDecoder();
        let sseBuffer = '';
        let fullContent = '';

        const pump = async (): Promise<void> => {
          const { done, value } = await reader.read();
          if (value) {
            sseBuffer += decoder.decode(value, { stream: !done });
            const lines = sseBuffer.split('\n');
            sseBuffer = lines.pop() || '';

            for (const line of lines) {
              if (!line.startsWith('data: ')) continue;
              try {
                const evt = JSON.parse(line.slice(6)) as InterviewEvent;
                if (evt.type === 'delta') {
                  fullContent += evt.content;
                  setStreamingContent(fullContent);
                } else if (evt.type === 'done') {
                  const newMsg: Message = {
                    id: crypto.randomUUID(),
                    role: 'assistant',
                    content: fullContent,
                    isEvaluation: isEvaluationRequest,
                  };
                  setMessages((prev) => [...prev, newMsg]);
                  setStreamingContent('');
                  setIsStreaming(false);
                  if (isEvaluationRequest) setEvaluationDone(true);
                  return;
                } else if (evt.type === 'error') {
                  throw new Error(evt.message);
                }
              } catch (parseErr) {
                // skip malformed SSE lines
              }
            }
          }
          if (done) {
            if (fullContent) {
              const newMsg: Message = {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: fullContent,
                isEvaluation: isEvaluationRequest,
              };
              setMessages((prev) => [...prev, newMsg]);
            }
            setStreamingContent('');
            setIsStreaming(false);
            if (isEvaluationRequest) setEvaluationDone(true);
            return;
          }
          return pump();
        };

        await pump();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setStreamingContent('');
          setIsStreaming(false);
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        setStreamingContent('');
        setIsStreaming(false);
      }
    },
    [config],
  );

  // Auto-start on config load
  useEffect(() => {
    if (config && !hasStarted.current) {
      hasStarted.current = true;
      streamResponse([]);
    }
  }, [config, streamResponse]);

  async function handleSend() {
    const text = input.trim();
    if (!text || isStreaming) return;

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    await streamResponse(nextHistory);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  async function handleGetEvaluation() {
    if (isStreaming || evaluationDone) return;
    await streamResponse(messages, true);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  // How many complete exchange pairs (question + answer)?
  const assistantMessageCount = messages.filter((m) => m.role === 'assistant' && !m.isEvaluation).length;
  const canEvaluate = assistantMessageCount >= 2 && !evaluationDone && !isStreaming;

  if (!config) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
        <div className="text-center space-y-4">
          <p className="text-sm text-muted-foreground">No interview session found.</p>
          <button
            onClick={() => router.push('/interview')}
            className="text-sm text-red-600 dark:text-red-400 hover:underline"
          >
            Start a new interview
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex flex-col bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
      {/* Header */}
      <div className="shrink-0 border-b border-border/50 bg-white/70 dark:bg-slate-900/70 backdrop-blur-sm px-4 py-3 flex items-center gap-3">
        <button
          onClick={() => {
            abortRef.current?.abort();
            router.push('/interview');
          }}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          End Interview
        </button>
        <div className="flex-1" />
        <ExpertAvatar name={config.expertName} />
        <div className="text-right">
          <p className="text-sm font-medium leading-tight">{config.expertName}</p>
          <p className="text-xs text-muted-foreground">{config.expertTitle}</p>
        </div>
      </div>

      {/* Topic pill */}
      <div className="shrink-0 px-4 py-2 flex justify-center">
        <span className="text-xs text-muted-foreground/70 bg-muted/50 px-3 py-1 rounded-full truncate max-w-sm">
          {config.topic}
        </span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 max-w-2xl w-full mx-auto">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn('flex gap-3', msg.role === 'user' ? 'flex-row-reverse' : 'flex-row')}
          >
            {msg.role === 'assistant' && <ExpertAvatar name={config.expertName} />}
            <div className={cn('max-w-[80%]', msg.role === 'user' ? 'items-end' : 'items-start')}>
              {msg.isEvaluation ? (
                <EvaluationCard content={msg.content} />
              ) : (
                <div
                  className={cn(
                    'rounded-2xl px-4 py-2.5 text-sm leading-relaxed',
                    msg.role === 'assistant'
                      ? 'bg-white dark:bg-slate-800 border border-border/50 text-foreground rounded-tl-sm'
                      : 'bg-red-600 text-white rounded-tr-sm',
                  )}
                >
                  {msg.content}
                </div>
              )}
            </div>
          </div>
        ))}

        {/* Streaming bubble */}
        {isStreaming && (
          <div className="flex gap-3 flex-row">
            <ExpertAvatar name={config.expertName} />
            <div className="max-w-[80%]">
              <div className="rounded-2xl rounded-tl-sm px-4 py-2.5 text-sm leading-relaxed bg-white dark:bg-slate-800 border border-border/50 text-foreground">
                {streamingContent || (
                  <span className="flex gap-1 items-center h-5">
                    <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </span>
                )}
                {streamingContent && <span className="inline-block w-0.5 h-4 bg-foreground/50 ml-0.5 animate-pulse align-middle" />}
              </div>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button
              onClick={() => streamResponse(messages)}
              className="mt-2 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 mx-auto"
            >
              <RotateCcw className="size-3" /> Retry
            </button>
          </div>
        )}

        {/* End state */}
        {evaluationDone && (
          <div className="text-center py-4 space-y-3">
            <p className="text-sm text-muted-foreground">Interview complete.</p>
            <button
              onClick={() => router.push('/interview')}
              className="text-sm font-medium text-red-600 dark:text-red-400 hover:underline"
            >
              Start a new interview →
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Bottom bar */}
      <div className="shrink-0 border-t border-border/50 bg-white/70 dark:bg-slate-900/70 backdrop-blur-sm px-4 py-3 max-w-2xl w-full mx-auto">
        {/* Get Evaluation button */}
        {canEvaluate && (
          <div className="mb-3 flex justify-center">
            <button
              onClick={handleGetEvaluation}
              className="text-xs font-medium px-4 py-1.5 rounded-full border border-amber-400 dark:border-amber-600 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
            >
              Get Evaluation
            </button>
          </div>
        )}

        {/* Input */}
        {!evaluationDone && (
          <div className="flex gap-2 items-end">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isStreaming}
              placeholder={isStreaming ? '' : 'Your answer... (Enter to send, Shift+Enter for new line)'}
              rows={1}
              className={cn(
                'flex-1 resize-none rounded-xl border border-border/60 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500/50 transition-all placeholder:text-muted-foreground/50',
                'min-h-[42px] max-h-[120px]',
                isStreaming && 'opacity-50 cursor-not-allowed',
              )}
              style={{ height: 'auto' }}
              onInput={(e) => {
                const el = e.currentTarget;
                el.style.height = 'auto';
                el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
              }}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || isStreaming}
              className={cn(
                'shrink-0 size-[42px] rounded-xl flex items-center justify-center transition-all',
                input.trim() && !isStreaming
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-muted text-muted-foreground/50 cursor-not-allowed',
              )}
            >
              <Send className="size-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
