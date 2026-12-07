# syntax = docker/dockerfile:1

# Imagem de produção (Fly.io e docker compose).
# Runtime: Node 24 (o mesmo do Render). O bun só instala as dependências.
ARG NODE_VERSION=24.22.1
ARG BUN_VERSION=1.4.5

FROM oven/bun:${BUN_VERSION}-slim AS bun

FROM node:${NODE_VERSION}-slim AS base
LABEL fly_launch_runtime="Next.js/Prisma"
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# openssl: usado pelo Prisma; ca-certificates: TLS do Prisma Postgres.
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun


# Estágio de build (descartado na imagem final)
FROM base AS build

# Valor fictício só para o build: o prisma7.config.ts exige DATABASE_URL e
# src/lib/prisma.ts falha no import sem ela. Nenhuma conexão é aberta aqui; o
# valor real vem dos secrets do Fly em tempo de execução.
ARG DATABASE_URL="postgresql://build:build@localhost:5432/build"

# Dependências (inclui as de dev: next build e prisma CLI). O schema vai em
# prisma/ porque o `postinstall` roda `prisma generate`.
COPY package.json bun.lock prisma7.config.ts ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile

COPY . .

# Gera o client em src/generated/prisma (fica fora do contexto pelo
# .dockerignore) e compila.
ENV NODE_ENV=production
RUN node_modules/.bin/prisma generate && node_modules/.bin/next build


# Imagem final
FROM base
ENV NODE_ENV=production \
    PORT=3000

# Mantém node_modules completo: o release_command do Fly roda
# `prisma migrate deploy`, e o prisma CLI é dependência de dev.
COPY --from=build /app/package.json /app/prisma7.config.ts ./
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/next.config.ts ./
COPY --from=build /app/cache-handlers ./cache-handlers

USER node
EXPOSE 3000
# Direto no Next (sem `bun run`) para receber o SIGTERM nos deploys.
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
