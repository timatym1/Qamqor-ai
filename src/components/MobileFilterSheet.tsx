import {RotateCcw, X} from 'lucide-react';
import {Drawer} from 'vaul';
import {
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  type Problem,
  type ProblemFilters,
} from '../shared/types.ts';
import {CATEGORY_SHORT_LABEL, CategoryIcon, STATUS_META} from './CategoryMeta.tsx';

interface MobileFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  problems: Problem[];
  filteredCount: number;
  filters: ProblemFilters;
  onChangeFilters: (next: ProblemFilters) => void;
  onResetFilters: () => void;
}

export function MobileFilterSheet({
  open,
  onOpenChange,
  problems,
  filteredCount,
  filters,
  onChangeFilters,
  onResetFilters,
}: MobileFilterSheetProps) {
  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.category !== 'all' ||
    filters.status !== 'all';

  const countByCategory = (category: (typeof PROBLEM_CATEGORIES)[number]) =>
    problems.filter((p) => p.category === category).length;

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} noBodyStyles>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-[640] bg-slate-900/45" />
        <Drawer.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-[650] bg-white rounded-t-2xl border-t border-slate-200 shadow-2xl flex flex-col max-h-[86dvh] focus:outline-none"
        >
          <div className="pt-2.5 pb-1 shrink-0">
            <Drawer.Handle className="bg-slate-300" />
          </div>

          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <Drawer.Title className="text-base font-semibold text-slate-900">
              Фильтры карты
            </Drawer.Title>
            <div className="flex items-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="min-h-[40px] px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Сбросить</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Закрыть фильтры"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
                Категория
              </div>
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => onChangeFilters({...filters, category: 'all'})}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl text-left text-sm font-medium flex items-center justify-between transition-colors cursor-pointer ${
                    filters.category === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <span>Все категории</span>
                  <span className="font-mono tabular-nums text-xs opacity-80">
                    {problems.length}
                  </span>
                </button>

                {PROBLEM_CATEGORIES.map((category) => {
                  const active = filters.category === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => onChangeFilters({...filters, category})}
                      className={`w-full min-h-[44px] px-3.5 rounded-xl text-left text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <CategoryIcon
                          category={category}
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-white' : 'text-slate-500'
                          }`}
                        />
                        <span className="truncate">{CATEGORY_SHORT_LABEL[category]}</span>
                      </span>
                      <span className="font-mono tabular-nums text-xs opacity-80 shrink-0">
                        {countByCategory(category)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
                Статус
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeFilters({...filters, status: 'all'})}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-medium text-left transition-colors cursor-pointer ${
                    filters.status === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Все статусы
                </button>
                {PROBLEM_STATUSES.map((status) => {
                  const active = filters.status === status;
                  const meta = STATUS_META[status];
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => onChangeFilters({...filters, status})}
                      className={`min-h-[44px] px-3 rounded-xl text-xs font-medium text-left inline-flex items-center gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          active ? 'bg-white' : meta.dotClass
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{status}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] border-t border-slate-200 bg-white shrink-0">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 active:scale-[0.99] transition-all cursor-pointer font-mono tabular-nums"
            >
              Показать обращения ({filteredCount})
            </button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
