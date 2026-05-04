import { redirect } from "next/navigation";
import Link from "next/link";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import { AnalyticsRangeSelector } from "./range-selector-client";
import { TopCountriesList, TopCitiesList, VisitorsMap } from "@/components/analytics/visitors-map";
import { TRACK_CONFIG } from "@/lib/track-config";

export const dynamic = "force-dynamic";

type Range = "24h" | "7d" | "30d";

function rangeToHours(r: Range): number {
  if (r === "24h") return 24;
  if (r === "7d") return 24 * 7;
  return 24 * 30;
}

async function getStats(range: Range) {
  await ensureAnalyticsSchema();
  const since = new Date(Date.now() - rangeToHours(range) * 60 * 60 * 1000);

  const [agg, pvAgg, topPages, topClicks, devices, countries, sources, daily, cities] = await Promise.all([
    sql`
      SELECT COUNT(*)::int AS sessions,
             COUNT(DISTINCT visitor_id)::int AS unique_visitors,
             COALESCE(AVG(NULLIF(duration_ms, 0)), 0)::int AS avg_duration_ms,
             SUM(CASE WHEN page_count <= 1 THEN 1 ELSE 0 END)::int AS bounces,
             SUM(rage_click_count)::int AS rage_clicks,
             SUM(dead_click_count)::int AS dead_clicks
      FROM analytics_sessions WHERE started_at >= ${since}
    `,
    sql`SELECT COUNT(*)::int AS n FROM analytics_pageviews WHERE viewed_at >= ${since}`,
    sql`SELECT path, COUNT(*)::int AS views FROM analytics_pageviews
        WHERE viewed_at >= ${since} GROUP BY path ORDER BY views DESC LIMIT 8`,
    sql`SELECT selector, MAX(element_text) AS sample_text, MAX(path) AS sample_path,
                COUNT(*)::int AS clicks FROM analytics_clicks
        WHERE clicked_at >= ${since} GROUP BY selector ORDER BY clicks DESC LIMIT 8`,
    sql`SELECT COALESCE(device,'unknown') AS device, COUNT(*)::int AS n FROM analytics_sessions
        WHERE started_at >= ${since} GROUP BY device ORDER BY n DESC`,
    sql`SELECT COALESCE(country,'??') AS country, COUNT(*)::int AS n FROM analytics_sessions
        WHERE started_at >= ${since} GROUP BY country ORDER BY n DESC LIMIT 8`,
    sql`
      SELECT
        CASE
          WHEN utm_source IS NOT NULL THEN 'utm:' || utm_source
          WHEN referrer IS NULL OR referrer = '' THEN 'direct'
          ELSE substring(referrer FROM '^https?://([^/]+)')
        END AS source,
        COUNT(*)::int AS n
      FROM analytics_sessions WHERE started_at >= ${since}
      GROUP BY source ORDER BY n DESC LIMIT 8
    `,
    sql`SELECT date_trunc('day', started_at AT TIME ZONE 'Europe/Paris') AS day,
                COUNT(*)::int AS sessions, COUNT(DISTINCT visitor_id)::int AS visitors
        FROM analytics_sessions WHERE started_at >= ${since}
        GROUP BY day ORDER BY day ASC`,
    // Agrégation des villes — clusters par lat/lng arrondis à 0.1° (~10 km)
    sql`
      SELECT
        ROUND(AVG(lat)::numeric, 5)::float AS lat,
        ROUND(AVG(lng)::numeric, 5)::float AS lng,
        MAX(city) AS city,
        MAX(country) AS country,
        COUNT(*)::int AS sessions
      FROM analytics_sessions
      WHERE started_at >= ${since}
        AND lat IS NOT NULL AND lng IS NOT NULL
      GROUP BY ROUND(lat, 1), ROUND(lng, 1)
      ORDER BY sessions DESC
      LIMIT 200
    `,
  ]) as [
    Array<{ sessions: number; unique_visitors: number; avg_duration_ms: number; bounces: number; rage_clicks: number; dead_clicks: number }>,
    Array<{ n: number }>,
    Array<{ path: string; views: number }>,
    Array<{ selector: string; sample_text: string | null; sample_path: string; clicks: number }>,
    Array<{ device: string; n: number }>,
    Array<{ country: string; n: number }>,
    Array<{ source: string; n: number }>,
    Array<{ day: string; sessions: number; visitors: number }>,
    Array<{ lat: number; lng: number; city: string | null; country: string | null; sessions: number }>,
  ];

  const s = agg[0];
  const total = s.sessions || 0;
  return {
    sessions: total,
    uniqueVisitors: s.unique_visitors,
    pageviews: pvAgg[0]?.n ?? 0,
    avgDurationMs: s.avg_duration_ms,
    bounceRate: total > 0 ? Math.round((s.bounces / total) * 100) : 0,
    rageClicks: s.rage_clicks,
    deadClicks: s.dead_clicks,
    topPages,
    topClicks,
    devices,
    countries,
    sources,
    daily,
    cities,
  };
}

