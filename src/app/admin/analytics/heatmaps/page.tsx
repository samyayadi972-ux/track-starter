import { redirect } from "next/navigation";
import Link from "next/link";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import { SITE } from "@/lib/site";
import { HeatmapOverlay } from "./overlay-client";

export const dynamic = "force-dynamic";

async function getPaths(): Promise<{ path: string; views: number }[]> {
  await ensureAnalyticsSchema();
  return (await sql`
    SELECT path, COUNT(*)::int AS views
    FROM analytics_pageviews
    WHERE viewed_at >= now() - interval '30 days'
      AND path NOT LIKE '/admin%'
      AND path NOT LIKE '/api%'
    GROUP BY path ORDER BY views DESC LIMIT 30
  `) as { path: string; views: number }[];
}

async function getClicks(path: string): Promise<{ x_pct: number; y_pct: number; selector: string; element_text: string | null; n: number }[]> {
  return (await sql`
    SELECT x_pct, y_pct, selector, element_text, COUNT(*)::int AS n
    FROM analytics_clicks
    WHERE path = ${path}
      AND clicked_at >= now() - interval '30 days'
    GROUP BY x_pct, y_pct, selector, element_text
    ORDER BY n DESC
    LIMIT 500
  `) as { x_pct: number; y_pct: number; selector: string; element_text: string | null; n: number }[];
}

export default async function HeatmapsPage({
  searchParams,
}: {
  searchParams: Promise<{ path?: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");
  const sp = await searchParams;
  const paths = await getPaths();
  const path = sp.path || paths[0]?.path || "/";
  const clicks = await getClicks(path);
  const totalClicks = clicks.reduce((acc, c) => acc + c.n, 0);
  const baseUrl = SITE.url.replace(/\/$/, "");

  return (
    <div className="max-w-7xl mx-auto px-8 py-10">
      <header className="flex items-end justify-between mb-6">
        <div>
          <Link href="/admin/analytics" className="text-xs text-fg-tertiary hover:text-fg-primary">
            ← Vue d'ensemble
          </Link>
          <h1 className="font-serif text-3xl text-fg-primary mt-1">Heatmap des clics</h1>
          <p className="text-sm text-fg-secondary mt-1">
            {totalClicks} clic{totalClicks > 1 ? "s" : ""} sur <span className="font-mono">{path}</span> (30 derniers jours).
          </p>
        </div>
      </header>

      {/* Sélecteur de page */}
      <div className="flex flex-wrap gap-2 mb-6 text-xs">
        {paths.length === 0 ? (
          <p className="text-fg-tertiary italic">Aucune page visitée pour l'instant.</p>
        ) : (
          paths.slice(0, 12).map((p) => (
            <Link
              key={p.path}
              href={`?path=${encodeURIComponent(p.path)}`}
              className={
                p.path === path
                  ? "px-3 py-1.5 rounded-md bg-accent-brand text-white font-mono"
                  : "px-3 py-1.5 rounded-md border border-border-subtle bg-white text-fg-secondary hover:border-accent-brand font-mono"
              }
            >
              {p.path} <span className="opacity-60">· {p.views}</span>
            </Link>
          ))
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
        {/* Iframe + heatmap overlay */}
        <div className="bg-white rounded-xl border border-border-subtle p-2 overflow-hidden">
          {clicks.length === 0 ? (
            <div className="aspect-video flex items-center justify-center text-fg-tertiary">
              Aucun clic enregistré sur cette page.
            </div>
          ) : (
            <HeatmapOverlay
              src={`${baseUrl}${path}`}
              clicks={clicks.map((c) => ({ x: c.x_pct, y: c.y_pct, n: c.n }))}
            />
          )}
        </div>

        {/* Top clicks sur cette page */}
        <aside className="bg-white rounded-xl border border-border-subtle p-5">
          <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-3">
            Top clics ici
          </h3>
          {clicks.length === 0 ? (
            <p className="text-xs text-fg-tertiary italic">Aucun clic.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-xs">
              {clicks
                .reduce((acc, c) => {
                  const ex = acc.find((a) => a.selector === c.selector);
                  if (ex) ex.n += c.n;
                  else acc.push({ ...c });
                  return acc;
                }, [] as typeof clicks)
                .slice(0, 12)
                .map((c, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-fg-primary truncate">{c.element_text?.trim() || c.selector}</div>
                      <div className="text-[10px] text-fg-tertiary font-mono truncate">{c.selector}</div>
                    </div>
                    <span className="font-mono text-fg-secondary tabular-nums shrink-0">{c.n}</span>
                  </li>
                ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
