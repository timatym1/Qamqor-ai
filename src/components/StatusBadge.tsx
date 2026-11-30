import {STATUS_META} from './CategoryMeta.tsx';
import type {ProblemStatus} from '../shared/types.ts';

interface StatusBadgeProps {
  status: ProblemStatus;
  showVerificationNote?: boolean;
}

export function StatusBadge({status, showVerificationNote = false}: StatusBadgeProps) {
  const meta = STATUS_META[status];

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} aria-hidden="true" />
      <span>{status}</span>
      {showVerificationNote && meta.isUnverified && (
        <span className="text-slate-500 font-normal">· Не проверено</span>
      )}
    </span>
  );
}
