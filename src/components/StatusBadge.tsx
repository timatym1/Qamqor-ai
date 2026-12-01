import {getPriorityLabel, getStatusLabel} from '../lib/i18n.ts';
import type {AppLanguage, PriorityLevel, ProblemStatus} from '../shared/types.ts';
import {PRIORITY_META, STATUS_META} from './CategoryMeta.tsx';

interface StatusBadgeProps {
  status: ProblemStatus;
  showVerificationNote?: boolean;
  lang?: AppLanguage;
}

export function StatusBadge({
  status,
  showVerificationNote = false,
  lang = 'ru',
}: StatusBadgeProps) {
  const meta = STATUS_META[status];

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} aria-hidden="true" />
      <span>{getStatusLabel(status, lang)}</span>
      {showVerificationNote && meta.isUnverified && (
        <span className="text-slate-500 font-normal">
          · {lang === 'en' ? 'Unverified' : 'Не проверено'}
        </span>
      )}
    </span>
  );
}

export function PriorityBadge({
  level = 'medium',
  lang = 'ru',
  compact = false,
}: {
  level?: PriorityLevel;
  lang?: AppLanguage;
  compact?: boolean;
}) {
  const meta = PRIORITY_META[level];
  const Icon = meta.icon;
  const fullLabel = getPriorityLabel(level, lang);
  const shortLabel =
    lang === 'en'
      ? level === 'high'
        ? 'High'
        : level === 'medium'
          ? 'Medium'
          : 'Low'
      : level === 'high'
        ? 'Высокий'
        : level === 'medium'
          ? 'Средний'
          : 'Низкий';

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${meta.textClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{compact ? shortLabel : fullLabel}</span>
    </span>
  );
}
