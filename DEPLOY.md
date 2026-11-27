# Deploying Deep End

These steps have **not been run**. Everything fits Cloudflare's free tier (Workers, Durable Objects on SQLite, D1, Rate Limiting, Cron Triggers, Static Assets, and Access for up to 50 users).

Run all commands from the repo root. `wrangler` is a dev dependency, so call it with `npx wrangler`.

## 0. Log in

```sh
npx wrangler login
npx wrangler whoami        # note the account id if you have more than one account
```

## 1. Create the D1 database

```sh
npx wrangler d1 create deep-end-db
```

Copy the printed `database_id` into `apps/worker/wrangler.jsonc`, replacing the `0000…` placeholder.

## 2. Apply migrations to the remote database

```sh
npx wrangler d1 migrations apply deep-end-db --remote --config apps/worker/wrangler.jsonc
```

This creates `0001_init.sql` (the doc's schema) and `0002_dispute_count.sql` (the dispute `count` column used by the dedupe cron).

## 3. Load the prompt packs

```sh
npm run content:validate
npm run content:sync -- --remote
```

`content:sync` upserts each pack, prompt and answer from `content/packs/*.json` and soft-deletes answers that were removed from a pack. You can run it again safely after any content change.

## 4. Set up Cloudflare Access for `/admin` and `/api/admin/*`

1. Zero Trust dashboard → **Access → Applications → Add an application → Self-hosted**.
2. Application domain: your worker's hostname (for example `deep-end.<subdomain>.workers.dev` or a custom domain). Add two paths: `admin` and `api/admin`.
3. Policy: **Allow**, with an Include rule like *Emails → you@example.com* (or an email domain).
4. Save it, then copy the **Application Audience (AUD) tag** from the app's Overview page.
5. In `apps/worker/wrangler.jsonc`, set both vars:
   ```jsonc
   "vars": {
     "ACCESS_TEAM_DOMAIN": "<team>.cloudflareaccess.com",
     "ACCESS_AUD": "<aud tag>"
   }
   ```

The worker checks the `Cf-Access-Jwt-Assertion` header against `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` on every admin request. If either var is empty, admin requests are refused.

**Never set `ADMIN_DEV_BYPASS` in production.** It lives in `apps/worker/.dev.vars`, which is gitignored and used only by local dev. Even if it were set, the worker honours it only for `localhost` and `127.0.0.1` requests.

## 5. Build and deploy

```sh
npm run build                                   # Vite builds the SPA and the worker bundle
npx wrangler deploy --config apps/web/dist/deep_end/wrangler.json
```

`@cloudflare/vite-plugin` writes a deploy-ready `wrangler.json` next to the built worker. Check the exact path in `apps/web/dist/` after building, because it's named after the worker. One deploy uploads the SPA assets, the worker, the `Room` Durable Object class (migration tag `v1`), the D1 binding, the two rate limiters and the daily cron.

## 6. Smoke test

- Open the worker URL, create a room, add two bots and play a round.
- Open the invite link in a second browser or on your phone, join and play a 2-player round.
- Visit `/admin/disputes`. Access should ask you to log in, then show the dispute queue.
- `npx wrangler tail deep-end` while you play to watch for errors.

## Ongoing content workflow

```sh
# New or extended pack (needs ANTHROPIC_API_KEY):
npm run familiarity:setup                       # once: Python venv + wordfreq
npm run content:generate -- --pack food --count 10
# Skim content/reviews/<pack>.md, adjust content/drafts/<pack>.json, then:
npm run content:build -- food
npm run content:sync -- --remote

# Pull answers accepted in /admin back into the pack JSON (keeps git as the source of truth):
npm run content:pull -- --remote
npm run content:sync -- --remote
```

## Rollback

- Worker: `npx wrangler rollback` (or pick an earlier version in the dashboard).
- Content: revert `content/packs/*.json` in git, then run `npm run content:sync -- --remote`. Removed answers are soft-deleted, never dropped.
