# Roadmap — Take a NOTE

Le MVP complet du cahier des charges v1.0 a été développé d'un bloc sur la branche `test` (29/11/2026), pour validation.

| Partie | Contenu | État |
|---|---|---|
| Socle | Next.js + TS, `/api/health`, dossier unique `/data`, Docker, CI | Fait |
| Comptes & sécurité | 1er compte = admin, Argon2, sessions web, 2FA TOTP facultative, jetons d'appareil, anti brute-force | Fait |
| Notes (web) | Éditeur TipTap (checklists, images, PJ 25 Mo sans exécutables), corbeille 30 j, historique 30 j, thèmes | Fait |
| Organisation & partage | Dossiers, tags, épingles + couleurs, recherche plein texte, partage notes / dossiers (lecture / modif) | Fait |
| Android & widgets | Appli Kotlin, cache hors-ligne + synchro, 4 widgets, MAJ obligatoire, APK compilé par la CI | Fait — **à tester sur téléphone** |
| Rappels | Date / heure, récurrents, par todo, report, alarmes locales, annulés à la corbeille | Fait — **à tester sur téléphone** |
| Import / export & admin | Import Keep / Markdown, export MD + ZIP, PDF (impression), panneau admin | Fait |
| Mise en prod | APK embarqué dans l'image, Watchtower la nuit, README d'installation | Fait — clé de signature à configurer |

## À valider par Ewen

- Installation sur le TrueNAS (`docker-compose.yml`) et création du compte admin.
- Appli Android sur le Galaxy S23+ : connexion, hors-ligne, widgets, rappels, mise à jour.
- Fusion `test` → `main` (déclenche la publication de l'image sur GHCR).

## Limites connues du MVP

- L'appli Android édite les notes texte + checklists ; les notes riches (images, titres, code) se modifient sur le web.
- Export PDF : via la fenêtre d'impression du navigateur (« Enregistrer au format PDF »).
- L'alerte « mise à jour disponible » du panneau admin compare l'APK servi aux versions des téléphones (le serveur se met à jour lui-même via Watchtower).
