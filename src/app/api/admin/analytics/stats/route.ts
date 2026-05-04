import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Range = "24h" | "7d" | "30d";

function rangeToHours(r: Range): number {
  if (r === "24h") return 24;
  if (r === "7d") return 24 * 7;
  return 24 * 30;
}

export async function GET(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await ensureAnalyticsSchema();

  const url = new URL(req.url);
  const range = (url.searchParams.get("range") as Range) || "7d";
  const hours = rangeToHours(range);
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);

  const [
    sessionsAgg,
    pageviewsAgg,
    topPages,
    topClicks,
    devicesAgg,
    countriesAgg,
    sourcesAgg,
    daily,
  ] = await Promise.all([
    sql`
      SELECT
        COUNT(*)::int AS sessions,
        COUNT(DISTINCT visitor_id)::int AS unique_visitors,
        COALESCE(AVG(NULLIF(duration_ms, 0)), 0)::int AS avg_duration_ms,
        SUM(CASE WHEN page_count <= 1 THEN 1 ELSE 0 END)::int AS bounces,
        SUM(rage_click_count)::int AS rage_clicks,
        SUM(dead_click_count)::int AS dead_clicks
      FROM analytics_sessions
      WHERE started_at >= ${since}
    `,
    sql`SELECT COUNT(*)::int AS n FROM analytics_pageviews WHERE viewed_at >= ${since}`,
    sql`
      SELECT path, COUNT(*)::int AS views
      FROM analytics_pageviews
      WHERE viewed_at >= ${since}
      GROUP BY path ORDER BY views DESC LIMIT 8
    `,
    sql`
      SELECT selector, MAX(element_text) AS sample_text, MAX(path) AS sample_path,
             COUNT(*)::int AS clicks
      FROM analytics_clicks
      WHERE clicked_at >= ${since}
      GROUP BY selector ORDER BY clicks DESC LIMIT 8
    `,
    sql`
      SELECT COALESCE(device, 'unknown') AS device, COUNT(*)::int AS n
      FROM analytics_sessions
      WHERE started_at >= ${since}
      GROUP BY device ORDER BY n DESC
    `,
    sql`
      SELECT COALESCE(country, '??') AS country, COUNT(*)::int AS n
      FROM analytics_sessions
      WHERE started_at >= ${since}
      GROUP BY country ORDER BY n DESC LIMIT 8
    `,
    sql`
      SELECT
        CASE
          WHEN utm_source IS NOT NULL THEN 'utm:' || utm_source
          WHEN referrer IS NULL OR referrer = '' THEN 'direct'
          ELSE substring(referrer FROM '^https?://([^/]+)')
        END AS source,
        COUNT(*)::int AS n
      FROM analytics_sessions
      WHERE started_at >= ${since}
      GROUP BY source ORDER BY n DESC LIMIT 8
    `,
    sql`
      SELECT date_trunc('day', started_at AT TIME ZONE 'Europe/Paris') AS day,
             COUNT(*)::int AS sessions,
             COUNT(DISTINCT visitor_id)::int AS visitors
      FROM analytics_sessions
      WHERE started_at >= ${since}
      GROUP BY day ORDER BY day ASC
    `,
  ]) as [
    Array<{
      sessions: number;
      unique_visitors: number;
      avg_duration_ms: number;
      bounces: number;
      rage_clicks: number;
      dead_clicks: number;
    }>,
    Array<{ n: number }>,
    Array<{ path: string; views: number }>,
    Array<{ selector: string; sample_text: string; sample_path: string; clicks: number }>,
    Array<{ device: string; n: number }>,
    Array<{ country: string; n: number }>,
    Array<{ source: string; n: number }>,
    Array<{ day: string; sessions: number; visitors: number }>,
  ];

  const s = sessionsAgg[0];
  const totalSessions = s.sessions || 0;
  const bounceRate = totalSessions > 0 ? Math.round((s.bounces / totalSessions) * 100) : 0;

  return NextResponse.json({
    range,
    sessions: totalSessions,
    uniqueVisitors: s.unique_visitors,
    pageviews: pageviewsAgg[0]?.n ?? 0,
    avgDurationMs: s.avg_duration_ms,
    bounceRate,
    rageClicks: s.rage_clicks,
    deadClicks: s.dead_clicks,
    topPages,
    topClicks,
    devices: devicesAgg,
    countries: countriesAgg,
    sources: sourcesAgg,
    daily,
  });
}
