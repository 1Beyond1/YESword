# syntax=docker/dockerfile:1
FROM node:24-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci || npm install

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY apps/web ./apps/web

RUN npm run build

FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/app/data/yesword.db
ENV AUDIO_CACHE_DIR=/app/data/audio-cache
ENV WEB_DIST_DIR=/app/web-dist

COPY package.json package-lock.json* ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm ci --omit=dev || npm install --omit=dev

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/data/dicts ./apps/api/data/dicts
COPY --from=builder /app/apps/web/dist ./web-dist

RUN mkdir -p /app/data/audio-cache

EXPOSE 3001

CMD ["node", "--no-warnings", "apps/api/dist/index.js"]
