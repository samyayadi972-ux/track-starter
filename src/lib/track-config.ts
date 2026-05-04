/**
 * Configuration centrale de Track. Toutes les valeurs env-driven.
 * Override via .env.local :
 *
 *   TRACK_SITE_NAME=monsite.com
 *   TRACK_RETENTION_DAYS=30
 *   TRACK_SAMPLE_RATE=1.0  (1.0 = 100%, 0.1 = 10%)
 *   TRACK_RECORD_REPLAY=1  (0 pour désactiver session replay rrweb)
 */

export const TRACK_CONFIG = {
  /** Nom du site affiché dans le header dashboard */
  siteName: process.env.NEXT_PUBLIC_TRACK_SITE_NAME ?? process.env.TRACK_SITE_NAME ?? "votre site",
  /** Combien de jours on garde les données avant purge auto */
  retentionDays: parseInt(process.env.TRACK_RETENTION_DAYS ?? "30", 10),
  /** Taux d'échantillonnage : 1.0 = 100% des sessions enregistrées, 0.1 = 10% */
  sampleRate: parseFloat(process.env.NEXT_PUBLIC_TRACK_SAMPLE_RATE ?? "1.0"),
  /** Activer/désactiver le session replay rrweb (lourd ~100KB JS lazy) */
  recordReplay:
    (process.env.NEXT_PUBLIC_TRACK_RECORD_REPLAY ?? "1") !== "0",
  /** Préfixe route admin (cosmétique — vrai préfixe = nom du dossier app/admin) */
  adminRoutePrefix: process.env.TRACK_ADMIN_ROUTE_PREFIX ?? "/admin",
} as const;
