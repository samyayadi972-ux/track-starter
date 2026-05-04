"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ComposableMap,
  Geographies,
  Geography,
  Marker,
  ZoomableGroup,
} from "react-simple-maps";
import { geoCentroid } from "d3-geo";
import { ISO_COUNTRIES, m49ToAlpha2 } from "@/lib/iso-codes";
import { cn } from "@/lib/utils";

const TOPOJSON_URL = "/maps/world-110m.json";

type CountryData = {
  code: string; // ISO alpha-2
  sessions: number;
  visitors?: number;
};

type CityData = {
  lat: number;
  lng: number;
  city: string | null;
  country: string | null;
  sessions: number;
};

type Props = {
  countries: CountryData[];
  cities?: CityData[];
};

type GeoFeature = {
  rsmKey: string;
  id: string;
  properties: { name?: string };
};

type Tooltip = { x: number; y: number; name: string; sessions: number; alpha2: string } | null;

// Échelle ajustée : la couleur "0 session" reste bien visible sur fond blanc
// pour qu'on voie tous les pays (Espagne, Italie, Allemagne, etc.) même
// sans visiteurs.
const COLOR_SCALE = [
  "#d8cae9", // 0 sessions — gris-lavande contrasté sur blanc
  "#bfa3e0",
  "#a585ff",
  "#8b5cf6",
  "#7c4dff",
  "#6b3aff",
  "#5b2fd9",
  "#2e1664",
];

function colorForSessions(sessions: number, max: number): string {
  if (sessions === 0) return COLOR_SCALE[0];
  if (max <= 1) return COLOR_SCALE[3];
  // Échelle log pour gérer les ordres de grandeur
  const t = Math.log(sessions + 1) / Math.log(max + 1);
  const idx = Math.min(COLOR_SCALE.length - 1, Math.max(1, Math.round(t * (COLOR_SCALE.length - 1))));
  return COLOR_SCALE[idx];
}

