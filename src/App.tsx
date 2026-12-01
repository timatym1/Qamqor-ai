import {Plus, Search, SlidersHorizontal, X} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {AdminPanel} from './components/AdminPanel.tsx';
import {CampusMap} from './components/CampusMap.tsx';
import {ConfirmDialog} from './components/ConfirmDialog.tsx';
import {CreateReportDrawer} from './components/CreateReportDrawer.tsx';
import {DemoRoleSelector} from './components/DemoRoleSelector.tsx';
import {FilterSidebar} from './components/FilterSidebar.tsx';
import {Header} from './components/Header.tsx';
import {IssueDetailsDrawer} from './components/IssueDetailsDrawer.tsx';
import {MobileBottomNav} from './components/MobileBottomNav.tsx';
import {MobileFilterSheet} from './components/MobileFilterSheet.tsx';
import {MobileIssuesSheet} from './components/MobileIssuesSheet.tsx';
import {ProblemsListView} from './components/ProblemsListView.tsx';
import {ProfileView} from './components/ProfileView.tsx';
import {t} from './lib/i18n.ts';
import {
  attachReportToProblem,
  createProblem,
  enterDemoSession,
  fetchCampusConfig,
  fetchUserProfile,
  loadProblems,
  resetDemoEnvironment,
  setDemoRequestMode,
  updateUserProfile,
  type DataSourceMode,
} from './lib/problemsApi.ts';
import type {
  AppLanguage,
  AppView,
  AttachReportPayload,
  CreateProblemPayload,
  DemoRole,
  PriorityLevel,
  Problem,
  ProblemFilters,
  PublicCampusConfig,
  StaffRole,
  UserProfile,
  UserProfileResponse,
} from './shared/types.ts';

const INITIAL_FILTERS: ProblemFilters = {
  search: '',
  category: 'all',
  status: 'all',
  period: 'all',
  sort: 'newest',
};

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}

function checkIsAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname;
  return p === '/admin' || p.startsWith('/admin/');
}

