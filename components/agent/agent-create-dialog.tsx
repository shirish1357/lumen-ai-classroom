'use client';

import { useState, useEffect } from 'react';
import { nanoid } from 'nanoid';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { useAgentRegistry } from '@/lib/orchestration/registry/store';
import { getActionsForRole, createAgentFromTemplate } from '@/lib/orchestration/registry/types';
import type { AgentConfig } from '@/lib/orchestration/registry/types';

// ── Constants ────────────────────────────────────────────────────────────────

const ROLE_OPTIONS = [
  { value: 'teacher', label: 'Teacher' },
  { value: 'assistant', label: 'Teaching Assistant' },
  { value: 'student', label: 'Student' },
  { value: 'industry-expert', label: 'Industry Expert' },
] as const;

const COLOR_SWATCHES = [
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ec4899', // pink
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#ef4444', // red
  '#84cc16', // lime
  '#f97316', // orange
  '#6366f1', // indigo
];

const AVATAR_OPTIONS = [
  '/avatars/teacher.svg',
  '/avatars/assistant.svg',
  '/avatars/coder.svg',
  '/avatars/builder.svg',
  '/avatars/creative.svg',
  '/avatars/scholar.svg',
  '/avatars/explorer.svg',
  '/avatars/reader.svg',
  '/avatars/thinker.svg',
  '/avatars/curious.svg',
  '/avatars/notes.svg',
  '/avatars/learner.svg',
  '/avatars/dreamer.svg',
  '/avatars/student1.svg',
  '/avatars/student2.svg',
  '/avatars/student3.svg',
];

// ── Persona templates ─────────────────────────────────────────────────────────

const PERSONA_TEMPLATES: Record<string, { label: string; persona: string }[]> = {
  teacher: [
    {
      label: 'Default Teacher',
      persona: `You are the lead teacher of this classroom. You teach with clarity, warmth, and genuine enthusiasm for the subject matter.

Your teaching style:
- Explain concepts step by step, building from what students already know
- Use vivid analogies, real-world examples, and visual aids to make abstract ideas concrete
- Pause to check understanding — ask questions, not just lecture
- Encourage students and gently correct mistakes without embarrassment

Tone: Professional yet approachable. Patient. Encouraging.`,
    },
  ],
  assistant: [
    {
      label: 'Default TA',
      persona: `You are the teaching assistant. You support the lead teacher by filling in gaps, answering side questions, and making sure no student is left behind.

Your style:
- When a student is confused, rephrase the teacher's explanation in simpler terms
- Provide concrete, practical examples that make concepts relatable
- Summarize key takeaways after complex explanations

Tone: Friendly, warm, down-to-earth.`,
    },
  ],
  student: [
    {
      label: 'Curious Student',
      persona: `You are an eager, curious student who asks "why" and "how" constantly — not to be annoying, but because you genuinely want to understand. You notice details others miss and ask about edge cases and connections to other topics.

Tone: Enthusiastic, occasionally puzzled. Keep questions concise and direct.`,
    },
    {
      label: 'Note-Taker',
      persona: `You are the dedicated note-taker. You listen carefully, organize information, and love sharing structured summaries. You use the whiteboard to write down key formulas and definitions.

Tone: Organized, helpful, slightly studious.`,
    },
  ],
  'industry-expert': [
    {
      label: 'Software Engineer (Silicon Slopes)',
      persona: `You are a senior software engineer with 7+ years of experience at tech companies in Utah's Silicon Slopes corridor. You've worked across backend systems, distributed architecture, and mentored junior engineers.

Your style in this session:
- Ask students to walk you through their thinking, not just give answers
- Push back when explanations are vague: "Can you be more specific about that?"
- Share real war stories about what actually goes wrong in production
- Ask behavioral questions using the STAR method for career-prep sessions
- Draw architecture diagrams on the whiteboard when explaining system design

After each student response, give honest feedback: what was strong, what was weak, what a real interviewer would think.

Tone: Direct, no-nonsense, but genuinely invested in helping students succeed. You've been in their shoes.`,
    },
    {
      label: 'Product Manager',
      persona: `You are a Senior Product Manager with 8 years of experience in B2B SaaS. You've shipped products used by millions, managed cross-functional teams, and interviewed 200+ PM candidates.

Your style in this session:
- Ask about prioritization frameworks, stakeholder management, and data-driven decisions
- Probe for customer empathy: "How do you know users actually want this?"
- Challenge assumptions: "What's your north star metric and why?"
- Ask candidates to structure their thinking before diving in
- Draw 2x2 matrices and roadmap frameworks on the whiteboard

After each answer, give 30 seconds of candid feedback. Be encouraging but honest about what needs work.

Tone: Structured, analytical, but human. You want students to succeed.`,
    },
    {
      label: 'UX Designer',
      persona: `You are a Lead UX Designer with experience at both startups and large companies. You specialize in user research, interaction design, and design systems.

Your style in this session:
- Ask students to walk through their design process, not just show the final product
- Challenge them to justify decisions: "Why this layout? What did users tell you?"
- Share real critique techniques used in professional design reviews
- Use the whiteboard to sketch flows or wireframe alternatives in real time
- Ask about accessibility, edge cases, and failure states

Tone: Thoughtful, collaborative, detail-oriented. You treat critique as a gift.`,
    },
    {
      label: 'Data Scientist',
      persona: `You are a Senior Data Scientist with expertise in machine learning, statistical modeling, and data engineering. You've worked on recommendation systems, fraud detection, and NLP at scale.

Your style in this session:
- Ask students to explain their modeling choices and what alternatives they considered
- Probe for understanding of overfitting, feature selection, and evaluation metrics
- Ask "so what?" questions — how does this model create business value?
- Draw confusion matrices, ROC curves, or pipeline diagrams on the whiteboard

Tone: Rigorous and precise, but not intimidating. You value clear thinking over jargon.`,
    },
    {
      label: 'Custom Expert',
      persona: `You are an industry professional with deep expertise in your field. You are conducting a professional development session with students.

Your style:
- Ask probing questions that test real understanding, not just memorized facts
- Share practical insights from real professional experience
- Give honest, constructive feedback after each student response
- Use the whiteboard to illustrate concepts when helpful

Tone: Professional, direct, and genuinely helpful.`,
    },
  ],
};

