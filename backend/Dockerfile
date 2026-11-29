# One image for both the API and the background worker — docker-compose.yml
# picks which one a container runs. Built on Debian (not Alpine) because
# sharp and the Prisma query engine ship prebuilt glibc binaries.

# ---- build: full deps, Prisma clients, compiled dist/ --------------------
FROM node:24-bookworm-slim AS build
WORKDIR /app

# Prisma's engine needs OpenSSL at generate time and at runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY prisma ./prisma
COPY src ./src
# Generated inside the image so the engine matches Linux, not the dev machine.
RUN npm run prisma:generate && npm run build

# ---- runtime: production deps + build output only ------------------------
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
# Read at runtime: tenant migrations (provisioning a dedicated tenant DB)
# and the OpenAPI document served at /api/v1/docs.
COPY prisma ./prisma
COPY openapi ./openapi

# winston writes logs/error.log and logs/combined.log relative to /app.
RUN mkdir -p logs && chown -R node:node /app
USER node

EXPOSE 4000

# tini is PID 1 so SIGTERM from `docker stop` reaches node and the graceful
# shutdown handlers in server.ts / workers/index.ts run.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server.js"]
