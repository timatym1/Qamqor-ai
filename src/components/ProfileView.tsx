import {
  ArrowLeftRight,
  Bell,
  Check,
  Clock,
  FileText,
  Globe,
  MapPin,
  RotateCcw,
  Settings,
  Shield,
  UserCheck,
} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {formatDateRu} from '../lib/geo.ts';
import {getCategoryLabel, getEventTypeLabel, t} from '../lib/i18n.ts';
import type {
  AppLanguage,
  Problem,
  UserProfile,
  UserProfileResponse,
} from '../shared/types.ts';
import {CategoryIcon} from './CategoryMeta.tsx';
import {StatusBadge} from './StatusBadge.tsx';

interface ProfileViewProps {
  profileData: UserProfileResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onUpdateProfile: (patch: {
    display_name?: string;
    anonymous_mode?: boolean;
    preferred_language?: AppLanguage;
  }) => Promise<UserProfile>;
  onOpenProblemDetails: (problem: Problem) => void;
  onFocusProblemOnMap: (problem: Problem) => void;
  onOpenProblemById: (problemId: string) => void;
  lang: AppLanguage;
  demoModeActive?: boolean;
  onSwitchRole?: () => void;
  onRequestDemoReset?: () => void;
  demoResetBusy?: boolean;
}

type ProfileTab = 'reports' | 'activity' | 'settings';

function UserGeometricAvatar({userId}: {userId: string}) {
  const bytes = userId
    .replace(/-/g, '')
    .slice(0, 8)
    .split('')
    .map((ch) => Number.parseInt(ch, 16) || 0);
  const hue = ((bytes[0] ?? 5) * 23) % 360;
  return (
    <svg
      viewBox="0 0 48 48"
      className="w-12 h-12 rounded-xl border border-slate-200 shrink-0"
      aria-hidden="true"
    >
      <rect width="48" height="48" fill={`hsl(${hue} 28% 94%)`} />
      <circle cx="24" cy="18" r="8" fill={`hsl(${hue} 52% 38%)`} />
      <path
        d="M10 42c0-7.5 6.3-12 14-12s14 4.5 14 12"
        fill={`hsl(${hue} 45% 46%)`}
      />
    </svg>
  );
}