export function VisitorsMap({ countries, cities = [] }: Props) {
  const [position, setPosition] = useState<{ coordinates: [number, number]; zoom: number }>({
    coordinates: [10, 30],
    zoom: 1,
  });
  const [tooltip, setTooltip] = useState<Tooltip>(null);
  const [cityTooltip, setCityTooltip] = useState<{
    x: number;
    y: number;
    city: string;
    sessions: number;
  } | null>(null);

  const maxCitySessions = useMemo(
    () => cities.reduce((acc, c) => Math.max(acc, c.sessions), 0),
    [cities],
  );

  // Index alpha-2 → sessions
  const byAlpha2 = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of countries) m.set(c.code.toUpperCase(), c.sessions);
    return m;
  }, [countries]);

  const maxSessions = useMemo(
    () => countries.reduce((acc, c) => Math.max(acc, c.sessions), 0),
    [countries],
  );

  const handleZoomIn = () => {
    if (position.zoom >= 8) return;
    setPosition((p) => ({ ...p, zoom: Math.min(8, p.zoom * 1.5) }));
  };
  const handleZoomOut = () => {
    if (position.zoom <= 1) return;
    setPosition((p) => ({ ...p, zoom: Math.max(1, p.zoom / 1.5) }));
  };
  const handleReset = () => setPosition({ coordinates: [10, 30], zoom: 1 });
  const handleZoomToEurope = () => setPosition({ coordinates: [10, 50], zoom: 4 });

  return (
    <div className="relative w-full">
      <ComposableMap
        projection="geoMercator"
        projectionConfig={{ scale: 140 }}
        width={980}
        height={500}
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        <ZoomableGroup
          zoom={position.zoom}
          center={position.coordinates}
          onMoveEnd={(p) => setPosition(p)}
          minZoom={1}
          maxZoom={8}
        >
          <Geographies geography={TOPOJSON_URL}>
            {({ geographies }: { geographies: GeoFeature[] }) =>
              geographies.map((geo) => {
                const alpha2 = m49ToAlpha2(geo.id);
                const sessions = alpha2 ? byAlpha2.get(alpha2) ?? 0 : 0;
                const fill = colorForSessions(sessions, maxSessions);
                return (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    style={{
                      default: {
                        fill,
                        stroke: "rgba(26,20,40,0.55)",
                        strokeWidth: 0.6,
                        outline: "none",
                      },
                      hover: {
                        fill: sessions > 0 ? "#5b2fd9" : "#a585ff",
                        stroke: "rgba(26,20,40,0.8)",
                        strokeWidth: 0.8,
                        outline: "none",
                        cursor: sessions > 0 ? "pointer" : "default",
                      },
                      pressed: {
                        fill: "#2e1664",
                        outline: "none",
                      },
                    }}
                    onMouseEnter={(e) => {
                      if (!alpha2) return;
                      const rect = (e.currentTarget as SVGElement).ownerSVGElement?.getBoundingClientRect();
                      const containerRect = (e.currentTarget as SVGElement)
                        .closest(".visitors-map-container")
                        ?.getBoundingClientRect();
                      if (!rect || !containerRect) return;
                      setTooltip({
                        x: e.clientX - containerRect.left + 12,
                        y: e.clientY - containerRect.top + 12,
                        name: ISO_COUNTRIES[alpha2]?.name ?? alpha2,
                        sessions,
                        alpha2,
                      });
                    }}
                    onMouseMove={(e) => {
                      if (!tooltip) return;
                      const containerRect = (e.currentTarget as SVGElement)
                        .closest(".visitors-map-container")
                        ?.getBoundingClientRect();
                      if (!containerRect) return;
                      setTooltip({
                        ...tooltip,
                        x: e.clientX - containerRect.left + 12,
                        y: e.clientY - containerRect.top + 12,
                      });
                    }}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      if (!alpha2 || sessions === 0) return;
                      window.location.href = `/admin/analytics/sessions?country=${alpha2}`;
                    }}
                  />
                );
              })
            }
          </Geographies>

          {/* Bulles aux centroïdes des pays — affichées seulement quand on est dézoomé */}
          {position.zoom < 3 && (
            <Geographies geography={TOPOJSON_URL}>
              {({ geographies }: { geographies: GeoFeature[] }) =>
                geographies
                  .filter((geo) => {
                    const alpha2 = m49ToAlpha2(geo.id);
                    return alpha2 && (byAlpha2.get(alpha2) ?? 0) > 0;
                  })
                  .map((geo) => {
                    const alpha2 = m49ToAlpha2(geo.id)!;
                    const sessions = byAlpha2.get(alpha2)!;
                    const centroid = geoCentroid(geo as never) as [number, number];
                    const r = Math.max(2, Math.min(18, Math.sqrt(sessions) * 2));
                    return (
                      <Marker key={geo.rsmKey} coordinates={centroid}>
                        <circle
                          r={r}
                          fill="#ee7c3a"
                          fillOpacity={0.45}
                          stroke="#7c4dff"
                          strokeWidth={1.2}
                          style={{ pointerEvents: "none" }}
                        />
                      </Marker>
                    );
                  })
              }
            </Geographies>
          )}

          {/* Points par ville (lat/lng exacts via headers Vercel) */}
          {cities.map((c, i) => {
            // Échelle log + bornes serrées pour éviter les pastilles énormes
            const intensity = maxCitySessions > 0
              ? Math.log(c.sessions + 1) / Math.log(maxCitySessions + 1)
              : 0;
            const baseR = 1.8 + intensity * 4.2; // 1.8 → 6 px max
            const r = baseR / Math.sqrt(position.zoom); // moins agressif que /zoom
            const strokeWidth = 0.8 / Math.sqrt(position.zoom);
            return (
              <Marker key={`${c.lat}-${c.lng}-${i}`} coordinates={[c.lng, c.lat]}>
                <circle
                  r={r}
                  fill="#ee7c3a"
                  fillOpacity={0.9}
                  stroke="#ffffff"
                  strokeWidth={strokeWidth}
                  style={{ cursor: "pointer", pointerEvents: "all" }}
                  onMouseEnter={(e) => {
                    const containerRect = (e.currentTarget as SVGElement)
                      .closest(".visitors-map-container")
                      ?.getBoundingClientRect();
                    if (!containerRect) return;
                    setCityTooltip({
                      x: e.clientX - containerRect.left + 12,
                      y: e.clientY - containerRect.top + 12,
                      city: c.city ?? `${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}`,
                      sessions: c.sessions,
                    });
                  }}
                  onMouseMove={(e) => {
                    const containerRect = (e.currentTarget as SVGElement)
                      .closest(".visitors-map-container")
                      ?.getBoundingClientRect();
                    if (!containerRect || !cityTooltip) return;
                    setCityTooltip({
                      ...cityTooltip,
                      x: e.clientX - containerRect.left + 12,
                      y: e.clientY - containerRect.top + 12,
                    });
                  }}
                  onMouseLeave={() => setCityTooltip(null)}
                />
              </Marker>
            );
          })}
        </ZoomableGroup>
      </ComposableMap>

      {/* Tooltip pays */}
      {tooltip && !cityTooltip && (
        <div
          className="absolute pointer-events-none z-10 px-3 py-2 rounded-lg bg-white border border-border-subtle shadow-md text-xs"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <div className="font-medium text-fg-primary">{tooltip.name}</div>
          <div className="text-fg-secondary font-mono mt-0.5">
            {tooltip.sessions.toLocaleString("fr-FR")} session{tooltip.sessions > 1 ? "s" : ""}
          </div>
          {tooltip.sessions > 0 && (
            <div className="text-[10px] text-accent-brand mt-1">Cliquer pour filtrer →</div>
          )}
        </div>
      )}

      {/* Tooltip ville (prioritaire sur le tooltip pays) */}
      {cityTooltip && (
        <div
          className="absolute pointer-events-none z-10 px-3 py-2 rounded-lg bg-white border border-accent-brand shadow-md text-xs"
          style={{ left: cityTooltip.x, top: cityTooltip.y }}
        >
          <div className="text-[9px] text-fg-tertiary uppercase tracking-widest font-mono">Ville</div>
          <div className="font-medium text-fg-primary">{cityTooltip.city}</div>
          <div className="text-fg-secondary font-mono mt-0.5">
            {cityTooltip.sessions.toLocaleString("fr-FR")} session{cityTooltip.sessions > 1 ? "s" : ""}
          </div>
        </div>
      )}

      {/* Contrôles zoom */}
      <div className="absolute bottom-3 right-3 flex flex-col gap-1.5 bg-white/95 border border-border-subtle rounded-lg p-1 shadow-sm">
        <button
          onClick={handleZoomIn}
          className="size-8 flex items-center justify-center rounded-md text-fg-secondary hover:bg-bg-raised hover:text-fg-primary text-base font-medium"
          aria-label="Zoom +"
        >
          +
        </button>
        <button
          onClick={handleZoomOut}
          className="size-8 flex items-center justify-center rounded-md text-fg-secondary hover:bg-bg-raised hover:text-fg-primary text-base font-medium"
          aria-label="Zoom −"
        >
          −
        </button>
        <button
          onClick={handleReset}
          className="size-8 flex items-center justify-center rounded-md text-fg-secondary hover:bg-bg-raised hover:text-fg-primary text-xs"
          aria-label="Reset"
          title="Vue mondiale"
        >
          ⟲
        </button>
      </div>

      {/* Bouton Europe */}
      <div className="absolute top-3 left-3">
        <button
          onClick={handleZoomToEurope}
          className="px-3 py-1.5 rounded-md bg-white/95 border border-border-subtle text-xs text-fg-secondary hover:text-fg-primary hover:border-accent-brand shadow-sm"
        >
          🇪🇺 Vue Europe
        </button>
      </div>

      {/* Légende */}
      <div className="absolute bottom-3 left-3 bg-white/95 border border-border-subtle rounded-lg px-3 py-2 shadow-sm">
        <div className="text-[10px] text-fg-tertiary uppercase tracking-widest font-mono mb-1.5">
          Sessions
        </div>
        <div className="flex items-center gap-1">
          {COLOR_SCALE.slice(0, 7).map((c) => (
            <div
              key={c}
              className="size-3 rounded-sm border border-black/10"
              style={{ background: c }}
            />
          ))}
        </div>
        <div className="flex items-center justify-between text-[9px] text-fg-tertiary font-mono mt-1">
          <span>0</span>
          <span>{maxSessions}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Sidebar Top pays — petit composant côte-à-côte avec la map.
 */
