"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const VISITOR_KEY = "fbg_visitor_id";
const SESSION_KEY = "fbg_analytics_session";
const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 min d'inactivité = nouvelle session
const FLUSH_INTERVAL_MS = 5000;
const MAX_BATCH_EVENTS = 50;
const MAX_CLICK_BATCH = 10;
const RAGE_CLICK_RADIUS = 30;
const RAGE_CLICK_WINDOW_MS = 1000;

type SessionInfo = { id: string; lastActivity: number };

function getOrCreateVisitorId(): string {
  if (typeof window === "undefined") return "ssr";
  let id = localStorage.getItem(VISITOR_KEY);
  if (!id) {
    id = crypto.randomUUID?.() ?? `v_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VISITOR_KEY, id);
  }
  return id;
}

function getOrCreateSession(): SessionInfo {
  const now = Date.now();
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (raw) {
    try {
      const s = JSON.parse(raw) as SessionInfo;
      if (now - s.lastActivity < SESSION_TIMEOUT_MS) {
        s.lastActivity = now;
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
        return s;
      }
    } catch {}
  }
  const fresh: SessionInfo = {
    id: crypto.randomUUID?.() ?? `s_${now}_${Math.random().toString(36).slice(2, 10)}`,
    lastActivity: now,
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(fresh));
  return fresh;
}

function touchSession(s: SessionInfo) {
  s.lastActivity = Date.now();
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

/**
 * Génère un sélecteur CSS court et stable pour un élément cliqué.
 * Préfère id, sinon data-testid, sinon tag + 1-2 classes signifiantes, sinon nth-of-type.
 */
function buildSelector(el: Element): string {
  if (el.id) return `#${el.id}`;
  const testId = el.getAttribute("data-testid");
  if (testId) return `[data-testid="${testId}"]`;
  const tag = el.tagName.toLowerCase();
  const cls = Array.from(el.classList)
    .filter((c) => !/^(hover|focus|active|group|peer|sm|md|lg|xl|2xl)[-:]/.test(c))
    .slice(0, 2)
    .map((c) => `.${CSS.escape(c)}`)
    .join("");
  let path = `${tag}${cls}`;
  // Précise par index si plusieurs siblings du même tag
  const parent = el.parentElement;
  if (parent) {
    const siblings = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
    if (siblings.length > 1) {
      const idx = siblings.indexOf(el) + 1;
      path += `:nth-of-type(${idx})`;
    }
  }
  return path.slice(0, 200);
}

function elementText(el: Element): string {
  const text = (el as HTMLElement).innerText || el.textContent || "";
  return text.trim().slice(0, 200);
}

type EventBatch = unknown[];

export function AnalyticsRecorder() {
  const pathname = usePathname();
  const recorderStartedRef = useRef(false);
  const eventBufferRef = useRef<EventBatch>([]);
  const clickBufferRef = useRef<unknown[]>([]);
  const lastClickRef = useRef<{ x: number; y: number; t: number; count: number } | null>(null);
  const stopFnRef = useRef<(() => void) | null>(null);
  const flushIntervalRef = useRef<number | null>(null);
  const pageStartRef = useRef<number>(Date.now());
  const lastPathRef = useRef<string | null>(null);
  const sessionInfoRef = useRef<SessionInfo | null>(null);
  const visitorIdRef = useRef<string | null>(null);
  const sessionInsertedRef = useRef(false);

  // Désactiver complètement sur /admin et si DNT
  const enabled = !pathname.startsWith("/admin");

  // ─────────────────────────────────────────
  // Boot : start rrweb + handlers, stop on unmount
  // ─────────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined") return;
    const dnt = navigator.doNotTrack === "1" || (window as { doNotTrack?: string }).doNotTrack === "1";
    if (dnt) return;

    if (recorderStartedRef.current) return;
    recorderStartedRef.current = true;

    visitorIdRef.current = getOrCreateVisitorId();
    sessionInfoRef.current = getOrCreateSession();

    // Insère la row session côté serveur (idempotent côté serveur)
    void initSession();

    // ───── rrweb dynamic import ─────
    let cancelled = false;
    (async () => {
      try {
        const rrweb = await import("rrweb");
        if (cancelled) return;
        const stop = rrweb.record({
          emit(event) {
            eventBufferRef.current.push(event);
            if (eventBufferRef.current.length >= MAX_BATCH_EVENTS) {
              void flushEvents();
            }
            if (sessionInfoRef.current) touchSession(sessionInfoRef.current);
          },
          maskAllInputs: false,
          maskInputOptions: { password: true },
          maskInputFn: (text) => {
            // Détecte CB et masque
            if (looksLikeCreditCard(text)) return "*".repeat(text.length);
            return text;
          },
          maskTextSelector: ".sensitive, [data-mask]",
          slimDOMOptions: {
            script: true,
            comment: true,
            headFavicon: true,
            headWhitespace: true,
            headMetaDescKeywords: false,
            headMetaSocial: false,
            headMetaRobots: false,
            headMetaHttpEquiv: false,
            headMetaAuthorship: false,
            headMetaVerification: false,
          },
          recordCanvas: false,
          collectFonts: false,
          inlineStylesheet: true,
          checkoutEveryNms: 2 * 60 * 1000, // checkpoint toutes les 2 min pour pouvoir reprendre
        });
        stopFnRef.current = stop ?? null;
      } catch (err) {
        console.error("[analytics] rrweb load failed", err);
      }
    })();

    // Flush périodique
    flushIntervalRef.current = window.setInterval(() => {
      void flushEvents();
      void flushClicks();
    }, FLUSH_INTERVAL_MS);

    // Click capture (en plus de rrweb pour les compteurs et heatmaps)
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || !(target instanceof Element)) return;
      const now = Date.now();

      // Rage click detection
      const last = lastClickRef.current;
      let isRage = false;
      if (
        last &&
        now - last.t < RAGE_CLICK_WINDOW_MS &&
        Math.hypot(e.clientX - last.x, e.clientY - last.y) < RAGE_CLICK_RADIUS
      ) {
        last.count += 1;
        last.t = now;
        if (last.count >= 3) isRage = true;
      } else {
        lastClickRef.current = { x: e.clientX, y: e.clientY, t: now, count: 1 };
      }

      // Dead click : pas de mutation/navigation dans les 1000 ms qui suivent
      const wasUrl = window.location.pathname;
      const wasHtml = document.documentElement.innerHTML.length;
      const deadCheckTimer = window.setTimeout(() => {
        const stillSameUrl = window.location.pathname === wasUrl;
        const stillSameHtml = Math.abs(document.documentElement.innerHTML.length - wasHtml) < 100;
        if (stillSameUrl && stillSameHtml) {
          // Patch le dernier event clic comme dead
          const buf = clickBufferRef.current;
          for (let i = buf.length - 1; i >= 0; i--) {
            const c = buf[i] as { __pendingDeadId?: number };
            if (c.__pendingDeadId === deadCheckTimer) {
              (c as Record<string, unknown>).is_dead_click = true;
              delete c.__pendingDeadId;
              break;
            }
          }
        }
      }, 1000);

      const ancestor =
        target.closest("button, a, [role=\"button\"], input[type=\"submit\"], input[type=\"button\"]") ?? target;
      const click = {
        path: window.location.pathname,
        selector: buildSelector(ancestor),
        element_text: elementText(ancestor),
        element_tag: ancestor.tagName.toLowerCase(),
        x_pct: Math.round((e.clientX / window.innerWidth) * 100),
        y_pct: Math.round((e.clientY / window.innerHeight) * 100),
        is_dead_click: false,
        is_rage_click: isRage,
        clicked_at: new Date().toISOString(),
        __pendingDeadId: deadCheckTimer,
      };
      clickBufferRef.current.push(click);
      if (clickBufferRef.current.length >= MAX_CLICK_BATCH) {
        void flushClicks();
      }
    };
    window.addEventListener("click", onClick, true);

    // Flush au unload
    const onUnload = () => {
      void flushEvents(true);
      void flushClicks(true);
    };
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);

    return () => {
      cancelled = true;
      stopFnRef.current?.();
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
      if (flushIntervalRef.current != null) window.clearInterval(flushIntervalRef.current);
      void flushEvents(true);
      void flushClicks(true);
      recorderStartedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // ─────────────────────────────────────────
  // Pageviews : à chaque changement de path
  // ─────────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined") return;

    // Flush durée page précédente
    const now = Date.now();
    const previousPath = lastPathRef.current;
    const durationMs = previousPath ? now - pageStartRef.current : null;

    void sendPageview(pathname, document.title, durationMs);
    pageStartRef.current = now;
    lastPathRef.current = pathname;
    if (sessionInfoRef.current) touchSession(sessionInfoRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, enabled]);

  // ─────────────────────────────────────────
  // Helpers d'envoi
  // ─────────────────────────────────────────
  async function initSession() {
    if (sessionInsertedRef.current) return;
    if (!sessionInfoRef.current || !visitorIdRef.current) return;
    sessionInsertedRef.current = true;
    try {
      await fetch("/api/analytics/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          sessionId: sessionInfoRef.current.id,
          visitorId: visitorIdRef.current,
          userAgent: navigator.userAgent,
          referrer: document.referrer || null,
          url: window.location.href,
        }),
      });
    } catch {}
  }

  async function flushEvents(isUnload = false) {
    if (!sessionInfoRef.current || !visitorIdRef.current) return;
    if (eventBufferRef.current.length === 0) return;
    const batch = eventBufferRef.current.splice(0, eventBufferRef.current.length);
    const body = JSON.stringify({
      sessionId: sessionInfoRef.current.id,
      visitorId: visitorIdRef.current,
      events: batch,
    });
    try {
      if (isUnload && navigator.sendBeacon) {
        // sendBeacon limit ~64 KB. Si le payload dépasse on retombe sur fetch.
        if (body.length < 60 * 1024) {
          navigator.sendBeacon(
            "/api/analytics/events",
            new Blob([body], { type: "application/json" }),
          );
          return;
        }
      }
      // ⚠️ PAS de keepalive:true ici — limite browser de 64 KB de body, qui
      // drop silencieusement les FullSnapshot rrweb (souvent 200-500 KB).
      // Bug auparavant : le snapshot initial n'arrivait jamais sur le serveur,
      // seulement les incrementals → replay vidéo blanc.
      await fetch("/api/analytics/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    } catch {
      // remettre les events au début pour réessayer ?
      // Non — ça risque de saturer en cas de perte réseau prolongée.
    }
  }

  async function flushClicks(isUnload = false) {
    if (!sessionInfoRef.current || !visitorIdRef.current) return;
    if (clickBufferRef.current.length === 0) return;
    const batch = clickBufferRef.current.splice(0, clickBufferRef.current.length);
    // strip __pendingDeadId
    const clean = batch.map((c) => {
      const o = { ...(c as Record<string, unknown>) };
      delete o.__pendingDeadId;
      return o;
    });
    const body = JSON.stringify({
      sessionId: sessionInfoRef.current.id,
      visitorId: visitorIdRef.current,
      clicks: clean,
    });
    try {
      if (isUnload && navigator.sendBeacon) {
        if (body.length < 60 * 1024) {
          navigator.sendBeacon(
            "/api/analytics/click",
            new Blob([body], { type: "application/json" }),
          );
          return;
        }
      }
      // Pas de keepalive:true (cf. flushEvents — limite 64 KB).
      await fetch("/api/analytics/click", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    } catch {}
  }

  async function sendPageview(path: string, title: string, durationMs: number | null) {
    if (!sessionInfoRef.current || !visitorIdRef.current) return;
    const body = JSON.stringify({
      sessionId: sessionInfoRef.current.id,
      visitorId: visitorIdRef.current,
      path,
      title,
      durationMs,
      url: window.location.href,
      referrer: document.referrer || null,
    });
    try {
      await fetch("/api/analytics/pageview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        keepalive: true,
        body,
      });
    } catch {}
  }

  return null;
}

// ─────────────────────────────────────────
// Helpers locaux
// ─────────────────────────────────────────
function looksLikeCreditCard(text: string): boolean {
  const digits = text.replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(digits)) return false;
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
