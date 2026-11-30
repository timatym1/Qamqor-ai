import {LayoutList, Map, ShieldCheck} from 'lucide-react';
import type {AppView} from '../shared/types.ts';

interface MobileBottomNavProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  problemsCount: number;
}

const TAB_ITEMS: {
  id: AppView;
  label: string;
  icon: typeof Map;
}[] = [
  {id: 'map', label: 'Карта', icon: Map},
  {id: 'list', label: 'Список', icon: LayoutList},
  {id: 'admin', label: 'Модерация', icon: ShieldCheck},
];

export function MobileBottomNav({
  activeView,
  onChangeView,
  problemsCount,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Мобильная навигация"
      className="md:hidden fixed inset-x-0 bottom-0 z-[520] bg-white/95 backdrop-blur-sm border-t border-slate-200 pb-safe"
    >
      <div className="h-14 px-2 grid grid-cols-3 items-stretch">
        {TAB_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeView(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${
                isActive
                  ? 'text-slate-900 font-semibold'
                  : 'text-slate-500 hover:text-slate-800 font-medium'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-slate-900"
                />
              )}
              <Icon className="w-[19px] h-[19px] shrink-0" aria-hidden="true" />
              <span className="text-[11px] leading-none whitespace-nowrap">
                {item.id === 'list' && problemsCount > 0
                  ? `Список (${problemsCount})`
                  : item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
