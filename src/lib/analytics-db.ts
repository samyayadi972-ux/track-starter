import { sql } from "@/lib/db";

let bootstrapped = false;

/**
 * Bootstrap des tables analytics (idempotent).
 * À appeler en tête de toute route ou page qui lit/écrit analytics_*.
 */
export async function ensureAnalyticsSchema() {
  if (bootstrapped) return;

  await sql`
    CREATE TABLE IF NOT EXISTS analytics_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      visitor_id TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      ended_at TIMESTAMPTZ,
      duration_ms INTEGER,
      page_count INTEGER NOT NULL DEFAULT 0,
      click_count INTEGER NOT NULL DEFAULT 0,
      rage_click_count INTEGER NOT NULL DEFAULT 0,
      dead_click_count INTEGER NOT NULL DEFAULT 0,
      user_agent TEXT,
      device TEXT,
      os TEXT,
      browser TEXT,
      country TEXT,
      city TEXT,
      referrer TEXT,
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      has_recording BOOLEAN NOT NULL DEFAULT false,
      recording_blob_url TEXT,
      events_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_sessions_started ON analytics_sessions(started_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_sessions_visitor ON analytics_sessions(visitor_id)`;

  // Migration : ajoute les colonnes lat/lng (Vercel geo) si elles n'existent pas
  await sql`ALTER TABLE analytics_sessions ADD COLUMN IF NOT EXISTS lat NUMERIC(8,5)`;
  await sql`ALTER TABLE analytics_sessions ADD COLUMN IF NOT EXISTS lng NUMERIC(8,5)`;

  await sql`
    CREATE TABLE IF NOT EXISTS analytics_pageviews (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id UUID NOT NULL REFERENCES analytics_sessions(id) ON DELETE CASCADE,
      visitor_id TEXT NOT NULL,
      path TEXT NOT NULL,
      title TEXT,
      duration_ms INTEGER,
      scroll_depth_pct INTEGER,
      viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_pageviews_path_date ON analytics_pageviews(path, viewed_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_pageviews_session ON analytics_pageviews(session_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS analytics_clicks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id UUID NOT NULL REFERENCES analytics_sessions(id) ON DELETE CASCADE,
      visitor_id TEXT NOT NULL,
      path TEXT NOT NULL,
      selector TEXT NOT NULL,
      element_text TEXT,
      element_tag TEXT,
      x_pct INTEGER,
      y_pct INTEGER,
      is_dead_click BOOLEAN NOT NULL DEFAULT false,
      is_rage_click BOOLEAN NOT NULL DEFAULT false,
      clicked_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_clicks_path ON analytics_clicks(path, clicked_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_clicks_selector ON analytics_clicks(selector)`;
  await sql`CREATE INDEX IF NOT EXISTS idx_clicks_session ON analytics_clicks(session_id)`;

  bootstrapped = true;
}

export type AnalyticsSession = {
  id: string;
  visitor_id: string;
  started_at: string;
  ended_at: string | null;
  duration_ms: number | null;
  page_count: number;
  click_count: number;
  rage_click_count: number;
  dead_click_count: number;
  user_agent: string | null;
  device: string | null;
  os: string | null;
  browser: string | null;
  country: string | null;
  city: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  has_recording: boolean;
  recording_blob_url: string | null;
  events_count: number;
  created_at: string;
};

export type AnalyticsPageview = {
  id: string;
  session_id: string;
  visitor_id: string;
  path: string;
  title: string | null;
  duration_ms: number | null;
  scroll_depth_pct: number | null;
  viewed_at: string;
};

export type AnalyticsClick = {
  id: string;
  session_id: string;
  visitor_id: string;
  path: string;
  selector: string;
  element_text: string | null;
  element_tag: string | null;
  x_pct: number | null;
  y_pct: number | null;
  is_dead_click: boolean;
  is_rage_click: boolean;
  clicked_at: string;
};
