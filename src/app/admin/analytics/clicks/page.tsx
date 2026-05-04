import { redirect } from "next/navigation";
import Link from "next/link";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";

export const dynamic = "force-dynamic";

type Range = "24h" | "7d" | "30d";
function rangeToHours(r: Range): number {
  return r === "24h" ? 24 : r === "30d" ? 24 * 30 : 24 * 7;
}

type ClickRow = {
  selector: string;
  element_text: string | null;
  element_tag: string | null;
  pages: number;
  clicks: number;
  rage_clicks: number;
  dead_clicks: number;
};

async function getTopClicks(range: Range, path?: string): Promise<ClickRow[]> {
  await ensureAnalyticsSchema();
  const since = new Date(Date.now() - rangeToHours(range) * 60 * 60 * 1000);
  return (await sql`
    SELECT selector,
           MAX(element_text) AS element_text,
           MAX(element_tag) AS element_tag,
           COUNT(DISTINCT path)::int AS pages,
           COUNT(*)::int AS clicks,
           SUM(CASE WHEN is_rage_click THEN 1 ELSE 0 END)::int AS rage_clicks,
           SUM(CASE WHEN is_dead_click THEN 1 ELSE 0 END)::int AS dead_clicks
    FROM analytics_clicks
    WHERE clicked_at >= ${since}
      AND ${path ? sql`path = ${path}` : sql`TRUE`}
    GROUP BY selector
    ORDER BY clicks DESC
    LIMIT 100
  `) as ClickRow[];
}

async function getDistinctPaths(): Promise<string[]> {
  const rows = (await sql`
    SELECT DISTINCT path FROM analytics_clicks
    WHERE clicked_at >= now() - interval '30 days'
    ORDER BY path ASC LIMIT 50
  `) as { path: string }[];
  return rows.map((r) => r.path);
}

export default async function ClicksPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; path?: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");
  const sp = await searchParams;
  const range: Range = sp.range === "24h" || sp.range === "30d" ? sp.range : "7d";
  const path = sp.path || undefined;

  const [rows, paths] = await Promise.all([getTopClicks(range, path), getDistinctPaths()]);

  return (
    <div className="max-w-6xl mx-auto px-8 py-10">
      <header className="flex items-end justify-between mb-6">
        <div>
          <Link href="/admin/analytics" className="text-xs text-fg-tertiary hover:text-fg-primary">
            ← Vue d'ensemble
          </Link>
          <h1 className="font-serif text-3xl text-fg-primary mt-1">Boutons & liens cliqués</h1>
          <p className="text-sm text-fg-secondary mt-1">
            Classement des éléments les plus cliqués sur le site.
          </p>
        </div>
      </header>

      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2 mb-5 text-xs">
        <Link
          href={`?range=24h${path ? `&path=${path}` : ""}`}
          className={range === "24h" ? "px-3 py-1 rounded-md bg-accent-brand text-white" : "px-3 py-1 rounded-md border border-border-subtle bg-white text-fg-secondary"}
        >24 h</Link>
        <Link
          href={`?range=7d${path ? `&path=${path}` : ""}`}
          className={range === "7d" ? "px-3 py-1 rounded-md bg-accent-brand text-white" : "px-3 py-1 rounded-md border border-border-subtle bg-white text-fg-secondary"}
        >7 j</Link>
        <Link
          href={`?range=30d${path ? `&path=${path}` : ""}`}
          className={range === "30d" ? "px-3 py-1 rounded-md bg-accent-brand text-white" : "px-3 py-1 rounded-md border border-border-subtle bg-white text-fg-secondary"}
        >30 j</Link>
        <span className="mx-2 text-fg-tertiary">|</span>
        <select
          defaultValue={path ?? ""}
          onChange={undefined}
          className="px-3 py-1 rounded-md border border-border-subtle bg-white text-fg-primary text-xs font-mono"
        >
          <option value="">Toutes les pages</option>
          {paths.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        {path && (
          <Link href={`?range=${range}`} className="text-xs text-accent-brand hover:underline">
            Tout afficher
          </Link>
        )}
      </div>
      <p className="text-[10px] text-fg-tertiary font-mono mb-5 italic">
        Astuce : pour filtrer par page, ajoute manuellement <code>?path=/tarifs</code> à l'URL.
      </p>

      {rows.length === 0 ? (
        <div className="border border-dashed border-border-subtle rounded-xl p-16 text-center text-fg-tertiary bg-white">
          Aucun clic enregistré sur la période.
        </div>
      ) : (
        <div className="border border-border-subtle rounded-xl overflow-hidden bg-white">
          <table className="w-full text-sm">
            <thead className="bg-bg-raised text-left">
              <tr>
                <th className="px-3 py-2 font-medium text-fg-secondary">Élément</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Sélecteur</th>
                <th className="px-3 py-2 font-medium text-fg-secondary text-right">Clics</th>
                <th className="px-3 py-2 font-medium text-fg-secondary text-right">Pages</th>
                <th className="px-3 py-2 font-medium text-fg-secondary text-right">Rage</th>
                <th className="px-3 py-2 font-medium text-fg-secondary text-right">Dead</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-border-subtle hover:bg-bg-raised/50">
                  <td className="px-3 py-2 max-w-xs truncate">
                    <span className="text-fg-primary">{r.element_text?.trim() || "—"}</span>
                    <span className="ml-1 text-[10px] uppercase text-fg-tertiary font-mono">{r.element_tag}</span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-fg-secondary truncate max-w-md">{r.selector}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-mono">{r.clicks}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-fg-secondary">{r.pages}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.rage_clicks > 0 ? <span className="text-red-600">{r.rage_clicks}</span> : <span className="text-fg-tertiary">0</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.dead_clicks > 0 ? <span className="text-amber-600">{r.dead_clicks}</span> : <span className="text-fg-tertiary">0</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
