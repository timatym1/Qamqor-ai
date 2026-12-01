import {PanelLeftClose, PanelLeftOpen, RotateCcw, Search} from 'lucide-react';
import {useState} from 'react';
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
  type ProblemStatus,
} from '../shared/types.ts';
import {CategoryIcon} from './CategoryMeta.tsx';
import {StatusBadge} from './StatusBadge.tsx';

interface FilterSidebarProps {
  problems: Problem[];
  filteredProblems: Problem[];
  filters: ProblemFilters;
  onChangeFilters: (next: ProblemFilters) => void;
  onResetFilters: () => void;
  selectedProblemId: string | null;
  onSelectProblem: (problem: Problem) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  dataSource: DataSourceMode;
  lang?: AppLanguage;
}

export function FilterSidebar({
  problems,
  filteredProblems,
  filters,
  onChangeFilters,
  onResetFilters,
  selectedProblemId,
  onSelectProblem,
  loading,
  error,
  onRetry,
  dataSource,
  lang = 'ru',
}: FilterSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const strings = t(lang);

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.category !== 'all' ||
    filters.status !== 'all' ||
    (filters.period && filters.period !== 'all');

  const countByCategory = (category: ProblemCategory) =>
    problems.filter((p) => p.category === category).length;

  if (collapsed) {
    return (
      <div className="hidden lg:flex flex-col items-center w-12 shrink-0 border-r border-slate-200 bg-white py-3 gap-3">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label={lang === 'en' ? 'Expand sidebar' : 'Развернуть панель фильтров'}
          title={lang === 'en' ? 'Expand sidebar' : 'Развернуть панель'}
          className="w-9 h-9 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center cursor-pointer"
        >
          <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 [writing-mode:vertical-rl] rotate-180">
          {filteredProblems.length} {strings.problemsCountShort}
        </span>
      </div>
    );
  }

  return (
    <aside className="hidden lg:flex flex-col w-[340px] xl:w-[368px] shrink-0 border-r border-slate-200 h-full bg-white overflow-hidden">
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {lang === 'en' ? 'Campus Issues' : 'Обращения'}
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {filteredProblems.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer whitespace-nowrap px-1.5 py-1 rounded"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{strings.resetFilters}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label={lang === 'en' ? 'Collapse sidebar' : 'Свернуть панель фильтров'}
              title={lang === 'en' ? 'Collapse sidebar' : 'Свернуть панель'}
              className="w-7 h-7 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {dataSource === 'demo' && (
          <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            {lang === 'en'
              ? 'Showing local preview data.'
              : 'Показаны локальные демо-данные (API не подключён).'}
          </div>
        )}

        <div className="relative">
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
            placeholder={strings.searchPlaceholder}
            aria-label={lang === 'en' ? 'Search issues' : 'Поиск проблемы'}
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="desktop-filter-category" className="sr-only">
              {lang === 'en' ? 'Category' : 'Категория'}
            </label>
            <select
              id="desktop-filter-category"
              value={filters.category}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  category: e.target.value as ProblemCategory | 'all',
                })
              }
              className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
            >
              <option value="all">
                {strings.allCategories} ({problems.length})
              </option>
              {PROBLEM_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {getCategoryLabel(category, lang)} ({countByCategory(category)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="desktop-filter-status" className="sr-only">
              {lang === 'en' ? 'Status' : 'Статус'}
            </label>
            <select
              id="desktop-filter-status"
              value={filters.status}
              onChange={(e) =>
                onChangeFilters({
                  ...filters,
                  status: e.target.value as ProblemStatus | 'all',
                })
              }
              className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
            >
              <option value="all">{strings.allStatuses}</option>
              {PROBLEM_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {getStatusLabel(status, lang)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="p-4 space-y-3" aria-busy="true">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="p-3 rounded-lg border border-slate-200 animate-pulse space-y-2"
              >
                <div className="h-4 bg-slate-200 rounded w-3/4" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-4">
            <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 space-y-2">
              <p>{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="px-3 py-1.5 rounded-md bg-white border border-red-300 font-medium text-red-800 hover:bg-red-100 cursor-pointer"
              >
                {lang === 'en' ? 'Retry' : 'Повторить запрос'}
              </button>
            </div>
          </div>
        ) : filteredProblems.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {problems.length === 0
                ? lang === 'en'
                  ? 'No issues yet'
                  : 'Обращений пока нет'
                : lang === 'en'
                  ? 'No matching issues'
                  : 'Проблемы не найдены'}
            </p>
            <p className="text-xs text-slate-500">
              {problems.length === 0
                ? lang === 'en'
                  ? 'Submit the first report to mark an issue on the map.'
                  : 'Создайте первое обращение, чтобы отметить проблему на карте кампуса.'
                : lang === 'en'
                  ? 'Try adjusting search keywords or clearing filters.'
                  : 'Измените параметры поиска или сбросьте активные фильтры.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {strings.resetFilters}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredProblems.map((problem) => {
              const isSelected = selectedProblemId === problem.id;
              return (
                <button
                  key={problem.id}
                  type="button"
                  onClick={() => onSelectProblem(problem)}
                  className={`w-full p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-slate-100 ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 leading-snug">
                    {problem.title}
                  </div>
                  <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <CategoryIcon
                        category={problem.category}
                        className="w-3.5 h-3.5 text-slate-500"
                      />
                      <span>{getCategoryLabel(problem.category, lang)}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <StatusBadge status={problem.status} lang={lang} />
                  </div>
                  <div className="mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                    <span>{formatDateRu(problem.created_at)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {problem.report_count} {strings.problemsCountShort}
                    </span>
                    {problem.priority_level === 'high' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans font-medium text-red-700">
                          {lang === 'en' ? 'High priority' : 'Высокий приоритет'}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
