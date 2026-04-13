export interface SyllabusWeek {
  week: number;
  topic: string;
  description?: string;
}

export interface CoursePlan {
  id: string;
  courseName: string;
  weeks: SyllabusWeek[];
  language: 'zh-CN' | 'en-US';
  programContext?: string;
}

export const COURSE_PLAN_STORAGE_KEY = 'pendingCoursePlan';