export function TopCountriesList({ countries }: { countries: CountryData[] }) {
  const max = countries.reduce((a, c) => Math.max(a, c.sessions), 0);
  if (countries.length === 0) {
    return <p className="text-xs text-fg-tertiary italic">Aucun pays détecté pour l&apos;instant.</p>;
  }
  return (
    <ul className="flex flex-col gap-2 text-xs">
      {countries.slice(0, 12).map((c) => {
        const widthPct = max > 0 ? (c.sessions / max) * 100 : 0;
        const name = ISO_COUNTRIES[c.code.toUpperCase()]?.name ?? c.code;
        return (
          <li key={c.code}>
            <Link
              href={`/admin/analytics/sessions?country=${c.code}`}
              className="block group"
            >
              <div className="flex items-baseline justify-between gap-2 mb-0.5">
                <span className="text-fg-primary group-hover:text-accent-brand truncate">
                  {name}
                </span>
                <span className="font-mono text-fg-secondary tabular-nums shrink-0">
                  {c.sessions}
                </span>
              </div>
              <div className="h-1 bg-bg-elevated rounded-full overflow-hidden">
                <div
                  className={cn(
                    "h-full bg-accent-brand transition-all",
                    "group-hover:bg-accent-deep",
                  )}
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Top villes — liste à barres horizontales orange (cohérent avec les dots).
 */
export function TopCitiesList({ cities }: { cities: CityData[] }) {
  const sorted = [...cities].sort((a, b) => b.sessions - a.sessions);
  const max = sorted.reduce((a, c) => Math.max(a, c.sessions), 0);
  if (sorted.length === 0) {
    return (
      <p className="text-xs text-fg-tertiary italic">
        Aucune ville détectée pour l&apos;instant. Les nouvelles sessions arrivent avec
        leurs coordonnées dès le prochain visiteur.
      </p>
    );
  }
  return (
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs">
      {sorted.slice(0, 14).map((c, i) => {
        const widthPct = max > 0 ? (c.sessions / max) * 100 : 0;
        const cityName = c.city ?? `${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}`;
        const country = c.country ?? "—";
        return (
          <li key={`${c.lat}-${c.lng}-${i}`} className="block">
            <div className="flex items-baseline justify-between gap-2 mb-0.5">
              <span className="text-fg-primary truncate">
                {cityName}
                <span className="ml-1.5 text-[10px] text-fg-tertiary font-mono">
                  {country}
                </span>
              </span>
              <span className="font-mono text-fg-secondary tabular-nums shrink-0">
                {c.sessions}
              </span>
            </div>
            <div className="h-1 bg-bg-elevated rounded-full overflow-hidden">
              <div
                className="h-full bg-copper transition-all"
                style={{ width: `${widthPct}%`, background: "#ee7c3a" }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
