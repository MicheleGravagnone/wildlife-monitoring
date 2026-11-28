# Build
FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/prisma.config.ts ./apps/api/

RUN npm ci --workspace @wildlife-monitor/api --include-workspace-root=false

COPY apps/api/tsconfig*.json apps/api/nest-cli.json ./apps/api/
COPY apps/api/src ./apps/api/src
COPY apps/api/prisma ./apps/api/prisma/

RUN npm run db:generate --workspace @wildlife-monitor/api
RUN npm run build --workspace @wildlife-monitor/api

# Prisma migrate
FROM builder AS migrate
CMD ["npm", "run", "db:migrate:deploy", "--workspace", "@wildlife-monitor/api"]

# Prune dev dependencies
FROM node:24-alpine AS prod-deps

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/

RUN npm ci --omit=dev --omit=optional --workspace @wildlife-monitor/api --include-workspace-root=false

# Production
FROM node:24-alpine AS runner

WORKDIR /app/apps/api
ENV NODE_ENV=production

USER node

COPY --chown=node:node --from=prod-deps /app/node_modules /app/node_modules
COPY --chown=node:node apps/api/package.json ./
COPY --chown=node:node --from=builder /app/apps/api/dist ./dist

EXPOSE 3000

CMD ["node", "dist/main.js"]
