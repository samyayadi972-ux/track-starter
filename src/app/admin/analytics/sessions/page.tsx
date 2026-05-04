import { redirect } from "next/navigation";
import Link from "next/link";
import { isAdmin } from "@/lib/admin-auth";
import { sql } from "@/lib/db";
import { ensureAnalyticsSchema } from "@/lib/analytics-db";
import { countryName } from "@/lib/iso-codes";

export const dynamic = "force-dynamic";

type SessionRow = {
  id: string;
  visitor_id: string;
  started_at: string;
  duration_ms: number | null;
  page_count: number;
  click_count: number;
  rage_click_count: number;
  dead_click_count: number;
  device: string | null;
  browser: string | null;
  country: string | null;
  city: string | null;
  referrer: string | null;
  utm_source: string | null;
  has_recording: boolean;
};

async function getSessions(filters: {
  device?: string;
  recorded?: boolean;
  minPages: number;
  country?: string;
}): Promise<SessionRow[]> {
  await ensureAnalyticsSchema();
  return (await sql`
    SELECT id, visitor_id, started_at, duration_ms, page_count, click_count,
           rage_click_count, dead_click_count, device, browser, country, city,
           referrer, utm_source, has_recording
    FROM analytics_sessions
    WHERE 1=1
      AND ${filters.device ? sql`device = ${filters.device}` : sql`TRUE`}
      AND page_count >= ${filters.minPages}
      AND ${filters.recorded ? sql`has_recording = true` : sql`TRUE`}
      AND ${filters.country ? sql`country = ${filters.country}` : sql`TRUE`}
    ORDER BY started_at DESC
    LIMIT 200
  `) as SessionRow[];
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDuration(ms: number | null): string {
  if (!ms) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m${(s % 60).toString().padStart(2, "0")}`;
}

function source(s: SessionRow): string {
  if (s.utm_source) return `utm:${s.utm_source}`;
  if (!s.referrer) return "direct";
  try {
    return new URL(s.referrer).hostname;
  } catch {
    return s.referrer.slice(0, 30);
  }
}

export default async function SessionsListPage({
  searchParams,
}: {
  searchParams: Promise<{ device?: string; recorded?: string; minPages?: string; country?: string }>;
}) {
  if (!(await isAdmin())) redirect("/admin/login");
  const sp = await searchParams;
  const filters = {
    device: sp.device || undefined,
    recorded: sp.recorded === "1",
    minPages: parseInt(sp.minPages || "0", 10) || 0,
    country: sp.country?.toUpperCase() || undefined,
  };
  const sessions = await getSessions(filters);

  return (
    <div className="max-w-7xl mx-auto px-8 py-10">
      <header className="flex items-end justify-between mb-8">
        <div>
          <h1 className="font-serif text-3xl text-fg-primary">Sessions</h1>
          <p className="text-sm text-fg-secondary mt-1">
            {sessions.length} session{sessions.length > 1 ? "s" : ""} (200 dernières affichées).
          </p>
        </div>
        <Link href="/admin/analytics" className="text-sm text-fg-secondary hover:text-fg-primary">
          ← Vue d'ensemble
        </Link>
      </header>

      {/* Filtres */}
      <div className="flex flex-wrap items-center gap-2 mb-5 text-xs">
        <FilterPill label="Tous" href="/admin/analytics/sessions" active={!filters.device && !filters.recorded && filters.minPages === 0 && !filters.country} />
        <FilterPill label="Avec replay" href="?recorded=1" active={filters.recorded} />
        <FilterPill label="Desktop" href="?device=desktop" active={filters.device === "desktop"} />
        <FilterPill label="Mobile" href="?device=mobile" active={filters.device === "mobile"} />
        <FilterPill label="≥ 2 pages" href="?minPages=2" active={filters.minPages === 2} />
        <FilterPill label="≥ 5 pages" href="?minPages=5" active={filters.minPages === 5} />
        {filters.country && (
          <Link
            href="/admin/analytics/sessions"
            className="px-3 py-1 rounded-md bg-accent-brand text-white inline-flex items-center gap-1.5"
            title="Retirer le filtre pays"
          >
            <span>Pays : {countryName(filters.country)}</span>
            <span aria-hidden>✕</span>
          </Link>
        )}
      </div>

      {sessions.length === 0 ? (
        <div className="border border-dashed border-border-subtle rounded-xl p-16 text-center text-fg-tertiary bg-white">
          Aucune session ne correspond. Patiente que les visiteurs reviennent ou retire les filtres.
        </div>
      ) : (
        <div className="border border-border-subtle rounded-xl overflow-hidden bg-white">
          <table className="w-full text-sm">
            <thead className="bg-bg-raised text-left">
              <tr>
                <th className="px-3 py-2 font-medium text-fg-secondary">Visiteur</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Début</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Durée</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Pages</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Clics</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Device</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Pays</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Source</th>
                <th className="px-3 py-2 font-medium text-fg-secondary">Replay</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="border-t border-border-subtle hover:bg-bg-raised/50">
                  <td className="px-3 py-2">
                    <Link
                      href={`/admin/analytics/sessions/${s.id}`}
                      className="font-mono text-xs text-fg-primary hover:text-accent-brand"
                    >
                      {s.visitor_id.slice(0, 8)}…
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-fg-secondary tabular-nums whitespace-nowrap">{fmtDate(s.started_at)}</td>
                  <td className="px-3 py-2 text-fg-secondary tabular-nums">{fmtDuration(s.duration_ms)}</td>
                  <td className="px-3 py-2 tabular-nums">{s.page_count}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {s.click_count}
                    {s.rage_click_count > 0 && (
                      <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                        {s.rage_click_count} rage
                      </span>
                    )}
                    {s.dead_click_count > 0 && (
                      <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                        {s.dead_click_count} dead
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-fg-secondary capitalize text-xs">{s.device ?? "—"}</td>
                  <td className="px-3 py-2 text-fg-secondary font-mono text-xs">{s.country ?? "—"}</td>
                  <td className="px-3 py-2 text-fg-secondary text-xs truncate max-w-[160px]">{source(s)}</td>
                  <td className="px-3 py-2">
                    {s.has_recording ? (
                      <Link
                        href={`/admin/analytics/sessions/${s.id}`}
                        className="inline-flex items-center gap-1 text-accent-brand text-xs hover:underline"
                      >
                        ▶ Voir
                      </Link>
                    ) : (
                      <span className="text-fg-tertiary text-xs">—</span>
                    )}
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

function FilterPill({ label, href, active }: { label: string; href: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={
        active
          ? "px-3 py-1 rounded-md bg-accent-brand text-white"
          : "px-3 py-1 rounded-md border border-border-subtle bg-white text-fg-secondary hover:border-accent-brand"
      }
    >
      {label}
    </Link>
  );
}
