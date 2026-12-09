# API-Image (ADR 0001 Abschnitt 4). Build aus dem Repository-Wurzelverzeichnis:
#   docker build -f apps/api/Dockerfile -t infralink-api .
# Läuft als Benutzer node; dieselbe Image-Version startet API (Standard) und Migrationen
# (`node dist/migrate-cli.mjs`).

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @infralink/api run build
# Nur Laufzeitabhängigkeiten der API; Fachlogik aus packages/domain ist im Build gebündelt.
RUN pnpm --filter @infralink/api deploy --prod --legacy /out \
  && cp -r apps/api/dist apps/api/drizzle /out/

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.mjs"]
