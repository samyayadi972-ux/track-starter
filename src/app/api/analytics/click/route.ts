import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import { checkRateLimit, truncate } from "@/lib/analytics-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ClickPayload = {
  path: string;
  selector: string;
  element_text: string;
  element_tag: string;
  x_pct: number;
  y_pct: number;
  is_dead_click: boolean;
  is_rage_click: boolean;
  clicked_at: string;
};

type Body = {
  sessionId: string;
  visitorId: string;
  clicks: ClickPayload[];
};

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    if (!body.sessionId || !body.visitorId || !Array.isArray(body.clicks)) {
      return NextResponse.json({ error: "invalid" }, { status: 400 });
    }
    if (body.clicks.length === 0) return NextResponse.json({ ok: true });
    if (!checkRateLimit(body.visitorId)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    await ensureAnalyticsSchema();

    const trimmed = body.clicks.slice(0, 50); // hard cap
    let rage = 0;
    let dead = 0;
    for (const c of trimmed) {
      if (c.is_rage_click) rage++;
      if (c.is_dead_click) dead++;
      await sql`
        INSERT INTO analytics_clicks (
          session_id, visitor_id, path, selector, element_text, element_tag,
          x_pct, y_pct, is_dead_click, is_rage_click, clicked_at
        ) VALUES (
          ${body.sessionId}, ${body.visitorId},
          ${truncate(c.path, 500)}, ${truncate(c.selector, 300)},
          ${truncate(c.element_text, 200)}, ${truncate(c.element_tag, 30)},
          ${Math.max(0, Math.min(100, c.x_pct ?? 0))},
          ${Math.max(0, Math.min(100, c.y_pct ?? 0))},
          ${Boolean(c.is_dead_click)}, ${Boolean(c.is_rage_click)},
          ${c.clicked_at ?? new Date().toISOString()}
        )
      `;
    }

    await sql`
      UPDATE analytics_sessions
      SET click_count = click_count + ${trimmed.length},
          rage_click_count = rage_click_count + ${rage},
          dead_click_count = dead_click_count + ${dead},
          ended_at = now()
      WHERE id = ${body.sessionId}
    `;

    return NextResponse.json({ ok: true, inserted: trimmed.length });
  } catch (err) {
    console.error("[analytics/click]", err);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