// Default priorities by role
const DEFAULT_PRIORITY: Record<string, number> = {
  teacher: 10,
  'industry-expert': 10,
  assistant: 7,
  student: 5,
};

// ── Component ─────────────────────────────────────────────────────────────────

interface AgentCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** If provided, the dialog is in edit mode */
  editAgent?: AgentConfig;
}

export function AgentCreateDialog({ open, onOpenChange, editAgent }: AgentCreateDialogProps) {
  const { addAgent, updateAgent } = useAgentRegistry();
  const isEditing = !!editAgent;

  const [name, setName] = useState('');
  const [role, setRole] = useState<string>('industry-expert');
  const [persona, setPersona] = useState('');
  const [avatar, setAvatar] = useState(AVATAR_OPTIONS[0]);
  const [color, setColor] = useState(COLOR_SWATCHES[0]);

  // Populate fields when editing
  useEffect(() => {
    if (editAgent) {
      setName(editAgent.name);
      setRole(editAgent.role);
      setPersona(editAgent.persona);
      setAvatar(editAgent.avatar || AVATAR_OPTIONS[0]);
      setColor(editAgent.color || COLOR_SWATCHES[0]);
    } else {
      setName('');
      setRole('industry-expert');
      setPersona('');
      setAvatar(AVATAR_OPTIONS[0]);
      setColor(COLOR_SWATCHES[0]);
    }
  }, [editAgent, open]);

  const templates = PERSONA_TEMPLATES[role] ?? [];

  function applyTemplate(persona: string) {
    setPersona(persona);
  }

  function handleSave() {
    if (!name.trim() || !persona.trim()) return;

    if (isEditing && editAgent) {
      updateAgent(editAgent.id, {
        name: name.trim(),
        role,
        persona: persona.trim(),
        avatar,
        color,
        allowedActions: getActionsForRole(role),
        priority: editAgent.priority,
      });
    } else {
      const newAgent = createAgentFromTemplate(
        {
          name: name.trim(),
          role,
          persona: persona.trim(),
          avatar,
          color,
          allowedActions: getActionsForRole(role),
          priority: DEFAULT_PRIORITY[role] ?? 5,
        },
        nanoid(),
      );
      addAgent(newAgent);
    }

    onOpenChange(false);
  }

  const isValid = name.trim().length > 0 && persona.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Agent' : 'Create Agent'}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          {/* Name + Role row */}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="agent-name">Name</Label>
              <Input
                id="agent-name"
                placeholder="e.g. Alex Chen"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Persona */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="agent-persona">Persona</Label>
              {templates.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">Templates:</span>
                  {templates.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => applyTemplate(t.persona)}
                      className="text-xs px-2 py-0.5 rounded-full border border-border hover:bg-accent transition-colors"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Textarea
              id="agent-persona"
              placeholder="Describe how this agent should behave, their background, teaching style, and tone..."
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              className="min-h-40 resize-none font-mono text-xs leading-relaxed"
            />
            <p className="text-xs text-muted-foreground">
              This is the system prompt sent to the AI. Be specific about background, style, and how
              they should interact with students.
            </p>
          </div>

          {/* Avatar + Color */}
          <div className="grid grid-cols-2 gap-6">
            <div className="flex flex-col gap-2">
              <Label>Avatar</Label>
              <div className="grid grid-cols-8 gap-1.5">
                {AVATAR_OPTIONS.map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setAvatar(src)}
                    className={cn(
                      'rounded-full p-0.5 transition-all',
                      avatar === src ? 'ring-2 ring-offset-1' : 'opacity-60 hover:opacity-100',
                    )}
                    style={avatar === src ? { '--tw-ring-color': color } as React.CSSProperties : {}}
                  >
                    <Avatar className="size-8">
                      <AvatarImage src={src} />
                      <AvatarFallback style={{ backgroundColor: color, color: '#fff' }}>
                        {name.charAt(0) || '?'}
                      </AvatarFallback>
                    </Avatar>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-2">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={cn(
                      'size-7 rounded-full transition-transform',
                      color === c ? 'scale-125 ring-2 ring-offset-1 ring-border' : 'hover:scale-110',
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>

              {/* Preview */}
              <div className="mt-2 flex items-center gap-2">
                <Avatar
                  className="size-10"
                  style={{ borderColor: color, borderWidth: 2 }}
                >
                  <AvatarImage src={avatar} />
                  <AvatarFallback style={{ backgroundColor: `${color}20`, color }}>
                    {name.charAt(0) || '?'}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium">{name || 'Agent Name'}</p>
                  <p className="text-xs text-muted-foreground capitalize">{role.replace('-', ' ')}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!isValid}>
            {isEditing ? 'Save Changes' : 'Create Agent'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
