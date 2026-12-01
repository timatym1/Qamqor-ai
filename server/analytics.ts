import {
  PROBLEM_CATEGORIES,
  PROBLEM_STATUSES,
  type InsightsCategoryItem,
  type InsightsHotspot,
  type InsightsOverview,
  type InsightsPeriod,
  type InsightsResponse,
  type InsightsStatusItem,
  type InsightsTimeseriesPoint,
  type Problem,
  type ProblemCategory,
} from '../src/shared/types.ts';
import {getDb} from './db.ts';
import {haversineDistanceMeters} from './validation.ts';

function getPeriodCutoffIso(period: InsightsPeriod, nowMs: number): string | null {
  if (period === '7d') {
    return new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  if (period === '30d') {
    return new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
  }
  return null;
}

function getPreviousPeriodWindow(
  period: InsightsPeriod,
  nowMs: number,
): {startIso: string; endIso: string} | null {
  if (period === 'all') return null;
  const days = period === '7d' ? 7 : 30;
  const endMs = nowMs - days * 24 * 60 * 60 * 1000;
  const startMs = endMs - days * 24 * 60 * 60 * 1000;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

function formatDayLabel(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}

function computeHotspots(problems: Problem[]): InsightsHotspot[] {
  const active = problems.filter((p) => p.status !== 'Отклонено');
  const visited = new Set<string>();
  const hotspots: InsightsHotspot[] = [];

  for (const seed of active) {
    if (visited.has(seed.id)) continue;

    const cluster = active.filter(
      (candidate) =>
        !visited.has(candidate.id) &&
        haversineDistanceMeters(
          seed.latitude,
          seed.longitude,
          candidate.latitude,
          candidate.longitude,
        ) <= 85,
    );

    if (cluster.length >= 2 || seed.report_count >= 3) {
      for (const item of cluster) {
        visited.add(item.id);
      }

      const latSum = cluster.reduce((sum, p) => sum + p.latitude, 0);
      const lngSum = cluster.reduce((sum, p) => sum + p.longitude, 0);
      const reportCount = cluster.reduce((sum, p) => sum + p.report_count, 0);

      const categoryCounts = new Map<ProblemCategory, number>();
      for (const p of cluster) {
        categoryCounts.set(p.category, (categoryCounts.get(p.category) ?? 0) + 1);
      }
      let dominantCategory: ProblemCategory = seed.category;
      let maxCatCount = 0;
      for (const [cat, count] of categoryCounts.entries()) {
        if (count > maxCatCount) {
          maxCatCount = count;
          dominantCategory = cat;
        }
      }

      hotspots.push({
        id: `hotspot-${seed.id.slice(0, 8)}`,
        latitude: Number((latSum / cluster.length).toFixed(6)),
        longitude: Number((lngSum / cluster.length).toFixed(6)),
        problemCount: cluster.length,
        reportCount,
        dominantCategory,
        sampleTitle: cluster[0].title,
        problemIds: cluster.map((p) => p.id),
      });
    }
  }

  return hotspots.sort((a, b) => b.reportCount - a.reportCount).slice(0, 8);
}

export function computeCampusInsights(
  period: InsightsPeriod,
  options?: {isDemo?: boolean},
): {
  data: InsightsResponse;
  oldActiveCount: number;
} {
  const db = getDb();
  const isDemoInt = options?.isDemo ? 1 : 0;
  const nowMs = Date.now();
  const cutoffIso = getPeriodCutoffIso(period, nowMs);

  const allPublicRows = db
    .prepare(
      `SELECT id, title, description, category, latitude, longitude, status,
              photo_url, report_count, merged_into_id, is_hidden,
              creator_user_id, ai_summary, priority_level, priority_reasons,
              resolved_at, created_at, updated_at
       FROM problems
       WHERE is_hidden = 0 AND merged_into_id IS NULL AND is_demo = ?
       ORDER BY created_at DESC`,
    )
    .all(isDemoInt) as unknown as Array<
    Omit<Problem, 'is_hidden' | 'priority_reasons'> & {
      is_hidden: number;
      priority_reasons: string | null;
    }
  >;

  const allProblems: Problem[] = allPublicRows.map((row) => ({
    ...row,
    is_hidden: Boolean(row.is_hidden),
    priority_reasons: row.priority_reasons ? (JSON.parse(row.priority_reasons) as string[]) : [],
  }));

  const problems = cutoffIso
    ? allProblems.filter((p) => p.created_at >= cutoffIso)
    : allProblems;

  const totalReportsRow = cutoffIso
    ? (db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM reports
           WHERE moderation_status != 'hidden' AND is_demo = ? AND created_at >= ?`,
        )
        .get(isDemoInt, cutoffIso) as {cnt: number})
    : (db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM reports WHERE moderation_status != 'hidden' AND is_demo = ?`,
        )
        .get(isDemoInt) as {cnt: number});

  const totalProblems = problems.length;
  const newProblems = problems.filter((p) => p.status === 'Новое').length;
  const confirmedProblems = problems.filter((p) => p.status === 'Подтверждено').length;
  const transferredProblems = problems.filter((p) => p.status === 'Передано').length;
  const resolvedList = problems.filter((p) => p.status === 'Решено');
  const resolvedProblems = resolvedList.length;
  const rejectedProblems = problems.filter((p) => p.status === 'Отклонено').length;
  const activeProblems = problems.filter(
    (p) => p.status !== 'Решено' && p.status !== 'Отклонено',
  ).length;

  const resolutionBase = Math.max(0, totalProblems - rejectedProblems);
  const resolutionRate =
    resolutionBase > 0 ? Math.round((resolvedProblems / resolutionBase) * 100) : 0;

  // Resolution time only calculated when valid resolved_at timestamps >= created_at exist
  const resolutionDurationsHours: number[] = [];
  for (const item of resolvedList) {
    const endIso = item.resolved_at ?? item.updated_at;
    const startMs = Date.parse(item.created_at);
    const endMs = Date.parse(endIso);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      resolutionDurationsHours.push((endMs - startMs) / (1000 * 60 * 60));
    }
  }

  let avgResolutionHours: number | null = null;
  let medianResolutionHours: number | null = null;
  const sufficientResolutionSample = resolutionDurationsHours.length >= 2;

  if (resolutionDurationsHours.length > 0) {
    const sorted = [...resolutionDurationsHours].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    avgResolutionHours = Number((sum / sorted.length).toFixed(1));
    const mid = Math.floor(sorted.length / 2);
    medianResolutionHours = Number(
      (sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid]
      ).toFixed(1),
    );
  }

  // Previous period delta
  let periodDeltaPercent: number | null = null;
  const prevWindow = getPreviousPeriodWindow(period, nowMs);
  if (prevWindow) {
    const prevCount = allProblems.filter(
      (p) => p.created_at >= prevWindow.startIso && p.created_at < prevWindow.endIso,
    ).length;
    if (prevCount >= 2) {
      periodDeltaPercent = Math.round(((totalProblems - prevCount) / prevCount) * 100);
    }
  }

  const overview: InsightsOverview = {
    totalReports: totalReportsRow.cnt,
    totalProblems,
    newProblems,
    activeProblems,
    confirmedProblems,
    transferredProblems,
    resolvedProblems,
    rejectedProblems,
    resolutionRate,
    avgResolutionHours,
    medianResolutionHours,
    sufficientResolutionSample,
    periodDeltaPercent,
  };

  // Timeseries buckets
  const bucketDays = period === '7d' ? 7 : period === '30d' ? 30 : 14;
  const timeseries: InsightsTimeseriesPoint[] = [];

  if (period === '7d' || period === '30d') {
    for (let offset = bucketDays - 1; offset >= 0; offset--) {
      const dayStart = new Date(nowMs - offset * 24 * 60 * 60 * 1000);
      const dayKey = dayStart.toISOString().slice(0, 10);
      const reportsOnDay = problems.filter((p) => p.created_at.slice(0, 10) === dayKey).length;
      const resolvedOnDay = resolvedList.filter(
        (p) => (p.resolved_at ?? p.updated_at).slice(0, 10) === dayKey,
      ).length;
      timeseries.push({
        date: dayKey,
        label: formatDayLabel(dayKey),
        reports: reportsOnDay,
        resolved: resolvedOnDay,
      });
    }
  } else {
    // All time: group by calendar day present in problems (sorted ascending, up to 14 buckets)
    const dayMap = new Map<string, {reports: number; resolved: number}>();
    for (const p of problems) {
      const d = p.created_at.slice(0, 10);
      const cur = dayMap.get(d) ?? {reports: 0, resolved: 0};
      cur.reports += 1;
      dayMap.set(d, cur);
    }
    for (const p of resolvedList) {
      const d = (p.resolved_at ?? p.updated_at).slice(0, 10);
      const cur = dayMap.get(d) ?? {reports: 0, resolved: 0};
      cur.resolved += 1;
      dayMap.set(d, cur);
    }
    const sortedDays = Array.from(dayMap.keys()).sort().slice(-14);
    for (const dayKey of sortedDays) {
      const entry = dayMap.get(dayKey)!;
      timeseries.push({
        date: dayKey,
        label: formatDayLabel(dayKey),
        reports: entry.reports,
        resolved: entry.resolved,
      });
    }
  }

  const categoryDistribution: InsightsCategoryItem[] = PROBLEM_CATEGORIES.map((category) => {
    const items = problems.filter((p) => p.category === category);
    const count = items.length;
    return {
      category,
      count,
      sharePercent: totalProblems > 0 ? Math.round((count / totalProblems) * 100) : 0,
      activeCount: items.filter((p) => p.status !== 'Решено' && p.status !== 'Отклонено').length,
      resolvedCount: items.filter((p) => p.status === 'Решено').length,
    };
  });

  const statusDistribution: InsightsStatusItem[] = PROBLEM_STATUSES.map((status) => {
    const count = problems.filter((p) => p.status === status).length;
    return {
      status,
      count,
      sharePercent: totalProblems > 0 ? Math.round((count / totalProblems) * 100) : 0,
    };
  });

  const hotspots = computeHotspots(problems);

  const sevenDaysAgoIso = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
  const oldActiveCount = problems.filter(
    (p) =>
      p.status !== 'Решено' &&
      p.status !== 'Отклонено' &&
      p.created_at < sevenDaysAgoIso,
  ).length;

  return {
    data: {
      period,
      overview,
      timeseries,
      categoryDistribution,
      statusDistribution,
      hotspots,
    },
    oldActiveCount,
  };
}
