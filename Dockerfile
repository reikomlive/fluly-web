# Cloud Run image for the SSR fallback (Firestore lessons, unknown ids).
# Build context = this folder AFTER `npm run build` (needs build/ and .catalog/). Nothing here holds credentials.
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Server runtime dependencies only (markdown pipeline); Firebase is bundled into the client at build time.
RUN npm ci --omit=dev

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 CATALOG_DIR=/app/.catalog
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY build ./build
COPY .catalog ./.catalog
USER node
EXPOSE 8080
CMD ["node", "build/index.js"]
