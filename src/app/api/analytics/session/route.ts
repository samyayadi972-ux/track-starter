import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import {
  parseUserAgent,
  geoFromHeaders,
  parseUtm,
  checkRateLimit,
  truncate,
} from "@/lib/analytics-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  sessionId: string;
  visitorId: string;
  userAgent?: string;
  referrer?: string | null;
  url?: string;
};

/**
 * Crée la row session si elle n'existe pas. Idempotent.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    if (!body.sessionId || !body.visitorId) {
      return NextResponse.json({ error: "missing_ids" }, { status: 400 });
    }
    if (!checkRateLimit(body.visitorId)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    await ensureAnalyticsSchema();

    const ua = body.userAgent ?? req.headers.get("user-agent") ?? null;
    const { device, os, browser } = parseUserAgent(ua);
    const { country, city, lat, lng } = geoFromHeaders(req.headers);
    const { utm_source, utm_medium, utm_campaign } = parseUtm(body.url ?? null);

    // INSERT ON CONFLICT DO NOTHING
    await sql`
      INSERT INTO analytics_sessions (
        id, visitor_id, user_agent, device, os, browser, country, city, lat, lng,
        referrer, utm_source, utm_medium, utm_campaign
      ) VALUES (
        ${body.sessionId}, ${body.visitorId}, ${truncate(ua, 500)}, ${device}, ${os}, ${browser},
        ${country}, ${city}, ${lat}, ${lng},
        ${truncate(body.referrer, 500)}, ${utm_source}, ${utm_medium}, ${utm_campaign}
      )
      ON CONFLICT (id) DO NOTHING
    `;

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[analytics/session]", err);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
