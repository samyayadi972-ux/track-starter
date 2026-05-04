# track-starter

Analytics dashboard admin pour app Next.js 16 — sessions, replays vidéo, heatmaps, top boutons, carte visiteurs. Extrait de fbg-prep.com.

## Ce que tu obtiens (vue admin uniquement)

- **Vue d'ensemble** : sessions, visiteurs uniques, durée moyenne, bounce rate, rage-clicks
- **Liste sessions** avec filtres pays/source/device
- **Replay vidéo** de chaque session (rrweb) — pixel-parfait
- **Heatmap clics** overlay sur screenshot de chaque page
- **Top boutons** cliqués (avec rage-detect)
- **Carte du monde plate** — top pays + top villes des visiteurs
- **Cleanup auto** des données > N jours (config)

## Stack

- Next.js 16 App Router
- Tailwind CSS v4
- Postgres via `@neondatabase/serverless`
- Vercel Blob (chunks rrweb)
- rrweb (recorder + player)
- react-simple-maps + topojson-client (carte plate)

## Pré-requis

1. Compte Vercel
2. DB Postgres (Neon recommandé)
3. Vercel Blob store

## Installation dans un projet Next.js existant

```bash
git clone https://github.com/[ton-user]/track-starter.git /tmp/track
cd /chemin/vers/ton-projet

cp /tmp/track/src/lib/{analytics-db,analytics-utils,track-config}.ts src/lib/
cp /tmp/track/src/lib/{db,admin-auth}.ts src/lib/   # si pas déjà
cp -r /tmp/track/src/components/analytics src/components/
cp -r /tmp/track/src/app/admin src/app/             # ou merge avec ton admin
cp -r /tmp/track/src/app/api/analytics src/app/api/
cp -r /tmp/track/src/app/api/admin src/app/api/     # ou merge
```

Installer les deps :

```bash
npm install --legacy-peer-deps \
  @neondatabase/serverless @vercel/blob \
  rrweb rrweb-player react-simple-maps topojson-client \
  d3-geo lucide-react

npm install --save-dev @types/react-simple-maps @types/topojson-client @types/d3-geo
```

Variables d'env : voir `.env.example`.

## Activer le recorder côté public

Dans ton `src/app/layout.tsx`, ajoute le composant `AnalyticsRecorder` à la fin du body :

```tsx
import { AnalyticsRecorder } from "@/components/analytics/recorder";
// ...
<body>
  {children}
  <AnalyticsRecorder />
</body>
```

## Personnalisation

- **Nom du site** : `NEXT_PUBLIC_TRACK_SITE_NAME` (affiché dans header dashboard)
- **Couleur** : utilise CSS var `--color-accent-brand` de Tailwind v4 — définis-la dans ton `globals.css`
- **Rétention** : `TRACK_RETENTION_DAYS` (default 30)
- **Sample rate** : `NEXT_PUBLIC_TRACK_SAMPLE_RATE` (default 1.0)
- **Désactiver replay** : `NEXT_PUBLIC_TRACK_RECORD_REPLAY=0` (garde pageviews + clicks seulement)

## Cleanup automatique

Endpoint `POST /api/admin/analytics/cleanup` à appeler en cron Vercel :

```ts
// vercel.json
{
  "crons": [
    { "path": "/api/admin/analytics/cleanup", "schedule": "0 3 * * *" }
  ]
}
```

## Architecture

```
src/
├── lib/
│   ├── analytics-db.ts      # 3 tables Postgres + ensureAnalyticsSchema()
│   ├── analytics-utils.ts   # IP geoloc, user-agent parser
│   ├── track-config.ts      # config env-driven
│   ├── db.ts                # @neondatabase/serverless
│   └── admin-auth.ts        # cookie httpOnly + ADMIN_PASSWORD
├── components/analytics/
│   ├── recorder.tsx         # client : pageviews + clicks + rrweb chunks
│   └── visitors-map.tsx     # carte plate + listes top pays/villes
└── app/
    ├── admin/
    │   ├── login/
    │   └── analytics/
    │       ├── page.tsx              # vue d'ensemble
    │       ├── sessions/
    │       ├── heatmaps/
    │       └── clicks/
    └── api/
        ├── analytics/                # public ingest (pas d'auth)
        │   ├── pageview/
        │   ├── click/
        │   ├── events/   # rrweb chunks
        │   └── session/
        └── admin/analytics/          # admin protégé
            ├── stats/
            ├── sessions/
            └── cleanup/
```

## Limitations

- Auth = un seul mot de passe (à remplacer par NextAuth/Clerk si multi-utilisateurs)
- Pas de funnel analysis ni A/B test (juste raw data)
- Pas de respect explicite du DNT (Do Not Track) — à wrapper si conformité stricte
- Pas de bannière cookie native (à intégrer avec ta solution existante)

## Licence

MIT.
