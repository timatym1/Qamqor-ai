import {Plus} from 'lucide-react';
import type {AppView} from '../shared/types.ts';

interface HeaderProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onOpenCreate: () => void;
  campusName?: string;
  filteredCount: number;
}

const NAV_ITEMS: {id: AppView; label: string}[] = [
  {id: 'map', label: 'Карта кампуса'},
  {id: 'list', label: 'Список проблем'},
  {id: 'admin', label: 'Модерация'},
];

export function Header({
  activeView,
  onChangeView,
  onOpenCreate,
  campusName,
  filteredCount,
}: HeaderProps) {
  return (
    <header className="relative z-30 bg-white border-b border-slate-200 shrink-0">
      <div className="h-11 md:h-14 px-3.5 md:px-6 flex items-center justify-between gap-3 md:gap-6">
        <button
          type="button"
          onClick={() => onChangeView('map')}
          className="text-base md:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded"
        >
          QAMQOR AI
        </button>

        {/* Mobile compact context indicator (replaces top hamburger menu; navigation lives in bottom tab bar) */}
        <div className="md:hidden min-w-0 flex items-center gap-1.5 text-xs text-slate-500">
          {campusName && (
            <span className="truncate max-w-[140px]">{campusName}</span>
          )}
          {campusName && <span aria-hidden="true">·</span>}
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0 text-slate-700 font-medium">
            {filteredCount} обр.
          </span>
        </div>

        {/* Tablet & Desktop navigation */}
        <nav
          aria-label="Основная навигация"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-t ${
                  isActive
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenCreate}
            className="inline-flex items-center gap-2 h-10 px-4 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Сообщить о проблеме</span>
          </button>
        </div>
      </div>
    </header>
  );
}
