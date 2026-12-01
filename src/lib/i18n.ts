import type {
  AppLanguage,
  PriorityLevel,
  ProblemCategory,
  ProblemEventType,
  ProblemStatus,
} from '../shared/types.ts';

export function getCategoryLabel(category: ProblemCategory, lang: AppLanguage): string {
  if (lang === 'en') {
    switch (category) {
      case 'Инфраструктура':
        return 'Infrastructure';
      case 'Освещение':
        return 'Lighting';
      case 'Чистота / мусор':
        return 'Cleanliness / Waste';
      case 'Безопасность общественной среды':
        return 'Public Safety';
      case 'Другое':
        return 'Other';
    }
  }
  switch (category) {
    case 'Безопасность общественной среды':
      return 'Безопасность';
    default:
      return category;
  }
}

export function getStatusLabel(status: ProblemStatus, lang: AppLanguage): string {
  if (lang === 'ru') return status;
  switch (status) {
    case 'Новое':
      return 'New';
    case 'На проверке':
      return 'Under Review';
    case 'Подтверждено':
      return 'Confirmed';
    case 'Передано':
      return 'Dispatched';
    case 'Решено':
      return 'Resolved';
    case 'Отклонено':
      return 'Rejected';
  }
}

export function getPriorityLabel(level: PriorityLevel, lang: AppLanguage): string {
  if (lang === 'en') {
    if (level === 'high') return 'High priority';
    if (level === 'medium') return 'Medium priority';
    return 'Low priority';
  }
  if (level === 'high') return 'Высокий приоритет';
  if (level === 'medium') return 'Средний приоритет';
  return 'Низкий приоритет';
}

export function getEventTypeLabel(type: ProblemEventType, lang: AppLanguage): string {
  if (lang === 'en') {
    switch (type) {
      case 'created':
        return 'Report created';
      case 'report_attached':
        return 'Confirmation added';
      case 'status_changed':
        return 'Status updated';
      case 'category_changed':
        return 'Category updated';
      case 'merged':
        return 'Duplicate merged';
      case 'unmerged':
        return 'Unmerged';
      case 'hidden':
        return 'Hidden by moderator';
      case 'restored':
        return 'Restored to map';
    }
  }
  switch (type) {
    case 'created':
      return 'Обращение создано';
    case 'report_attached':
      return 'Добавлено подтверждение';
    case 'status_changed':
      return 'Обновлён статус';
    case 'category_changed':
      return 'Изменена категория';
    case 'merged':
      return 'Объединено с дублем';
    case 'unmerged':
      return 'Разъединено модератором';
    case 'hidden':
      return 'Скрыто модератором';
    case 'restored':
      return 'Возвращено на карту';
  }
}

const UI_STRINGS = {
  ru: {
    navMap: 'Карта',
    navProblems: 'Проблемы',
    navProfile: 'Профиль',
    reportCta: 'Сообщить о проблеме',
    problemsCountShort: 'обр.',
    searchPlaceholder: 'Поиск проблем на кампусе...',
    allCategories: 'Все категории',
    allStatuses: 'Все статусы',
    periodAll: 'Всё время',
    period7d: '7 дней',
    period30d: '30 дней',
    sortNewest: 'Сначала новые',
    sortReports: 'Больше подтверждений',
    sortPriority: 'Высокий приоритет',
    sortStatus: 'По статусу',
    resetFilters: 'Сбросить',
    showOnMap: 'На карте',
    openDetails: 'Подробнее',
    unverifiedNote: 'Не проверено',
    insightsTitle: 'Аналитика кампуса',
    insightsSubtitle: 'Статистика обращений, динамика по дням, категории и проблемные зоны.',
    profileTitle: 'Мой профиль',
    profileSubtitle: 'Ваши обращения, статусы рассмотрения и персональные настройки.',
    anonymousBadge: 'Анонимный режим',
    namedBadge: 'Имя профиля',
  },
  en: {
    navMap: 'Map',
    navProblems: 'Issues',
    navProfile: 'Profile',
    reportCta: 'Report Issue',
    problemsCountShort: 'rep.',
    searchPlaceholder: 'Search campus issues...',
    allCategories: 'All categories',
    allStatuses: 'All statuses',
    periodAll: 'All time',
    period7d: '7 days',
    period30d: '30 days',
    sortNewest: 'Newest first',
    sortReports: 'Most confirmed',
    sortPriority: 'Highest priority',
    sortStatus: 'By status',
    resetFilters: 'Reset',
    showOnMap: 'On map',
    openDetails: 'Details',
    unverifiedNote: 'Unverified',
    insightsTitle: 'Campus Insights',
    insightsSubtitle: 'Real issue metrics, daily trends, category breakdowns, and spatial hotspots.',
    profileTitle: 'My Profile',
    profileSubtitle: 'Your submitted issues, status updates, and preferences.',
    anonymousBadge: 'Anonymous mode',
    namedBadge: 'Custom display name',
  },
} as const;

export function t(lang: AppLanguage) {
  return UI_STRINGS[lang];
}
