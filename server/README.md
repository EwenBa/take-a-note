# Take a NOTE — serveur

Next.js 16 + TypeScript : API et interface web.

## Lancer en local

```bash
cd server
npm install
npm run dev          # http://localhost:3000
```

Les données sont écrites dans `./data` (variable `DATA_DIR`).

## Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm test` | Tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run typecheck` | Vérification TypeScript |
| `npm run build` | Build de production (sortie `standalone`) |

## Variables d'environnement

| Variable | Défaut | Rôle |
|---|---|---|
| `DATA_DIR` | `./data` (`/data` en Docker) | Dossier unique des données (`notes.db`, `uploads/`) |
| `APP_VERSION` | version de `package.json` | Version affichée par `/api/health` (le SHA du commit dans l'image) |
| `APK_DIR` | `./apk` (`/app/apk` en Docker) | APK Android servi aux téléphones + `version.json` |
| `PORT` | `3000` | Port HTTP |

## API (principales routes)

| Route | Rôle |
|---|---|
| `GET /api/health` | État du serveur |
| `/api/auth/*` | `status`, `setup` (1er compte = admin), `login` (cookie web ou jeton d'appareil), `logout`, `totp` (2FA) |
| `/api/notes`, `/api/notes/:id` | Liste / création / modification / corbeille ; `restore`, `forever`, `versions` |
| `/api/folders`, `/api/tags`, `/api/shares` | Organisation et partage |
| `/api/reminders` | Rappels (snooze, done) |
| `/api/files` | Images et pièces jointes (25 Mo, exécutables refusés) |
| `/api/sync` | Tout l'état de l'utilisateur en un appel (appli Android) |
| `/api/import`, `/api/export` | Import Keep / Markdown, export Markdown + ZIP |
| `/api/admin/*` | Comptes, espace disque, appareils |
| `/api/app/version`, `/api/app/apk` | Mise à jour de l'appli Android |

Une appli Android plus ancienne que l'APK servi reçoit `426` (mise à jour obligatoire).

## Image Docker

```bash
docker build -t take-a-note ./server
docker run -p 3000:3000 -v "$PWD/data:/data" take-a-note
```
