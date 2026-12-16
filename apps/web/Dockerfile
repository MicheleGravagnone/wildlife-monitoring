# Build
FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/
COPY apps/api/package.json ./apps/api/

RUN npm ci --workspace @wildlife-monitor/web --include-workspace-root=false

COPY apps/web ./apps/web

# Mocks are off by default: an image built without arguments talks to the real
# API and ships no fake sign-in. Pass --build-arg VITE_API_MOCKS=true for a demo.
ARG VITE_API_MOCKS=false
RUN npm run build --workspace @wildlife-monitor/web \
    && if [ "$VITE_API_MOCKS" = "false" ]; then rm -f apps/web/dist/mockServiceWorker.js; fi

# ----- #

# Serve
FROM nginxinc/nginx-unprivileged:1.30-alpine AS runner

ENV API_UPSTREAM=http://api:3000

COPY apps/web/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY apps/web/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY apps/web/nginx/proxy-api.conf /etc/nginx/snippets/proxy-api.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 8080
