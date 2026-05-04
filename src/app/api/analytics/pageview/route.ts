import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import { checkRateLimit, truncate } from "@/lib/analytics-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  sessionId: string;
  visitorId: string;
  path: string;
  title?: string;
  durationMs?: number | null;
};

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    if (!body.sessionId || !body.visitorId || !body.path) {
      return NextResponse.json({ error: "missing" }, { status: 400 });
    }
    if (!checkRateLimit(body.visitorId)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    await ensureAnalyticsSchema();

    // Update durée du pageview précédent (le plus récent de la session)
    if (body.durationMs && body.durationMs > 0) {
      await sql`
        UPDATE analytics_pageviews
        SET duration_ms = ${Math.min(body.durationMs, 30 * 60 * 1000)}
        WHERE id = (
          SELECT id FROM analytics_pageviews
          WHERE session_id = ${body.sessionId}
          ORDER BY viewed_at DESC LIMIT 1
        )
      `;
    }

    // Insert nouveau pageview
    await sql`
      INSERT INTO analytics_pageviews (session_id, visitor_id, path, title)
      VALUES (${body.sessionId}, ${body.visitorId}, ${truncate(body.path, 500)}, ${truncate(body.title ?? null, 300)})
    `;

    // Increment compteur session + update ended_at
    await sql`
      UPDATE analytics_sessions
      SET page_count = page_count + 1,
          ended_at = now(),
          duration_ms = EXTRACT(EPOCH FROM (now() - started_at))::int * 1000
      WHERE id = ${body.sessionId}
    `;

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[analytics/pageview]", err);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
