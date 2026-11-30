import {Plus, Search, SlidersHorizontal, X} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {AdminPanel} from './components/AdminPanel.tsx';
import {CampusMap} from './components/CampusMap.tsx';
import {CreateReportDrawer} from './components/CreateReportDrawer.tsx';
import {FilterSidebar} from './components/FilterSidebar.tsx';
import {Header} from './components/Header.tsx';
import {IssueDetailsDrawer} from './components/IssueDetailsDrawer.tsx';
import {MobileBottomNav} from './components/MobileBottomNav.tsx';
import {MobileFilterSheet} from './components/MobileFilterSheet.tsx';
import {MobileIssuesSheet} from './components/MobileIssuesSheet.tsx';
import {ProblemsListView} from './components/ProblemsListView.tsx';
import {
  attachReportToProblem,
  createProblem,
  fetchCampusConfig,
  loadProblems,
  type DataSourceMode,
} from './lib/problemsApi.ts';
import type {
  AppView,
  AttachReportPayload,
  CreateProblemPayload,
  Problem,
  ProblemFilters,
  PublicCampusConfig,
} from './shared/types.ts';

const INITIAL_FILTERS: ProblemFilters = {
  search: '',
  category: 'all',
  status: 'all',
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

export default function App() {
  const isCompactViewport = useMediaQuery('(max-width: 1023px)');
  const isMobileViewport = useMediaQuery('(max-width: 767px)');

  const [activeView, setActiveView] = useState<AppView>('map');
  const [campusConfig, setCampusConfig] = useState<PublicCampusConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const [problems, setProblems] = useState<Problem[]>([]);
  const [dataSource, setDataSource] = useState<DataSourceMode>('api');
  const [problemsLoading, setProblemsLoading] = useState(true);
  const [problemsError, setProblemsError] = useState<string | null>(null);

  const [filters, setFilters] = useState<ProblemFilters>(INITIAL_FILTERS);
  const [selectedProblemId, setSelectedProblemId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{lat: number; lng: number} | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileSheetExpanded, setMobileSheetExpanded] = useState(false);
  const [recenterSignal, setRecenterSignal] = useState(0);

  // Admin Bearer token kept strictly in React memory (never persisted to localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminLogin, setAdminLogin] = useState<string | null>(null);

  const loadInitialData = useCallback(async () => {
    setProblemsLoading(true);
    setProblemsError(null);
    setConfigError(null);

    try {
      const [cfg, problemsResult] = await Promise.all([
        fetchCampusConfig(),
        loadProblems(),
      ]);
      setCampusConfig(cfg);
      setProblems(problemsResult.problems);
      setDataSource(problemsResult.source);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Ошибка загрузки данных приложения';
      setConfigError(message);
      setProblemsError(message);
    } finally {
      setProblemsLoading(false);
    }
  }, []);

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

  const filteredProblems = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    return problems.filter((problem) => {
      if (filters.category !== 'all' && problem.category !== filters.category) {
        return false;
      }
      if (filters.status !== 'all' && problem.status !== filters.status) {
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
  }, [problems, filters]);

  const selectedProblem = useMemo(
    () => problems.find((p) => p.id === selectedProblemId) ?? null,
    [problems, selectedProblemId],
  );

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.category !== 'all' ||
    filters.status !== 'all';

  const activeFacetCount =
    (filters.category !== 'all' ? 1 : 0) + (filters.status !== 'all' ? 1 : 0);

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
    const created = await createProblem(payload);
    setProblems((prev) => [created, ...prev]);
    return created;
  };

  const handleAttachReport = async (
    problemId: string,
    payload: AttachReportPayload,
  ): Promise<Problem> => {
    const result = await attachReportToProblem(problemId, payload);
    setProblems((prev) =>
      prev.map((item) => (item.id === result.problem.id ? result.problem : item)),
    );
    return result.problem;
  };

  const handleFocusOnMap = (problem: Problem) => {
    if (activeView === 'map' && isCompactViewport) {
      setSelectedProblemId(null);
      return;
    }
    setActiveView('map');
    setSelectedProblemId(problem.id);
  };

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
        }}
        onOpenCreate={handleOpenCreate}
        campusName={campusConfig?.campusName}
        filteredCount={filteredProblems.length}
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
            onRetry={() => void loadInitialData()}
            dataSource={dataSource}
          />

          <section className="flex-1 relative min-w-0 h-full">
            {/* Compact Mobile/Tablet floating search & filter bar */}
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
                    placeholder="Поиск проблем..."
                    aria-label="Поиск проблемы на карте"
                    className="w-full h-11 pl-9 pr-8 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-md text-base md:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
                  />
                  {filters.search.trim() !== '' && (
                    <button
                      type="button"
                      onClick={() => setFilters((prev) => ({...prev, search: ''}))}
                      aria-label="Очистить поиск"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(true)}
                  aria-label="Открыть фильтры карты"
                  className={`min-h-[44px] px-3.5 rounded-xl border shadow-md text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                    activeFacetCount > 0
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white/95 backdrop-blur-sm border-slate-200 text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Фильтры</span>
                  {activeFacetCount > 0 && (
                    <span className="font-mono tabular-nums text-[11px] font-semibold">
                      {activeFacetCount}
                    </span>
                  )}
                </button>
              </div>
            )}

            {configError || !campusConfig ? (
              <div className="h-full flex items-center justify-center p-6 bg-slate-100">
                {configError ? (
                  <div className="max-w-sm bg-white border border-red-200 rounded-xl p-5 text-center space-y-3">
                    <p className="text-sm text-red-800">{configError}</p>
                    <button
                      type="button"
                      onClick={() => void loadInitialData()}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                    >
                      Повторить загрузку
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Загрузка карты кампуса...</p>
                )}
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
              />
            )}

            {/* Single thumb-friendly mobile FAB cleanly positioned above peek sheet & bottom nav */}
            {showMobileFab && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="md:hidden fixed right-3 bottom-[calc(152px+env(safe-area-inset-bottom,0px))] z-[490] min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium shadow-lg inline-flex items-center gap-2 active:scale-[0.98] transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Сообщить о проблеме</span>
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
            onRetry={() => void loadInitialData()}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
            dataSource={dataSource}
            hasBottomNav={isMobileViewport}
            onExpandedChange={setMobileSheetExpanded}
          />

          <MobileFilterSheet
            open={mobileFiltersOpen}
            onOpenChange={setMobileFiltersOpen}
            problems={problems}
            filteredCount={filteredProblems.length}
            filters={filters}
            onChangeFilters={setFilters}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
          />

          <IssueDetailsDrawer
            problem={selectedProblem}
            onClose={() => setSelectedProblemId(null)}
            onFocusOnMap={handleFocusOnMap}
            isCompactViewport={isCompactViewport}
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
              dataSource={dataSource}
            />
          )}
        </main>
      )}

      {activeView === 'list' && (
        <>
          <ProblemsListView
            problems={filteredProblems}
            totalProblemsCount={problems.length}
            filters={filters}
            onChangeFilters={setFilters}
            loading={problemsLoading}
            error={problemsError}
            onRetry={() => void loadInitialData()}
            onSelectProblem={(problem) => {
              setSelectedProblemId(problem.id);
              setActiveView('map');
            }}
            onResetFilters={() => setFilters(INITIAL_FILTERS)}
            dataSource={dataSource}
          />
          <IssueDetailsDrawer
            problem={selectedProblem}
            onClose={() => setSelectedProblemId(null)}
            onFocusOnMap={handleFocusOnMap}
            isCompactViewport={isCompactViewport}
          />
        </>
      )}

      {activeView === 'admin' && (
        <AdminPanel
          authToken={adminToken}
          adminLogin={adminLogin}
          onAuthenticated={(token, login) => {
            setAdminToken(token);
            setAdminLogin(login);
          }}
          onLogout={() => {
            setAdminToken(null);
            setAdminLogin(null);
          }}
          onPublicDataChanged={() => void refreshPublicProblems()}
        />
      )}

      {!createOpen && (
        <MobileBottomNav
          activeView={activeView}
          onChangeView={(view) => {
            setActiveView(view);
            setMobileFiltersOpen(false);
            setSelectedProblemId(null);
          }}
          problemsCount={filteredProblems.length}
        />
      )}
    </div>
  );
}
