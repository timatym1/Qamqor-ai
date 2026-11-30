export const PROBLEM_CATEGORIES = [
  'Инфраструктура',
  'Освещение',
  'Чистота / мусор',
  'Безопасность общественной среды',
  'Другое',
] as const;

export type ProblemCategory = (typeof PROBLEM_CATEGORIES)[number];

export const PROBLEM_STATUSES = [
  'Новое',
  'На проверке',
  'Подтверждено',
  'Передано',
  'Решено',
  'Отклонено',
] as const;

export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

export const MODERATION_STATUSES = ['pending', 'approved', 'hidden', 'merged'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const ALLOWED_STATUS_TRANSITIONS: Record<ProblemStatus, readonly ProblemStatus[]> = {
  'Новое': ['Новое', 'На проверке', 'Подтверждено', 'Отклонено'],
  'На проверке': ['На проверке', 'Подтверждено', 'Передано', 'Отклонено'],
  'Подтверждено': ['Подтверждено', 'Передано', 'Решено', 'Отклонено'],
  'Передано': ['Передано', 'Подтверждено', 'Решено', 'Отклонено'],
  'Решено': ['Решено', 'Подтверждено'],
  'Отклонено': ['Отклонено', 'На проверке'],
};

export function isAllowedStatusTransition(
  from: ProblemStatus,
  to: ProblemStatus,
): boolean {
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}

export interface Problem {
  id: string;
  title: string;
  description: string;
  category: ProblemCategory;
  latitude: number;
  longitude: number;
  status: ProblemStatus;
  photo_url: string | null;
  report_count: number;
  merged_into_id: string | null;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProblemReport {
  id: string;
  problem_id: string;
  original_problem_id: string | null;
  description: string;
  category: ProblemCategory;
  latitude: number;
  longitude: number;
  user_reference: string | null;
  photo_url: string | null;
  moderation_status: ModerationStatus;
  created_at: string;
}

export interface DuplicateCandidate {
  problem: Problem;
  distanceMeters: number;
  score: number;
  reason: string;
}

export interface AiCategorySuggestion {
  suggestedCategory: ProblemCategory;
  confidence: 'high' | 'medium' | 'low';
  source: 'heuristic' | 'gemini' | 'fallback';
  aiAvailable: boolean;
  note?: string;
}

export interface AiAnalyzeResponse {
  categorization: AiCategorySuggestion;
  similarProblems: DuplicateCandidate[];
}

export interface ProblemWithReports {
  problem: Problem;
  reports: ProblemReport[];
}

export interface AdminProblemDetail extends ProblemWithReports {
  mergedChildren: Problem[];
  potentialDuplicates: DuplicateCandidate[];
}

export interface AdminUser {
  id: string;
  login: string;
  role: 'admin';
  created_at: string;
}

export interface AdminStats {
  total: number;
  fresh: number;
  underReview: number;
  confirmed: number;
  transferred: number;
  resolved: number;
  rejected: number;
  hidden: number;
}

export interface AdminAuthStatus {
  initialized: boolean;
  envPasscodeActive: boolean;
}

export interface AdminAuthResponse {
  token: string;
  admin: {
    id: string;
    login: string;
    role: 'admin';
  };
}

export interface PublicCampusConfig {
  campusName: string;
  centerLat: number;
  centerLng: number;
  defaultZoom: number;
  radiusMeters: number;
  tileUrl: string;
  maxUploadMb: number;
}

export interface ProblemFilters {
  search: string;
  category: ProblemCategory | 'all';
  status: ProblemStatus | 'all';
}

export interface CreateProblemPayload {
  title: string;
  description: string;
  category: ProblemCategory;
  latitude: number;
  longitude: number;
  photoFile: File | null;
  userReference?: string;
}

export interface AttachReportPayload {
  description: string;
  category: ProblemCategory;
  latitude: number;
  longitude: number;
  photoFile: File | null;
  userReference?: string;
}

export type AppView = 'map' | 'list' | 'admin';
