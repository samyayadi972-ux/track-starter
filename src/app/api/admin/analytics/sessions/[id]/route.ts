import { NextResponse } from "next/server";
import { list } from "@vercel/blob";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await ensureAnalyticsSchema();

  const { id } = await params;

  const sRows = (await sql`SELECT * FROM analytics_sessions WHERE id = ${id}`) as Array<Record<string, unknown>>;
  if (sRows.length === 0) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const session = sRows[0];

  const pageviews = (await sql`
    SELECT id, path, title, duration_ms, viewed_at
    FROM analytics_pageviews
    WHERE session_id = ${id}
    ORDER BY viewed_at ASC
  `) as Array<{ id: string; path: string; title: string | null; duration_ms: number | null; viewed_at: string }>;

  const clicks = (await sql`
    SELECT id, path, selector, element_text, element_tag, x_pct, y_pct,
           is_dead_click, is_rage_click, clicked_at
    FROM analytics_clicks
    WHERE session_id = ${id}
    ORDER BY clicked_at ASC
  `) as Array<{
    id: string;
    path: string;
    selector: string;
    element_text: string | null;
    element_tag: string | null;
    x_pct: number | null;
    y_pct: number | null;
    is_dead_click: boolean;
    is_rage_click: boolean;
    clicked_at: string;
  }>;

  // Liste les blobs rrweb de cette session pour récupérer toutes les chunks
  let recordingChunks: { url: string; uploadedAt: string; size: number }[] = [];
  if (session.has_recording) {
    try {
      const { blobs } = await list({ prefix: `analytics/sessions/${id}/`, limit: 200 });
      recordingChunks = blobs
        .map((b) => ({
          url: b.url,
          uploadedAt: b.uploadedAt instanceof Date ? b.uploadedAt.toISOString() : (b.uploadedAt as string),
          size: b.size,
        }))
        .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    } catch (err) {
      console.error("[sessions/[id]] blob list failed", err);
    }
  }

  return NextResponse.json({ session, pageviews, clicks, recordingChunks });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await ensureAnalyticsSchema();
  const { id } = await params;

  // Note : on ne supprime pas les blobs ici (le cron cleanup s'en occupera)
  await sql`DELETE FROM analytics_sessions WHERE id = ${id}`;
  return NextResponse.json({ ok: true });
}