export default function App() {
  const isCompactViewport = useMediaQuery('(max-width: 1023px)');
  const isMobileViewport = useMediaQuery('(max-width: 767px)');

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(checkIsAdminPath);
  const [activeView, setActiveView] = useState<AppView>('map');
  const [campusConfig, setCampusConfig] = useState<PublicCampusConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  // Demo Mode orchestration (only active when campusConfig.demoModeEnabled && !isAdminRoute)
  const [demoRole, setDemoRole] = useState<DemoRole | null>(null);
  const [demoEntryLoading, setDemoEntryLoading] = useState<DemoRole | null>(null);
  const [demoEntryError, setDemoEntryError] = useState<string | null>(null);
  const [demoAdminRefreshKey, setDemoAdminRefreshKey] = useState(0);
  const [demoResetBusy, setDemoResetBusy] = useState(false);
  const [showSwitchConfirm, setShowSwitchConfirm] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [hasUnsavedReportDraft, setHasUnsavedReportDraft] = useState(false);

  const [problems, setProblems] = useState<Problem[]>([]);
  const [dataSource, setDataSource] = useState<DataSourceMode>('api');
  const [problemsLoading, setProblemsLoading] = useState(false);
  const [problemsError, setProblemsError] = useState<string | null>(null);

  const [filters, setFilters] = useState<ProblemFilters>(INITIAL_FILTERS);
  const [selectedProblemId, setSelectedProblemId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{lat: number; lng: number} | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);

  // User anonymous profile & token held cleanly in memory + HttpOnly cookie (in production)
  const [userToken, setUserToken] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<UserProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Staff Bearer token kept strictly in React memory (never persisted to localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminLogin, setAdminLogin] = useState<string | null>(null);
  const [adminRole, setAdminRole] = useState<StaffRole | null>(null);

  const demoModeActive = Boolean(campusConfig?.demoModeEnabled) && !isAdminRoute;
  const lang: AppLanguage = profileData?.user.preferred_language ?? 'ru';
  const strings = t(lang);

  useEffect(() => {
    const handlePopState = () => {
      const nextAdminRoute = checkIsAdminPath();
      setIsAdminRoute(nextAdminRoute);
      if (nextAdminRoute) {
        setDemoRequestMode(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const refreshProfile = useCallback(async (tokenOverride?: string | null) => {
    setProfileLoading(true);
    setProfileError(null);
    try {
      const result = await fetchUserProfile(tokenOverride ?? userToken);
      if (result.userToken) {
        setUserToken(result.userToken);
      }
      setProfileData(result);
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Не удалось загрузить профиль пользователя',
      );
    } finally {
      setProfileLoading(false);
    }
  }, [userToken]);

  const loadProblemsList = useCallback(async () => {
    setProblemsLoading(true);
    setProblemsError(null);
    try {
      const problemsResult = await loadProblems();
      setProblems(problemsResult.problems);
      setDataSource(problemsResult.source);
    } catch (err) {
      setProblemsError(
        err instanceof Error ? err.message : 'Ошибка загрузки обращений',
      );
    } finally {
      setProblemsLoading(false);
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    setConfigLoading(true);
    setConfigError(null);
    setProblemsError(null);

    try {
      const cfg = await fetchCampusConfig();
      setCampusConfig(cfg);

      // Keep real /admin route strictly separated from Demo Mode
      if (checkIsAdminPath() || !cfg.demoModeEnabled) {
        setDemoRequestMode(false);
        if (!checkIsAdminPath()) {
          await Promise.all([loadProblemsList(), refreshProfile(null)]);
        }
      } else {
        setDemoRequestMode(false);
        setProblemsLoading(false);
        setProfileLoading(false);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Ошибка загрузки данных приложения';
      setConfigError(message);
      setProblemsError(message);
      setProblemsLoading(false);
    } finally {
      setConfigLoading(false);
    }
  }, [loadProblemsList, refreshProfile]);

  const refreshPublicProblems = useCallback(async () => {
    try {
      const result = await loadProblems();
      setProblems(result.problems);
      setDataSource(result.source);
    } catch {
      // Keep current list if background refresh fails
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  const handleSelectDemoRole = useCallback(async (role: DemoRole) => {
    setDemoEntryLoading(role);
    setDemoEntryError(null);

    try {
      const session = await enterDemoSession(role);
      setDemoRequestMode(true);
      setFilters(INITIAL_FILTERS);
      setSelectedProblemId(null);
      setCreateOpen(false);
      setMobileFiltersOpen(false);
      setHasUnsavedReportDraft(false);
      setPickedCoords(null);
      setActiveView('map');

      if (role === 'user') {
        setAdminToken(null);
        setAdminLogin(null);
        setAdminRole(null);
        setUserToken(session.userToken ?? null);
        setDemoRole('user');
        await Promise.all([
          loadProblemsList(),
          refreshProfile(session.userToken ?? null),
        ]);
      } else {
        setUserToken(null);
        setProfileData(null);
        setProblems([]);
        setAdminToken(session.adminToken ?? null);
        setAdminLogin(session.admin?.login ?? 'demo-admin');
        setAdminRole(session.admin?.role ?? 'admin');
        setDemoAdminRefreshKey((prev) => prev + 1);
        setDemoRole('admin');
      }
    } catch (err) {
      setDemoRequestMode(false);
      setDemoEntryError(
        err instanceof Error ? err.message : 'Не удалось запустить демонстрационную сессию',
      );
    } finally {
      setDemoEntryLoading(null);
    }
  }, [loadProblemsList, refreshProfile]);

  const performSwitchRole = useCallback(() => {
    setShowSwitchConfirm(false);
    setDemoRequestMode(false);
    setDemoRole(null);
    setDemoEntryError(null);
    setCreateOpen(false);
    setHasUnsavedReportDraft(false);
    setSelectedProblemId(null);
    setMobileFiltersOpen(false);
    setPickedCoords(null);
    setUserToken(null);
    setProfileData(null);
    setAdminToken(null);
    setAdminLogin(null);
    setAdminRole(null);
    setProblems([]);
    setFilters(INITIAL_FILTERS);
    setActiveView('map');
  }, []);

  const handleRequestSwitchRole = useCallback(() => {
    if (hasUnsavedReportDraft) {
      setShowSwitchConfirm(true);
      return;
    }
    performSwitchRole();
  }, [hasUnsavedReportDraft, performSwitchRole]);

  const handleRequestDemoReset = useCallback(() => {
    setShowResetConfirm(true);
  }, []);

  const performDemoReset = useCallback(async () => {
    setDemoResetBusy(true);
    try {
      await resetDemoEnvironment();
      setShowResetConfirm(false);
      setSelectedProblemId(null);
      setCreateOpen(false);
      setHasUnsavedReportDraft(false);
      setFilters(INITIAL_FILTERS);

      if (demoRole === 'user') {
        await Promise.all([loadProblemsList(), refreshProfile(userToken)]);
      } else if (demoRole === 'admin') {
        setDemoAdminRefreshKey((prev) => prev + 1);
      }
    } catch (err) {
      setShowResetConfirm(false);
      setDemoEntryError(
        err instanceof Error ? err.message : 'Не удалось сбросить демонстрационные данные',
      );
    } finally {
      setDemoResetBusy(false);
    }
  }, [demoRole, loadProblemsList, refreshProfile, userToken]);

  const filteredProblems = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    const period = filters.period ?? 'all';
    const cutoffMs =
      period === '7d'
        ? Date.now() - 7 * 24 * 60 * 60 * 1000
        : period === '30d'
          ? Date.now() - 30 * 24 * 60 * 60 * 1000
          : null;

    const list = problems.filter((problem) => {
      if (filters.category !== 'all' && problem.category !== filters.category) {
        return false;
      }
      if (filters.status !== 'all' && problem.status !== filters.status) {
        return false;
      }
      if (cutoffMs !== null && new Date(problem.created_at).getTime() < cutoffMs) {
        return false;
      }
      if (query) {
        const haystack = `${problem.title} ${problem.description}`.toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });

    const sort = filters.sort ?? 'newest';
    return [...list].sort((a, b) => {
      if (sort === 'reports') {
        if (b.report_count !== a.report_count) return b.report_count - a.report_count;
      } else if (sort === 'priority') {
        const diff =
          PRIORITY_RANK[b.priority_level ?? 'medium'] -
          PRIORITY_RANK[a.priority_level ?? 'medium'];
        if (diff !== 0) return diff;
        if (b.report_count !== a.report_count) return b.report_count - a.report_count;
      } else if (sort === 'status') {
        const cmp = a.status.localeCompare(b.status, 'ru');
        if (cmp !== 0) return cmp;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [problems, filters]);

  const selectedProblem = useMemo(
    () => problems.find((p) => p.id === selectedProblemId) ?? null,
    [problems, selectedProblemId],
  );

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.category !== 'all' ||
    filters.status !== 'all' ||
    (filters.period && filters.period !== 'all');

  const activeFacetCount =
    (filters.category !== 'all' ? 1 : 0) +
    (filters.status !== 'all' ? 1 : 0) +
    (filters.period && filters.period !== 'all' ? 1 : 0);

  const handleOpenCreate = () => {
    setSelectedProblemId(null);
    setMobileFiltersOpen(false);
    setCreateOpen(true);
    setActiveView('map');
    if (!pickedCoords && campusConfig) {
      setPickedCoords({
        lat: campusConfig.centerLat,
        lng: campusConfig.centerLng,
      });
    }
  };

  const handleCreateReport = async (
    payload: CreateProblemPayload,
  ): Promise<Problem> => {
    const created = await createProblem(payload, userToken);
    setProblems((prev) => [created, ...prev]);
    void refreshProfile();
    return created;
  };

  const handleAttachReport = async (
    problemId: string,
    payload: AttachReportPayload,
  ): Promise<Problem> => {
    const result = await attachReportToProblem(problemId, payload, userToken);
    setProblems((prev) =>
      prev.map((item) => (item.id === result.problem.id ? result.problem : item)),
    );
    void refreshProfile();
    return result.problem;
  };

  const handleUpdateProfile = async (patch: {
    display_name?: string;
    anonymous_mode?: boolean;
    preferred_language?: AppLanguage;
  }): Promise<UserProfile> => {
    const updatedUser = await updateUserProfile(patch, userToken);
    setProfileData((prev) => (prev ? {...prev, user: updatedUser} : prev));
    return updatedUser;
  };

  const handleFocusOnMap = (problem: Problem) => {
    if (activeView === 'map' && isCompactViewport) {
      setSelectedProblemId(null);
      return;
    }
    setActiveView('map');
    setSelectedProblemId(problem.id);
  };

  const handleExitAdmin = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setIsAdminRoute(false);
    if (campusConfig?.demoModeEnabled) {
      performSwitchRole();
      return;
    }
    setDemoRequestMode(false);
    void loadProblemsList();
    void refreshProfile();
  };

  // Dedicated real staff admin route (/admin) — completely isolated from Demo Mode
  if (isAdminRoute) {
    return (
      <AdminPanel
        authToken={adminToken}
        adminLogin={adminLogin}
        adminRole={adminRole}
        onAuthenticated={(token, login, role) => {
          setAdminToken(token);
          setAdminLogin(login);
          setAdminRole(role);
        }}
        onLogout={() => {
          setAdminToken(null);
          setAdminLogin(null);
          setAdminRole(null);
        }}
        onPublicDataChanged={() => void refreshPublicProblems()}
        onExitAdmin={handleExitAdmin}
        campusConfig={campusConfig}
      />
    );
  }

  // Initial config bootstrap loading / error state
  if (configLoading && !campusConfig) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Загрузка платформы QAMQOR AI...</p>
      </div>
    );
  }

  if (configError && !campusConfig) {
    return (
      <div className="min-h-dvh bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white border border-red-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <p className="text-sm text-red-800">{configError}</p>
          <button
            type="button"
            onClick={() => void loadInitialData()}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-medium cursor-pointer"
          >
            Повторить загрузку
          </button>
        </div>
      </div>
    );
  }

  // Demo Mode Role Selector gate before entering the platform
  if (demoModeActive && demoRole === null) {
    return (
      <DemoRoleSelector
        campusName={campusConfig?.campusName}
        loadingRole={demoEntryLoading}
        error={demoEntryError}
        onSelectRole={(role) => void handleSelectDemoRole(role)}
      />
    );
  }

  // Demo Admin View
  if (demoModeActive && demoRole === 'admin') {
    return (
      <>
        <AdminPanel
          authToken={adminToken}
          adminLogin={adminLogin}
          adminRole={adminRole}
          onAuthenticated={(token, login, role) => {
            setAdminToken(token);
            setAdminLogin(login);
            setAdminRole(role);
          }}
          onLogout={performSwitchRole}
          onPublicDataChanged={() => {
            setDemoAdminRefreshKey((prev) => prev + 1);
          }}
          onExitAdmin={performSwitchRole}
          demoMode={true}
          onSwitchRole={handleRequestSwitchRole}
          onRequestDemoReset={handleRequestDemoReset}
          demoResetBusy={demoResetBusy}
          refreshKey={demoAdminRefreshKey}
          campusConfig={campusConfig}
        />

        <ConfirmDialog
          open={showResetConfirm}
          title="Сбросить демо-данные?"
          description="Демонстрационная база вернётся к исходным тестовым обращениям, дубликатам и истории модерации."
          confirmLabel="Сбросить"
          tone="danger"
          busy={demoResetBusy}
          onConfirm={() => void performDemoReset()}
          onCancel={() => setShowResetConfirm(false)}
        />
      </>
    );
  }

  const showMobileIssuesSheet =
    isCompactViewport &&
    activeView === 'map' &&
    !createOpen &&
    !selectedProblem &&
    !mobileFiltersOpen;

  const showMobileFab =
    isMobileViewport &&
    activeView === 'map' &&
    !createOpen &&
    !selectedProblem &&
    !mobileFiltersOpen &&
    !mobileSheetExpanded;

  const rightPanelOpen = !isCompactViewport && (createOpen || Boolean(selectedProblem));

  return (
    <div className="h-dvh flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      <Header
        activeView={activeView}
        onChangeView={(view) => {
          setActiveView(view);
          setMobileFiltersOpen(false);
          if (view !== 'map') {
            setCreateOpen(false);
          }
          if (view === 'profile') {
            void refreshProfile();
          }
        }}
        onOpenCreate={handleOpenCreate}
        lang={lang}
        demoModeActive={demoModeActive}
        onSwitchRole={demoModeActive ? handleRequestSwitchRole : undefined}
      />

      {activeView === 'map' && (
        <main className="flex-1 flex min-h-0 relative">
          <FilterSidebar
            problems={problems}
            filteredProblems={filteredProblems}
            filters={filters}
            onChangeFilters={setFilters}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
            selectedProblemId={selectedProblemId}
            onSelectProblem={(problem) => {
              setCreateOpen(false);
              setSelectedProblemId(problem.id);
            }}
            loading={problemsLoading}
            error={problemsError}
            onRetry={() => void loadProblemsList()}
            dataSource={dataSource}
            lang={lang}
          />

          <section className="flex-1 relative min-w-0 h-full">
            {!createOpen && isCompactViewport && (
              <div className="lg:hidden absolute top-3 inset-x-3 md:right-auto md:w-[380px] z-[460] flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={filters.search}
                    onChange={(e) =>
                      setFilters((prev) => ({...prev, search: e.target.value}))
                    }
                    placeholder={strings.searchPlaceholder}
                    aria-label={lang === 'en' ? 'Search map' : 'Поиск проблемы на карте'}
                    className="w-full h-11 pl-9 pr-8 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-md text-base md:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
                  />
                  {filters.search.trim() !== '' && (
                    <button
                      type="button"
                      onClick={() => setFilters((prev) => ({...prev, search: ''}))}
                      aria-label={lang === 'en' ? 'Clear search' : 'Очистить поиск'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(true)}
                  aria-label={lang === 'en' ? 'Open map filters' : 'Открыть фильтры карты'}
                  className={`min-h-[44px] px-3.5 rounded-xl border shadow-md text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                    activeFacetCount > 0
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white/95 backdrop-blur-sm border-slate-200 text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {lang === 'en' ? 'Filters' : 'Фильтры'}
                  </span>
                  {activeFacetCount > 0 && (
                    <span className="font-mono tabular-nums text-[11px] font-semibold">
                      {activeFacetCount}
                    </span>
                  )}
                </button>
              </div>
            )}

            {!campusConfig ? (
              <div className="h-full flex items-center justify-center p-6 bg-slate-100">
                <p className="text-sm text-slate-500">
                  {lang === 'en' ? 'Loading campus map...' : 'Загрузка карты кампуса...'}
                </p>
              </div>
            ) : (
              <CampusMap
                config={campusConfig}
                problems={filteredProblems}
                selectedProblem={selectedProblem}
                onSelectProblem={(problem) => {
                  setCreateOpen(false);
                  setMobileFiltersOpen(false);
                  setSelectedProblemId(problem.id);
                }}
                pickLocationMode={createOpen}
                pickedCoords={pickedCoords}
                onPickLocation={(lat, lng) => setPickedCoords({lat, lng})}
                recenterSignal={recenterSignal}
                onRecenter={() => setRecenterSignal((prev) => prev + 1)}
                rightPanelOpen={rightPanelOpen}
                isCompactViewport={isCompactViewport}
                lang={lang}
              />
            )}

            {showMobileFab && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="md:hidden fixed right-3 bottom-[calc(148px+env(safe-area-inset-bottom,0px))] z-[490] min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium shadow-lg inline-flex items-center gap-2 active:scale-[0.98] transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{strings.reportCta}</span>
              </button>
            )}
          </section>

          <MobileIssuesSheet
            open={showMobileIssuesSheet}
            problems={filteredProblems}
            totalProblemsCount={problems.length}
            selectedProblemId={selectedProblemId}
            onSelectProblem={(problem) => {
              setCreateOpen(false);
              setSelectedProblemId(problem.id);
            }}
            loading={problemsLoading}
            error={problemsError}
            onRetry={() => void loadProblemsList()}
            hasActiveFilters={Boolean(hasActiveFilters)}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
            dataSource={dataSource}
            hasBottomNav={isMobileViewport}
            onExpandedChange={setMobileSheetExpanded}
            lang={lang}
          />

          <MobileFilterSheet
            open={mobileFiltersOpen}
            onOpenChange={setMobileFiltersOpen}
            problems={problems}
            filteredCount={filteredProblems.length}
            filters={filters}
            onChangeFilters={setFilters}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
            lang={lang}
          />

          <IssueDetailsDrawer
            problem={selectedProblem}
            onClose={() => setSelectedProblemId(null)}
            onFocusOnMap={handleFocusOnMap}
            isCompactViewport={isCompactViewport}
            lang={lang}
          />

          {campusConfig && (
            <CreateReportDrawer
              open={createOpen}
              campusConfig={campusConfig}
              pickedCoords={pickedCoords}
              onRequestCoords={setPickedCoords}
              onClose={() => setCreateOpen(false)}
              onSubmitReport={handleCreateReport}
              onAttachReport={handleAttachReport}
              onOpenExistingProblem={(problem) => {
                setCreateOpen(false);
                setSelectedProblemId(problem.id);
              }}
              onViewCreated={(problem) => {
                setCreateOpen(false);
                setSelectedProblemId(problem.id);
              }}
              onDirtyChange={setHasUnsavedReportDraft}
              dataSource={dataSource}
              lang={lang}
            />
          )}
        </main>
      )}

      {activeView === 'problems' && (
        <>
          <ProblemsListView
            problems={filteredProblems}
            totalProblemsCount={problems.length}
            filters={filters}
            onChangeFilters={setFilters}
            loading={problemsLoading}
            error={problemsError}
            onRetry={() => void loadProblemsList()}
            onOpenDetails={(problem) => setSelectedProblemId(problem.id)}
            onFocusOnMap={(problem) => {
              setSelectedProblemId(problem.id);
              setActiveView('map');
            }}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
            dataSource={dataSource}
            lang={lang}
          />
          <IssueDetailsDrawer
            problem={selectedProblem}
            onClose={() => setSelectedProblemId(null)}
            onFocusOnMap={handleFocusOnMap}
            isCompactViewport={isCompactViewport}
            lang={lang}
          />
        </>
      )}

      {activeView === 'profile' && (
        <>
          <ProfileView
            profileData={profileData}
            loading={profileLoading}
            error={profileError}
            onRetry={() => void refreshProfile()}
            onUpdateProfile={handleUpdateProfile}
            onOpenProblemDetails={(problem) => setSelectedProblemId(problem.id)}
            onFocusProblemOnMap={(problem) => {
              setSelectedProblemId(problem.id);
              setActiveView('map');
            }}
            onOpenProblemById={(problemId) => {
              if (problems.some((p) => p.id === problemId)) {
                setSelectedProblemId(problemId);
              }
            }}
            lang={lang}
            demoModeActive={demoModeActive}
            onSwitchRole={demoModeActive ? handleRequestSwitchRole : undefined}
            onRequestDemoReset={demoModeActive ? handleRequestDemoReset : undefined}
            demoResetBusy={demoResetBusy}
          />
          <IssueDetailsDrawer
            problem={selectedProblem}
            onClose={() => setSelectedProblemId(null)}
            onFocusOnMap={handleFocusOnMap}
            isCompactViewport={isCompactViewport}
            lang={lang}
          />
        </>
      )}

      {!createOpen && (
        <MobileBottomNav
          activeView={activeView}
          onChangeView={(view) => {
            setActiveView(view);
            setMobileFiltersOpen(false);
            setSelectedProblemId(null);
            if (view === 'profile') {
              void refreshProfile();
            }
          }}
          lang={lang}
        />
      )}

      <ConfirmDialog
        open={showSwitchConfirm}
        title={
          lang === 'en'
            ? 'Discard unsaved report?'
            : 'Отменить несохранённое обращение?'
        }
        description={
          lang === 'en'
            ? 'You have an unsaved report draft. Switching role now will discard the entered text and photo.'
            : 'В форме создания обращения остались несохранённые данные. При смене роли черновик будет сброшен.'
        }
        confirmLabel={lang === 'en' ? 'Switch role' : 'Сменить роль'}
        cancelLabel={lang === 'en' ? 'Stay' : 'Остаться'}
        tone="default"
        onConfirm={performSwitchRole}
        onCancel={() => setShowSwitchConfirm(false)}
      />

      <ConfirmDialog
        open={showResetConfirm}
        title={lang === 'en' ? 'Reset demo dataset?' : 'Сбросить демо-данные?'}
        description={
          lang === 'en'
            ? 'The demonstration dataset will return to its initial campus issues, duplicates, and moderation state.'
            : 'Демонстрационная база вернётся к исходным тестовым обращениям, дубликатам и истории модерации.'
        }
        confirmLabel={lang === 'en' ? 'Reset' : 'Сбросить'}
        cancelLabel={lang === 'en' ? 'Cancel' : 'Отмена'}
        tone="danger"
        busy={demoResetBusy}
        onConfirm={() => void performDemoReset()}
        onCancel={() => setShowResetConfirm(false)}
      />
    </div>
  );
}
