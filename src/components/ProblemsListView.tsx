import {MapPin, RotateCcw, Search} from 'lucide-react';
import {formatCoordinates, formatDateRu} from '../lib/geo.ts';
import type {DataSourceMode} from '../lib/problemsApi.ts';
import {
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  type Problem,
  type ProblemCategory,
  type ProblemFilters,
  type ProblemStatus,
} from '../shared/types.ts';
import {CATEGORY_SHORT_LABEL, CategoryIcon} from './CategoryMeta.tsx';
import {StatusBadge} from './StatusBadge.tsx';

interface ProblemsListViewProps {
  problems: Problem[];
  totalProblemsCount: number;
  filters: ProblemFilters;
  onChangeFilters: (next: ProblemFilters) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectProblem: (problem: Problem) => void;
  onResetFilters: () => void;
  dataSource: DataSourceMode;
}

export function ProblemsListView({
  problems,
  totalProblemsCount,
  filters,
  onChangeFilters,
  loading,
  error,
  onRetry,
  onSelectProblem,
  onResetFilters,
  dataSource,
}: ProblemsListViewProps) {
  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.category !== 'all' ||
    filters.status !== 'all';

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 sm:p-4 md:p-6 pb-mobile-nav md:pb-6">
      <div className="max-w-5xl mx-auto space-y-3.5 md:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <div>
            <h1 className="text-lg md:text-xl font-semibold text-slate-900">
              Список обращений
            </h1>
            <p className="text-xs md:text-sm text-slate-600">
              Перечень проблем кампуса с фильтрацией и переходом к точке на карте.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Найдено: {problems.length} из {totalProblemsCount}
          </span>
        </div>

        {/* Inline search & filters for both mobile and desktop list browsing */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="relative sm:col-span-5">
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
              placeholder="Поиск по названию или описанию..."
              aria-label="Поиск по списку проблем"
              className="w-full min-h-[44px] md:min-h-[40px] pl-9 pr-3 text-base md:text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-2 sm:col-span-7 gap-2">
            <select
              aria-label="Фильтр по категории"
              value={filters.category}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  category: e.target.value as ProblemCategory | 'all',
                })
              }
              className="w-full min-h-[44px] md:min-h-[40px] px-2.5 text-sm md:text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:border-blue-700"
            >
              <option value="all">Все категории</option>
              {PROBLEM_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {CATEGORY_SHORT_LABEL[category]}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5">
              <select
                aria-label="Фильтр по статусу"
                value={filters.status}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    status: e.target.value as ProblemStatus | 'all',
                  })
                }
                className="w-full min-w-0 min-h-[44px] md:min-h-[40px] px-2.5 text-sm md:text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:border-blue-700"
              >
                <option value="all">Все статусы</option>
                {PROBLEM_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  aria-label="Сбросить фильтры"
                  title="Сбросить фильтры"
                  className="min-h-[44px] min-w-[44px] md:min-h-[40px] md:min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {dataSource === 'demo' && (
          <div className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
            Отображаются локальные демо-данные (API не подключён).
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="p-4 animate-pulse space-y-2">
                <div className="h-4 bg-slate-200 rounded w-1/2" />
                <div className="h-3 bg-slate-100 rounded w-1/3" />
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
              Повторить запрос
            </button>
          </div>
        ) : problems.length === 0 ? (
          <div className="p-8 md:p-10 bg-white border border-slate-200 rounded-xl text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">
              {totalProblemsCount === 0
                ? 'В базе данных пока нет обращений'
                : 'По заданным фильтрам обращений нет'}
            </p>
            {totalProblemsCount > 0 && (
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Сбросить фильтры
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
            {problems.map((problem) => (
              <button
                key={problem.id}
                type="button"
                onClick={() => onSelectProblem(problem)}
                className="w-full min-h-[68px] p-4 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 cursor-pointer"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-900 leading-snug">
                    {problem.title}
                  </div>
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <CategoryIcon category={problem.category} className="w-3.5 h-3.5" />
                      <span>{CATEGORY_SHORT_LABEL[problem.category]}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <StatusBadge status={problem.status} showVerificationNote />
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums shrink-0">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {formatCoordinates(problem.latitude, problem.longitude)}
                  </span>
                  <span>{formatDateRu(problem.created_at)}</span>
                  <span className="font-semibold text-slate-800">
                    {problem.report_count} обр.
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