function formatDuration(ms: number): string {
  if (!ms) return "0 s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m} min ${r.toString().padStart(2, "0")}`;
}

export default async function AnalyticsDashboard({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");
  const sp = await searchParams;
  const range: Range = sp.range === "24h" || sp.range === "30d" ? sp.range : "7d";
  const stats = await getStats(range);

  const maxDaily = Math.max(1, ...stats.daily.map((d) => d.sessions));

  return (
    <div className="max-w-6xl mx-auto px-8 py-10">
      <header className="flex items-end justify-between mb-8">
        <div>
          <h1 className="font-serif text-3xl text-fg-primary">Analyse du trafic</h1>
          <p className="text-sm text-fg-secondary mt-1">
            Sessions, parcours, clics et zones chaudes — observé en direct sur {TRACK_CONFIG.siteName}.
          </p>
        </div>
        <AnalyticsRangeSelector current={range} />
      </header>

      {/* Cards principales */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        <Card label="Visiteurs uniques" value={stats.uniqueVisitors.toLocaleString("fr-FR")} />
        <Card label="Sessions" value={stats.sessions.toLocaleString("fr-FR")} />
        <Card label="Pages vues" value={stats.pageviews.toLocaleString("fr-FR")} />
        <Card label="Durée moyenne" value={formatDuration(stats.avgDurationMs)} />
        <Card label="Taux de rebond" value={`${stats.bounceRate} %`} subtle />
        <Card label="Rage clicks" value={stats.rageClicks.toLocaleString("fr-FR")} subtle warn={stats.rageClicks > 0} />
        <Card label="Dead clicks" value={stats.deadClicks.toLocaleString("fr-FR")} subtle warn={stats.deadClicks > 0} />
        <Link
          href="/admin/analytics/sessions"
          className="bg-accent-brand text-white rounded-xl p-4 flex flex-col justify-between hover:brightness-110 transition"
        >
          <span className="text-xs uppercase tracking-widest font-mono opacity-80">Replays</span>
          <span className="text-base font-medium mt-2">Voir toutes les sessions →</span>
        </Link>
      </section>

      {/* Graphique sessions/jour (simple barchart en CSS, sans librairie) */}
      {stats.daily.length > 0 && (
        <section className="bg-white border border-border-subtle rounded-xl p-6 mb-8">
          <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-5">
            Sessions par jour
          </h3>
          <div className="flex items-end gap-1.5 h-40">
            {stats.daily.map((d) => {
              const heightPct = Math.max(2, (d.sessions / maxDaily) * 100);
              return (
                <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5 group">
                  <div className="text-[10px] text-fg-tertiary tabular-nums opacity-0 group-hover:opacity-100 transition">
                    {d.sessions}
                  </div>
                  <div
                    className="w-full bg-accent-brand/80 hover:bg-accent-brand rounded-t-sm transition-all min-h-[2px]"
                    style={{ height: `${heightPct}%` }}
                    title={`${d.sessions} sessions, ${d.visitors} visiteurs`}
                  />
                  <div className="text-[10px] text-fg-tertiary font-mono">
                    {new Date(d.day).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Carte du monde des visiteurs */}
      <section className="bg-white border border-border-subtle rounded-xl p-5 mb-8">
        <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-5">
          Visiteurs dans le monde
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-6">
          <div>
            <VisitorsMap
              countries={stats.countries.map((c) => ({
                code: c.country === "??" ? "ZZ" : c.country,
                sessions: c.n,
              }))}
              cities={stats.cities}
            />
          </div>
          <aside>
            <h4 className="text-[10px] uppercase tracking-widest font-mono text-fg-tertiary mb-3">
              Top pays
            </h4>
            <TopCountriesList
              countries={stats.countries
                .filter((c) => c.country !== "??")
                .map((c) => ({ code: c.country, sessions: c.n }))}
            />
          </aside>
        </div>

        {/* Top villes — sous la map, full width */}
        <div className="mt-8 pt-6 border-t border-border-subtle">
          <h4 className="text-[10px] uppercase tracking-widest font-mono text-fg-tertiary mb-4">
            Top villes
          </h4>
          <TopCitiesList cities={stats.cities} />
        </div>
      </section>

      {/* Tableaux croisés */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <Panel title="Top pages">
          {stats.topPages.length === 0 ? <Empty /> : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {stats.topPages.map((p) => (
                <li key={p.path} className="flex items-baseline justify-between gap-3">
                  <Link href={p.path} target="_blank" className="font-mono text-xs text-fg-primary truncate hover:text-accent-brand">{p.path}</Link>
                  <span className="font-mono text-xs text-fg-secondary tabular-nums shrink-0">{p.views}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Top clics">
          {stats.topClicks.length === 0 ? <Empty /> : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {stats.topClicks.map((c, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-fg-primary truncate">
                      {c.sample_text?.trim() || c.selector}
                    </div>
                    <div className="text-[10px] text-fg-tertiary font-mono truncate">{c.sample_path}</div>
                  </div>
                  <span className="font-mono text-xs text-fg-secondary tabular-nums shrink-0">{c.clicks}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Panel title="Devices">
          {stats.devices.length === 0 ? <Empty /> : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {stats.devices.map((d) => (
                <li key={d.device} className="flex items-baseline justify-between gap-3">
                  <span className="text-fg-primary capitalize">{d.device}</span>
                  <span className="font-mono text-xs text-fg-secondary tabular-nums">{d.n}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Sources">
          {stats.sources.length === 0 ? <Empty /> : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {stats.sources.map((s) => (
                <li key={s.source} className="flex items-baseline justify-between gap-3">
                  <span className="text-fg-primary truncate">{s.source}</span>
                  <span className="font-mono text-xs text-fg-secondary tabular-nums shrink-0">{s.n}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </section>
    </div>
  );
}

function Card({
  label,
  value,
  subtle,
  warn,
}: {
  label: string;
  value: string;
  subtle?: boolean;
  warn?: boolean;
}) {
  return (
    <div className="bg-white rounded-xl border border-border-subtle p-4">
      <div className="text-[10px] uppercase tracking-widest font-mono text-fg-tertiary">{label}</div>
      <div
        className={
          subtle
            ? warn
              ? "mt-1 font-mono text-xl text-amber-600 tabular-nums"
              : "mt-1 font-mono text-xl text-fg-secondary tabular-nums"
            : "mt-1 font-mono text-2xl text-accent-brand tabular-nums"
        }
      >
        {value}
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-border-subtle p-5">
      <h3 className="text-xs uppercase tracking-widest font-mono text-fg-tertiary mb-3">{title}</h3>
      {children}
    </div>
  );
}

function Empty() {
  return (
    <p className="text-xs text-fg-tertiary italic">Aucune donnée sur la période.</p>
  );
}
