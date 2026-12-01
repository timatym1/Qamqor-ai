import {ChevronDown, ChevronUp} from 'lucide-react';
import {useEffect, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react';
import {formatDateRu} from '../lib/geo.ts';
import {getCategoryLabel, t} from '../lib/i18n.ts';
import type {DataSourceMode} from '../lib/problemsApi.ts';
import type {AppLanguage, Problem} from '../shared/types.ts';
import {CategoryIcon} from './CategoryMeta.tsx';
import {StatusBadge} from './StatusBadge.tsx';

export type SheetSnapState = 'peek' | 'half' | 'full';

interface MobileIssuesSheetProps {
  open: boolean;
  problems: Problem[];
  totalProblemsCount: number;
  selectedProblemId: string | null;
  onSelectProblem: (problem: Problem) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  dataSource: DataSourceMode;
  hasBottomNav: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  lang?: AppLanguage;
}

const PEEK_HEIGHT_MOBILE = 136; // 56px bottom nav + 80px visible sheet header
const PEEK_HEIGHT_TABLET = 84;

export function MobileIssuesSheet({
  open,
  problems,
  totalProblemsCount,
  selectedProblemId,
  onSelectProblem,
  loading,
  error,
  onRetry,
  hasActiveFilters,
  onResetFilters,
  dataSource,
  hasBottomNav,
  onExpandedChange,
  lang = 'ru',
}: MobileIssuesSheetProps) {
  const [snapState, setSnapState] = useState<SheetSnapState>('peek');
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragStartYRef = useRef<number | null>(null);
  const baseHeightRef = useRef<number>(PEEK_HEIGHT_MOBILE);
  const sheetRef = useRef<HTMLElement | null>(null);
  const strings = t(lang);

  const peekHeight = hasBottomNav ? PEEK_HEIGHT_MOBILE : PEEK_HEIGHT_TABLET;

  useEffect(() => {
    if (!open) {
      setSnapState('peek');
    }
    onExpandedChange?.(open && snapState !== 'peek');
  }, [open, snapState, onExpandedChange]);

  if (!open) {
    return null;
  }

  const getTargetHeightPx = (state: SheetSnapState): number => {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 740;
    if (state === 'peek') return peekHeight;
    if (state === 'half') return Math.round(vh * 0.54);
    return Math.round(vh * 0.88);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-no-drag="true"]')) {
      return;
    }
    dragStartYRef.current = e.clientY;
    baseHeightRef.current =
      sheetRef.current?.getBoundingClientRect().height ?? getTargetHeightPx(snapState);
    setIsDragging(true);
    setDragDeltaY(0);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = dragStartYRef.current - e.clientY;
    setDragDeltaY(delta);
  };

  const finishDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = dragStartYRef.current - e.clientY;
    dragStartYRef.current = null;
    setIsDragging(false);
    setDragDeltaY(0);

    const vh = typeof window !== 'undefined' ? window.innerHeight : 740;
    const currentH = baseHeightRef.current + delta;
    const halfH = vh * 0.54;
    const fullH = vh * 0.88;

    if (Math.abs(delta) > 36) {
      if (delta > 0) {
        setSnapState(snapState === 'peek' ? 'half' : 'full');
      } else {
        setSnapState(snapState === 'full' ? 'half' : 'peek');
      }
      return;
    }

    const distances: {state: SheetSnapState; dist: number}[] = [
      {state: 'peek', dist: Math.abs(currentH - peekHeight)},
      {state: 'half', dist: Math.abs(currentH - halfH)},
      {state: 'full', dist: Math.abs(currentH - fullH)},
    ];
    distances.sort((a, b) => a.dist - b.dist);
    setSnapState(distances[0].state);
  };

  const computedHeight = isDragging
    ? Math.max(
        peekHeight - 12,
        Math.min(
          (typeof window !== 'undefined' ? window.innerHeight : 740) * 0.92,
          baseHeightRef.current + dragDeltaY,
        ),
      )
    : undefined;

  const heightClass =
    snapState === 'peek'
      ? hasBottomNav
        ? 'h-[136px]'
        : 'h-[84px]'
      : snapState === 'half'
        ? 'h-[54dvh]'
        : 'h-[88dvh]';

  const toggleExpand = () => {
    setSnapState((prev) => (prev === 'peek' ? 'half' : 'peek'));
  };

  return (
    <section
      ref={sheetRef}
      aria-label={lang === 'en' ? 'Campus issues list' : 'Список проблем кампуса'}
      style={computedHeight !== undefined ? {height: `${computedHeight}px`} : undefined}
      className={`lg:hidden fixed inset-x-0 bottom-0 z-[480] bg-white rounded-t-2xl border-t border-slate-200 shadow-[0_-8px_30px_rgba(15,23,42,0.12)] flex flex-col overflow-hidden ${
        isDragging ? '' : 'transition-[height] duration-300 ease-out motion-reduce:transition-none'
      } ${heightClass}`}
    >
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className="touch-none select-none shrink-0 cursor-grab active:cursor-grabbing"
      >
        <div className="pt-2 pb-1 flex justify-center">
          <span className="w-9 h-1.5 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        <div className="px-4 py-1 border-b border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            data-no-drag="true"
            onClick={toggleExpand}
            aria-expanded={snapState !== 'peek'}
            className="flex-1 min-h-[44px] text-left flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-lg"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span className="truncate">
                  {lang === 'en' ? 'Issues on map' : 'Обращения на карте'}
                </span>
                <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
                  {problems.length}
                </span>
              </div>
              <div className="text-xs text-slate-500 truncate">
                {snapState !== 'peek'
                  ? lang === 'en'
                    ? 'Tap an issue for details'
                    : 'Нажмите на обращение для деталей'
                  : hasActiveFilters
                    ? lang === 'en'
                      ? 'Filters active · swipe up'
                      : 'Фильтры активны · потяните вверх'
                    : lang === 'en'
                      ? 'Swipe up to browse list'
                      : 'Потяните вверх для просмотра списка'}
              </div>
            </div>

            <span className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-100 text-slate-700 inline-flex items-center justify-center shrink-0">
              {snapState !== 'peek' ? (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </button>
        </div>
      </div>

      <div
        className={`flex-1 overflow-y-auto overscroll-contain ${
          hasBottomNav ? 'pb-mobile-nav' : 'pb-6'
        }`}
      >
        {dataSource === 'demo' && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            {lang === 'en' ? 'Local preview data.' : 'Показаны локальные демо-данные.'}
          </div>
        )}

        {loading ? (
          <div className="p-4 space-y-2.5" aria-busy="true">
            {[1, 2, 3].map((item) => (
              <div
                key={item}
                className="p-3 rounded-xl border border-slate-200 animate-pulse space-y-2"
              >
                <div className="h-4 bg-slate-200 rounded w-3/4" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-4">
            <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 space-y-2.5">
              <p>{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[40px] px-3.5 rounded-lg bg-white border border-red-300 font-medium text-red-800 hover:bg-red-100 cursor-pointer"
              >
                {lang === 'en' ? 'Retry' : 'Повторить запрос'}
              </button>
            </div>
          </div>
        ) : problems.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {totalProblemsCount === 0
                ? lang === 'en'
                  ? 'No issues yet'
                  : 'Обращений пока нет'
                : lang === 'en'
                  ? 'No matching issues'
                  : 'Проблемы не найдены'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] px-4 text-xs font-medium rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {strings.resetFilters}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {problems.map((problem) => {
              const isSelected = selectedProblemId === problem.id;
              return (
                <button
                  key={problem.id}
                  type="button"
                  onClick={() => onSelectProblem(problem)}
                  className={`w-full min-h-[68px] px-4 py-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-slate-100 ${
                    isSelected ? 'bg-blue-50/70' : 'active:bg-slate-50'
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
                  <div className="mt-1 flex items-center flex-wrap gap-2 text-xs text-slate-500 font-mono tabular-nums">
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
    </section>
  );
}
