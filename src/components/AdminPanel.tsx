import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  Ban,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  GitMerge,
  ImageOff,
  LayoutList,
  Lock,
  LogOut,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
import {formatCoordinates, formatDateRu} from '../lib/geo.ts';
import {getEventTypeLabel} from '../lib/i18n.ts';
import {
  ApiError,
  bootstrapAdminAccount,
  createStaffMember,
  deleteStaffMember,
  dismissDuplicatePair,
  fetchAdminAuthStatus,
  fetchAdminProblemDetails,
  fetchAdminProblems,
  fetchAdminStats,
  fetchModeratorAiAssist,
  fetchStaffList,
  loginAdminAccount,
  mergeAdminProblems,
  unmergeAdminProblem,
  updateAdminProblem,
} from '../lib/problemsApi.ts';
import {
  ALLOWED_STATUS_TRANSITIONS,
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  type AdminAuthStatus,
  type AdminProblemDetail,
  type AdminStats,
  type AiModeratorAssistResponse,
  type Problem,
  type ProblemCategory,
  type ProblemStatus,
  type PublicCampusConfig,
  type StaffMember,
  type StaffRole,
} from '../shared/types.ts';
import {CATEGORY_SHORT_LABEL} from './CategoryMeta.tsx';
import {ConfirmDialog} from './ConfirmDialog.tsx';
import {InsightsView} from './InsightsView.tsx';
import {PriorityBadge, StatusBadge} from './StatusBadge.tsx';

interface AdminPanelProps {
  authToken: string | null;
  adminLogin: string | null;
  adminRole: StaffRole | null;
  onAuthenticated: (token: string, login: string, role: StaffRole) => void;
  onLogout: () => void;
  onPublicDataChanged: () => void;
  onExitAdmin: () => void;
  demoMode?: boolean;
  onSwitchRole?: () => void;
  onRequestDemoReset?: () => void;
  demoResetBusy?: boolean;
  refreshKey?: number;
  campusConfig?: PublicCampusConfig | null;
}

type SortField = 'created_at' | 'status';
type AdminTab = 'moderation' | 'analytics' | 'staff';
type StatusFilterValue = 'all' | 'pending_queue' | ProblemStatus;

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'default' | 'danger';
  action: () => Promise<void>;
}

const PAGE_SIZE = 8;

