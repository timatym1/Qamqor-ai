import {
  ArrowUpRight,
  BarChart3,
  Clock,
  Info,
  MapPin,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {Circle, CircleMarker, MapContainer, TileLayer, Tooltip} from 'react-leaflet';
import {formatCoordinates} from '../lib/geo.ts';
import {getCategoryLabel, getStatusLabel, t} from '../lib/i18n.ts';
import {fetchAiCampusInsights, fetchInsights} from '../lib/problemsApi.ts';
import type {
  AiCampusInsightsResponse,
  AppLanguage,
  InsightsHotspot,
  InsightsPeriod,
  InsightsResponse,
  ProblemCategory,
  ProblemStatus,
  PublicCampusConfig,
} from '../shared/types.ts';
import {CATEGORY_BAR_COLORS, CategoryIcon, STATUS_META} from './CategoryMeta.tsx';

interface InsightsViewProps {
  campusConfig: PublicCampusConfig | null;
  onNavigateToProblems: (filter: {
    category?: ProblemCategory;
    status?: ProblemStatus;
    period?: InsightsPeriod;
  }) => void;
  onFocusHotspotOnMap: (hotspot: InsightsHotspot) => void;
  lang?: AppLanguage;
}

export function InsightsView({
  campusConfig,
  onNavigateToProblems,
  onFocusHotspotOnMap,
  lang = 'ru',
}: InsightsViewProps) {
  const strings = t(lang);
  const [period, setPeriod] = useState<InsightsPeriod>('30d');
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [aiInsights, setAiInsights] = useState<AiCampusInsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);

  const loadData = useCallback(async (selectedPeriod: InsightsPeriod) => {
    setLoading(true);
    setAiLoading(true);
    setError(null);
    try {
      const data = await fetchInsights(selectedPeriod);
      setInsights(data);
      setHoveredPointIdx(data.timeseries.length > 0 ? data.timeseries.length - 1 : null);
      setLoading(false);

      const aiData = await fetchAiCampusInsights(selectedPeriod);
      setAiInsights(aiData);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : lang === 'en'
            ? 'Failed to load analytics'
            : 'Не удалось загрузить аналитику',
      );
      setLoading(false);
    } finally {
      setAiLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadData(period);
  }, [period, loadData]);

  const activePoint =
    insights && hoveredPointIdx !== null
      ? insights.timeseries[hoveredPointIdx] ?? null
      : null;

  const maxChartReports = insights
    ? Math.max(1, ...insights.timeseries.map((pt) => pt.reports))
    : 1;

  const formatHours = (hours: number | null) => {
    if (hours === null) return '—';
    if (hours < 24) return `${hours} ${lang === 'en' ? 'h' : 'ч'}`;
    const days = Math.round((hours / 24) * 10) / 10;
    return `${days} ${lang === 'en' ? 'd' : 'дн.'}`;
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 sm:p-4 md:p-6 pb-mobile-nav md:pb-8">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header + period switcher */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="text-lg md:text-xl font-semibold text-slate-900">
              {strings.insightsTitle}
            </h1>
            <p className="text-xs md:text-sm text-slate-600">{strings.insightsSubtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label={lang === 'en' ? 'Analytics period' : 'Период аналитики'}
              className="inline-flex bg-white border border-slate-200 rounded-xl p-1 gap-1"
            >
              {(['7d', '30d', 'all'] as InsightsPeriod[]).map((p) => {
                const active = period === p;
                const label =
                  p === '7d'
                    ? strings.period7d
                    : p === '30d'
                      ? strings.period30d
                      : strings.periodAll;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void loadData(period)}
              aria-label={lang === 'en' ? 'Refresh insights' : 'Обновить аналитику'}
              className="min-h-[42px] min-w-[42px] bg-white border border-slate-200 rounded-xl inline-flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-white border border-red-200 rounded-xl flex items-center justify-between gap-3 text-xs text-red-800">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadData(period)}
              className="min-h-[36px] px-3 rounded-lg border border-red-300 font-medium cursor-pointer"
            >
              {lang === 'en' ? 'Retry' : 'Повторить'}
            </button>
          </div>
        )}

        {/* Overview KPI Grid */}
        {loading && !insights ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((item) => (
              <div
                key={item}
                className="bg-white border border-slate-200 rounded-xl p-4 animate-pulse space-y-2"
              >
                <div className="h-3 bg-slate-200 rounded w-1/2" />
                <div className="h-7 bg-slate-100 rounded w-1/3" />
              </div>
            ))}
          </div>
        ) : insights ? (
          <>
            <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              <div className="p-4">
                <div className="text-xs text-slate-500">
                  {lang === 'en' ? 'Total reports' : 'Всего сообщений'}
                </div>
                <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {insights.overview.totalReports}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                  {insights.overview.totalProblems}{' '}
                  {lang === 'en' ? 'unique issues' : 'уник. проблем'}
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs text-slate-500">
                  {lang === 'en' ? 'New / Review' : 'Новые / проверка'}
                </div>
                <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-amber-700">
                  {insights.overview.newProblems}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {insights.overview.periodDeltaPercent !== null
                    ? `${insights.overview.periodDeltaPercent > 0 ? '+' : ''}${insights.overview.periodDeltaPercent}% ${lang === 'en' ? 'vs prev' : 'к пред. периоду'}`
                    : lang === 'en'
                      ? 'Baseline period'
                      : 'За период'}
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs text-slate-500">
                  {lang === 'en' ? 'Active' : 'В работе'}
                </div>
                <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-blue-700">
                  {insights.overview.activeProblems}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                  {insights.overview.confirmedProblems}{' '}
                  {lang === 'en' ? 'confirmed' : 'подтв.'} ·{' '}
                  {insights.overview.transferredProblems}{' '}
                  {lang === 'en' ? 'sent' : 'передано'}
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs text-slate-500">
                  {lang === 'en' ? 'Resolved' : 'Решено'}
                </div>
                <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
                  {insights.overview.resolvedProblems}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                  {insights.overview.resolutionRate}%{' '}
                  {lang === 'en' ? 'resolution rate' : 'доля решений'}
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs text-slate-500">
                  {lang === 'en' ? 'Avg resolution' : 'Средн. решение'}
                </div>
                <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatHours(insights.overview.avgResolutionHours)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {insights.overview.sufficientResolutionSample
                    ? lang === 'en'
                      ? 'Real resolved timestamps'
                      : 'По реальным датам'
                    : lang === 'en'
                      ? 'Needs ≥2 resolved'
                      : 'Нужно ≥2 решённых'}
                </div>
              </div>

              <div className="p-4">
                <div className="text-xs text-slate-500">
                  {lang === 'en' ? 'Median resolution' : 'Медиана решения'}
                </div>
                <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                  {formatHours(insights.overview.medianResolutionHours)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {insights.overview.rejectedProblems > 0
                    ? `${insights.overview.rejectedProblems} ${lang === 'en' ? 'rejected' : 'откл.'}`
                    : lang === 'en'
                      ? 'Time to close'
                      : 'Время закрытия'}
                </div>
              </div>
            </div>

            {/* AI Campus Insights */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    {lang === 'en' ? 'AI Campus Insights' : 'AI-сводка по кампусу'}
                  </h2>
                  {aiInsights && (
                    <span className="text-[11px] text-slate-500">
                      ·{' '}
                      {aiInsights.source === 'gemini'
                        ? 'Gemini + SQLite'
                        : lang === 'en'
                          ? 'Statistical engine'
                          : 'Статистический анализ'}
                    </span>
                  )}
                </div>
                {aiInsights && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {lang === 'en'
                      ? `Sample: ${aiInsights.sampleSize} issues`
                      : `Выборка: ${aiInsights.sampleSize} обращ.`}
                  </span>
                )}
              </div>

              {aiLoading && !aiInsights ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="p-3.5 rounded-xl border border-slate-200 animate-pulse space-y-2">
                      <div className="h-3 bg-slate-200 rounded w-1/3" />
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </div>
                  ))}
                </div>
              ) : aiInsights ? (
                <>
                  {!aiInsights.sufficientData && aiInsights.notice && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
                      <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{aiInsights.notice}</span>
                    </div>
                  )}

                  {aiInsights.insights.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {aiInsights.insights.map((item) => {
                        const kindLabel =
                          item.kind === 'attention'
                            ? lang === 'en'
                              ? 'Attention'
                              : 'Зона внимания'
                            : item.kind === 'trend'
                              ? lang === 'en'
                                ? 'Trend'
                                : 'Тенденция'
                              : lang === 'en'
                                ? 'Fact'
                                : 'Факт';
                        const kindDot =
                          item.kind === 'attention'
                            ? 'bg-amber-600'
                            : item.kind === 'trend'
                              ? 'bg-blue-700'
                              : 'bg-slate-700';
                        return (
                          <div
                            key={item.id}
                            className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between gap-2.5"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                                <span className="inline-flex items-center gap-1.5">
                                  <span className={`w-1.5 h-1.5 rounded-full ${kindDot}`} aria-hidden="true" />
                                  <span>{kindLabel}</span>
                                </span>
                                <span className="text-slate-400 truncate">{item.confidenceNote}</span>
                              </div>
                              <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                                {item.title}
                              </h3>
                              <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
                            </div>

                            {item.category && (
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigateToProblems({category: item.category, period})
                                }
                                className="self-start text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>
                                  {lang === 'en' ? 'Inspect category' : 'Посмотреть в списке'}
                                </span>
                                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : null}
            </section>

            {/* Reports Over Time Chart + Resolution Analytics */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-slate-600" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      {lang === 'en' ? 'Reports Over Time' : 'Динамика обращений по дням'}
                    </h2>
                  </div>
                  {activePoint && (
                    <div className="text-xs font-mono tabular-nums text-slate-600">
                      {activePoint.label} · {lang === 'en' ? 'New' : 'Новых'}:{' '}
                      <span className="font-semibold text-slate-900">{activePoint.reports}</span> ·{' '}
                      {lang === 'en' ? 'Resolved' : 'Решено'}:{' '}
                      <span className="font-semibold text-emerald-700">{activePoint.resolved}</span>
                    </div>
                  )}
                </div>

                {insights.timeseries.length === 0 ? (
                  <div className="h-44 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                    {lang === 'en'
                      ? 'Not enough dated records for this period.'
                      : 'За выбранный период нет данных для графика.'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox="0 0 640 190"
                        className="w-full min-w-[440px] h-48"
                        role="img"
                        aria-label={lang === 'en' ? 'Reports timeline chart' : 'График обращений'}
                      >
                        {[0.25, 0.5, 0.75, 1].map((frac) => {
                          const y = 156 - frac * 126;
                          return (
                            <line
                              key={frac}
                              x1="28"
                              x2="628"
                              y1={y}
                              y2={y}
                              stroke="#e2e8f0"
                              strokeDasharray="3 3"
                              strokeWidth="1"
                            />
                          );
                        })}

                        {insights.timeseries.map((pt, idx) => {
                          const count = insights.timeseries.length;
                          const slotWidth = 600 / count;
                          const barWidth = Math.max(8, Math.min(28, slotWidth * 0.56));
                          const xCenter = 28 + idx * slotWidth + slotWidth / 2;
                          const reportHeight = (pt.reports / maxChartReports) * 124;
                          const resolvedHeight = (pt.resolved / maxChartReports) * 124;
                          const isHovered = hoveredPointIdx === idx;

                          return (
                            <g
                              key={pt.date}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredPointIdx(idx)}
                              onClick={() => setHoveredPointIdx(idx)}
                            >
                              <rect
                                x={xCenter - slotWidth / 2}
                                y={16}
                                width={slotWidth}
                                height={144}
                                fill="transparent"
                              />
                              <rect
                                x={xCenter - barWidth / 2}
                                y={156 - reportHeight}
                                width={barWidth}
                                height={Math.max(2, reportHeight)}
                                rx={3}
                                fill={isHovered ? '#0f172a' : '#1d4ed8'}
                                opacity={isHovered ? 1 : 0.85}
                              />
                              {pt.resolved > 0 && (
                                <rect
                                  x={xCenter - barWidth / 2}
                                  y={156 - resolvedHeight}
                                  width={barWidth}
                                  height={Math.max(2, resolvedHeight)}
                                  rx={3}
                                  fill="#15803d"
                                />
                              )}
                              {(count <= 10 || idx === 0 || idx === count - 1 || idx % Math.ceil(count / 6) === 0) && (
                                <text
                                  x={xCenter}
                                  y={176}
                                  textAnchor="middle"
                                  fontSize="10"
                                  fill="#64748b"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {pt.label}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                    <div className="flex items-center gap-4 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-blue-700" aria-hidden="true" />
                        <span>{lang === 'en' ? 'Submitted reports' : 'Зарегистрированные обращения'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-700" aria-hidden="true" />
                        <span>{lang === 'en' ? 'Resolved' : 'Решённые'}</span>
                      </span>
                    </div>
                  </div>
                )}
              </section>

              {/* Resolution & Status Breakdown */}
              <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    {lang === 'en' ? 'Status Breakdown' : 'Распределение по статусам'}
                  </h2>
                </div>

                <div className="space-y-2.5">
                  {insights.statusDistribution.map((row) => {
                    const meta = STATUS_META[row.status];
                    return (
                      <button
                        key={row.status}
                        type="button"
                        onClick={() => onNavigateToProblems({status: row.status, period})}
                        className="w-full text-left group space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 group-hover:text-blue-700">
                            <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} aria-hidden="true" />
                            <span>{getStatusLabel(row.status, lang)}</span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {row.count} ({row.sharePercent}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.max(row.count > 0 ? 4 : 0, row.sharePercent)}%`,
                              backgroundColor: meta.markerBg,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Category Distribution + Geographic Hotspots */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-slate-600" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      {lang === 'en' ? 'Category Distribution' : 'Категории проблем'}
                    </h2>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {lang === 'en' ? 'Click to filter' : 'Нажмите для фильтра'}
                  </span>
                </div>

                <div className="space-y-3">
                  {insights.categoryDistribution.map((cat) => (
                    <button
                      key={cat.category}
                      type="button"
                      onClick={() => onNavigateToProblems({category: cat.category, period})}
                      className="w-full text-left group space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 group-hover:text-blue-700 min-w-0">
                          <CategoryIcon category={cat.category} className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span className="truncate">{getCategoryLabel(cat.category, lang)}</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 shrink-0">
                          {cat.count} ({cat.sharePercent}%)
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(cat.count > 0 ? 4 : 0, cat.sharePercent)}%`,
                            backgroundColor: CATEGORY_BAR_COLORS[cat.category],
                          }}
                        />
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono tabular-nums">
                        <span>
                          {lang === 'en' ? 'Active' : 'Активных'}: {cat.activeCount}
                        </span>
                        <span>·</span>
                        <span>
                          {lang === 'en' ? 'Resolved' : 'Решено'}: {cat.resolvedCount}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>

              {/* Geographic Insights */}
              <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-slate-600" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      {lang === 'en' ? 'Geographic Hotspots' : 'География и зоны концентрации'}
                    </h2>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {insights.hotspots.length}{' '}
                    {lang === 'en' ? 'zones' : 'зон'}
                  </span>
                </div>

                {campusConfig && (
                  <div className="h-60 rounded-xl overflow-hidden border border-slate-200 relative z-0">
                    <MapContainer
                      center={[campusConfig.centerLat, campusConfig.centerLng]}
                      zoom={campusConfig.defaultZoom}
                      zoomControl={false}
                      scrollWheelZoom={false}
                      className="h-full w-full"
                    >
                      <TileLayer
                        attribution='&copy; OpenStreetMap'
                        url={campusConfig.tileUrl}
                      />
                      <Circle
                        center={[campusConfig.centerLat, campusConfig.centerLng]}
                        radius={campusConfig.radiusMeters}
                        pathOptions={{
                          color: '#334155',
                          weight: 1,
                          dashArray: '4 4',
                          fillOpacity: 0.03,
                        }}
                      />
                      {insights.hotspots.map((spot) => (
                        <CircleMarker
                          key={spot.id}
                          center={[spot.latitude, spot.longitude]}
                          radius={Math.min(24, 8 + spot.reportCount * 2)}
                          pathOptions={{
                            color: '#1d4ed8',
                            fillColor: '#1d4ed8',
                            fillOpacity: 0.35,
                            weight: 2,
                          }}
                          eventHandlers={{
                            click: () => onFocusHotspotOnMap(spot),
                          }}
                        >
                          <Tooltip direction="top">
                            <div className="text-xs space-y-0.5">
                              <div className="font-semibold">{spot.sampleTitle}</div>
                              <div>
                                {getCategoryLabel(spot.dominantCategory, lang)} · {spot.reportCount}{' '}
                                {strings.problemsCountShort}
                              </div>
                            </div>
                          </Tooltip>
                        </CircleMarker>
                      ))}
                    </MapContainer>
                  </div>
                )}

                {insights.hotspots.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {lang === 'en'
                      ? 'No spatial hotspots recorded for this period.'
                      : 'За выбранный период очагов скопления обращений не выявлено.'}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                    {insights.hotspots.slice(0, 5).map((spot) => (
                      <li key={spot.id}>
                        <button
                          type="button"
                          onClick={() => onFocusHotspotOnMap(spot)}
                          className="w-full p-3 text-left hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {spot.sampleTitle}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {getCategoryLabel(spot.dominantCategory, lang)} ·{' '}
                              {formatCoordinates(spot.latitude, spot.longitude)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                              {spot.reportCount} {strings.problemsCountShort}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {spot.problemCount} {lang === 'en' ? 'issues' : 'точек'}
                            </div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
