"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";

const RANGES = [
  { id: "24h", label: "24 h" },
  { id: "7d", label: "7 j" },
  { id: "30d", label: "30 j" },
] as const;

export function AnalyticsRangeSelector({ current }: { current: "24h" | "7d" | "30d" }) {
  return (
    <div className="inline-flex items-center gap-0.5 p-0.5 bg-bg-elevated border border-border-subtle rounded-lg">
      {RANGES.map((r) => (
        <Link
          key={r.id}
          href={`?range=${r.id}`}
          className={cn(
            "px-3 py-1.5 text-xs font-mono rounded-md transition-colors",
            current === r.id
              ? "bg-white text-fg-primary shadow-sm"
              : "text-fg-secondary hover:text-fg-primary",
          )}
        >
          {r.label}
        </Link>
      ))}
    </div>
  );
}
