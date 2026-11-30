import {ImageOff, MapPin, MessageSquare, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Drawer} from 'vaul';
import {formatCoordinates, formatDateRu} from '../lib/geo.ts';
import {fetchProblemDetails} from '../lib/problemsApi.ts';
import type {Problem, ProblemReport} from '../shared/types.ts';
import {CategoryIcon} from './CategoryMeta.tsx';
import {StatusBadge} from './StatusBadge.tsx';

interface IssueDetailsDrawerProps {
  problem: Problem | null;
  onClose: () => void;
  onFocusOnMap: (problem: Problem) => void;
  isCompactViewport?: boolean;
}

export function IssueDetailsDrawer({
  problem,
  onClose,
  onFocusOnMap,
  isCompactViewport = false,
}: IssueDetailsDrawerProps) {
  const [imageError, setImageError] = useState(false);
  const [reports, setReports] = useState<ProblemReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(false);

  useEffect(() => {
    setImageError(false);
    if (!problem?.id) {
      setReports([]);
      return;
    }

    let cancelled = false;
    setReportsLoading(true);
    fetchProblemDetails(problem.id)
      .then((detail) => {
        if (!cancelled) {
          setReports(detail.reports);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReports([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setReportsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [problem?.id, problem?.report_count]);

  if (!problem) {
    return null;
  }

  const innerContent = (
    <>
      <div className="px-4 md:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <StatusBadge status={problem.status} showVerificationNote />
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть карточку"
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
        >
          <X className="w-5 h-5 md:w-4 md:h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-4 md:p-5 space-y-5">
        <div>
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <CategoryIcon category={problem.category} className="w-3.5 h-3.5 text-slate-500" />
              <span>{problem.category}</span>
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

        {problem.photo_url ? (
          imageError ? (
            <div className="aspect-[16/10] rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1.5 text-xs text-slate-500">
              <ImageOff className="w-5 h-5 text-slate-400" aria-hidden="true" />
              <span>Изображение недоступно</span>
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
            <dt className="text-slate-500">Координаты</dt>
            <dd className="font-mono tabular-nums text-slate-800">
              {formatCoordinates(problem.latitude, problem.longitude)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Связанных обращений</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900">
              {problem.report_count}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Дата создания</dt>
            <dd className="font-mono tabular-nums text-slate-800">
              {formatDateRu(problem.created_at)}
            </dd>
          </div>
        </dl>

        <div className="pt-4 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Связанные сообщения ({reports.length || problem.report_count})</span>
            </span>
            {reportsLoading && <span className="text-slate-400">Обновление...</span>}
          </div>

          {reports.length > 0 && (
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-slate-50/50">
              {reports.map((report, index) => (
                <li key={report.id} className="p-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {index === reports.length - 1 ? 'Первичное сообщение' : 'Подтверждение'} · {report.category}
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
          <span>Показать на карте</span>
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
      aria-label="Карточка проблемы"
      className="fixed top-14 right-0 bottom-0 w-[420px] z-[600] bg-white border-l border-slate-200 shadow-xl flex flex-col"
    >
      {innerContent}
    </div>
  );
}
