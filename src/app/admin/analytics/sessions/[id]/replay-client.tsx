"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  chunks: string[];
};

export function ReplayPlayer({ chunks }: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<unknown>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "empty">("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (chunks.length === 0) {
      setStatus("empty");
      return;
    }
    let cancelled = false;

    (async () => {
      try {
        // Charge tous les chunks JSON et concatène les events rrweb
        const all: unknown[] = [];
        for (const url of chunks) {
          const r = await fetch(url);
          if (!r.ok) continue;
          const arr = (await r.json()) as unknown[];
          if (Array.isArray(arr)) all.push(...arr);
        }
        if (cancelled) return;
        if (all.length === 0) {
          setStatus("empty");
          return;
        }

        const RrwebPlayer = (await import("rrweb-player")).default;
        // Charge le CSS du player dynamiquement (CDN, mis en cache)
        if (!document.querySelector("link[data-rrweb-css]")) {
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.dataset.rrwebCss = "1";
          link.href = "https://cdn.jsdelivr.net/npm/rrweb-player@latest/dist/style.css";
          document.head.appendChild(link);
        }

        if (cancelled || !containerRef.current || !wrapperRef.current) return;

        // ⚠️ IMPORTANT : on lit clientWidth APRÈS que le container soit visible
        // (le bug précédent : container display:none → clientWidth=0 → player monté à width 0)
        // On utilise wrapperRef qui est toujours visible.
        const width = Math.max(320, wrapperRef.current.clientWidth);
        const height = Math.max(400, Math.round(width * 0.56));

        // Détruit l'ancien player s'il existe
        const prev = playerRef.current as { $destroy?: () => void } | null;
        if (prev && typeof prev.$destroy === "function") prev.$destroy();

        playerRef.current = new RrwebPlayer({
          target: containerRef.current,
          props: {
            events: all as never[],
            width,
            height,
            // autoPlay true → la 1ère frame se rend immédiatement
            // (sinon zone blanche tant que l'utilisateur clique pas play)
            autoPlay: true,
            speedOption: [1, 2, 4, 8],
            showController: true,
            skipInactive: true,
          },
        });

        setStatus("ready");
      } catch (err) {
        console.error("[replay] failed", err);
        setErrorMsg(String(err));
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
      const player = playerRef.current as { $destroy?: () => void } | null;
      if (player && typeof player.$destroy === "function") player.$destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={wrapperRef} className="w-full relative" style={{ minHeight: 400 }}>
      {/* Container du player TOUJOURS visible, dimensionnel */}
      <div ref={containerRef} className="w-full overflow-hidden rounded-lg" />

      {/* Overlays absolus pour les états — n'affectent pas le sizing */}
      {status === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center text-fg-tertiary bg-bg-elevated/40 rounded-lg">
          Chargement du replay…
        </div>
      )}
      {status === "empty" && (
        <div className="absolute inset-0 flex items-center justify-center text-fg-tertiary bg-bg-elevated/40 rounded-lg">
          Aucun événement enregistré pour cette session.
        </div>
      )}
      {status === "error" && (
        <div className="absolute inset-0 flex items-center justify-center text-red-600 text-sm p-4 bg-red-50/80 rounded-lg">
          Erreur de lecture : {errorMsg ?? "inconnue"}
        </div>
      )}
    </div>
  );
}
