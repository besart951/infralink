# Web-Image: gebaute App mit Caddy als Reverse Proxy und automatischem TLS (ADR 0001 Abschnitt 4).
# Build aus dem Repository-Wurzelverzeichnis:
#   docker build -f apps/web/Dockerfile --build-arg VITE_API_URL=https://api.example.ch -t infralink-web .
# Die API-Adresse steht im Bundle; pro Umgebung ein eigenes Image.

FROM node:22-bookworm-slim AS build
ARG VITE_API_URL
RUN test -n "$VITE_API_URL" || (echo "VITE_API_URL fehlt (--build-arg)" && exit 1)
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true VITE_API_URL=$VITE_API_URL
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @infralink/web run build

FROM caddy:2
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
