# syntax=docker/dockerfile:1.7
#
# Prototyle API server image. Build from the repository root:
#   docker build -f apps/server/Dockerfile -t prototyle-server .
# or use apps/server/docker-compose.yml.

ARG NODE_VERSION=22

# ---------------------------------------------------------------- build
FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# The whole workspace is copied (see Dockerfile.dockerignore); only the server
# and the workspace packages it depends on are installed and built.
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@prototyle/server..."
RUN pnpm --filter @prototyle/server build \
 && test -f apps/server/dist/index.js \
 && test -f apps/server/dist/migrate.js \
 && ls apps/server/dist/migrations/*.sql >/dev/null
# Production node_modules for the server alone (workspace packages are bundled
# into dist by tsup, so only npm dependencies are needed at runtime).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @prototyle/server deploy --prod --legacy /out

# ---------------------------------------------------------------- runtime
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/server/dist ./dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations run on start (MIGRATE_ON_START=true by default); to run them
# separately: docker run --rm --env-file .env prototyle-server node dist/migrate.js
CMD ["node", "dist/index.js"]
