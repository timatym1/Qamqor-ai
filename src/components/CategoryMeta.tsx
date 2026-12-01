import {
  AlertTriangle,
  CircleHelp,
  Construction,
  Flag,
  Lightbulb,
  Minus,
  ShieldAlert,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import type {
  PriorityLevel,
  ProblemCategory,
  ProblemStatus,
} from '../shared/types.ts';

export const CATEGORY_ICON_MAP: Record<ProblemCategory, LucideIcon> = {
  'Инфраструктура': Construction,
  'Освещение': Lightbulb,
  'Чистота / мусор': Trash2,
  'Безопасность общественной среды': ShieldAlert,
  'Другое': CircleHelp,
};

export const CATEGORY_SHORT_LABEL: Record<ProblemCategory, string> = {
  'Инфраструктура': 'Инфраструктура',
  'Освещение': 'Освещение',
  'Чистота / мусор': 'Чистота / мусор',
  'Безопасность общественной среды': 'Безопасность',
  'Другое': 'Другое',
};

export const CATEGORY_BAR_COLORS: Record<ProblemCategory, string> = {
  'Инфраструктура': '#1D4ED8',
  'Освещение': '#D97706',
  'Чистота / мусор': '#0F766E',
  'Безопасность общественной среды': '#B91C1C',
  'Другое': '#475569',
};

// Static SVG path strings for Leaflet divIcon markers (never interpolate user data)
export const CATEGORY_SVG_PATHS: Record<ProblemCategory, string> = {
  'Инфраструктура':
    '<path d="M2 18h20M4 18v-2a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2M6 14V8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6M10 6v8M14 6v8"/>',
  'Освещение':
    '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4"/>',
  'Чистота / мусор':
    '<path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  'Безопасность общественной среды':
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM12 8v4M12 16h.01"/>',
  'Другое':
    '<circle cx="12" cy="12" r="9"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
};

export interface StatusStyle {
  dotClass: string;
  textClass: string;
  markerBg: string;
  markerRing: string;
  isUnverified: boolean;
}

export const STATUS_META: Record<ProblemStatus, StatusStyle> = {
  'Новое': {
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-800',
    markerBg: '#D97706',
    markerRing: 'rgba(217, 119, 6, 0.25)',
    isUnverified: true,
  },
  'На проверке': {
    dotClass: 'bg-amber-600',
    textClass: 'text-amber-900',
    markerBg: '#B45309',
    markerRing: 'rgba(180, 83, 9, 0.25)',
    isUnverified: true,
  },
  'Подтверждено': {
    dotClass: 'bg-blue-700',
    textClass: 'text-blue-800',
    markerBg: '#1D4ED8',
    markerRing: 'rgba(29, 78, 216, 0.25)',
    isUnverified: false,
  },
  'Передано': {
    dotClass: 'bg-indigo-700',
    textClass: 'text-indigo-800',
    markerBg: '#4338CA',
    markerRing: 'rgba(67, 56, 202, 0.25)',
    isUnverified: false,
  },
  'Решено': {
    dotClass: 'bg-emerald-700',
    textClass: 'text-emerald-800',
    markerBg: '#15803D',
    markerRing: 'rgba(21, 128, 61, 0.25)',
    isUnverified: false,
  },
  'Отклонено': {
    dotClass: 'bg-red-700',
    textClass: 'text-red-800',
    markerBg: '#B91C1C',
    markerRing: 'rgba(185, 28, 28, 0.25)',
    isUnverified: false,
  },
};

export interface PriorityStyle {
  labelRu: string;
  labelEn: string;
  textClass: string;
  icon: LucideIcon;
}

export const PRIORITY_META: Record<PriorityLevel, PriorityStyle> = {
  high: {
    labelRu: 'Высокий приоритет',
    labelEn: 'High priority',
    textClass: 'text-red-700',
    icon: AlertTriangle,
  },
  medium: {
    labelRu: 'Средний приоритет',
    labelEn: 'Medium priority',
    textClass: 'text-amber-800',
    icon: Flag,
  },
  low: {
    labelRu: 'Низкий приоритет',
    labelEn: 'Low priority',
    textClass: 'text-slate-600',
    icon: Minus,
  },
};

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: ProblemCategory;
  className?: string;
}) {
  const Icon = CATEGORY_ICON_MAP[category];
  return <Icon className={className} aria-hidden="true" />;
}
