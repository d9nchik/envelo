# Deploying Envelo to Coolify

Envelo ships with a production multi-stage `Dockerfile`, automatic Drizzle SQL migrations on container boot (`scripts/migrate.mjs`), a PostgreSQL-backed healthcheck (`/api/health`), a one-click Coolify Compose file (`docker-compose.coolify.yml`), and a GitHub Actions CI/CD workflow (`.github/workflows/ci-deploy.yml`).

---

## Option A: One-Click Full Stack (App + PostgreSQL 16) — Recommended

1. In Coolify, click **Projects → New Resource → Public Repository** (or connect via GitHub App).
2. Repository URL: `https://github.com/d9nchik/envelo` (branch: `main`).
3. Set **Build Pack** to **Docker Compose**.
4. Set **Docker Compose Location** to `/docker-compose.coolify.yml`.
5. Click **Continue** — Coolify automatically generates `SERVICE_PASSWORD_POSTGRES` and assigns a domain for `envelo` on port `3000`.
6. Optionally customize your domain under the `envelo` service (e.g., `https://envelo.yourdomain.com`).
7. Click **Deploy**.
   - PostgreSQL 16 boots first and passes `pg_isready`.
   - Envelo runs `node scripts/migrate.mjs` automatically to create all 19 tables, then starts Next.js standalone on port `3000`.
   - Coolify marks the deploy healthy once `GET /api/health` returns `200 OK`.

---

## Option B: Standalone Dockerfile + Existing Coolify PostgreSQL

1. Create a **PostgreSQL 16** database resource in Coolify and copy its internal **Postgres URL**.
2. Create a new **Application** resource pointing to `https://github.com/d9nchik/envelo` (`main`).
3. Set **Build Pack** to **Dockerfile** (uses `/Dockerfile`).
4. Under **Environment Variables**, add:
   - `DATABASE_URL` = `<your Coolify internal PostgreSQL URL>`
   - `PORT` = `3000`
   - `RUN_MIGRATIONS` = `true`
5. Under **Healthcheck**, set Path to `/api/health` on port `3000`.
6. Click **Deploy**.

---

## Automated CI → Coolify CD via GitHub Actions

`.github/workflows/ci-deploy.yml` runs on every push to `main`:
1. Spins up PostgreSQL 16, runs migrations, `npm run typecheck`, `npm run lint`, all unit + ACID integration tests (`npm test`), and `npm run build`.
2. Only after CI passes, triggers your Coolify deployment webhook.

### Setup (2 minutes)
1. In Coolify, turn **OFF** Coolify's built-in "Auto Deploy" webhook (so Coolify only deploys after GitHub Actions CI passes).
2. In Coolify → your resource → **Webhooks**, copy the **Manual Deploy Webhook URL** (e.g. `https://coolify.yourdomain.com/api/v1/deploy?uuid=...&force=false`).
3. In Coolify → **Keys & Tokens → API Tokens**, create an API token with `deploy` permission.
4. In GitHub → **Repo Settings → Secrets and variables → Actions**, add two repository secrets:
   - `COOLIFY_WEBHOOK_URL`: the webhook URL from step 2
   - `COOLIFY_TOKEN`: the Coolify API token from step 3

From then on, every push to `main` (or manual **Actions → CI & Deploy to Coolify → Run workflow**) verifies all tests and automatically deploys to Coolify.

---

## Optional Environment Variables

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | *(required)* | PostgreSQL 16 connection string |
| `PORT` | `3000` | Server port |
| `RUN_MIGRATIONS` | `true` | Automatically applies `./drizzle` SQL migrations on startup |
| `COOKIE_SECURE` | auto (`x-forwarded-proto`) | Auto-detects HTTPS behind Coolify/Traefik; set `false` only if testing over plain HTTP without proxy headers |
