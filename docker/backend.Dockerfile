# Build context: repository root.  Targets: `migrate` (one-shot DB migration + seed) and `backend` (API runtime).

# Patient npm networking: slow or flaky registries should retry instead of failing the build.
FROM node:22-bookworm-slim AS base
ENV NPM_CONFIG_FETCH_RETRIES=5 \
    NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=20000 \
    NPM_CONFIG_FETCH_TIMEOUT=600000

FROM base AS build
WORKDIR /app
ENV NODE_ENV=development
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace shared --workspace backend --include-workspace-root=false
COPY tsconfig.base.json ./
COPY shared shared
COPY backend backend
RUN npm run build -w backend

# One-shot job: applies migrations, then seeds reference data (idempotent). Needs the Prisma CLI, so it reuses the build stage.
FROM build AS migrate
WORKDIR /app/backend
ENV NODE_ENV=production
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx prisma/seed.ts"]

# Runtime: production dependencies + the bundled server only.
FROM base AS backend
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev --workspace backend --workspace shared --include-workspace-root=false \
  && npm cache clean --force
COPY --from=build /app/backend/dist backend/dist
USER node
EXPOSE 4000
CMD ["node", "backend/dist/server.js"]
