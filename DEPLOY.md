# Deploying Envelo to Coolify (Prebuilt GHCR Image)

Envelo builds and publishes a **multi-arch (`linux/amd64` + `linux/arm64`) production Docker image** directly in GitHub Actions to **GitHub Container Registry**:

```text
ghcr.io/d9nchik/envelo:latest
ghcr.io/d9nchik/envelo:sha-<commit>
```

Your Coolify server **never runs `npm ci` or `next build`** — it only pulls the prebuilt slim runtime image and starts it. On startup, the container automatically runs idempotent Drizzle SQL migrations (`scripts/migrate.mjs`) and exposes `GET /api/health` for zero-downtime deploys.

---

## One-Time Check: GHCR Image Visibility

The first time GitHub Actions pushes `ghcr.io/d9nchik/envelo`, GitHub creates the package under your account:
1. Go to **GitHub → Profile → Packages → `envelo` → Package settings**.
2. Set visibility to **Public** so Coolify can pull `ghcr.io/d9nchik/envelo:latest` with zero registry credentials.
   *(Or keep it Private and add a GitHub PAT with `read:packages` in Coolify's server Docker login.)*

---

## Option A: Full Stack in Coolify (Prebuilt App + PostgreSQL 16) — Recommended

1. In Coolify, click **Projects → New Resource → Public Repository** (or GitHub App).
2. Repository URL: `https://github.com/d9nchik/envelo` (branch: `main`).
3. Set **Build Pack** to **Docker Compose**.
4. Set **Docker Compose Location** to `/docker-compose.coolify.yml`.
   - Notice `docker-compose.coolify.yml` uses `image: ghcr.io/d9nchik/envelo:${IMAGE_TAG:-latest}` with `pull_policy: always` — **zero build load on Coolify**.
5. Click **Continue** — Coolify automatically generates `SERVICE_PASSWORD_POSTGRES` and assigns a domain for `envelo` on port `3000`.
6. Optionally customize your domain (e.g. `https://envelo.yourdomain.com`) and click **Deploy**.

---

## Option B: Coolify "Docker Image" Resource + Coolify-Managed PostgreSQL

1. Create a **PostgreSQL 16** database resource in Coolify and copy its internal **Postgres URL**.
2. Create a new **Docker Image** resource:
   - **Image**: `ghcr.io/d9nchik/envelo`
   - **Tag**: `latest`
   - **Ports Exposes**: `3000`
3. Under **Environment Variables**, add:
   - `DATABASE_URL` = `<your Coolify internal PostgreSQL URL>`
   - `PORT` = `3000`
   - `RUN_MIGRATIONS` = `true`
4. Under **Healthcheck**, set Path to `/api/health` on port `3000`.
5. Click **Deploy**.

---

## Automated CI → Build GHCR Image → Deploy to Coolify

`.github/workflows/ci-deploy.yml` runs automatically on every push to `main`:
1. **`verify`**: Spins up PostgreSQL 16, runs migrations, `typecheck`, `lint`, all 33 unit + ACID integration tests, and `next build`.
2. **`build-image` + `publish-manifest`**: Builds native `linux/amd64` and `linux/arm64` images in parallel with Buildx GHA caching and publishes `ghcr.io/d9nchik/envelo:latest` + `:sha-<short>`.
3. **`deploy`**: Calls your Coolify deploy webhook so Coolify pulls the newly published image and swaps containers.

### Connect Coolify Webhook (2 minutes)
1. In Coolify, turn **OFF** Coolify's own Git auto-deploy (otherwise Coolify would deploy before GitHub finishes pushing the new GHCR image).
2. In Coolify → your resource → **Webhooks**, copy the **Manual Deploy Webhook URL** (e.g. `https://coolify.yourdomain.com/api/v1/deploy?uuid=...&force=false`).
3. In Coolify → **Keys & Tokens → API Tokens**, create a token with `deploy` permission.
4. In GitHub → **Repo Settings → Secrets and variables → Actions**, add:
   - `COOLIFY_WEBHOOK_URL`: the webhook URL from step 2
   - `COOLIFY_TOKEN`: the Coolify API token from step 3
   - *(Optional, if Coolify is behind Cloudflare Access)*:
     - `CF_ACCESS_CLIENT_ID`: Cloudflare Access Service Token Client ID
     - `CF_ACCESS_CLIENT_SECRET`: Cloudflare Access Service Token Client Secret

---

## Optional Environment Variables

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | *(required)* | PostgreSQL 16 connection string |
| `IMAGE_TAG` | `latest` | Pin to `sha-<7chars>` in Coolify to roll back or lock a version |
| `PORT` | `3000` | Server port |
| `RUN_MIGRATIONS` | `true` | Automatically applies `./drizzle` SQL migrations on container boot |
| `COOKIE_SECURE` | auto (`x-forwarded-proto`) | Auto-detects HTTPS behind Coolify/Traefik; set `false` only for plain HTTP without proxy headers |
| `SETUP_WINDOW_MINUTES` | `0` (until 1st user created) | Optional timeout (minutes after server boot) for initial Super Admin registration |
| `ALLOW_PUBLIC_SIGNUP` | `false` | Public `/signup` is locked automatically once the first Super Admin registers; set `true` only to reopen public registration |
| `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN` | auto (`x-forwarded-host`) | Auto-derived from your Coolify domain for Passkeys; set explicitly only if using a custom proxy layout |
