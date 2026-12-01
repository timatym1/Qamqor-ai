import {ArrowUpRight, Camera, MapPin, RotateCcw, Search} from 'lucide-react';
import {formatDateRu} from '../lib/geo.ts';
import {getCategoryLabel, getStatusLabel, t} from '../lib/i18n.ts';
import type {DataSourceMode} from '../lib/problemsApi.ts';
import {
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  type AppLanguage,
  type Problem,
  type ProblemCategory,
  type ProblemFilters,
  type ProblemSortOption,
  type ProblemStatus,
} from '../shared/types.ts';
import {CategoryIcon} from './CategoryMeta.tsx';
import {PriorityBadge, StatusBadge} from './StatusBadge.tsx';

interface ProblemsListViewProps {
  problems: Problem[];
  totalProblemsCount: number;
  filters: ProblemFilters;
  onChangeFilters: (next: ProblemFilters) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenDetails: (problem: Problem) => void;
  onFocusOnMap: (problem: Problem) => void;
  onResetFilters: () => void;
  dataSource: DataSourceMode;
  lang?: AppLanguage;
}

export function ProblemsListView({
  problems,
  totalProblemsCount,
  filters,
  onChangeFilters,
  loading,
  error,
  onRetry,
  onOpenDetails,
  onFocusOnMap,
  onResetFilters,
  dataSource,
  lang = 'ru',
}: ProblemsListViewProps) {
  const strings = t(lang);
  const currentPeriod = filters.period ?? 'all';
  const currentSort = filters.sort ?? 'newest';

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.category !== 'all' ||
    filters.status !== 'all' ||
    currentPeriod !== 'all' ||
    currentSort !== 'newest';

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 sm:p-4 md:p-6 pb-mobile-nav md:pb-8">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <h1 className="text-lg md:text-xl font-semibold text-slate-900">
              {lang === 'en' ? 'Campus Issues' : 'Список проблем кампуса'}
            </h1>
            <p className="text-xs md:text-sm text-slate-600">
              {lang === 'en'
                ? 'Browse, filter, sort by confirmations or priority, and inspect details.'
                : 'Поиск, фильтрация по статусу и периоду, сортировка по приоритету и переход к точке на карте.'}
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {lang === 'en'
              ? `Showing ${problems.length} of ${totalProblemsCount}`
              : `Найдено: ${problems.length} из ${totalProblemsCount}`}
          </span>
        </div>

        {/* Filter & sort control bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filters.search}
              onChange={(e) =>
                onChangeFilters({...filters, search: e.target.value})
              }
              placeholder={
                lang === 'en'
                  ? 'Search title or description...'
                  : 'Поиск по названию или описанию...'
              }
              aria-label={lang === 'en' ? 'Search issues' : 'Поиск по списку проблем'}
              className="w-full min-h-[44px] md:min-h-[40px] pl-9 pr-3 text-base md:text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:flex items-center gap-2 shrink-0">
            <select
              aria-label={lang === 'en' ? 'Category filter' : 'Фильтр по категории'}
              value={filters.category}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  category: e.target.value as ProblemCategory | 'all',
                })
              }
              className="min-h-[44px] md:min-h-[40px] px-2.5 text-sm md:text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:border-blue-700"
            >
              <option value="all">{strings.allCategories}</option>
              {PROBLEM_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {getCategoryLabel(category, lang)}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'en' ? 'Status filter' : 'Фильтр по статусу'}
              value={filters.status}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  status: e.target.value as ProblemStatus | 'all',
                })
              }
              className="min-h-[44px] md:min-h-[40px] px-2.5 text-sm md:text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:border-blue-700"
            >
              <option value="all">{strings.allStatuses}</option>
              {PROBLEM_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {getStatusLabel(status, lang)}
                </option>
              ))}
            </select>

            <select
              aria-label={lang === 'en' ? 'Sort order' : 'Сортировка'}
              value={currentSort}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  sort: e.target.value as ProblemSortOption,
                })
              }
              className="col-span-2 sm:col-span-1 min-h-[44px] md:min-h-[40px] px-2.5 text-sm md:text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:border-blue-700"
            >
              <option value="newest">{strings.sortNewest}</option>
              <option value="priority">{strings.sortPriority}</option>
              <option value="reports">{strings.sortReports}</option>
              <option value="status">{strings.sortStatus}</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[40px] px-2.5 inline-flex items-center justify-center gap-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{strings.resetFilters}</span>
              </button>
            )}
          </div>
        </div>

        {dataSource === 'demo' && (
          <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
            {lang === 'en'
              ? 'Showing local preview data.'
              : 'Отображаются локальные демо-данные (API не подключён).'}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((card) => (
              <div
                key={card}
                className="p-4 bg-white border border-slate-200 rounded-xl animate-pulse space-y-2.5"
              >
                <div className="h-4 bg-slate-200 rounded w-3/4" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
                <div className="h-10 bg-slate-100 rounded w-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-5 bg-white border border-red-200 rounded-xl space-y-3">
            <p className="text-sm text-red-800">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-red-300 text-xs font-medium text-red-800 hover:bg-red-50 cursor-pointer"
            >
              {lang === 'en' ? 'Retry' : 'Повторить запрос'}
            </button>
          </div>
        ) : problems.length === 0 ? (
          <div className="p-8 md:p-10 bg-white border border-slate-200 rounded-xl text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              {totalProblemsCount === 0
                ? lang === 'en'
                  ? 'No issues recorded yet'
                  : 'В базе данных пока нет обращений'
                : lang === 'en'
                  ? 'No issues match these filters'
                  : 'По заданным фильтрам обращений нет'}
            </p>
            {totalProblemsCount > 0 && hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {strings.resetFilters}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {problems.map((problem) => (
              <article
                key={problem.id}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                        <CategoryIcon category={problem.category} className="w-3.5 h-3.5 text-slate-500" />
                        <span>{getCategoryLabel(problem.category, lang)}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <StatusBadge status={problem.status} showVerificationNote lang={lang} />
                    </div>
                    {problem.priority_level === 'high' && (
                      <PriorityBadge level="high" lang={lang} compact />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenDetails(problem)}
                    className="text-left block w-full group cursor-pointer focus-visible:outline-none focus-visible:underline"
                  >
                    <h2 className="text-sm font-semibold text-slate-900 leading-snug group-hover:text-blue-700 transition-colors">
                      {problem.title}
                    </h2>
                  </button>

                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                    {problem.ai_summary || problem.description}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-slate-500 font-mono tabular-nums min-w-0">
                    <span>{formatDateRu(problem.created_at)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-700">
                      {problem.report_count} {strings.problemsCountShort}
                    </span>
                    {problem.photo_url && (
                      <>
                        <span aria-hidden="true">·</span>
                        <Camera className="w-3.5 h-3.5 text-slate-400 inline" aria-label="С фото" />
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onFocusOnMap(problem)}
                      title={strings.showOnMap}
                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      <span>{strings.showOnMap}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDetails(problem)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{strings.openDetails}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
