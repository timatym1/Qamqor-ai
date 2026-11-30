import type {
  AdminAuthResponse,
  AdminAuthStatus,
  AdminProblemDetail,
  AdminStats,
  AiAnalyzeResponse,
  AttachReportPayload,
  CreateProblemPayload,
  Problem,
  ProblemCategory,
  ProblemReport,
  ProblemStatus,
  ProblemWithReports,
  PublicCampusConfig,
} from '../shared/types.ts';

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

export async function fetchCampusConfig(): Promise<PublicCampusConfig> {
  const res = await fetch('/api/config');
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить конфигурацию');
  }
  return res.json() as Promise<PublicCampusConfig>;
}

export async function loadProblems(): Promise<ProblemsLoadResult> {
  const res = await fetch('/api/problems');
  if (!res.ok) {
    throw await createApiError(res, 'Ошибка загрузки обращений');
  }
  const data = (await res.json()) as Problem[];
  return {problems: data, source: 'api'};
}

export async function fetchProblemDetails(id: string): Promise<ProblemWithReports> {
  const res = await fetch(`/api/problems/${encodeURIComponent(id)}`);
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
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось выполнить AI-анализ');
  }
  return res.json() as Promise<AiAnalyzeResponse>;
}

export async function createProblem(payload: CreateProblemPayload): Promise<Problem> {
  let res: Response;

  if (payload.photoFile) {
    const formData = new FormData();
    formData.append('title', payload.title.trim());
    formData.append('description', payload.description.trim());
    formData.append('category', payload.category);
    formData.append('latitude', String(payload.latitude));
    formData.append('longitude', String(payload.longitude));
    if (payload.userReference?.trim()) {
      formData.append('user_reference', payload.userReference.trim());
    }
    formData.append('photo', payload.photoFile);

    res = await fetch('/api/problems', {
      method: 'POST',
      body: formData,
    });
  } else {
    res = await fetch('/api/problems', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        title: payload.title.trim(),
        description: payload.description.trim(),
        category: payload.category,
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
): Promise<{problem: Problem; report: ProblemReport}> {
  let res: Response;

  if (payload.photoFile) {
    const formData = new FormData();
    formData.append('description', payload.description.trim());
    formData.append('category', payload.category);
    formData.append('latitude', String(payload.latitude));
    formData.append('longitude', String(payload.longitude));
    if (payload.userReference?.trim()) {
      formData.append('user_reference', payload.userReference.trim());
    }
    formData.append('photo', payload.photoFile);

    res = await fetch(`/api/problems/${encodeURIComponent(problemId)}/reports`, {
      method: 'POST',
      body: formData,
    });
  } else {
    res = await fetch(`/api/problems/${encodeURIComponent(problemId)}/reports`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        description: payload.description.trim(),
        category: payload.category,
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

export async function fetchAdminStats(token: string): Promise<AdminStats> {
  const res = await fetch('/api/admin/stats', {
    headers: {Authorization: `Bearer ${token}`},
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
    headers: {Authorization: `Bearer ${token}`},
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
    headers: {Authorization: `Bearer ${token}`},
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось загрузить детали обращения');
  }
  return res.json() as Promise<AdminProblemDetail>;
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
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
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
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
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
    headers: {Authorization: `Bearer ${token}`},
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
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({problemAId, problemBId}),
  });
  if (!res.ok) {
    throw await createApiError(res, 'Не удалось отклонить совпадение');
  }
  return res.json() as Promise<{dismissed: boolean}>;
}
