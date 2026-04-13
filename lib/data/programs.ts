/**
 * University of LoremIpsum Program Catalog
 * 557 programs — undergrad, grad, certificates, PhDs.
 */

export interface Program {
  name: string;
  degree_type: string;
  description: string | null;
  contact_info: {
    website: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
  };
  admission_requirements: string | null;
  total_credits: number | null;
  required_courses: string[];
  learning_outcomes: string | null;
  graduation_requirements: string | null;
}

let _cache: Program[] | null = null;

export async function loadPrograms(): Promise<Program[]> {
  if (_cache) return _cache;
  const res = await fetch('/data/programs.json');
  _cache = await res.json();
  return _cache!;
}

/**
 * Search programs by name or course code.
 * Returns up to `limit` results sorted by relevance (exact prefix first).
 */
export function searchPrograms(programs: Program[], query: string, limit = 20): Program[] {
  if (!query.trim()) return programs.slice(0, limit);
  const q = query.toLowerCase();
  const scored = programs
    .map((p) => {
      const name = p.name.toLowerCase();
      const degree = p.degree_type.toLowerCase();
      const courseMatch = p.required_courses.some((c) => c.toLowerCase().includes(q));

      let score = 0;
      if (name === q) score = 100;
      else if (name.startsWith(q)) score = 80;
      else if (name.includes(q)) score = 60;
      else if (degree.includes(q)) score = 40;
      else if (courseMatch) score = 30;

      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((x) => x.p);
}

/**
 * Build a structured context string to inject into the outline prompt.
 */
export function buildProgramContext(program: Program): string {
  const lines: string[] = [
    `## Program Context`,
    `**Program:** ${program.name}`,
    `**Degree:** ${program.degree_type}`,
  ];

  if (program.total_credits) {
    lines.push(`**Total Credits:** ${program.total_credits}`);
  }

  if (program.description) {
    lines.push(`\n**Program Description:**\n${program.description.trim()}`);
  }

  if (program.learning_outcomes) {
    lines.push(`\n**Learning Outcomes:**\n${program.learning_outcomes.trim()}`);
  }

  if (program.required_courses.length > 0) {
    lines.push(`\n**Required Courses:**`);
    program.required_courses.forEach((c) => lines.push(`- ${c}`));
  }

  lines.push(
    `\nUse this program context to calibrate difficulty, prerequisites assumed, and relevance of examples. Generate content appropriate for a student enrolled in or considering this program.`,
  );

  return lines.join('\n');
}
