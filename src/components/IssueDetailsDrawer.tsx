import {Clock, ImageOff, MapPin, MessageSquare, Sparkles, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Drawer} from 'vaul';
import {formatCoordinates, formatDateRu} from '../lib/geo.ts';
import {getCategoryLabel, getEventTypeLabel} from '../lib/i18n.ts';
import {fetchProblemDetails} from '../lib/problemsApi.ts';
import type {AppLanguage, Problem, ProblemEvent, ProblemReport} from '../shared/types.ts';
import {CategoryIcon} from './CategoryMeta.tsx';
import {PriorityBadge, StatusBadge} from './StatusBadge.tsx';

interface IssueDetailsDrawerProps {
  problem: Problem | null;
  onClose: () => void;
  onFocusOnMap: (problem: Problem) => void;
  isCompactViewport?: boolean;
  lang?: AppLanguage;
}

export function IssueDetailsDrawer({
  problem,
  onClose,
  onFocusOnMap,
  isCompactViewport = false,
  lang = 'ru',
}: IssueDetailsDrawerProps) {
  const [imageError, setImageError] = useState(false);
  const [reports, setReports] = useState<ProblemReport[]>([]);
  const [events, setEvents] = useState<ProblemEvent[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    setImageError(false);
    if (!problem?.id) {
      setReports([]);
      setEvents([]);
      return;
    }

    let cancelled = false;
    setLoadingDetails(true);
    fetchProblemDetails(problem.id)
      .then((detail) => {
        if (!cancelled) {
          setReports(detail.reports);
          setEvents(detail.events ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReports([]);
          setEvents([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDetails(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [problem?.id, problem?.report_count, problem?.status]);

  if (!problem) {
    return null;
  }

  const innerContent = (
    <>
      <div className="px-4 md:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 min-w-0">
          <StatusBadge status={problem.status} showVerificationNote lang={lang} />
          {problem.priority_level && (
            <>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <PriorityBadge level={problem.priority_level} lang={lang} compact />
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={lang === 'en' ? 'Close details' : 'Закрыть карточку'}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer shrink-0"
        >
          <X className="w-5 h-5 md:w-4 md:h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-4 md:p-5 space-y-5">
        <div>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <CategoryIcon category={problem.category} className="w-3.5 h-3.5 text-slate-500" />
              <span>{getCategoryLabel(problem.category, lang)}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatDateRu(problem.created_at)}</span>
          </div>
          <h2 className="mt-2 text-lg font-semibold text-slate-900 leading-snug text-balance">
            {problem.title}
          </h2>
        </div>

        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
          {problem.description}
        </p>

        {problem.priority_reasons && problem.priority_reasons.length > 0 && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
              <Sparkles className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
              <span>{lang === 'en' ? 'Priority assessment' : 'Оценка приоритета'}</span>
            </div>
            <ul className="space-y-1 text-xs text-slate-600">
              {problem.priority_reasons.map((reason, idx) => (
                <li key={idx} className="leading-snug">
                  · {reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {problem.photo_url ? (
          imageError ? (
            <div className="aspect-[16/10] rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1.5 text-xs text-slate-500">
              <ImageOff className="w-5 h-5 text-slate-400" aria-hidden="true" />
              <span>{lang === 'en' ? 'Image unavailable' : 'Изображение недоступно'}</span>
            </div>
          ) : (
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={problem.photo_url}
                alt={`Фото: ${problem.title}`}
                referrerPolicy="no-referrer"
                onError={() => setImageError(true)}
                className="w-full aspect-[16/10] object-cover"
              />
            </div>
          )
        ) : null}

        <dl className="pt-4 border-t border-slate-200 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">{lang === 'en' ? 'Coordinates' : 'Координаты'}</dt>
            <dd className="font-mono tabular-nums text-slate-800">
              {formatCoordinates(problem.latitude, problem.longitude)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">
              {lang === 'en' ? 'Linked reports' : 'Связанных обращений'}
            </dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900">
              {problem.report_count}
            </dd>
          </div>
          {problem.resolved_at && (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">{lang === 'en' ? 'Resolved at' : 'Дата решения'}</dt>
              <dd className="font-mono tabular-nums text-emerald-700 font-medium">
                {formatDateRu(problem.resolved_at)}
              </dd>
            </div>
          )}
        </dl>

        {/* Status & moderation timeline */}
        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>{lang === 'en' ? 'Status history' : 'История изменений'}</span>
            </span>
            {loadingDetails && (
              <span className="text-slate-400">
                {lang === 'en' ? 'Updating...' : 'Обновление...'}
              </span>
            )}
          </div>

          {events.length > 0 ? (
            <ol className="space-y-2.5 pl-3 border-l border-slate-200">
              {events.map((ev) => (
                <li key={ev.id} className="relative text-xs pl-2.5">
                  <span
                    className="absolute -left-[17px] top-1.5 w-2 h-2 rounded-full bg-slate-400 ring-2 ring-white"
                    aria-hidden="true"
                  />
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-700">
                      {getEventTypeLabel(ev.event_type, lang)}
                    </span>
                    <span className="font-mono tabular-nums">{formatDateRu(ev.created_at)}</span>
                  </div>
                  {ev.note && <p className="mt-0.5 text-slate-600">{ev.note}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-slate-500">
              {lang === 'en'
                ? `Registered on ${formatDateRu(problem.created_at)}`
                : `Обращение зарегистрировано ${formatDateRu(problem.created_at)}`}
            </p>
          )}
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>
                {lang === 'en'
                  ? `Linked messages (${reports.length || problem.report_count})`
                  : `Связанные сообщения (${reports.length || problem.report_count})`}
              </span>
            </span>
          </div>

          {reports.length > 0 && (
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-slate-50/50">
              {reports.map((report, index) => (
                <li key={report.id} className="p-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {index === reports.length - 1
                        ? lang === 'en'
                          ? 'Initial report'
                          : 'Первичное сообщение'
                        : lang === 'en'
                          ? 'Confirmation'
                          : 'Подтверждение'}{' '}
                      · {getCategoryLabel(report.category, lang)}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatDateRu(report.created_at)}
                    </span>
                  </div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-line">
                    {report.description}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] md:pb-4 border-t border-slate-200 bg-white shrink-0">
        <button
          type="button"
          onClick={() => onFocusOnMap(problem)}
          className="w-full min-h-[46px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-800 hover:bg-slate-50 active:bg-slate-100 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <MapPin className="w-4 h-4 text-slate-600" aria-hidden="true" />
          <span>{lang === 'en' ? 'Show on map' : 'Показать на карте'}</span>
        </button>
      </div>
    </>
  );

  if (isCompactViewport) {
    return (
      <Drawer.Root
        open={Boolean(problem)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            onClose();
          }
        }}
        noBodyStyles
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-[610] bg-slate-900/40" />
          <Drawer.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-[620] bg-white rounded-t-2xl border-t border-slate-200 shadow-2xl flex flex-col max-h-[88dvh] focus:outline-none"
          >
            <Drawer.Title className="sr-only">{problem.title}</Drawer.Title>
            <div className="pt-2.5 pb-1 shrink-0">
              <Drawer.Handle className="bg-slate-300" />
            </div>
            {innerContent}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <div
      role="dialog"
      aria-label={lang === 'en' ? 'Issue details' : 'Карточка проблемы'}
      className="fixed top-14 right-0 bottom-0 w-[420px] z-[600] bg-white border-l border-slate-200 shadow-xl flex flex-col"
    >
      {innerContent}
    </div>
  );
}
