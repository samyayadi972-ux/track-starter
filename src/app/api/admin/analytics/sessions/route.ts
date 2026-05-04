import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await ensureAnalyticsSchema();

  const url = new URL(req.url);
  const limit = Math.min(200, parseInt(url.searchParams.get("limit") ?? "50", 10) || 50);
  const offset = Math.max(0, parseInt(url.searchParams.get("offset") ?? "0", 10) || 0);
  const device = url.searchParams.get("device");
  const minPageCount = parseInt(url.searchParams.get("minPages") ?? "0", 10) || 0;
  const onlyRecorded = url.searchParams.get("recorded") === "1";

  const rows = await sql`
    SELECT id, visitor_id, started_at, ended_at, duration_ms,
           page_count, click_count, rage_click_count, dead_click_count,
           device, browser, country, city, referrer, utm_source,
           has_recording, events_count
    FROM analytics_sessions
    WHERE 1=1
      AND ${device ? sql`device = ${device}` : sql`TRUE`}
      AND page_count >= ${minPageCount}
      AND ${onlyRecorded ? sql`has_recording = true` : sql`TRUE`}
    ORDER BY started_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const totalRow = (await sql`SELECT COUNT(*)::int AS n FROM analytics_sessions`) as { n: number }[];

  return NextResponse.json({ sessions: rows, total: totalRow[0]?.n ?? 0 });
}
