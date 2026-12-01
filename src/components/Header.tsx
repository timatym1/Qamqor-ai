import {ArrowLeftRight, Plus} from 'lucide-react';
import {t} from '../lib/i18n.ts';
import type {AppLanguage, AppView} from '../shared/types.ts';

interface HeaderProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onOpenCreate: () => void;
  lang?: AppLanguage;
  demoModeActive?: boolean;
  onSwitchRole?: () => void;
}

export function Header({
  activeView,
  onChangeView,
  onOpenCreate,
  lang = 'ru',
  demoModeActive = false,
  onSwitchRole,
}: HeaderProps) {
  const strings = t(lang);

  const navItems: {id: AppView; label: string}[] = [
    {id: 'map', label: strings.navMap},
    {id: 'problems', label: strings.navProblems},
    {id: 'profile', label: strings.navProfile},
  ];

  const switchRoleLabel = lang === 'en' ? 'Switch role' : 'Сменить роль';

  return (
    <header className="relative z-30 bg-white border-b border-slate-200 shrink-0">
      <div className="h-12 md:h-14 px-3.5 md:px-6 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onChangeView('map')}
          className="text-base md:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded"
        >
          QAMQOR AI
        </button>

        {/* Mobile Demo role switch */}
        <div className="md:hidden flex items-center gap-2 shrink-0">
          {demoModeActive && onSwitchRole && (
            <button
              type="button"
              onClick={onSwitchRole}
              aria-label={switchRoleLabel}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{switchRoleLabel}</span>
            </button>
          )}
        </div>

        {/* Tablet & Desktop 3-item navigation */}
        <nav
          aria-label="Основная навигация"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-t ${
                  isActive
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center gap-2 shrink-0">
          {demoModeActive && onSwitchRole && (
            <button
              type="button"
              onClick={onSwitchRole}
              className="inline-flex items-center gap-1.5 h-10 px-3 text-xs lg:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{switchRoleLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCreate}
            className="inline-flex items-center gap-2 h-10 px-4 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{strings.reportCta}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
