import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { syncSql } from '../../../scripts/lib/syncSql.ts';
import food from '../../../content/packs/food.json';
import { PackSchema } from '@deep-end/game-core';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
const existing = await env.DB.prepare('SELECT COUNT(*) AS n FROM packs').first<{ n: number }>();
if (!existing?.n) {
  const statements = syncSql([PackSchema.parse(food)]).split('\n').filter(Boolean);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
}
