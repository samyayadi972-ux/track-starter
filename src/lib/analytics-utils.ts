import { UAParser } from "ua-parser-js";

/**
 * Parse un user-agent en device / OS / browser pour stockage.
 */
export function parseUserAgent(ua: string | null) {
  if (!ua) return { device: null, os: null, browser: null };
  const parser = new UAParser(ua);
  const r = parser.getResult();

  let device: string;
  if (r.device.type === "mobile") device = "mobile";
  else if (r.device.type === "tablet") device = "tablet";
  else device = "desktop";

  const os = [r.os.name, r.os.version].filter(Boolean).join(" ") || null;
  const browser = [r.browser.name, r.browser.major].filter(Boolean).join(" ") || null;

  return { device, os, browser };
}

/**
 * Récupère le pays + ville + lat/lng depuis les headers Vercel.
 *
 * Vercel injecte ces headers sur toutes les requêtes serverless basées
 * sur la géolocalisation IP (précision ville, ~10-50 km).
 */
export function geoFromHeaders(headers: Headers): {
  country: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
} {
  const rawLat = headers.get("x-vercel-ip-latitude");
  const rawLng = headers.get("x-vercel-ip-longitude");
  const lat = rawLat ? parseFloat(rawLat) : null;
  const lng = rawLng ? parseFloat(rawLng) : null;
  return {
    country: headers.get("x-vercel-ip-country") ?? null,
    city: headers.get("x-vercel-ip-city")
      ? decodeURIComponent(headers.get("x-vercel-ip-city")!)
      : null,
    lat: lat !== null && Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : null,
    lng: lng !== null && Number.isFinite(lng) && lng >= -180 && lng <= 180 ? lng : null,
  };
}

/**
 * Parse les UTM params depuis une URL/referrer.
 */
export function parseUtm(url: string | null): {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
} {
  if (!url) return { utm_source: null, utm_medium: null, utm_campaign: null };
  try {
    const u = new URL(url);
    return {
      utm_source: u.searchParams.get("utm_source"),
      utm_medium: u.searchParams.get("utm_medium"),
      utm_campaign: u.searchParams.get("utm_campaign"),
    };
  } catch {
    return { utm_source: null, utm_medium: null, utm_campaign: null };
  }
}

/**
 * Rate limit simple en mémoire par visitor_id. Reset toutes les minutes.
 * Suffisant pour bloquer un bot agressif sur 1 instance Vercel.
 */
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_PER_MIN = 200;

export function checkRateLimit(visitorId: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(visitorId);
  if (!entry || entry.resetAt < now) {
    rateLimitMap.set(visitorId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_PER_MIN) return false;
  return true;
}

/**
 * Cleanup occasionnel pour ne pas que la map gonfle indéfiniment.
 */
export function cleanupRateLimit() {
  const now = Date.now();
  for (const [k, v] of rateLimitMap) {
    if (v.resetAt < now) rateLimitMap.delete(k);
  }
}

/**
 * Tronque proprement une string longue.
 */
export function truncate(s: string | null | undefined, n = 200): string {
  if (!s) return "";
  return s.length > n ? s.slice(0, n) : s;
}

/**
 * Détecte un possible numéro de carte bancaire dans une chaîne (13-19 chiffres consécutifs ou avec espaces).
 * Utilisé pour décider de masquer un input.
 */
export function looksLikeCreditCard(text: string): boolean {
  const digits = text.replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(digits)) return false;
  // Luhn check
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}
