# Lumen — AI Classroom by University of LoremIpsum

> A university-branded fork of [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) (Tsinghua University), extended with a full student learning lifecycle: course planning, multi-week classrooms, end-of-session quizzes, and mock interview preparation.

---

## What is Lumen?

Lumen is an AI-powered interactive classroom platform built for University of LoremIpsum students and faculty. You give it a topic, a course duration, or a syllabus PDF — and it generates a fully structured, multi-week AI classroom experience with virtual teachers, classmates, and assessments.

It is built on top of **OpenMAIC** (Open Multi-Agent Interactive Classroom), an open-source research project published in JCST 2026 by Tsinghua University. The original platform lets users turn any topic into a single AI classroom session with a multi-agent cast. Lumen extends that foundation into a complete semester-scale study tool.

---

## What We Built on Top of OpenMAIC

### Branding & Localization
- **University of LoremIpsum identity** — ULI shield logo, red (#CC0000) primary color throughout, product name "Lumen"
- **English-first** — switched default locale from `zh-CN` to `en-US`; updated all placeholder copy to reflect ULI course examples

### Industry Expert Agent
- New agent role type: `industry-expert` — gets teacher-level permissions (slide control, whiteboard)
- 4 built-in persona templates: Software Engineer (Silicon Slopes), Product Manager, UX Designer, Data Scientist
- Full create/edit dialog with name, role, persona textarea, avatar picker, and color swatches
- Director prompt updated to route industry experts as primary speakers when present

### Program Catalog Integration
- 557 University of Utah degree programs (undergrad, grad, certificates, PhDs) loaded as searchable context
- **Program Picker** — live search popover in the toolbar; selected program injects full curriculum context (courses, outcomes, requirements) into the generation prompt
- Self-directed learning framing: picker is optional, placeholder copy makes clear any topic works without a program

### Syllabus → Multi-week Course Pipeline
- **Inline duration picker** on the home page — Quick session · 1 week · 2 weeks · 4 weeks · 8 weeks · 15 weeks
- Topic + duration → `/api/generate-course-plan` → AI generates a progressive week-by-week breakdown
- **Syllabus PDF import** — upload a PDF syllabus, AI extracts course name and ordered weekly topics, user reviews/edits before confirming
- Manual planning mode: build a week list from scratch without any PDF

### Course Generation Dashboard (`/course-generation`)
- Generates up to **3 weeks in parallel** (concurrency pool)
- **Lazy generation**: shows all weeks upfront with their topics; generates Week N+1 only after Week N is completed
- Each week independently saved to IndexedDB for offline-resilient playback
- Per-week progress phases: upcoming → generating → available → completed

### Course Library (`/library`)
- Persistent dashboard of all classrooms and multi-week courses
- Progress tracking per week: not started / in-progress / done
- Collapsible course cards with Start / Continue / Review buttons per week
- Quiz score badge (green/amber/red) shown per week after quiz completion

### End-of-Classroom Quiz
- Auto-triggered banner when a classroom session ends
- Generates 5 questions (3 single-choice, 1 multiple-choice, 1 short-answer) from the session content
- Choice questions graded locally; short-answer graded via LLM
- Results show score summary, per-question review, and correct answers
- Scores persisted in IndexedDB; visible as badges in the library

### Interview Mode (`/interview`)
- Dedicated mock interview flow separate from classroom sessions
- 4 expert types: Software Engineer, Product Manager, UX Designer, Data Scientist
- Stateless SSE streaming API; ends with an evaluation card
- Accessible from the library — "Interview" button on any course pre-fills the topic

### Course Progress Sidebar in Classroom
- When inside a week's classroom, the left sidebar shows all weeks of the course (completed / current / upcoming)
- Week navigator lets students jump between weeks without leaving the classroom
- Correctly passes `genParams` through sidebar navigation so lazy generation continues seamlessly

### Settings — Model Selector
- Model selector (provider + model) was wired in the codebase but never rendered in the settings UI
- Now surfaced in Settings → System so users can actually switch LLM providers

---

## Tech Stack

Inherited from OpenMAIC and extended:

- **Framework:** Next.js 15, React 19, TypeScript 5
- **Styling:** Tailwind CSS 4
- **AI orchestration:** LangGraph 1.1 (multi-agent director graph)
- **State:** Zustand + IndexedDB (Dexie) + localStorage
- **LLM providers:** OpenAI, Anthropic, Google Gemini, DeepSeek, Grok, MiniMax, Ollama (local)

---

## Credits

Lumen is built on top of [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) by Tsinghua University (THU-MAIC), published in *Journal of Computer Science and Technology* (JCST), 2026. The core multi-agent classroom engine, LangGraph orchestration, slide renderer, and action system are from the original project.

University of LoremIpsum extensions developed by Shirish Ghimire.
