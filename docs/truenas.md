# Installer Take a NOTE en Custom App TrueNAS SCALE

Testé pour TrueNAS 24.10+ (applications Docker). L'image est privée sur GHCR :

| Tag | Publié depuis | Usage |
|---|---|---|
| `ghcr.io/ewenba/take-a-note:test` | branche `test` | validation |
| `ghcr.io/ewenba/take-a-note:latest` | branche `main` | production |

Le conteneur tourne avec l'UID/GID **568** (utilisateur `apps` de TrueNAS).

## 1. Dataset des données

**Datasets → Add Dataset** : par ex. `ton-pool/apps/take-a-note`, preset **Apps**.
L'utilisateur `apps` (568) doit pouvoir y écrire — c'est le cas avec le preset Apps.
Ce dataset contient tout (`notes.db` + `uploads/`) : c'est lui qu'il faudra sauvegarder.

## 2. Connexion au registre GitHub (une seule fois)

1. Sur GitHub : **Settings → Developer settings → Personal access tokens → Tokens (classic)** →
   jeton avec **uniquement** `read:packages`.
2. Dans TrueNAS : **Apps → Configuration → Sign-in to a Docker registry → Add Registry**
   - URI : **Other Registry** → `https://ghcr.io`
   - Nom : `GHCR`
   - Utilisateur : `EwenBa` · Mot de passe : le jeton

## 3. Installer l'app

**Apps → Discover Apps → ⋮ (à côté de Custom App) → Install via YAML**
Nom : `take-a-note` · coller (en remplaçant le chemin du dataset) :

```yaml
services:
  take-a-note:
    image: ghcr.io/ewenba/take-a-note:test
    pull_policy: always
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - /mnt/ton-pool/apps/take-a-note:/data
    environment:
      TZ: Europe/Paris
```

Puis : `http://192.168.1.20:3000/api/health` doit répondre `"status":"ok"` et `"dataWritable":true`.

## 4. Mettre à jour

- **Test** : après un push sur `test` (CI verte), **Apps → take-a-note → Update** (ou Edit → Save : `pull_policy: always` retélécharge l'image). Les données restent dans le dataset.
- **Production** (`:latest`, mises à jour automatiques la nuit) : ajouter Watchtower au même YAML :

```yaml
  watchtower:
    image: containrrr/watchtower
    restart: unless-stopped
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    environment:
      TZ: Europe/Paris
      WATCHTOWER_SCHEDULE: "0 0 4 * * *"
      WATCHTOWER_LABEL_ENABLE: "true"
      WATCHTOWER_CLEANUP: "true"
      REPO_USER: EwenBa
      REPO_PASS: <jeton read:packages>
```

et, sur le service `take-a-note` : `image: ghcr.io/ewenba/take-a-note:latest` + le label
`com.centurylinklabs.watchtower.enable: "true"`.

> Watchtower met à jour le conteneur en dehors de l'interface TrueNAS (qui peut alors afficher une version
> différente). Alternative sans Watchtower : bouton **Update** de TrueNAS quand il signale une nouvelle image.
