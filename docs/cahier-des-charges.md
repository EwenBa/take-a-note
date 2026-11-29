# Cahier des charges — Take a NOTE

**v1.0 — validée le 29/11/2026.** Version éditable : [Doc Claude](https://claude.ai/artifact/7AkmsRzEmsfwDjgPLaTSZi) · maquettes : [canvas des logos](https://claude.ai/artifact/RWimMcrofPEoSH9QmWReWs).

## 1. Résumé

Serveur de prise de notes **fait maison**, auto-hébergé en Docker sur le TrueNAS SCALE (192.168.1.20). Notes en éditeur riche (images, pièces jointes), organisées en dossiers, tags et épingles, partageables entre comptes (notes ou dossiers entiers), avec import/export et rappels. Accessible depuis un navigateur et une appli Android avec 4 widgets d'écran d'accueil, mise à jour depuis le serveur lui-même. Accès LAN + WireGuard uniquement. Toutes les données dans un seul dossier.

## 2. Contexte & objectifs

- Centraliser ses notes sur son homelab plutôt que sur un SaaS.
- Consulter / créer une note sans ouvrir d'appli, depuis l'écran d'accueil du téléphone.
- Contenu : un mélange de tout (pense-bêtes, todos, docs, idées…).
- Partager des notes avec ses proches. Inspiration : Keep, Notion, Obsidian.

## 3. Utilisateurs & rôles

| Rôle | Qui | Droits |
|---|---|---|
| Admin | Le 1er compte créé — non supprimable | Ses notes + panneau admin |
| Utilisateur | Famille / proches | Ses notes, partage, notes et dossiers partagés avec lui |

**Panneau admin** : comptes (créer, désactiver/réactiver, réinitialiser le mot de passe) · espace disque (total et par compte) · appareils connectés par compte avec révocation · version serveur/APK + alerte de MAJ.

Règles : pas d'inscription libre (seul l'admin crée les comptes) · l'admin ne voit pas les notes privées des autres · pas de quotas, pas de journal d'activité.

## 4. Fonctionnalités (toutes MVP)

| Fonction | Description |
|---|---|
| Interface web | Créer, lire, éditer, supprimer des notes |
| Éditeur riche | WYSIWYG (TipTap), checklists, images, pièces jointes |
| Dossiers | Arborescence de dossiers |
| Tags | Plusieurs tags par note, filtre par tag |
| Épingles + couleurs | Notes épinglées en haut, couleur par note |
| Recherche plein texte | Dans le contenu de toutes ses notes |
| Partage de notes | Lecture ou modification, au choix |
| Partage de dossiers | Dossier entier (notes présentes et futures), lecture ou modification |
| Rappels | Date/heure unique, récurrents (jour/semaine/mois), par élément de todo, snooze (+10 min / +1 h / demain) |
| Corbeille | Toute suppression y passe, vidée au bout de 30 jours |
| Historique | Versions restaurables pendant 30 jours |
| Import | Google Keep (Takeout .zip), Markdown / dossier Obsidian |
| Export | Markdown + ZIP (avec images/PJ), PDF d'une note |
| Comptes | Créés par l'admin |
| Thèmes | Clair, sombre, automatique |
| Appli Android | Consultation / édition, hors-ligne avec synchro |
| MAJ appli | Obligatoire quand le serveur change de version, APK servi par le serveur |
| Widgets | Notes épinglées · Note/checklist (todos cochables) · Dossier · Note rapide (« + ») ; toucher une note ouvre l'appli |

## 5. Interface & identité

- Thèmes clair / sombre / auto, web et Android.
- Widgets : rafraîchis immédiatement pour ses propres modifs, au plus tard toutes les 15 min pour celles des autres (ou à l'ouverture de l'appli).
- Notifications de rappel avec boutons de report.

| Élément | Choix |
|---|---|
| Logo | Signet corail (A × B) — `assets/logo.svg` |
| Couleurs | `#E5553A` icône · `#C73E25` accent (texte blanc) · `#A8331D` texte d'accent · `#FCE6E0` fond doux · `#1C1B22` encre |
| Polices | Space Grotesk (logotype « Take a **NOTE** ») · Inter (interface) |

## 6. Architecture technique

| Brique | Choix |
|---|---|
| Serveur (API + web) | Next.js + TypeScript |
| Éditeur | TipTap |
| BDD | SQLite — `/data/notes.db` |
| Fichiers | `/data/uploads/` |
| Android | Kotlin + Jetpack Glance |
| Rappels | Stockés serveur, alarmes programmées en local sur le téléphone (sans Firebase) |
| Synchro | Cache local, synchro au retour du réseau + toutes les 15 min |
| Conflits | Le dernier enregistrement gagne, l'autre version reste dans l'historique |
| Distribution APK | APK embarqué dans l'image Docker, servi par le serveur |

## 7. Hébergement & déploiement

- Docker (compose) sur TrueNAS SCALE, volume unique `/data`.
- Pas de sauvegarde pour l'instant (dossier unique prévu pour en ajouter une).
- Accès LAN + WireGuard Easy.
- Dépôt privé `EwenBa/take-a-note`, features sur la branche `test`.
- GitHub Actions : tests, build APK, image Docker sur GHCR (privée).
- TrueNAS → GHCR avec un jeton en lecture seule ; MAJ auto par Watchtower, la nuit.

## 8. Sécurité

- Mot de passe haché (Argon2), 2FA TOTP facultative.
- Jeton par appareil Android, révocable.
- PJ : 25 Mo max, exécutables refusés.

## 9. Cas limites

- Serveur injoignable → l'appli continue en local ; les rappels sonnent quand même.
- Conflit → la plus récente gagne, l'autre en historique.
- Note partagée supprimée → disparaît pour tous, va dans la corbeille du propriétaire seulement.
- Compte désactivé → ses partages disparaissent ; réactivé → tout revient.
- Rappel sur note partagée → seul son auteur est notifié.
- Note à la corbeille → ses rappels sont annulés.
- Appli plus ancienne que le serveur → bloquée jusqu'à la MAJ.
- Fichier > 25 Mo ou exécutable → refusé avec un message.

## 10. Qualité

- Tests automatiques via GitHub Actions.
- README d'installation (TrueNAS, premier compte admin, APK).
