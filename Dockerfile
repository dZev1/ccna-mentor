# syntax=docker/dockerfile:1

# =============================================================================
# CCNA Mentor — Multi-stage Dockerfile for Raspberry Pi (ARM64/ARMv7) & x86_64
# Uses Debian slim (glibc) so better-sqlite3 uses prebuilt binaries on ARM64
# and falls back cleanly to node-gyp compilation if needed.
# =============================================================================

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.10.0 --activate

FROM base AS native-base
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# -----------------------------------------------------------------------------
# Stage 1: Build server (tsc) and web frontend (Vite PWA)
# -----------------------------------------------------------------------------
FROM native-base AS builder

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/content/package.json packages/content/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json

RUN pnpm install --frozen-lockfile

COPY packages ./packages

RUN pnpm --filter @ccna/server build \
  && pnpm --filter @ccna/web build

# -----------------------------------------------------------------------------
# Stage 2: Production-only dependencies for @ccna/server + workspace packages
# -----------------------------------------------------------------------------
FROM native-base AS prod-deps

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/content/package.json packages/content/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json

RUN pnpm install --prod --frozen-lockfile --filter @ccna/server...

# -----------------------------------------------------------------------------
# Stage 3: Minimal runtime image (non-root user, no build tools, no pnpm)
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

RUN mkdir -p /data && chown -R node:node /app /data

# Production node_modules (preserves pnpm workspace symlinks to packages/*)
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/content/node_modules ./packages/content/node_modules
COPY --from=prod-deps --chown=node:node /app/packages/server/node_modules ./packages/server/node_modules

# Workspace packages + compiled server + Drizzle migrations + built Vite SPA
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=node:node /app/packages/shared/src ./packages/shared/src
COPY --from=builder --chown=node:node /app/packages/content/package.json ./packages/content/package.json
COPY --from=builder --chown=node:node /app/packages/content/src ./packages/content/src
COPY --from=builder --chown=node:node /app/packages/server/package.json ./packages/server/package.json
COPY --from=builder --chown=node:node /app/packages/server/dist ./packages/server/dist
COPY --from=builder --chown=node:node /app/packages/server/drizzle ./packages/server/drizzle
COPY --from=builder --chown=node:node /app/packages/web/dist ./packages/web/dist

RUN find /app/packages/shared/src -name '*.test.ts' -delete

USER node
WORKDIR /app/packages/server

ENV NODE_ENV=production
ENV CCNA_HOST=0.0.0.0
ENV CCNA_PORT=8787
ENV CCNA_DB_URL=file:/data/ccna.sqlite
ENV CCNA_DATA_DIR=/data
ENV CCNA_WEB_DIST=/app/packages/web/dist

EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.CCNA_PORT || '8787') + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# Node 22.18+ strips types natively for workspace packages symlinked outside node_modules
CMD ["node", "dist/main.js"]
