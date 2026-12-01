import type {
  AdminAuthResponse,
  AdminAuthStatus,
  AdminProblemDetail,
  AdminStats,
  AiAnalyzeResponse,
  AiCampusInsightsResponse,
  AiImageAnalysis,
  AiModeratorAssistResponse,
  AppLanguage,
  AttachReportPayload,
  CreateProblemPayload,
  DemoResetResponse,
  DemoRole,
  DemoSessionResponse,
  InsightsPeriod,
  InsightsResponse,
  Problem,
  ProblemCategory,
  ProblemReport,
  ProblemSortOption,
  ProblemStatus,
  ProblemWithReports,
  PublicCampusConfig,
  StaffMember,
  StaffRole,
  UserProfile,
  UserProfileResponse,
} from '../shared/types.ts';

let demoRequestEnabled = false;

export function setDemoRequestMode(enabled: boolean): void {
  demoRequestEnabled = enabled;
}

export function isDemoRequestMode(): boolean {
  return demoRequestEnabled;
}

export type DataSourceMode = 'api' | 'demo';

export interface ProblemsLoadResult {
  problems: Problem[];
  source: DataSourceMode;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function createApiError(res: Response, fallback: string): Promise<ApiError> {
  try {
    const body = (await res.json()) as {error?: string};
    if (body && typeof body.error === 'string' && body.error.trim().length > 0) {
      return new ApiError(body.error, res.status);
    }
  } catch {
    // Ignore non-JSON body
  }
  return new ApiError(`${fallback} (${res.status})`, res.status);
}

function buildUserHeaders(userToken?: string | null, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'QAMQOR',
    ...(demoRequestEnabled ? {'X-Qamqor-Demo': '1'} : {}),
    ...(extra ?? {}),
  };
  if (userToken) {
    headers['X-Qamqor-User-Token'] = userToken;
  }
  return headers;
}

function buildAdminHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...(demoRequestEnabled ? {'X-Qamqor-Demo': '1'} : {}),
    ...(extra ?? {}),
  };
}

export async function fetchCampusConfig(): Promise<PublicCampusConfig> {
  const res = await fetch('/api/config', {credentials: 'same-origin'});
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить конфигурацию');
  }
  return res.json() as Promise<PublicCampusConfig>;
}

export async function enterDemoSession(role: DemoRole): Promise<DemoSessionResponse> {
  const res = await fetch('/api/demo/session', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'QAMQOR',
    },
    credentials: 'same-origin',
    body: JSON.stringify({role}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось запустить демонстрационную сессию');
  }
  return res.json() as Promise<DemoSessionResponse>;
}

export async function resetDemoEnvironment(): Promise<DemoResetResponse> {
  const res = await fetch('/api/demo/reset', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'QAMQOR',
    },
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось сбросить демонстрационные данные');
  }
  return res.json() as Promise<DemoResetResponse>;
}

