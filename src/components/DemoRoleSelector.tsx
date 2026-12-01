import {ArrowRight, ShieldCheck, User} from 'lucide-react';
import type {DemoRole} from '../shared/types.ts';

interface DemoRoleSelectorProps {
  campusName?: string;
  loadingRole: DemoRole | null;
  error: string | null;
  onSelectRole: (role: DemoRole) => void;
}

export function DemoRoleSelector({
  campusName,
  loadingRole,
  error,
  onSelectRole,
}: DemoRoleSelectorProps) {
  const isBusy = loadingRole !== null;

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-6 md:p-10">
      <div className="w-full max-w-4xl mx-auto my-auto space-y-6 md:space-y-8">
        <header className="space-y-2.5 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-blue-700">
            <span>DEMO MODE</span>
            {campusName && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-sans normal-case tracking-normal font-medium text-slate-500">
                  {campusName}
                </span>
              </>
            )}
          </div>

          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              QAMQOR AI
            </h1>
            <p className="text-sm sm:text-base font-medium text-slate-700">
              Smart Campus Problem Reporting Platform
            </p>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 max-w-xl">
            Explore QAMQOR AI as a student or administrator.
          </p>
        </header>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5 items-stretch">
          {/* Card 1 — User */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-6 shadow-sm hover:border-slate-300 transition-colors">
            <div className="space-y-3.5">
              <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800">
                <User className="w-5 h-5" aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-900">Пользователь</h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Регистрация проблем, интерактивная карта, просмотр обращений, AI-помощник, статистика и личный профиль.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => onSelectRole('user')}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
            >
              <span>
                {loadingRole === 'user' ? 'Загрузка...' : 'Войти как пользователь'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </section>

          {/* Card 2 — Admin */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-6 shadow-sm hover:border-slate-300 transition-colors">
            <div className="space-y-3.5">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-900">Администратор</h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Управление обращениями, модерация, AI-анализ, статистика, дубликаты и мониторинг проблем кампуса.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => onSelectRole('admin')}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-900 bg-white text-slate-900 text-sm font-medium hover:bg-slate-900 hover:text-white active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
            >
              <span>
                {loadingRole === 'admin' ? 'Загрузка...' : 'Войти как администратор'}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </section>
        </div>
      </div>

      <footer className="w-full max-w-4xl mx-auto pt-6 text-center sm:text-left text-xs text-slate-500">
        Изолированная демонстрационная среда · Данные и действия в Demo Mode не затрагивают рабочий контур.
      </footer>
    </div>
  );
}