export function ProfileView({
  profileData,
  loading,
  error,
  onRetry,
  onUpdateProfile,
  onOpenProblemDetails,
  onFocusProblemOnMap,
  onOpenProblemById,
  lang,
  demoModeActive = false,
  onSwitchRole,
  onRequestDemoReset,
  demoResetBusy = false,
}: ProfileViewProps) {
  const strings = t(lang);
  const [activeTab, setActiveTab] = useState<ProfileTab>('reports');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [anonymousMode, setAnonymousMode] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (profileData?.user) {
      setDisplayNameInput(profileData.user.display_name);
      setAnonymousMode(profileData.user.anonymous_mode);
    }
  }, [profileData?.user]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      await onUpdateProfile({
        anonymous_mode: anonymousMode,
        display_name: anonymousMode ? undefined : displayNameInput.trim(),
      });
      setSaveMessage(lang === 'en' ? 'Settings saved' : 'Настройки сохранены');
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : lang === 'en'
            ? 'Failed to save settings'
            : 'Не удалось сохранить настройки',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLanguage = async (nextLang: AppLanguage) => {
    if (!profileData || profileData.user.preferred_language === nextLang) return;
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      await onUpdateProfile({preferred_language: nextLang});
      setSaveMessage(
        nextLang === 'en' ? 'Language switched to English' : 'Язык изменён на русский',
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Ошибка обновления языка');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 sm:p-4 md:p-6 pb-mobile-nav md:pb-8">
      <div className="max-w-3xl mx-auto space-y-5">
        {loading && !profileData ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-3">
            <div className="h-5 bg-slate-200 rounded w-1/3" />
            <div className="h-4 bg-slate-100 rounded w-1/2" />
          </div>
        ) : error && !profileData ? (
          <div className="p-5 bg-white border border-red-200 rounded-xl space-y-3">
            <p className="text-sm text-red-800">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-red-300 text-xs font-medium text-red-800 hover:bg-red-50 cursor-pointer"
            >
              {lang === 'en' ? 'Retry' : 'Повторить'}
            </button>
          </div>
        ) : profileData ? (
          <>
            {/* Personal Header */}
            <section className="flex items-center gap-3.5 pb-1">
              <UserGeometricAvatar userId={profileData.user.id} />
              <div className="min-w-0 space-y-0.5">
                <h1 className="text-lg md:text-xl font-semibold text-slate-900 truncate">
                  {profileData.user.display_name}
                </h1>
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    <span>
                      {profileData.user.anonymous_mode
                        ? strings.anonymousBadge
                        : strings.namedBadge}
                    </span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {lang === 'en' ? 'Since' : 'На платформе с'}{' '}
                    {formatDateRu(profileData.user.created_at)}
                  </span>
                </div>
              </div>
            </section>

            {/* Clean Hairline Tabs & Single Content Surface */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 border-b border-slate-200 flex items-center gap-5 overflow-x-auto">
                {[
                  {
                    id: 'reports' as ProfileTab,
                    label:
                      lang === 'en'
                        ? `My Reports (${profileData.myProblems.length})`
                        : `Мои обращения (${profileData.myProblems.length})`,
                    icon: FileText,
                  },
                  {
                    id: 'activity' as ProfileTab,
                    label:
                      lang === 'en'
                        ? `Activity (${profileData.activity.length})`
                        : `Активность (${profileData.activity.length})`,
                    icon: Bell,
                  },
                  {
                    id: 'settings' as ProfileTab,
                    label: lang === 'en' ? 'Settings' : 'Настройки',
                    icon: Settings,
                  },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`min-h-[44px] px-0.5 border-b-2 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer ${
                        active
                          ? 'border-slate-900 text-slate-900'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeTab === 'reports' && (
                <div>
                  {profileData.myProblems.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-1.5">
                      <p className="text-sm font-medium text-slate-800">
                        {lang === 'en'
                          ? 'No reports submitted yet'
                          : 'У вас пока нет обращений'}
                      </p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        {lang === 'en'
                          ? 'Issues you report or confirm on the map will appear here.'
                          : 'После отправки обращения или подтверждения на карте оно появится здесь.'}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {profileData.myProblems.map((problem) => (
                        <div
                          key={problem.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="space-y-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenProblemDetails(problem)}
                              className="text-left text-sm font-semibold text-slate-900 hover:text-blue-700 leading-snug cursor-pointer"
                            >
                              {problem.title}
                            </button>
                            <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <CategoryIcon category={problem.category} className="w-3.5 h-3.5" />
                                <span>{getCategoryLabel(problem.category, lang)}</span>
                              </span>
                              <span aria-hidden="true">·</span>
                              <StatusBadge status={problem.status} lang={lang} />
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatDateRu(problem.created_at)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onFocusProblemOnMap(problem)}
                              className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              <span>{strings.showOnMap}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenProblemDetails(problem)}
                              className="min-h-[36px] px-3 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                            >
                              {strings.openDetails}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'activity' && (
                <div>
                  {profileData.activity.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-1.5">
                      <p className="text-sm font-medium text-slate-800">
                        {lang === 'en' ? 'No activity yet' : 'Событий пока нет'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {lang === 'en'
                          ? 'Status updates on your reports will appear here.'
                          : 'Здесь отображаются обновления статусов по вашим обращениям.'}
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {profileData.activity.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onOpenProblemById(item.problem_id)}
                            className="w-full p-4 text-left hover:bg-slate-50 flex items-start justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
                                <span className="inline-flex items-center gap-1 font-medium text-blue-700">
                                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{getEventTypeLabel(item.event_type, lang)}</span>
                                </span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="text-slate-800 truncate max-w-md font-medium">
                                  {item.problem_title}
                                </span>
                              </div>
                              {item.note && (
                                <p className="text-xs text-slate-500">{item.note}</p>
                              )}
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                              {formatDateRu(item.created_at)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {activeTab === 'settings' && (
                <div className="p-4 md:p-5">
                  <form onSubmit={handleSaveSettings} className="max-w-lg space-y-4">
                    <div className="py-2 flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-slate-500" aria-hidden="true" />
                          <span>
                            {lang === 'en' ? 'Anonymous mode' : 'Анонимный режим'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {lang === 'en'
                            ? 'Use an anonymous Student tag instead of a custom display name.'
                            : 'Показывать автоматический тег «Студент #XXXX» вместо личного имени.'}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        aria-label={lang === 'en' ? 'Anonymous mode' : 'Анонимный режим'}
                        checked={anonymousMode}
                        onChange={(e) => setAnonymousMode(e.target.checked)}
                        className="w-5 h-5 accent-slate-900 cursor-pointer shrink-0 mt-0.5"
                      />
                    </div>

                    {!anonymousMode && (
                      <div className="pb-1">
                        <label
                          htmlFor="profile-display-name"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          {lang === 'en' ? 'Display name' : 'Отображаемое имя'}
                        </label>
                        <input
                          id="profile-display-name"
                          type="text"
                          minLength={2}
                          maxLength={40}
                          required={!anonymousMode}
                          value={displayNameInput}
                          onChange={(e) => setDisplayNameInput(e.target.value)}
                          placeholder={lang === 'en' ? 'e.g. Campus Volunteer' : 'Например: Студент СДУ'}
                          className="w-full min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 pb-4">
                      <div className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                        <Globe className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        <span>{lang === 'en' ? 'Language' : 'Язык интерфейса'}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleLanguage('ru')}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border cursor-pointer ${
                            lang === 'ru'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          Русский
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleLanguage('en')}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border cursor-pointer ${
                            lang === 'en'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          English
                        </button>
                      </div>
                    </div>

                    {saveError && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                        {saveError}
                      </div>
                    )}
                    {saveMessage && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{saveMessage}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-[42px] px-5 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      {saving
                        ? lang === 'en'
                          ? 'Saving...'
                          : 'Сохранение...'
                        : lang === 'en'
                          ? 'Save changes'
                          : 'Сохранить'}
                    </button>

                    {demoModeActive && (
                      <div className="pt-4 mt-4 border-t border-slate-200 space-y-2.5">
                        <div className="text-xs font-semibold text-slate-800">
                          {lang === 'en' ? 'Demo controls' : 'Демо-режим'}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {onSwitchRole && (
                            <button
                              type="button"
                              onClick={onSwitchRole}
                              className="min-h-[38px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{lang === 'en' ? 'Switch role' : 'Сменить роль'}</span>
                            </button>
                          )}
                          {onRequestDemoReset && (
                            <button
                              type="button"
                              disabled={demoResetBusy}
                              onClick={onRequestDemoReset}
                              className="min-h-[38px] px-3.5 rounded-lg border border-amber-300 bg-amber-50/70 text-xs font-medium text-amber-900 hover:bg-amber-100/70 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {lang === 'en' ? 'Reset demo data' : 'Сбросить демо-данные'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </form>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
