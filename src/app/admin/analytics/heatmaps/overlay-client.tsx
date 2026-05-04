"use client";

import { useEffect, useRef, useState } from "react";

type Click = { x: number; y: number; n: number };

type Props = {
  src: string;
  clicks: Click[];
};

export function HeatmapOverlay({ src, clicks }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeReady, setIframeReady] = useState(false);
  const [iframeHeight, setIframeHeight] = useState<number>(800);

  // Recalcule la hauteur de l'iframe au load (essaie de matcher la doc)
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === iframeRef.current?.contentWindow && typeof e.data === "object" && e.data?.type === "fbg-iframe-height") {
        setIframeHeight(Math.max(800, Math.min(8000, Number(e.data.height) || 800)));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const maxN = Math.max(1, ...clicks.map((c) => c.n));

  return (
    <div ref={containerRef} className="relative w-full overflow-hidden rounded-lg border border-border-subtle">
      <iframe
        ref={iframeRef}
        src={src}
        title={`Heatmap preview: ${src}`}
        className="w-full block"
        style={{ height: `${iframeHeight}px`, pointerEvents: "none" }}
        onLoad={() => setIframeReady(true)}
        sandbox="allow-same-origin allow-scripts"
      />
      {/* Overlay des points de clics */}
      {iframeReady && (
        <div className="absolute inset-0 pointer-events-none">
          {clicks.map((c, i) => {
            const intensity = Math.min(1, c.n / maxN);
            const size = 24 + intensity * 56; // 24-80 px
            const opacity = 0.25 + intensity * 0.55;
            return (
              <div
                key={i}
                title={`${c.n} clic${c.n > 1 ? "s" : ""}`}
                className="absolute rounded-full"
                style={{
                  left: `calc(${c.x}% - ${size / 2}px)`,
                  top: `${c.y}%`, // approximation : on utilise % du viewport, pas de la page
                  width: size,
                  height: size,
                  background: `radial-gradient(circle, rgba(238,124,58,${opacity}) 0%, rgba(238,124,58,0) 70%)`,
                  mixBlendMode: "multiply",
                }}
              />
            );
          })}
        </div>
      )}
      <div className="absolute top-2 right-2 px-2 py-1 rounded-md bg-white/90 border border-border-subtle text-[10px] text-fg-tertiary font-mono backdrop-blur">
        ⓘ Heatmap basée sur la position viewport au clic — précision ~viewport, pas pixel-perfect
      </div>
    </div>
  );
}
