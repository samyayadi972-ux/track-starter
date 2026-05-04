import { NextResponse } from "next/server";
import { list, del } from "@vercel/blob";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RETENTION_DAYS = 30;

/**
 * Cron quotidien — supprime sessions/pageviews/clicks/blobs > 30 jours.
 * Authentifié soit via cookie admin (test manuel), soit via header Vercel cron.
 */
export async function GET(req: Request) {
  // Auth : Vercel cron envoie un Authorization Bearer ${CRON_SECRET}
  const auth = req.headers.get("authorization") || "";
  const expected = process.env.CRON_SECRET;
  if (expected && auth !== `Bearer ${expected}`) {
    // Fallback : autorise via cookie admin (pour test manuel)
    const { isAdmin } = await import("@/lib/admin-auth");
    if (!(await isAdmin())) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  await ensureAnalyticsSchema();

  const cutoff = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000);

  // 1. Liste les sessions à supprimer
  const oldSessions = (await sql`
    SELECT id FROM analytics_sessions WHERE started_at < ${cutoff}
  `) as { id: string }[];

  let blobsDeleted = 0;
  let blobErrors = 0;
  // 2. Supprime les blobs rrweb associés
  for (const s of oldSessions) {
    try {
      const { blobs } = await list({ prefix: `analytics/sessions/${s.id}/`, limit: 200 });
      if (blobs.length > 0) {
        await del(blobs.map((b) => b.url));
        blobsDeleted += blobs.length;
      }
    } catch (err) {
      blobErrors++;
      console.error("[cleanup] del blobs failed for session", s.id, err);
    }
  }

  // 3. Supprime les rows DB (CASCADE supprime aussi pageviews et clicks)
  const deleted = (await sql`
    DELETE FROM analytics_sessions WHERE started_at < ${cutoff}
    RETURNING id
  `) as { id: string }[];

  return NextResponse.json({
    ok: true,
    cutoff: cutoff.toISOString(),
    sessionsDeleted: deleted.length,
    blobsDeleted,
    blobErrors,
  });
}
