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
| `PORT` | `3000` | Port HTTP |

## Routes

| Route | Rôle |
|---|---|
| `GET /api/health` | État du serveur : version, dossier de données accessible en écriture |

## Image Docker

```bash
docker build -t take-a-note ./server
docker run -p 3000:3000 -v "$PWD/data:/data" take-a-note
```
