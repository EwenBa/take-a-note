<p align="center">
  <img src="assets/logo.svg" width="120" alt="Logo Take a NOTE">
</p>

<h1 align="center">Take a NOTE</h1>

<p align="center">Serveur de prise de notes fait maison, auto-hébergé sur un homelab, avec une appli Android à widgets.</p>

---

## Ce que c'est

```
 GitHub Actions ──► GHCR (image privée : serveur + dernier APK)
                         │  Watchtower (MAJ auto, la nuit)
 [Navigateur] ─────────┐     ▼
                       ├──► [Take a NOTE — Next.js (API + web)] ──► /data
 [Appli Android Kotlin]┘            ▲                                ├ notes.db (SQLite)
   ├ 4 widgets Glance               │                                └ uploads/
   ├ rappels (alarmes locales)      │
   └ cache local + synchro ─────────┘
                LAN / WireGuard
```

- **Web** : éditeur riche (TipTap), dossiers, tags, épingles, recherche, partage, corbeille, historique, rappels, import/export.
- **Android** : appli Kotlin + 4 widgets d'écran d'accueil (épinglées, note/checklist, dossier, note rapide), hors-ligne.
- **Données** : tout dans un seul dossier `/data` → sauvegarde simple.
- **Accès** : LAN + WireGuard uniquement, rien d'exposé sur Internet.

Le détail complet est dans le [cahier des charges](docs/cahier-des-charges.md) et l'avancement dans la [roadmap](docs/roadmap.md).

## Structure du dépôt

| Dossier | Contenu |
|---|---|
| `server/` | Serveur Next.js + TypeScript (API + interface web) |
| `android/` | Appli Android Kotlin + widgets Jetpack Glance |
| `docs/` | Cahier des charges, roadmap |
| `assets/` | Logo et identité visuelle |
| `.github/workflows/` | CI : tests, image Docker, APK |

## Installation sur TrueNAS SCALE

> Disponible à partir du jalon 1. Les étapes définitives seront complétées au fil du développement.

1. Créer un jeton GitHub **en lecture seule** (`read:packages`) et se connecter au registre :
   `docker login ghcr.io -u EwenBa`
2. Copier `docker-compose.yml` sur le TrueNAS et adapter le chemin du volume `/data`.
3. `docker compose up -d`
4. Ouvrir `http://<ip-du-truenas>:3000` : le **premier compte créé devient l'admin**.
5. Installer l'APK depuis le serveur (lien dans l'interface web).

## Développement

- Les features sont développées sur la branche **`test`**, puis fusionnées dans `main`.
- Serveur : voir [`server/README.md`](server/README.md).

## Identité

| | |
|---|---|
| Logo | Signet corail : feuille blanche sur fond corail, signet noir |
| Couleurs | `#E5553A` icône · `#C73E25` accent · `#A8331D` texte d'accent · `#FCE6E0` fond doux · `#1C1B22` encre |
| Polices | Space Grotesk (logotype) · Inter (interface) |
