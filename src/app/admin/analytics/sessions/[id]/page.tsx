import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { list } from "@vercel/blob";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import {
  ensureAnalyticsSchema,
  type AnalyticsSession,
  type AnalyticsPageview,
  type AnalyticsClick,
} from "@/lib/analytics-db";
import { ReplayPlayer } from "./replay-client";

export const dynamic = "force-dynamic";

async function getData(id: string) {
  await ensureAnalyticsSchema();
  const sRows = (await sql`SELECT * FROM analytics_sessions WHERE id = ${id}`) as AnalyticsSession[];
  if (sRows.length === 0) return null;
  const session = sRows[0];

  const pageviews = (await sql`
    SELECT id, session_id, visitor_id, path, title, duration_ms, scroll_depth_pct, viewed_at
    FROM analytics_pageviews WHERE session_id = ${id} ORDER BY viewed_at ASC
  `) as AnalyticsPageview[];

  const clicks = (await sql`
    SELECT id, session_id, visitor_id, path, selector, element_text, element_tag,
           x_pct, y_pct, is_dead_click, is_rage_click, clicked_at
    FROM analytics_clicks WHERE session_id = ${id} ORDER BY clicked_at ASC
  `) as AnalyticsClick[];

  let chunks: { url: string; uploadedAt: string }[] = [];
  if (session.has_recording) {
    try {
      const { blobs } = await list({ prefix: `analytics/sessions/${id}/`, limit: 200 });
      chunks = blobs
        .map((b) => ({
          url: b.url,
          uploadedAt: (b.uploadedAt instanceof Date ? b.uploadedAt.toISOString() : (b.uploadedAt as string)),
        }))
        .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    } catch (err) {
      console.error("[session details] blob list failed", err);
    }
  }

  return { session, pageviews, clicks, chunks };
}

function fmtDuration(ms: number | null): string {
  if (!ms) return "0s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m${(s % 60).toString().padStart(2, "0")}`;
}

export default async function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");
  const { id } = await params;
  const data = await getData(id);
  if (!data) notFound();
  const { session, pageviews, clicks, chunks } = data;

  return (
    <div className="max-w-7xl mx-auto px-8 py-10">
      <header className="flex items-end justify-between mb-6">
        <div>
          <Link href="/admin/analytics/sessions" className="text-xs text-fg-tertiary hover:text-fg-primary">
            ← Liste des sessions
          </Link>
          <h1 className="font-serif text-2xl text-fg-primary mt-1">
            Session <span className="font-mono text-base text-fg-secondary">{session.visitor_id.slice(0, 12)}…</span>
          </h1>
          <div className="text-xs text-fg-secondary mt-1 flex items-center gap-3 flex-wrap font-mono">
            <span>{new Date(session.started_at).toLocaleString("fr-FR")}</span>
            <span>·</span>
            <span>{fmtDuration(session.duration_ms)}</span>
            <span>·</span>
            <span>{session.page_count} pages</span>
            <span>·</span>
            <span>{session.click_count} clics</span>
            {session.rage_click_count > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                {session.rage_click_count} rage
              </span>
            )}
            {session.dead_click_count > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                {session.dead_click_count} dead
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        {/* Player */}
        <div className="bg-white rounded-xl border border-border-subtle p-4">
          {session.has_recording && chunks.length > 0 ? (
            <ReplayPlayer chunks={chunks.map((c) => c.url)} />
          ) : (
            <div className="aspect-video flex items-center justify-center text-fg-tertiary border border-dashed border-border-subtle rounded-lg">
              Pas de replay disponible pour cette session.
            </div>
          )}
        </div>

        {/* Sidebar : timeline */}
        <aside className="space-y-4">
          <div className="bg-white rounded-xl border border-border-subtle p-5">
            <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-3">Visiteur</h3>
            <dl className="text-xs space-y-1.5">
              <Row k="ID" v={<span className="font-mono">{session.visitor_id.slice(0, 16)}…</span>} />
              <Row k="Device" v={session.device ?? "—"} />
              <Row k="Browser" v={session.browser ?? "—"} />
              <Row k="Pays" v={`${session.country ?? "—"}${session.city ? " · " + session.city : ""}`} />
              <Row k="Source" v={session.utm_source ? `utm:${session.utm_source}` : (session.referrer ? new URL(session.referrer).hostname : "direct")} />
            </dl>
          </div>

          <div className="bg-white rounded-xl border border-border-subtle p-5">
            <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-3">Parcours ({pageviews.length} pages)</h3>
            {pageviews.length === 0 ? (
              <p className="text-xs text-fg-tertiary italic">Aucun pageview enregistré.</p>
            ) : (
              <ol className="flex flex-col gap-1.5 text-xs">
                {pageviews.map((p, i) => (
                  <li key={p.id} className="flex items-baseline gap-2">
                    <span className="font-mono text-fg-tertiary tabular-nums w-5">{i + 1}.</span>
                    <div className="flex-1 min-w-0">
                      <div className="font-mono text-fg-primary truncate">{p.path}</div>
                      <div className="text-[10px] text-fg-tertiary">{fmtDuration(p.duration_ms)}</div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {clicks.length > 0 && (
            <div className="bg-white rounded-xl border border-border-subtle p-5">
              <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-3">Clics ({clicks.length})</h3>
              <ul className="flex flex-col gap-1.5 text-xs max-h-72 overflow-y-auto">
                {clicks.map((c) => (
                  <li
                    key={c.id}
                    className={
                      c.is_rage_click
                        ? "border-l-2 border-red-500 pl-2"
                        : c.is_dead_click
                        ? "border-l-2 border-amber-500 pl-2"
                        : "border-l-2 border-transparent pl-2"
                    }
                  >
                    <div className="text-fg-primary truncate">
                      {c.element_text?.trim().slice(0, 50) || c.selector}
                    </div>
                    <div className="text-[10px] text-fg-tertiary font-mono truncate">{c.path}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-fg-tertiary w-16 shrink-0 uppercase text-[10px] tracking-wider font-mono">{k}</dt>
      <dd className="text-fg-primary truncate">{v}</dd>
    </div>
  );
}
