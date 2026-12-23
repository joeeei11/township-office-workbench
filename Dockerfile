# Stage 1: Build frontend (Vite) and backend (TypeScript)
FROM node:24-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Single-container self-hosted runtime
FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV DATA_DIR=/app/data

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && mkdir -p /app/data/uploads

COPY --from=builder /app/dist ./dist

VOLUME ["/app/data"]
EXPOSE 3001

CMD ["node", "dist/server/index.js"]
