# Multi-stage production Dockerfile for Google Cloud Run
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# tsconfigs live in server/ and client/ and are copied with their source trees
COPY server ./server
COPY client ./client
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
# Runtime needs only the Express server deps; React is bundled into dist/client by Vite.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=builder /app/dist ./dist

# Run as non-root user; app files stay root-owned and read-only to the process
USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

CMD ["node", "dist/server/index.js"]