export function AdminPanel({
  authToken,
  adminLogin,
  adminRole,
  onAuthenticated,
  onLogout,
  onPublicDataChanged,
  onExitAdmin,
  demoMode = false,
  onSwitchRole,
  onRequestDemoReset,
  demoResetBusy = false,
  refreshKey = 0,
  campusConfig = null,
}: AdminPanelProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginInput, setLoginInput] = useState('admin');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('moderation');
  const [problems, setProblems] = useState<Problem[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Queue filter, search & pagination state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [categoryFilter, setCategoryFilter] = useState<ProblemCategory | 'all'>('all');
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<AdminProblemDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailPhotoError, setDetailPhotoError] = useState(false);
  const [aiAssistOverride, setAiAssistOverride] = useState<AiModeratorAssistResponse | null>(null);
  const [aiAssistLoading, setAiAssistLoading] = useState(false);

  const [sortBy, setSortBy] = useState<SortField>('created_at');
  const [sortAsc, setSortAsc] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);

  // Staff management state (production admin-only)
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [newStaffLogin, setNewStaffLogin] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('moderator');
  const [staffBusy, setStaffBusy] = useState(false);

  useEffect(() => {
    if (demoMode) {
      setAuthLoading(false);
      return;
    }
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
  }, [demoMode]);

  const handleSessionExpiry = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError('Сессия сотрудника истекла. Выполните вход повторно.');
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
      setSelectedId((prev) => {
        if (prev && nextProblems.some((p) => p.id === prev)) {
          return prev;
        }
        return nextProblems[0]?.id ?? null;
      });
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      const message =
        err instanceof Error ? err.message : 'Не удалось загрузить данные панели';
      setDataError(message);
    } finally {
      setDataLoading(false);
    }
  }, [authToken, sortBy, sortAsc, handleSessionExpiry]);

  const loadStaff = useCallback(async () => {
    if (!authToken || adminRole !== 'admin' || demoMode) return;
    setStaffLoading(true);
    setStaffError(null);
    try {
      const list = await fetchStaffList(authToken);
      setStaffList(list);
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setStaffError(err instanceof Error ? err.message : 'Ошибка загрузки сотрудников');
    } finally {
      setStaffLoading(false);
    }
  }, [authToken, adminRole, demoMode, handleSessionExpiry]);

  const loadSelectedDetail = useCallback(
    async (isCancelled?: () => boolean) => {
      if (!authToken || !selectedId) {
        setSelectedDetail(null);
        setAiAssistOverride(null);
        return;
      }
      setDetailLoading(true);
      setAiAssistOverride(null);
      setDetailPhotoError(false);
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
  }, [authToken, refreshKey, loadAdminData]);

  useEffect(() => {
    if (authToken && adminRole === 'admin' && !demoMode && activeTab === 'staff') {
      void loadStaff();
    }
  }, [authToken, adminRole, demoMode, activeTab, loadStaff]);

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

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, categoryFilter, sortBy, sortAsc]);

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
      onAuthenticated(result.token, result.admin.login, result.admin.role);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Ошибка аутентификации');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const filteredProblems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return problems.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'pending_queue') {
        if (p.status !== 'Новое' && p.status !== 'На проверке') return false;
      } else if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }
      if (query) {
        const hay = `${p.title} ${p.description}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [problems, searchQuery, statusFilter, categoryFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProblems.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProblems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProblems.slice(start, start + PAGE_SIZE);
  }, [filteredProblems, safePage]);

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

  const handleRunDeepAiAssist = async () => {
    if (!authToken || !selectedProblem) return;
    setAiAssistLoading(true);
    try {
      const assist = await fetchModeratorAiAssist(authToken, selectedProblem.id);
      setAiAssistOverride(assist);
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setActionError(err instanceof Error ? err.message : 'Не удалось получить AI-рекомендацию');
    } finally {
      setAiAssistLoading(false);
    }
  };

  const handleCreateStaff = async (e: FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setStaffBusy(true);
    setStaffError(null);
    try {
      await createStaffMember(authToken, {
        login: newStaffLogin.trim(),
        password: newStaffPassword,
        role: newStaffRole,
      });
      setNewStaffLogin('');
      setNewStaffPassword('');
      setNewStaffRole('moderator');
      await loadStaff();
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setStaffError(err instanceof Error ? err.message : 'Ошибка добавления сотрудника');
    } finally {
      setStaffBusy(false);
    }
  };

  const handleDeleteStaff = async (id: string) => {
    if (!authToken) return;
    setStaffBusy(true);
    setStaffError(null);
    try {
      await deleteStaffMember(authToken, id);
      await loadStaff();
    } catch (err) {
      if (handleSessionExpiry(err)) return;
      setStaffError(err instanceof Error ? err.message : 'Ошибка удаления сотрудника');
    } finally {
      setStaffBusy(false);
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

  const activeAiAssist = aiAssistOverride ?? selectedDetail?.aiAssist ?? null;
  const pendingModerationCount =
    stats?.pendingModeration ?? (stats ? stats.fresh + stats.underReview : 0);

  const requestConfirmStatusReject = (problem: Problem) => {
    setPendingConfirm({
      title: 'Отклонить обращение?',
      description: `Обращение «${problem.title}» будет переведено в статус «Отклонено» и скрыто с публичной карты кампуса.`,
      confirmLabel: 'Отклонить обращение',
      tone: 'danger',
      action: () => handlePatch(problem.id, {status: 'Отклонено'}),
    });
  };

  const requestConfirmHideToggle = (problem: Problem) => {
    if (problem.is_hidden) {
      void handlePatch(problem.id, {is_hidden: false});
      return;
    }
    setPendingConfirm({
      title: 'Скрыть обращение с карты?',
      description: `Маркер «${problem.title}» перестанет отображаться пользователям. Вы сможете вернуть его позже.`,
      confirmLabel: 'Скрыть обращение',
      tone: 'danger',
      action: () => handlePatch(problem.id, {is_hidden: true}),
    });
  };

  const requestConfirmMerge = (sourceId: string, sourceTitle: string, targetId: string) => {
    setPendingConfirm({
      title: 'Объединить дубликаты?',
      description: `Все сообщения и подтверждения из «${sourceTitle}» будут перенесены в выбранную основную проблему, а дубль скроется с карты.`,
      confirmLabel: 'Объединить дубли',
      tone: 'default',
      action: () => handleMerge(sourceId, targetId),
    });
  };

  const topBar = (
    <header className="h-14 px-3.5 md:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-2.5 shrink-0">
      <div className="flex items-center gap-2 md:gap-3 min-w-0">
        <span className="text-base md:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          QAMQOR AI
        </span>
        <span className="text-slate-300" aria-hidden="true">/</span>
        <span className="text-xs md:text-sm font-medium text-slate-600 truncate">
          Консоль модерации
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {demoMode && onRequestDemoReset && (
          <button
            type="button"
            disabled={demoResetBusy}
            onClick={onRequestDemoReset}
            className="min-h-[38px] px-2.5 sm:px-3 rounded-lg border border-amber-300 bg-amber-50/70 text-xs font-medium text-amber-900 hover:bg-amber-100/80 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Сбросить демо</span>
          </button>
        )}

        {demoMode && onSwitchRole ? (
          <button
            type="button"
            onClick={onSwitchRole}
            className="min-h-[38px] px-3 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Сменить роль</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onExitAdmin}
            className="min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Вернуться к карте</span>
          </button>
        )}
      </div>
    </header>
  );

  if (!authToken) {
    const isFirstRunSetup = authStatus && !authStatus.initialized;

    return (
      <div className="h-dvh flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
        {topBar}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 flex items-center justify-center">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 md:p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Защищённый контур сотрудников</span>
              </div>
              <h1 className="text-xl font-semibold text-slate-900">
                {isFirstRunSetup
                  ? 'Первичная настройка администратора'
                  : 'Вход для модераторов и администраторов'}
              </h1>
              <p className="text-sm text-slate-600">
                {isFirstRunSetup
                  ? 'Создайте пароль первого администратора для защиты операций модерации.'
                  : 'Введите учётные данные сотрудника для управления обращениями кампуса.'}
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
      </div>
    );
  }

  return (
    <div className="h-dvh flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      {topBar}

      <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 md:p-6">
        <div className="max-w-7xl mx-auto space-y-4 md:space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-lg md:text-xl font-semibold text-slate-900">
                Модерация и управление обращениями
              </h1>
              <p className="text-xs md:text-sm text-slate-600">
                Проверка обращений, обновление статусов, аналитика и работа с дублями.
              </p>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-3">
              <div className="text-xs text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                <span className="font-mono">{adminLogin}</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  {demoMode
                    ? 'Демо-администратор'
                    : adminRole === 'admin'
                      ? 'Администратор'
                      : 'Модератор'}
                </span>
              </div>
              {!demoMode && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Выйти</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('moderation')}
              className={`min-h-[42px] px-3 border-b-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'moderation'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Очередь модерации ({problems.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`min-h-[42px] px-3 border-b-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'analytics'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Аналитика и AI-инсайты</span>
            </button>

            {adminRole === 'admin' && !demoMode && (
              <button
                type="button"
                onClick={() => setActiveTab('staff')}
                className={`min-h-[42px] px-3 border-b-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  activeTab === 'staff'
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Сотрудники и роли</span>
              </button>
            )}
          </div>

          {activeTab === 'analytics' ? (
            <div className="-mx-3.5 sm:-mx-4 md:-mx-6 -mt-2">
              <InsightsView
                campusConfig={campusConfig}
                onNavigateToProblems={(nextFilter) => {
                  setCategoryFilter(nextFilter.category ?? 'all');
                  setStatusFilter(nextFilter.status ?? 'all');
                  setActiveTab('moderation');
                }}
                onFocusHotspotOnMap={(hotspot) => {
                  const targetId = hotspot.problemIds[0] ?? null;
                  setActiveTab('moderation');
                  if (targetId && problems.some((p) => p.id === targetId)) {
                    selectProblemForEdit(targetId);
                  }
                }}
                lang="ru"
              />
            </div>
          ) : activeTab === 'staff' && adminRole === 'admin' && !demoMode ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Учётные записи сотрудников ({staffList.length})
                  </h2>
                </div>
                {staffLoading ? (
                  <div className="p-5 text-xs text-slate-500">Загрузка...</div>
                ) : (
                  <ul className="divide-y divide-slate-200">
                    {staffList.map((member) => (
                      <li
                        key={member.id}
                        className="p-3.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-slate-900 font-mono">
                            {member.login}
                          </div>
                          <div className="text-slate-500">
                            {member.role === 'admin' ? 'Администратор' : 'Модератор'} · с{' '}
                            {formatDateRu(member.created_at)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={staffBusy || member.login === adminLogin}
                          onClick={() => void handleDeleteStaff(member.id)}
                          aria-label={`Удалить ${member.login}`}
                          className="min-h-[36px] px-2.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Удалить</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <form
                onSubmit={handleCreateStaff}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <UserPlus className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <span>Добавить сотрудника</span>
                </div>

                <div>
                  <label htmlFor="new-staff-login" className="block text-xs font-medium text-slate-700 mb-1">
                    Логин
                  </label>
                  <input
                    id="new-staff-login"
                    type="text"
                    required
                    minLength={3}
                    maxLength={40}
                    value={newStaffLogin}
                    onChange={(e) => setNewStaffLogin(e.target.value)}
                    placeholder="moderator_campus"
                    className="w-full min-h-[40px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label htmlFor="new-staff-password" className="block text-xs font-medium text-slate-700 mb-1">
                    Пароль (минимум 8 символов)
                  </label>
                  <input
                    id="new-staff-password"
                    type="password"
                    required
                    minLength={8}
                    value={newStaffPassword}
                    onChange={(e) => setNewStaffPassword(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label htmlFor="new-staff-role" className="block text-xs font-medium text-slate-700 mb-1">
                    Роль
                  </label>
                  <select
                    id="new-staff-role"
                    value={newStaffRole}
                    onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                    className="w-full min-h-[40px] px-3 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="moderator">Модератор (проверка и статусы)</option>
                    <option value="admin">Администратор (полный доступ)</option>
                  </select>
                </div>

                {staffError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {staffError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={staffBusy}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  Создать учётную запись
                </button>
              </form>
            </div>
          ) : (
            <>
              {/* Actionable 5-metric summary strip */}
              <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
                {[
                  {
                    label: 'Всего активных',
                    value: stats?.total ?? 0,
                    filter: 'all' as StatusFilterValue,
                    color: 'text-slate-900',
                  },
                  {
                    label: 'На модерации',
                    value: pendingModerationCount,
                    filter: 'pending_queue' as StatusFilterValue,
                    color: 'text-amber-700',
                  },
                  {
                    label: 'Подтверждено',
                    value: stats?.confirmed ?? 0,
                    filter: 'Подтверждено' as StatusFilterValue,
                    color: 'text-blue-700',
                  },
                  {
                    label: 'Передано',
                    value: stats?.transferred ?? 0,
                    filter: 'Передано' as StatusFilterValue,
                    color: 'text-indigo-700',
                  },
                  {
                    label: 'Решено',
                    value: stats?.resolved ?? 0,
                    filter: 'Решено' as StatusFilterValue,
                    color: 'text-emerald-700',
                  },
                ].map((metric) => {
                  const isActive = statusFilter === metric.filter;
                  return (
                    <button
                      key={metric.label}
                      type="button"
                      onClick={() => setStatusFilter(metric.filter)}
                      className={`p-3.5 md:p-4 text-left transition-colors cursor-pointer ${
                        isActive ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="text-xs text-slate-500">{metric.label}</div>
                      <div className={`mt-1 text-xl md:text-2xl font-semibold font-mono tabular-nums ${metric.color}`}>
                        {metric.value}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Search, filter & queue bar */}
              <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col md:flex-row md:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Поиск по названию или описанию..."
                    aria-label="Поиск обращений в модерации"
                    className="w-full min-h-[40px] pl-9 pr-8 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-700"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Очистить поиск"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 md:flex items-center gap-2 shrink-0">
                  <select
                    aria-label="Фильтр по статусу"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as StatusFilterValue)}
                    className="min-h-[40px] px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-800"
                  >
                    <option value="all">Все статусы</option>
                    <option value="pending_queue">
                      Ожидают проверки ({pendingModerationCount})
                    </option>
                    {PROBLEM_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Фильтр по категории"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as ProblemCategory | 'all')}
                    className="min-h-[40px] px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-800"
                  >
                    <option value="all">Все категории</option>
                    {PROBLEM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_SHORT_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </div>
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
                <div
                  className={`lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden ${
                    mobileInspectorOpen && selectedProblem ? 'hidden lg:block' : 'block'
                  }`}
                >
                  {dataLoading && problems.length === 0 ? (
                    <div className="p-6 text-sm text-slate-500">Загрузка обращений...</div>
                  ) : filteredProblems.length === 0 ? (
                    <div className="p-6 text-center space-y-2.5">
                      <p className="text-sm font-medium text-slate-800">
                        По выбранным фильтрам обращения не найдены
                      </p>
                      {(searchQuery || statusFilter !== 'all' || categoryFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setStatusFilter('all');
                            setCategoryFilter('all');
                          }}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Сбросить фильтры
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="md:hidden divide-y divide-slate-200">
                        <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between gap-2 text-xs text-slate-600">
                          <span className="font-mono tabular-nums">
                            Найдено: {filteredProblems.length}
                          </span>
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
                        {paginatedProblems.map((problem) => {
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
                                  {problem.priority_level && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <PriorityBadge level={problem.priority_level} compact />
                                    </>
                                  )}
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

                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                              <th className="py-3 px-4">Проблема</th>
                              <th className="py-3 px-3">Категория</th>
                              <th className="py-3 px-3">Приоритет</th>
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
                              <th className="py-3 px-4 text-right">Повт.</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 text-xs">
                            {paginatedProblems.map((problem) => {
                              const isSelected = selectedProblem?.id === problem.id;
                              return (
                                <tr
                                  key={problem.id}
                                  onClick={() => selectProblemForEdit(problem.id)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                                  } ${problem.is_hidden ? 'opacity-55' : ''}`}
                                >
                                  <td className="py-3 px-4 font-medium text-slate-900 max-w-[210px] truncate">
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
                                    <PriorityBadge level={problem.priority_level} compact />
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

                      {totalPages > 1 && (
                        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs text-slate-600">
                          <span className="font-mono tabular-nums">
                            Стр. {safePage} из {totalPages} ({filteredProblems.length})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={safePage <= 1}
                              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                              aria-label="Предыдущая страница"
                              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Назад</span>
                            </button>
                            <button
                              type="button"
                              disabled={safePage >= totalPages}
                              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                              aria-label="Следующая страница"
                              className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>Вперёд</span>
                              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Inspector panel */}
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

                      {/* Quick Approve / Reject bar for pending items */}
                      {(selectedProblem.status === 'Новое' ||
                        selectedProblem.status === 'На проверке') &&
                        !selectedProblem.merged_into_id && (
                          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-amber-900">
                              Ожидает решения модератора
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() =>
                                  void handlePatch(selectedProblem.id, {
                                    status: 'Подтверждено',
                                  })
                                }
                                className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Одобрить</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => requestConfirmStatusReject(selectedProblem)}
                                className="min-h-[36px] px-3 rounded-lg border border-red-300 bg-white text-red-700 text-xs font-medium hover:bg-red-50 disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Отклонить</span>
                              </button>
                            </div>
                          </div>
                        )}

                      <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                        {selectedProblem.description}
                      </p>

                      {selectedProblem.photo_url &&
                        (detailPhotoError ? (
                          <div className="aspect-[16/10] rounded-lg border border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1 text-xs text-slate-500">
                            <ImageOff className="w-5 h-5 text-slate-400" aria-hidden="true" />
                            <span>Изображение недоступно</span>
                          </div>
                        ) : (
                          <img
                            src={selectedProblem.photo_url}
                            alt={`Фото: ${selectedProblem.title}`}
                            referrerPolicy="no-referrer"
                            onError={() => setDetailPhotoError(true)}
                            className="w-full aspect-[16/10] object-cover rounded-lg border border-slate-200"
                          />
                        ))}

                      {/* Compact AI Moderator Assistant */}
                      {activeAiAssist && (
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                              <Sparkles className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                              <span>AI-помощник модератора</span>
                            </span>
                            <button
                              type="button"
                              disabled={aiAssistLoading}
                              onClick={() => void handleRunDeepAiAssist()}
                              className="text-[11px] font-medium text-blue-700 hover:underline disabled:opacity-50 cursor-pointer"
                            >
                              {aiAssistLoading ? 'Анализ...' : 'Глубокий AI-анализ'}
                            </button>
                          </div>

                          <p className="text-slate-700 leading-relaxed">{activeAiAssist.summary}</p>

                          <div className="flex items-center flex-wrap gap-2">
                            <PriorityBadge level={activeAiAssist.suggestedPriority} compact />
                            {activeAiAssist.suggestedCategory !== selectedProblem.category && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() =>
                                  void handlePatch(selectedProblem.id, {
                                    category: activeAiAssist.suggestedCategory,
                                  })
                                }
                                className="px-2 py-1 rounded-md bg-white border border-slate-300 text-[11px] font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                              >
                                Применить категорию: {activeAiAssist.suggestedCategory}
                              </button>
                            )}
                          </div>

                          {activeAiAssist.priorityReasons.length > 0 && (
                            <div className="text-[11px] text-slate-600">
                              Основания: {activeAiAssist.priorityReasons.join(' · ')}
                            </div>
                          )}

                          {activeAiAssist.duplicateInsight && (
                            <div className="text-[11px] text-amber-800">
                              {activeAiAssist.duplicateInsight}
                            </div>
                          )}

                          <div className="pt-1 border-t border-slate-200 text-[11px] font-medium text-slate-800">
                            Следующий шаг: {activeAiAssist.recommendedNextStep}
                          </div>
                        </div>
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
                            onChange={(e) => {
                              const nextStatus = e.target.value as ProblemStatus;
                              if (nextStatus === 'Отклонено') {
                                requestConfirmStatusReject(selectedProblem);
                                return;
                              }
                              void handlePatch(selectedProblem.id, {status: nextStatus});
                            }}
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
                                      onClick={() =>
                                        requestConfirmMerge(
                                          dup.problem.id,
                                          dup.problem.title,
                                          selectedProblem.id,
                                        )
                                      }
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
                              onClick={() =>
                                requestConfirmMerge(
                                  selectedProblem.id,
                                  selectedProblem.title,
                                  mergeTargetId,
                                )
                              }
                              className="min-h-[44px] md:min-h-[40px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Объединить</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {selectedDetail && selectedDetail.events && selectedDetail.events.length > 0 && (
                        <div className="pt-3 border-t border-slate-200 space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                            <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            <span>История изменений ({selectedDetail.events.length})</span>
                          </div>
                          <ol className="max-h-40 overflow-y-auto space-y-2 pl-3 border-l border-slate-200">
                            {selectedDetail.events.map((ev) => (
                              <li key={ev.id} className="relative text-xs pl-2.5">
                                <span
                                  className="absolute -left-[17px] top-1.5 w-2 h-2 rounded-full bg-slate-400 ring-2 ring-white"
                                  aria-hidden="true"
                                />
                                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                  <span className="font-medium text-slate-700">
                                    {getEventTypeLabel(ev.event_type, 'ru')}
                                  </span>
                                  <span className="font-mono tabular-nums">
                                    {formatDateRu(ev.created_at)}
                                  </span>
                                </div>
                                {ev.note && <p className="mt-0.5 text-slate-600">{ev.note}</p>}
                              </li>
                            ))}
                          </ol>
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
                          onClick={() => requestConfirmHideToggle(selectedProblem)}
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
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel ?? 'Подтвердить'}
        tone={pendingConfirm?.tone ?? 'default'}
        busy={actionBusy}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (!pendingConfirm) return;
          const fn = pendingConfirm.action;
          setPendingConfirm(null);
          void fn();
        }}
      />
    </div>
  );
}
