# Greenroom Deployment Guide

This repository (`YunyueLi/greenroom`, `LicenseRef-Greenroom-AGPL-NoAnthropic-1.0`) is the single source for both the official hosted deployment (`https://greenroom.ungetsu.net`) and community Cloudflare self-deployments.

The frontend is the single-page application in `app-v2/`. API, metering, AI proxy, and BYOK live in `worker/`, and account authentication plus encrypted cloud workspace storage live in `auth-worker/`.

## Build Artifact

Do not upload the repository root to Cloudflare Pages. Build the static artifact first:

```bash
bash scripts/build-pages.sh
```

`dist/pages/` contains only:

- the built frontend (`index.html`, hashed assets under `assets/`, icons)
- brand assets, static legal/manual pages, and the browser extension ZIP
- Cloudflare Pages `_headers` and `_redirects`

There is intentionally no `404.html`: Pages serves `index.html` for client-side routes. `_redirects` maps legacy top-level paths (`/resume`, `/live`, `/jobs/*`, etc.) onto their `/app` equivalents.

## Build-Time Configuration

Sign-in and API endpoint settings are compiled into the frontend bundle (`app-v2/src/lib/auth.ts`):

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_CLOUD_AUTH_URL` | yes | Base URL of the Greenroom API Worker (official production: `https://greenroom-api.ungetsu.net`) |
| `VITE_TURNSTILE_SITE_KEY` | yes | Cloudflare Turnstile site key for password and magic-link sign-in |

Store local development overrides in git-ignored `app-v2/.env.local`. Official CI validates the production URL via `scripts/check-pages-auth-config.mjs`.

## Services Architecture

### 1. Authentication & Workspace (`auth-worker/`)

- Uses `wrangler.production.jsonc` (official) or your own `wrangler.jsonc`, backed by Cloudflare D1 and per-client SQLite Durable Objects.
- Called by the main Worker over the private `AUTH_SERVICE` service binding (`workers_dev` and preview URLs remain disabled).
- Email verification, magic links, and password resets call the main Worker's private `AuthMailer` RPC entrypoint.
- OAuth callbacks (Google / GitHub) point to:
  - `https://<your-api-domain>/api/auth/callback/google`
  - `https://<your-api-domain>/api/auth/callback/github`
- Only the exact configured frontend origin is trusted. Preview Pages URLs do not gain access to production accounts.

### 2. Main API Worker (`worker/`)

- Handles authenticated workspace proxy routes, AI generation, BYOK provider calls, metering/credits, checkout/webhooks, job search, and live transcription relay.
- BYOK (`BYOK_ENABLED=1`) requires:
  1. Applying `worker/migrations/0014_byok_connections.sql` to the target D1 database.
  2. Provisioning `BYOK_ENCRYPTION_KEY` (32 random bytes, standard Base64) as a Worker secret. Never put it in frontend config or command arguments, and preserve it across deployments so existing encrypted keys remain readable.
- Shared provider presets live in `shared/model-providers.ts`. Custom endpoints must be public HTTPS URLs. Runtime BYOK failures never silently fall back to paid platform billing.

## Self-Deploying Your Own Instance

To run your own AGPL-3.0 instance on Cloudflare:

1. Provision Cloudflare D1 databases and KV namespaces for `auth-worker/` and `worker/`, update your Wrangler configs with your IDs and domain, and run the SQL migrations in `auth-worker/migrations/` and `worker/migrations/`.
2. Set Worker secrets (`wrangler secret put`) for `auth-worker` (session/auth secrets, OAuth credentials if enabled, Turnstile secret) and `worker` (`BYOK_ENCRYPTION_KEY`, upstream LLM/provider key or Resend key as needed).
3. Deploy `auth-worker`, then `worker`.
4. Build the frontend with your API Worker URL and Turnstile site key, then deploy `dist/pages` to Cloudflare Pages.

## Official Production Publishing

Manual deployment from an operator machine:

```bash
bash scripts/build-pages.sh
npx wrangler pages deploy dist/pages --project-name=greenroom --branch=main
```

Using any other `--branch` name creates an isolated preview deployment without affecting production.

Automated deployment via GitHub Actions (`.github/workflows/deploy-pages.yml`):

- Every push to `main` runs the scope policy (`docs/ci-policy.md`) and deploys only affected targets. Workflow, doc, and test-only changes skip deployment.
- Repository variables: `CLOUDFLARE_ACCOUNT_ID`, `GREENROOM_TURNSTILE_SITE_KEY`
- Repository secret: `CLOUDFLARE_API_TOKEN` (scoped to Workers Scripts, D1, and Pages edit permissions). Auth provider secrets live on `auth-worker`, never in the frontend build or repository.
