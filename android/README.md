# Take a NOTE — appli Android

Kotlin + Jetpack Compose, widgets **Jetpack Glance**. Package : `fr.ewenbarot.takeanote`.

## Ce que fait l'appli

| Fonction | Détail |
|---|---|
| Connexion | Adresse du serveur + identifiant + mot de passe (+ code 2FA si activé). Le serveur donne un **jeton d'appareil** révocable. |
| Hors-ligne | Toutes les notes sont gardées en cache. Les modifications faites sans réseau partent dès que le réseau revient. |
| Synchro | Toutes les 15 min (minimum Android) + à chaque ouverture + juste après une modification. |
| Édition | Les notes **texte + checklists** s'éditent dans l'appli. Les notes riches (images, titres, code…) s'affichent, leurs cases se cochent, et se modifient sur le web. |
| Widgets | **Épinglées**, **Note / checklist** (cases cochables depuis l'écran d'accueil), **Dossier**, **Note rapide**. Toucher une note ouvre l'appli. |
| Rappels | Programmés en **alarmes locales** : ils sonnent même hors-ligne. Notification avec +10 min / +1 h / Demain / Fait. |
| Mise à jour | Obligatoire quand le serveur a une version plus récente : l'APK est téléchargé **depuis le serveur**. |
| Thème | Suit le réglage du compte (auto / clair / sombre). |

## Compilation

Faite par GitHub Actions (`.github/workflows/ci.yml`) : tests unitaires puis `assembleRelease`.
Le numéro de version = numéro du build CI (`APP_VERSION_CODE`).

En local (Android Studio ou Gradle 8.11 + JDK 17) :

```bash
cd android
gradle testReleaseUnitTest assembleRelease
```

## Clé de signature (important)

Android n'installe une mise à jour **que si elle est signée avec la même clé** que l'appli installée.
La CI lit la clé dans les secrets du dépôt :

| Secret | Contenu |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | le fichier `.jks` encodé en base64 |
| `ANDROID_KEYSTORE_PASSWORD` | son mot de passe (clé et magasin) |

Alias attendu : `takeanote`. Sans ces secrets, la CI signe avec une clé jetable (OK pour un premier essai, mais la mise à jour suivante ne s'installera pas par-dessus).

```bash
keytool -genkeypair -keystore take-a-note.jks -alias takeanote -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 take-a-note.jks | gh secret set ANDROID_KEYSTORE_BASE64 -R EwenBa/take-a-note
gh secret set ANDROID_KEYSTORE_PASSWORD -R EwenBa/take-a-note
```

Garde le `.jks` en lieu sûr (Passbolt…) : le perdre oblige à désinstaller / réinstaller l'appli.
