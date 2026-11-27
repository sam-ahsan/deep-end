# Deep End (working title)

A multiplayer elimination word game. Everyone answers the same prompt, and whoever gave the most common answer sinks. Answers are ranked from **Shallows** (obvious) down to the one **Pearl** per prompt. All names live in `packages/game-core/src/branding.ts`.

## Run it locally

```sh
npm install
npm run db:migrate          # local D1
npm run content:sync        # load content/packs/*.json into local D1
cp apps/worker/.dev.vars.example apps/worker/.dev.vars   # enables /admin locally
npm run dev                 # SPA + Worker + Durable Object + D1 on http://localhost:5173
```

Open two browser windows, or your phone on the same network with `npm run dev -- --host`, to play each other. You can also add bots and play solo.

## Layout

| Path | What |
| --- | --- |
| `packages/game-core` | Pure game rules: types, matching, elimination, the `step()` state machine, bots, public-state secrecy |
| `apps/worker` | Worker router, the `Room` Durable Object (runs the reducer's effects) and the admin API |
| `apps/web` | React 19 + Tailwind v4 client |
| `content/` | `drafts/` → `packs/` (source of truth) → `reviews/` (human-readable tier summaries) |
| `scripts/` | `content:build`, `content:validate`, `content:sync`, `content:pull` and `content:generate` (needs `ANTHROPIC_API_KEY`) |
| `migrations/` | D1 schema |
| `e2e/` | Playwright specs (5 device projects) and `npm run screens` (screenshot tour) |

## Checks

```sh
npm test               # game-core + worker integration + scripts
npm run typecheck
npm run lint
npm run test:e2e       # starts or reuses the dev server
```

Deployment: see [DEPLOY.md](DEPLOY.md).
