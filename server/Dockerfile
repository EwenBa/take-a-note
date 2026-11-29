# Take a NOTE — image du serveur (Next.js standalone)
# Construite par GitHub Actions et publiée sur ghcr.io/ewenba/take-a-note

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_DIR=/data \
    APK_DIR=/app/apk \
    APP_VERSION=${APP_VERSION}

# UID/GID 568 = utilisateur « apps » de TrueNAS : le dataset monté sur /data fonctionne sans réglage.
RUN addgroup -S -g 568 takeanote && adduser -S -u 568 -G takeanote takeanote \
 && mkdir -p /data/uploads && chown -R takeanote:takeanote /data

COPY --from=build --chown=takeanote:takeanote /app/.next/standalone ./
COPY --from=build --chown=takeanote:takeanote /app/.next/static ./.next/static
# APK Android compilé par la CI (vide en local) : servi aux téléphones pour la mise à jour obligatoire.
COPY --chown=takeanote:takeanote apk/ ./apk/

USER takeanote
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