export async function loadProblems(options?: {
  period?: InsightsPeriod;
  sort?: ProblemSortOption;
}): Promise<ProblemsLoadResult> {
  const params = new URLSearchParams();
  if (options?.period && options.period !== 'all') {
    params.set('period', options.period);
  }
  if (options?.sort) {
    params.set('sort', options.sort);
  }
  const qs = params.toString();
  const res = await fetch(qs ? `/api/problems?${qs}` : '/api/problems', {
    headers: buildUserHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await createApiError(res, 'Ошибка загрузки обращений');
  }
  const data = (await res.json()) as Problem[];
  return {problems: data, source: 'api'};
}

export async function fetchProblemDetails(id: string): Promise<ProblemWithReports> {
  const res = await fetch(`/api/problems/${encodeURIComponent(id)}`, {
    headers: buildUserHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить детали обращения');
  }
  return res.json() as Promise<ProblemWithReports>;
}

export async function analyzeProblemInput(payload: {
  title: string;
  description: string;
  category?: ProblemCategory;
  latitude?: number;
  longitude?: number;
}): Promise<AiAnalyzeResponse> {
  const res = await fetch('/api/ai/analyze', {
    method: 'POST',
    headers: buildUserHeaders(null, {'Content-Type': 'application/json'}),
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось выполнить AI-анализ');
  }
  return res.json() as Promise<AiAnalyzeResponse>;
}

export async function analyzeReportImage(
  photoFile: File,
  title?: string,
  description?: string,
): Promise<AiImageAnalysis> {
  const formData = new FormData();
  formData.append('photo', photoFile);
  if (title?.trim()) formData.append('title', title.trim());
  if (description?.trim()) formData.append('description', description.trim());

  const res = await fetch('/api/ai/analyze-image', {
    method: 'POST',
    headers: buildUserHeaders(null),
    credentials: 'same-origin',
    body: formData,
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось проанализировать изображение');
  }
  return res.json() as Promise<AiImageAnalysis>;
}

export async function fetchInsights(period: InsightsPeriod): Promise<InsightsResponse> {
  const res = await fetch(`/api/insights?period=${encodeURIComponent(period)}`, {
    headers: buildUserHeaders(),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить аналитику кампуса');
  }
  return res.json() as Promise<InsightsResponse>;
}

export async function fetchAiCampusInsights(
  period: InsightsPeriod,
): Promise<AiCampusInsightsResponse> {
  const res = await fetch('/api/ai/insights', {
    method: 'POST',
    headers: buildUserHeaders(null, {'Content-Type': 'application/json'}),
    credentials: 'same-origin',
    body: JSON.stringify({period}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось сформировать AI-инсайты');
  }
  return res.json() as Promise<AiCampusInsightsResponse>;
}

export async function fetchUserProfile(
  userToken?: string | null,
): Promise<UserProfileResponse & {userToken?: string}> {
  const res = await fetch('/api/profile/me', {
    headers: buildUserHeaders(userToken),
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить профиль пользователя');
  }
  return res.json() as Promise<UserProfileResponse & {userToken?: string}>;
}

export async function updateUserProfile(
  patch: Partial<{
    display_name: string;
    anonymous_mode: boolean;
    preferred_language: AppLanguage;
  }>,
  userToken?: string | null,
): Promise<UserProfile> {
  const res = await fetch('/api/profile/me', {
    method: 'PATCH',
    headers: buildUserHeaders(userToken, {'Content-Type': 'application/json'}),
    credentials: 'same-origin',
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось обновить настройки профиля');
  }
  return res.json() as Promise<UserProfile>;
}

export async function createProblem(
  payload: CreateProblemPayload,
  userToken?: string | null,
): Promise<Problem> {
  let res: Response;
  const trimmedTitle = payload.title?.trim();

  if (payload.photoFile) {
    const formData = new FormData();
    if (trimmedTitle) {
      formData.append('title', trimmedTitle);
    }
    formData.append('description', payload.description.trim());
    if (payload.category) {
      formData.append('category', payload.category);
    }
    formData.append('latitude', String(payload.latitude));
    formData.append('longitude', String(payload.longitude));
    if (payload.userReference?.trim()) {
      formData.append('user_reference', payload.userReference.trim());
    }
    formData.append('photo', payload.photoFile);

    res = await fetch('/api/problems', {
      method: 'POST',
      headers: buildUserHeaders(userToken),
      credentials: 'same-origin',
      body: formData,
    });
  } else {
    res = await fetch('/api/problems', {
      method: 'POST',
      headers: buildUserHeaders(userToken, {'Content-Type': 'application/json'}),
      credentials: 'same-origin',
      body: JSON.stringify({
        ...(trimmedTitle ? {title: trimmedTitle} : {}),
        description: payload.description.trim(),
        ...(payload.category ? {category: payload.category} : {}),
        latitude: payload.latitude,
        longitude: payload.longitude,
        user_reference: payload.userReference?.trim() || undefined,
      }),
    });
  }

  if (!res.ok) {
    throw await createApiError(res, 'Не удалось сохранить обращение');
  }

  return res.json() as Promise<Problem>;
}

export async function attachReportToProblem(
  problemId: string,
  payload: AttachReportPayload,
  userToken?: string | null,
): Promise<{problem: Problem; report: ProblemReport}> {
  let res: Response;

  if (payload.photoFile) {
    const formData = new FormData();
    formData.append('description', payload.description.trim());
    if (payload.category) {
      formData.append('category', payload.category);
    }
    formData.append('latitude', String(payload.latitude));
    formData.append('longitude', String(payload.longitude));
    if (payload.userReference?.trim()) {
      formData.append('user_reference', payload.userReference.trim());
    }
    formData.append('photo', payload.photoFile);

    res = await fetch(`/api/problems/${encodeURIComponent(problemId)}/reports`, {
      method: 'POST',
      headers: buildUserHeaders(userToken),
      credentials: 'same-origin',
      body: formData,
    });
  } else {
    res = await fetch(`/api/problems/${encodeURIComponent(problemId)}/reports`, {
      method: 'POST',
      headers: buildUserHeaders(userToken, {'Content-Type': 'application/json'}),
      credentials: 'same-origin',
      body: JSON.stringify({
        description: payload.description.trim(),
        ...(payload.category ? {category: payload.category} : {}),
        latitude: payload.latitude,
        longitude: payload.longitude,
        user_reference: payload.userReference?.trim() || undefined,
      }),
    });
  }

  if (!res.ok) {
    throw await createApiError(res, 'Не удалось прикрепить подтверждение');
  }

  return res.json() as Promise<{problem: Problem; report: ProblemReport}>;
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/admin/auth/status');
  if (!res.ok) {
    throw await createApiError(res, 'Ошибка проверки статуса авторизации');
  }
  return res.json() as Promise<AdminAuthStatus>;
}

export async function bootstrapAdminAccount(
  login: string,
  password: string,
): Promise<AdminAuthResponse> {
  const res = await fetch('/api/admin/auth/bootstrap', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({login, password}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось создать администратора');
  }
  return res.json() as Promise<AdminAuthResponse>;
}

export async function loginAdminAccount(
  login: string,
  password: string,
): Promise<AdminAuthResponse> {
  const res = await fetch('/api/admin/auth/login', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({login, password}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Ошибка входа');
  }
  return res.json() as Promise<AdminAuthResponse>;
}

export async function fetchAdminMe(
  token: string,
): Promise<{admin: {id: string; login: string; role: StaffRole}}> {
  const res = await fetch('/api/admin/auth/me', {
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось проверить сессию сотрудника');
  }
  return res.json() as Promise<{admin: {id: string; login: string; role: StaffRole}}>;
}

export async function fetchStaffList(token: string): Promise<StaffMember[]> {
  const res = await fetch('/api/admin/staff', {
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить список сотрудников');
  }
  return res.json() as Promise<StaffMember[]>;
}

export async function createStaffMember(
  token: string,
  payload: {login: string; password: string; role: StaffRole},
): Promise<StaffMember> {
  const res = await fetch('/api/admin/staff', {
    method: 'POST',
    headers: buildAdminHeaders(token, {'Content-Type': 'application/json'}),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось создать учётную запись сотрудника');
  }
  return res.json() as Promise<StaffMember>;
}

export async function deleteStaffMember(
  token: string,
  id: string,
): Promise<{deleted: boolean; id: string}> {
  const res = await fetch(`/api/admin/staff/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось удалить сотрудника');
  }
  return res.json() as Promise<{deleted: boolean; id: string}>;
}

export async function fetchAdminStats(token: string): Promise<AdminStats> {
  const res = await fetch('/api/admin/stats', {
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить статистику');
  }
  return res.json() as Promise<AdminStats>;
}

export async function fetchAdminProblems(
  token: string,
  sort: 'created_at' | 'status' = 'created_at',
  order: 'asc' | 'desc' = 'desc',
): Promise<Problem[]> {
  const params = new URLSearchParams({sort, order});
  const res = await fetch(`/api/admin/problems?${params.toString()}`, {
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить список обращений');
  }
  return res.json() as Promise<Problem[]>;
}

export async function fetchAdminProblemDetails(
  token: string,
  id: string,
): Promise<AdminProblemDetail> {
  const res = await fetch(`/api/admin/problems/${encodeURIComponent(id)}`, {
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить детали обращения');
  }
  return res.json() as Promise<AdminProblemDetail>;
}

export async function fetchModeratorAiAssist(
  token: string,
  id: string,
): Promise<AiModeratorAssistResponse> {
  const res = await fetch(`/api/admin/problems/${encodeURIComponent(id)}/ai-assist`, {
    method: 'POST',
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось получить AI-рекомендацию');
  }
  return res.json() as Promise<AiModeratorAssistResponse>;
}

export async function updateAdminProblem(
  token: string,
  id: string,
  patch: Partial<{
    title: string;
    description: string;
    category: ProblemCategory;
    status: ProblemStatus;
    is_hidden: boolean;
  }>,
): Promise<Problem> {
  const res = await fetch(`/api/admin/problems/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: buildAdminHeaders(token, {'Content-Type': 'application/json'}),
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось обновить обращение');
  }
  return res.json() as Promise<Problem>;
}

export async function mergeAdminProblems(
  token: string,
  sourceId: string,
  targetProblemId: string,
): Promise<{mergedSourceId: string; targetProblem: Problem}> {
  const res = await fetch(`/api/admin/problems/${encodeURIComponent(sourceId)}/merge`, {
    method: 'POST',
    headers: buildAdminHeaders(token, {'Content-Type': 'application/json'}),
    body: JSON.stringify({targetProblemId}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось объединить дубли');
  }
  return res.json() as Promise<{mergedSourceId: string; targetProblem: Problem}>;
}

export async function unmergeAdminProblem(
  token: string,
  childId: string,
): Promise<{restoredProblem: Problem; parentId: string}> {
  const res = await fetch(`/api/admin/problems/${encodeURIComponent(childId)}/unmerge`, {
    method: 'POST',
    headers: buildAdminHeaders(token),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось разъединить обращение');
  }
  return res.json() as Promise<{restoredProblem: Problem; parentId: string}>;
}

export async function dismissDuplicatePair(
  token: string,
  problemAId: string,
  problemBId: string,
): Promise<{dismissed: boolean}> {
  const res = await fetch('/api/admin/duplicates/dismiss', {
    method: 'POST',
    headers: buildAdminHeaders(token, {'Content-Type': 'application/json'}),
    body: JSON.stringify({problemAId, problemBId}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось отклонить совпадение');
  }
  return res.json() as Promise<{dismissed: boolean}>;
}
