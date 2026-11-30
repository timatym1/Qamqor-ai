import {
  ArrowLeft,
  ArrowUpDown,
  Ban,
  ChevronRight,
  Eye,
  EyeOff,
  GitMerge,
  Lock,
  LogOut,
  RotateCcw,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {formatCoordinates, formatDateRu} from '../lib/geo.ts';
import {
  ApiError,
  bootstrapAdminAccount,
  dismissDuplicatePair,
  fetchAdminAuthStatus,
  fetchAdminProblemDetails,
  fetchAdminProblems,
  fetchAdminStats,
  loginAdminAccount,
  mergeAdminProblems,
  unmergeAdminProblem,
  updateAdminProblem,
} from '../lib/problemsApi.ts';
import {
  ALLOWED_STATUS_TRANSITIONS,
  PROBLEM_CATEGORIES,
  type AdminAuthStatus,
  type AdminProblemDetail,
  type AdminStats,
  type Problem,
  type ProblemCategory,
  type ProblemStatus,
} from '../shared/types.ts';
import {CATEGORY_SHORT_LABEL} from './CategoryMeta.tsx';
import {StatusBadge} from './StatusBadge.tsx';

interface AdminPanelProps {
  authToken: string | null;
  adminLogin: string | null;
  onAuthenticated: (token: string, login: string) => void;
  onLogout: () => void;
  onPublicDataChanged: () => void;
}

type SortField = 'created_at' | 'status';

export function AdminPanel({
  authToken,
  adminLogin,
  onAuthenticated,
  onLogout,
  onPublicDataChanged,
}: AdminPanelProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginInput, setLoginInput] = useState('admin');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [problems, setProblems] = useState<Problem[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<AdminProblemDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [sortBy, setSortBy] = useState<SortField>('created_at');
  const [sortAsc, setSortAsc] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');

  useEffect(() => {
    let cancelled = false;
    setAuthLoading(true);
    fetchAdminAuthStatus()
      .then((status) => {
        if (!cancelled) {
          setAuthStatus(status);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAuthError(err instanceof Error ? err.message : 'Ошибка проверки доступа');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuthLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSessionExpiry = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError('Сессия администратора истекла. Выполните вход повторно.');
        onLogout();
        return true;
      }
      return false;
    },
    [onLogout],
  );

  const loadAdminData = useCallback(async () => {
    if (!authToken) return;
    setDataLoading(true);
    setDataError(null);
    try {
      const [nextStats, nextProblems] = await Promise.all([
        fetchAdminStats(authToken),
        fetchAdminProblems(authToken, sortBy, sortAsc ? 'asc' : 'desc'),
      ]);
      setStats(nextStats);
      setProblems(nextProblems);
      setSelectedId((prev) => prev ?? nextProblems[0]?.id ?? null);
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      const message =
        err instanceof Error ? err.message : 'Не удалось загрузить данные панели';
      setDataError(message);
    } finally {
      setDataLoading(false);
    }
  }, [authToken, sortBy, sortAsc, handleSessionExpiry]);

  const loadSelectedDetail = useCallback(
    async (isCancelled?: () => boolean) => {
      if (!authToken || !selectedId) {
        setSelectedDetail(null);
        return;
      }
      setDetailLoading(true);
      try {
        const detail = await fetchAdminProblemDetails(authToken, selectedId);
        if (!isCancelled?.()) {
          setSelectedDetail(detail);
        }
      } catch (err) {
        if (handleSessionExpiry(err)) return;
        if (!isCancelled?.()) {
          setSelectedDetail(null);
        }
      } finally {
        if (!isCancelled?.()) {
          setDetailLoading(false);
        }
      }
    },
    [authToken, selectedId, handleSessionExpiry],
  );

  useEffect(() => {
    if (authToken) {
      void loadAdminData();
    }
  }, [authToken, loadAdminData]);

  useEffect(() => {
    if (!authToken || !selectedId) {
      setSelectedDetail(null);
      return;
    }
    let cancelled = false;
    void loadSelectedDetail(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [authToken, selectedId, problems, loadSelectedDetail]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);

    try {
      const isBootstrap = authStatus && !authStatus.initialized;
      const result = isBootstrap
        ? await bootstrapAdminAccount(loginInput.trim(), passwordInput)
        : await loginAdminAccount(loginInput.trim(), passwordInput);
      setPasswordInput('');
      setAuthStatus({initialized: true, envPasscodeActive: Boolean(authStatus?.envPasscodeActive)});
      onAuthenticated(result.token, result.admin.login);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Ошибка аутентификации');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const selectedProblem = useMemo(
    () => problems.find((p) => p.id === selectedId) ?? null,
    [problems, selectedId],
  );

  const mergeCandidates = useMemo(() => {
    if (!selectedProblem) return [];
    return problems.filter(
      (p) =>
        p.id !== selectedProblem.id &&
        !p.merged_into_id &&
        !p.is_hidden,
    );
  }, [problems, selectedProblem]);

  const handlePatch = async (
    id: string,
    patch: Partial<{category: ProblemCategory; status: ProblemStatus; is_hidden: boolean}>,
  ) => {
    if (!authToken) return;
    setActionError(null);
    setActionBusy(true);
    try {
      await updateAdminProblem(authToken, id, patch);
      await loadAdminData();
      onPublicDataChanged();
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setActionError(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
    } finally {
      setActionBusy(false);
    }
  };

  const handleMerge = async (sourceId: string, targetId: string) => {
    if (!authToken || !sourceId || !targetId) return;
    setActionError(null);
    setActionBusy(true);
    try {
      await mergeAdminProblems(authToken, sourceId, targetId);
      setMergeTargetId('');
      await loadAdminData();
      onPublicDataChanged();
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setActionError(err instanceof Error ? err.message : 'Не удалось объединить дубли');
    } finally {
      setActionBusy(false);
    }
  };

  const handleUnmerge = async (childId: string) => {
    if (!authToken) return;
    setActionError(null);
    setActionBusy(true);
    try {
      await unmergeAdminProblem(authToken, childId);
      await loadAdminData();
      onPublicDataChanged();
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setActionError(err instanceof Error ? err.message : 'Не удалось разъединить обращение');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDismissDuplicate = async (otherId: string) => {
    if (!authToken || !selectedProblem) return;
    setActionError(null);
    setActionBusy(true);
    try {
      await dismissDuplicatePair(authToken, selectedProblem.id, otherId);
      await loadSelectedDetail();
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setActionError(err instanceof Error ? err.message : 'Не удалось отклонить совпадение');
    } finally {
      setActionBusy(false);
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortBy(field);
      setSortAsc(false);
    }
  };

  const selectProblemForEdit = (problemId: string) => {
    setSelectedId(problemId);
    setMergeTargetId('');
    setActionError(null);
    setMobileInspectorOpen(true);
  };

  if (!authToken) {
    const isFirstRunSetup = authStatus && !authStatus.initialized;

    return (
      <div className="flex-1 overflow-y-auto bg-slate-50 p-4 md:p-8 pb-mobile-nav md:pb-8 flex items-center justify-center">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 md:p-6 space-y-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Защищённый доступ</span>
            </div>
            <h1 className="text-xl font-semibold text-slate-900">
              {isFirstRunSetup
                ? 'Первичная настройка администратора'
                : 'Вход в панель модерации'}
            </h1>
            <p className="text-sm text-slate-600">
              {isFirstRunSetup
                ? 'Создайте пароль первого администратора для защиты операций модерации.'
                : 'Введите учётные данные администратора для управления обращениями.'}
            </p>
          </div>

          {authLoading ? (
            <p className="text-sm text-slate-500">Проверка статуса авторизации...</p>
          ) : (
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label htmlFor="admin-login" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Логин
                </label>
                <input
                  id="admin-login"
                  type="text"
                  required
                  minLength={3}
                  value={loginInput}
                  onChange={(e) => setLoginInput(e.target.value)}
                  disabled={authSubmitting}
                  className="w-full min-h-[44px] md:min-h-[40px] px-3 text-base md:text-sm bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  {authStatus?.envPasscodeActive ? 'Пароль (ADMIN_PASSCODE)' : 'Пароль'}
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  minLength={isFirstRunSetup ? 8 : 1}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  disabled={authSubmitting}
                  placeholder={isFirstRunSetup ? 'Минимум 8 символов' : 'Введите пароль'}
                  className="w-full min-h-[44px] md:min-h-[40px] px-3 text-base md:text-sm bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
                />
              </div>

              {authError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[48px] md:min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {authSubmitting
                  ? 'Проверка...'
                  : isFirstRunSetup
                    ? 'Создать администратора и войти'
                    : 'Войти'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 sm:p-4 md:p-6 pb-mobile-nav md:pb-6">
      <div className="max-w-7xl mx-auto space-y-4 md:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-lg md:text-xl font-semibold text-slate-900">
              Панель модерации
            </h1>
            <p className="text-xs md:text-sm text-slate-600">
              Проверка обращений, обновление статусов, скрытие и объединение дублей.
            </p>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-3">
            <span className="text-xs text-slate-600 font-mono">
              {adminLogin}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Выйти</span>
            </button>
          </div>
        </div>

        {/* 5-metric summary strip from SQLite */}
        <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          {[
            {label: 'Всего', value: stats?.total ?? 0},
            {label: 'Новые', value: stats?.fresh ?? 0},
            {label: 'Подтверждено', value: stats?.confirmed ?? 0},
            {label: 'Передано', value: stats?.transferred ?? 0},
            {label: 'Решено', value: stats?.resolved ?? 0},
          ].map((metric) => (
            <div key={metric.label} className="p-3.5 md:p-4">
              <div className="text-xs text-slate-500">{metric.label}</div>
              <div className="mt-1 text-xl md:text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {metric.value}
              </div>
            </div>
          ))}
        </div>

        {dataError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800">
            <span>{dataError}</span>
            <button
              type="button"
              onClick={() => void loadAdminData()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-red-300 font-medium cursor-pointer"
            >
              Повторить
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Mobile & Tablet card list (< lg) — hides while editing a problem on < lg */}
          <div
            className={`lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden ${
              mobileInspectorOpen && selectedProblem ? 'hidden lg:block' : 'block'
            }`}
          >
            {dataLoading && problems.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">Загрузка обращений...</div>
            ) : problems.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">Обращений в базе данных пока нет.</div>
            ) : (
              <>
                {/* Mobile stacked cards (< md) — zero horizontal overflow on 320px */}
                <div className="md:hidden divide-y divide-slate-200">
                  <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-mono tabular-nums">Записей: {problems.length}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="min-h-[32px] px-2 rounded border border-slate-200 bg-white inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 cursor-pointer"
                      >
                        <span>Статус</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSort('created_at')}
                        className="min-h-[32px] px-2 rounded border border-slate-200 bg-white inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 cursor-pointer"
                      >
                        <span>Дата</span>
                        <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {problems.map((problem) => {
                    const isSelected = selectedProblem?.id === problem.id;
                    return (
                      <button
                        key={problem.id}
                        type="button"
                        onClick={() => selectProblemForEdit(problem.id)}
                        className={`w-full p-3.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected ? 'bg-blue-50/70' : 'active:bg-slate-50'
                        } ${problem.is_hidden ? 'opacity-60' : ''}`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold text-slate-900 leading-snug">
                            {problem.title}
                            {problem.merged_into_id && (
                              <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                                (дубль)
                              </span>
                            )}
                          </div>
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
                            <span>{CATEGORY_SHORT_LABEL[problem.category]}</span>
                            <span aria-hidden="true">·</span>
                            <StatusBadge status={problem.status} />
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            {formatDateRu(problem.created_at)} · повторов: {problem.report_count}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>

                {/* Tablet & Desktop table (>= md) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                        <th className="py-3 px-4">Проблема</th>
                        <th className="py-3 px-3">Категория</th>
                        <th className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => toggleSort('status')}
                            className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                          >
                            <span>Статус</span>
                            <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </th>
                        <th className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => toggleSort('created_at')}
                            className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                          >
                            <span>Дата</span>
                            <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </th>
                        <th className="py-3 px-4 text-right">Повторы</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {problems.map((problem) => {
                        const isSelected = selectedProblem?.id === problem.id;
                        return (
                          <tr
                            key={problem.id}
                            onClick={() => selectProblemForEdit(problem.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                            } ${problem.is_hidden ? 'opacity-55' : ''}`}
                          >
                            <td className="py-3 px-4 font-medium text-slate-900 max-w-[220px] truncate">
                              {problem.title}
                              {problem.merged_into_id && (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                                  (дубль)
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                              {CATEGORY_SHORT_LABEL[problem.category]}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <StatusBadge status={problem.status} />
                            </td>
                            <td className="py-3 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {formatDateRu(problem.created_at)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-800">
                              {problem.report_count}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Inspector panel — full screen/focused on mobile when tapped, sticky side panel on desktop */}
          <div
            className={`lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 md:p-5 ${
              mobileInspectorOpen && selectedProblem ? 'block' : 'hidden lg:block'
            }`}
          >
            {!selectedProblem ? (
              <p className="text-sm text-slate-500">
                Выберите обращение из списка для проверки и модерации.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="lg:hidden pb-3 border-b border-slate-200">
                  <button
                    type="button"
                    onClick={() => setMobileInspectorOpen(false)}
                    className="min-h-[40px] px-2 -ml-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Назад к списку обращений</span>
                  </button>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-mono tabular-nums text-slate-500">
                      {formatDateRu(selectedProblem.created_at)} ·{' '}
                      {formatCoordinates(
                        selectedProblem.latitude,
                        selectedProblem.longitude,
                      )}
                    </div>
                    <h2 className="mt-1 text-base font-semibold text-slate-900">
                      {selectedProblem.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(null);
                      setMobileInspectorOpen(false);
                    }}
                    aria-label="Снять выделение"
                    className="hidden lg:inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {selectedProblem.description}
                </p>

                {selectedProblem.photo_url && (
                  <img
                    src={selectedProblem.photo_url}
                    alt={`Фото: ${selectedProblem.title}`}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[16/10] object-cover rounded-lg border border-slate-200"
                  />
                )}

                {actionError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {actionError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  <div>
                    <label
                      htmlFor="admin-status-select"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Статус (допустимые переходы)
                    </label>
                    <select
                      id="admin-status-select"
                      value={selectedProblem.status}
                      disabled={actionBusy}
                      onChange={(e) =>
                        void handlePatch(selectedProblem.id, {
                          status: e.target.value as ProblemStatus,
                        })
                      }
                      className="w-full min-h-[44px] md:min-h-[40px] px-3 text-sm md:text-xs bg-white border border-slate-300 rounded-lg text-slate-900 disabled:opacity-50"
                    >
                      {ALLOWED_STATUS_TRANSITIONS[selectedProblem.status].map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="admin-category-select"
                      className="block text-xs font-medium text-slate-600 mb-1"
                    >
                      Категория
                    </label>
                    <select
                      id="admin-category-select"
                      value={selectedProblem.category}
                      disabled={actionBusy}
                      onChange={(e) =>
                        void handlePatch(selectedProblem.id, {
                          category: e.target.value as ProblemCategory,
                        })
                      }
                      className="w-full min-h-[44px] md:min-h-[40px] px-3 text-sm md:text-xs bg-white border border-slate-300 rounded-lg text-slate-900 disabled:opacity-50"
                    >
                      {PROBLEM_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Potential duplicates suggested by AI/geo engine */}
                {!selectedProblem.merged_into_id && (
                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        Потенциальные дубли поблизости
                      </span>
                      {detailLoading && (
                        <span className="text-[11px] text-slate-400">Поиск...</span>
                      )}
                    </div>

                    {selectedDetail && selectedDetail.potentialDuplicates.length > 0 ? (
                      <ul className="space-y-2">
                        {selectedDetail.potentialDuplicates.map((dup) => (
                          <li
                            key={dup.problem.id}
                            className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/50 space-y-2 text-xs"
                          >
                            <div>
                              <div className="font-medium text-slate-900">
                                {dup.problem.title}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-600 font-mono tabular-nums">
                                ~{dup.distanceMeters} м · совпадение {Math.round(dup.score * 100)}% · повторов: {dup.problem.report_count}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {dup.reason}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleMerge(dup.problem.id, selectedProblem.id)}
                                className="min-h-[38px] px-3 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Объединить в эту</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleDismissDuplicate(dup.problem.id)}
                                className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Не дубликат</span>
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      !detailLoading && (
                        <p className="text-[11px] text-slate-500">
                          Совпадающих обращений в радиусе 120 м не обнаружено.
                        </p>
                      )
                    )}
                  </div>
                )}

                {/* Merged child duplicates absorbed into this problem (with Unmerge action) */}
                {selectedDetail && selectedDetail.mergedChildren.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <div className="text-xs font-medium text-slate-700">
                      Объединённые дубли ({selectedDetail.mergedChildren.length})
                    </div>
                    <ul className="space-y-1.5">
                      {selectedDetail.mergedChildren.map((child) => (
                        <li
                          key={child.id}
                          className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-800 truncate">
                              {child.title}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {formatDateRu(child.created_at)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleUnmerge(child.id)}
                            className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Разъединить</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!selectedProblem.merged_into_id && (
                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <label
                      htmlFor="merge-target-select"
                      className="block text-xs font-medium text-slate-600"
                    >
                      Объединить эту проблему как дубль с другой
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        id="merge-target-select"
                        value={mergeTargetId}
                        disabled={actionBusy}
                        onChange={(e) => setMergeTargetId(e.target.value)}
                        className="flex-1 min-h-[44px] md:min-h-[40px] px-3 text-sm md:text-xs bg-white border border-slate-300 rounded-lg text-slate-900 min-w-0 disabled:opacity-50"
                      >
                        <option value="">Выберите основную проблему...</option>
                        {mergeCandidates.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.title} ({candidate.report_count})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!mergeTargetId || actionBusy}
                        onClick={() => void handleMerge(selectedProblem.id, mergeTargetId)}
                        className="min-h-[44px] md:min-h-[40px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Объединить</span>
                      </button>
                    </div>
                  </div>
                )}

                {selectedDetail && selectedDetail.reports.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 space-y-2">
                    <div className="text-xs font-medium text-slate-700">
                      Связанные сообщения ({selectedDetail.reports.length})
                    </div>
                    <ul className="max-h-40 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/50">
                      {selectedDetail.reports.map((rep) => (
                        <li key={rep.id} className="p-2.5 text-xs space-y-0.5">
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {formatDateRu(rep.created_at)} · {rep.category}
                          </div>
                          <p className="text-slate-700">{rep.description}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      void handlePatch(selectedProblem.id, {
                        is_hidden: !selectedProblem.is_hidden,
                      })
                    }
                    className={`min-h-[44px] md:min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                      selectedProblem.is_hidden
                        ? 'border-slate-300 text-slate-800 hover:bg-slate-50'
                        : 'border-red-300 text-red-700 hover:bg-red-50'
                    }`}
                  >
                    {selectedProblem.is_hidden ? (
                      <>
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Вернуть на карту</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Скрыть обращение</span>
                      </>
                    )}
                  </button>

                  {selectedProblem.merged_into_id && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleUnmerge(selectedProblem.id)}
                      className="min-h-[44px] md:min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Разъединить (вернуть на карту)</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
