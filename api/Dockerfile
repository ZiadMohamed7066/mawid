# The API image. Build from the api folder:  docker build -t mawid-api .
# The same image runs the server (default) and the database migrations (see deploy/docker-compose.prod.yml).

FROM node:26-bookworm-slim AS base
# Prisma's query engine needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# 1. Everything needed to compile.
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# 2. Only what runs: production packages (Prisma CLI included, for migrations), the generated client, dist.
FROM base AS runtime
ENV NODE_ENV=production PORT=3001 NPM_CONFIG_UPDATE_NOTIFIER=false
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node package.json ./
USER node
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Start node itself, not npm: npm doesn't pass SIGTERM on, so Nest would never shut down cleanly.
CMD ["node", "dist/main.js"]
