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

export const PRIORITY_LEVELS = ['low', 'medium', 'high'] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

export type StaffRole = 'moderator' | 'admin';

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
  creator_user_id?: string | null;
  ai_summary?: string | null;
  priority_level?: PriorityLevel;
  priority_reasons?: string[];
  resolved_at?: string | null;
  is_demo?: boolean;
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
  user_id?: string | null;
  photo_url: string | null;
  moderation_status: ModerationStatus;
  created_at: string;
}

export type ProblemEventType =
  | 'created'
  | 'report_attached'
  | 'status_changed'
  | 'category_changed'
  | 'merged'
  | 'unmerged'
  | 'hidden'
  | 'restored';

export interface ProblemEvent {
  id: string;
  problem_id: string;
  event_type: ProblemEventType;
  actor_role: 'user' | 'moderator' | 'admin' | 'system';
  old_status: string | null;
  new_status: string | null;
  note: string | null;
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

export interface AiSmartAnalysis {
  generatedTitle?: string;
  structuredDescription?: string;
  summary: string;
  importantDetails: string[];
  missingInformation: string[];
  suggestedPriority: PriorityLevel;
  priorityReasons: string[];
  clarificationTip?: string;
  source: 'heuristic' | 'gemini' | 'fallback';
}

export interface AiAnalyzeResponse {
  categorization: AiCategorySuggestion;
  similarProblems: DuplicateCandidate[];
  assistant?: AiSmartAnalysis;
}

export interface AiImageAnalysis {
  contextSummary: string;
  suggestedCategory: ProblemCategory;
  matchesDescription: boolean | null;
  details: string[];
  note: string;
  aiAvailable: boolean;
}

export interface ProblemWithReports {
  problem: Problem;
  reports: ProblemReport[];
  events?: ProblemEvent[];
}

export interface AiModeratorAssistResponse {
  summary: string;
  suggestedCategory: ProblemCategory;
  suggestedPriority: PriorityLevel;
  priorityReasons: string[];
  duplicateInsight: string | null;
  recommendedNextStep: string;
  source: 'heuristic' | 'gemini';
}

export interface AdminProblemDetail extends ProblemWithReports {
  mergedChildren: Problem[];
  potentialDuplicates: DuplicateCandidate[];
  aiAssist?: AiModeratorAssistResponse;
}

export interface AdminUser {
  id: string;
  login: string;
  role: StaffRole;
  created_at: string;
}

export type StaffMember = AdminUser;

export interface AdminStats {
  total: number;
  fresh: number;
  underReview: number;
  pendingModeration?: number;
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
    role: StaffRole;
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
  demoModeEnabled?: boolean;
}

export type DemoRole = 'user' | 'admin';

export interface DemoSessionResponse {
  role: DemoRole;
  demoMode: true;
  userToken?: string;
  user?: UserProfile;
  adminToken?: string;
  admin?: {
    id: string;
    login: string;
    role: StaffRole;
  };
}

export interface DemoResetResponse {
  reset: true;
  seededProblems: number;
  seededReports: number;
}

export type InsightsPeriod = '7d' | '30d' | 'all';
export type ProblemSortOption = 'newest' | 'reports' | 'priority' | 'status';

export interface ProblemFilters {
  search: string;
  category: ProblemCategory | 'all';
  status: ProblemStatus | 'all';
  period?: InsightsPeriod;
  sort?: ProblemSortOption;
}

export interface CreateProblemPayload {
  title?: string;
  description: string;
  category?: ProblemCategory;
  latitude: number;
  longitude: number;
  photoFile: File | null;
  userReference?: string;
}

export interface AttachReportPayload {
  description: string;
  category?: ProblemCategory;
  latitude: number;
  longitude: number;
  photoFile: File | null;
  userReference?: string;
}

export type AppView = 'map' | 'problems' | 'profile';
export type AppLanguage = 'ru' | 'en';

export interface UserProfile {
  id: string;
  display_name: string;
  anonymous_mode: boolean;
  preferred_language: AppLanguage;
  created_at: string;
}

export interface UserContributionStats {
  submittedReports: number;
  discoveredProblems: number;
  confirmedProblems: number;
  inProgressProblems: number;
  resolvedProblems: number;
  rejectedProblems: number;
  confirmationsAdded: number;
}

export interface UserActivityItem {
  id: string;
  problem_id: string;
  problem_title: string;
  problem_status: ProblemStatus;
  event_type: ProblemEventType;
  old_status: string | null;
  new_status: string | null;
  note: string | null;
  created_at: string;
}

export interface UserProfileResponse {
  user: UserProfile;
  stats: UserContributionStats;
  myProblems: Problem[];
  myReportsCount: number;
  activity: UserActivityItem[];
  notifications: UserActivityItem[];
}

export interface InsightsOverview {
  totalReports: number;
  totalProblems: number;
  newProblems: number;
  activeProblems: number;
  confirmedProblems: number;
  transferredProblems: number;
  resolvedProblems: number;
  rejectedProblems: number;
  resolutionRate: number;
  avgResolutionHours: number | null;
  medianResolutionHours: number | null;
  sufficientResolutionSample: boolean;
  periodDeltaPercent: number | null;
}

export interface InsightsTimeseriesPoint {
  date: string;
  label: string;
  reports: number;
  resolved: number;
}

export interface InsightsCategoryItem {
  category: ProblemCategory;
  count: number;
  sharePercent: number;
  activeCount: number;
  resolvedCount: number;
}

export interface InsightsStatusItem {
  status: ProblemStatus;
  count: number;
  sharePercent: number;
}

export interface InsightsHotspot {
  id: string;
  latitude: number;
  longitude: number;
  problemCount: number;
  reportCount: number;
  dominantCategory: ProblemCategory;
  sampleTitle: string;
  problemIds: string[];
}

export interface InsightsResponse {
  period: InsightsPeriod;
  overview: InsightsOverview;
  timeseries: InsightsTimeseriesPoint[];
  categoryDistribution: InsightsCategoryItem[];
  statusDistribution: InsightsStatusItem[];
  hotspots: InsightsHotspot[];
}

export interface AiCampusInsightItem {
  id: string;
  kind: 'fact' | 'trend' | 'attention';
  title: string;
  body: string;
  category?: ProblemCategory;
  confidenceNote: string;
}

export interface AiCampusInsightsResponse {
  period: InsightsPeriod;
  sufficientData: boolean;
  sampleSize: number;
  source: 'statistical' | 'gemini';
  insights: AiCampusInsightItem[];
  notice?: string;
}
