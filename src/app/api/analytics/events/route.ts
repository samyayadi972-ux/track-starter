import { NextResponse } from "next/server";
import { put, head } from "@vercel/blob";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import { checkRateLimit } from "@/lib/analytics-utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Body = {
  sessionId: string;
  visitorId: string;
  events: unknown[];
};

/**
 * Reçoit un batch d'événements rrweb pour une session, append-only.
 *
 * Stratégie : on stocke chaque batch comme un fichier JSON séparé dans Vercel Blob
 * (`analytics/sessions/{sessionId}/{timestamp}-{n}.json`). À la lecture (replay),
 * on liste tous les blobs de la session et on concatène. Plus simple et + sûr
 * que d'append à un fichier unique (pas d'API append sur Vercel Blob).
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Body;
    if (!body.sessionId || !body.visitorId || !Array.isArray(body.events)) {
      return NextResponse.json({ error: "invalid" }, { status: 400 });
    }
    if (body.events.length === 0) return NextResponse.json({ ok: true });
    if (!checkRateLimit(body.visitorId)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    await ensureAnalyticsSchema();

    const ts = Date.now();
    const filename = `analytics/sessions/${body.sessionId}/${ts}-${body.events.length}.json`;
    const json = JSON.stringify(body.events);
    const blob = await put(filename, json, {
      access: "public",
      contentType: "application/json",
      addRandomSuffix: false,
    });

    // Update la session : has_recording + compteur events + URL "racine" pour découverte
    await sql`
      UPDATE analytics_sessions
      SET has_recording = true,
          events_count = events_count + ${body.events.length},
          recording_blob_url = COALESCE(recording_blob_url, ${blob.url.replace(/\/[^/]+$/, "")}),
          ended_at = now()
      WHERE id = ${body.sessionId}
    `;

    return NextResponse.json({ ok: true, stored: body.events.length });
  } catch (err) {
    console.error("[analytics/events]", err);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
