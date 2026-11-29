# Roadmap — Take a NOTE (MVP)

```
J0 Socle ─► J1 Comptes ─► J2 Notes web ─► J3 Organisation & partage ─► J4 Android + widgets ─► J5 Rappels ─► J6 Import/export & admin ─► J7 Mise en prod
```

| Jalon | Contenu | État |
|---|---|---|
| **J0 — Socle** | Squelette Next.js + TS, `/api/health`, config `/data`, Dockerfile, docker-compose, tests (Vitest), CI GitHub Actions (tests + image GHCR) | Fait (branche test) |
| **J1 — Comptes & sécurité** | Schéma SQLite, création du 1er compte = admin, connexion (Argon2), sessions web, 2FA TOTP facultative, jetons par appareil | À faire |
| **J2 — Notes (web)** | CRUD notes, éditeur TipTap (checklists, images, PJ 25 Mo sans exécutables), corbeille 30 j, historique 30 j, thèmes clair/sombre/auto | À faire |
| **J3 — Organisation & partage** | Dossiers, tags, épingles + couleurs, recherche plein texte, partage notes/dossiers (lecture/modif) | À faire |
| **J4 — Android & widgets** | Appli Kotlin, connexion + jeton, cache local + synchro, conflits (dernier gagne), 4 widgets Glance, MAJ obligatoire depuis le serveur, build APK en CI | À faire |
| **J5 — Rappels** | Rappels date/heure, récurrents, par todo, snooze ; alarmes locales Android ; annulation à la corbeille | À faire |
| **J6 — Import/export & admin** | Import Keep / Markdown, export MD+ZIP / PDF, panneau admin (comptes, disque, appareils, versions) | À faire |
| **J7 — Mise en prod** | APK embarqué dans l'image, Watchtower la nuit, README d'installation TrueNAS complet | À faire |
