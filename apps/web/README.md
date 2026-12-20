# Web frontend

React, Vite and TypeScript. It follows the Trop design: a public overview and field journal, and staff pages for sensors, the capture pipeline and the LIVE 3D map.

## Run locally

From the repository root:

```sh
npm ci
npm run dev:web
```

Once dependencies are installed, `make dev-web` does the same. `make dev` runs the frontend together with the API.

Open <http://localhost:5173>. The API and database don't need to be running: the frontend uses its built-in mock API (see below). Code changes reload in the browser as you save. When the real API is used, the dev server proxies `/api` to it on port 3000 (override with `API_PROXY_TARGET`).

## Production build in Docker

```sh
docker build -f apps/web/Dockerfile -t wildlife-web .
docker run --rm -p 8080:8080 \
  --add-host=host.docker.internal:host-gateway \
  -e API_UPSTREAM=http://host.docker.internal:3000 \
  wildlife-web
```

Open <http://localhost:8080>. nginx serves the app and forwards `/api` to `API_UPSTREAM`. The `--add-host` flag is needed on Linux, where `host.docker.internal` isn't defined by default.

The image is built without the mock API by default, so it needs a real API behind `/api` and ships no fake sign-in. For a self-contained demo, build with `--build-arg VITE_API_MOCKS=true`.

nginx sends a strict Content-Security-Policy and other security headers on every response (`nginx/security-headers.conf`). If you add a new third-party origin (another tile server, analytics, an embed), allow it in that file's policy or the browser will block it. Detection photos are signed `storage.googleapis.com` URLs, so that origin is allowed in `img-src`. Fonts are bundled from `@fontsource` packages rather than loaded from Google.

## Mock API

The frontend relies on endpoints (statistics, the live stream, sensor health, pipeline status) that are still marked `x-status: planned` in [docs/openapi.yaml](../../docs/openapi.yaml), so by default the app answers them itself with a mock API (`src/mocks`). The mock serves deterministic sample data, and new sightings keep arriving while the app is open. Any email and password sign in to the mock. Set `VITE_API_MOCKS=false` to use the real API instead.

- `?mocks=inpage` mocks requests in the page instead of through a service worker. The app falls back to this automatically if the worker can't start.
- `?mockUser=staff` starts the mock signed in.

Both are useful for headless screenshots.

## Maps and imagery

The LIVE map uses MapLibre GL with vector tiles from [OpenFreeMap](https://openfreemap.org), which the viewer's browser loads directly. Species and park photographs come from Wikimedia Commons; their credits are in [`public/assets/CREDITS.md`](public/assets/CREDITS.md) and in the site footer.
