import { z } from 'zod';
import { buildIndex, isTierRank, matchAnswer, normalize, slugify, type Answer, type TierRank } from '@deep-end/game-core';
import { loadPromptById } from '../d1.ts';
import { apiError, BUSY_MESSAGE, json } from '../http.ts';
import { verifyAdmin } from './access.ts';

const ResolveSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept_new'),
    promptId: z.string(),
    normalized: z.string(),
    label: z.string().min(1).max(60),
    // Default tier for a newly accepted answer: Twilight (the doc's "Rare").
    tier: z.number().int().min(1).max(6).default(4),
  }),
  z.object({ action: z.literal('accept_alias'), promptId: z.string(), normalized: z.string(), answerId: z.string() }),
  z.object({ action: z.literal('reject'), promptId: z.string(), normalized: z.string() }),
]);

export async function handleAdmin(request: Request, env: Env, path: string): Promise<Response> {
  const admin = await verifyAdmin(request, env);
  if (!admin) return apiError('UNAUTHORIZED', 'Admin access requires Cloudflare Access.');
  try {
    if (request.method === 'GET' && path === '/api/admin/me') return json(admin);
    if (request.method === 'GET' && path === '/api/admin/disputes') return json(await listDisputes(env.DB));
    const m = path.match(/^\/api\/admin\/prompts\/([a-z0-9-]+)\/answers$/);
    if (request.method === 'GET' && m) {
      const p = await loadPromptById(env.DB, m[1]!);
      if (!p) return apiError('ROOM_NOT_FOUND', 'No such prompt.', 404);
      return json({ promptId: p.promptId, text: p.text, answers: p.answers.map((a) => ({ id: a.id, label: a.label, tier: a.tier, aliases: a.aliases })) });
    }
    if (request.method === 'POST' && path === '/api/admin/disputes/resolve') {
      const parsed = ResolveSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return apiError('BAD_MESSAGE', 'Invalid resolve request.');
      return await resolveDispute(env.DB, parsed.data);
    }
    return apiError('BAD_MESSAGE', 'Unknown admin route.', 404);
  } catch (err) {
    console.error('admin error', err);
    return apiError('SERVER_BUSY', BUSY_MESSAGE);
  }
}

async function listDisputes(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT d.prompt_id AS promptId, p.text AS promptText, d.normalized,
              MIN(d.raw_answer) AS raw, SUM(d.count) AS count,
              group_concat(d.note, ' | ') AS notes,
              MIN(d.created_at) AS firstAt, MAX(d.created_at) AS lastAt
       FROM disputes d LEFT JOIN prompts p ON p.id = d.prompt_id
       WHERE d.status = 'open'
       GROUP BY d.prompt_id, d.normalized
       ORDER BY count DESC, lastAt DESC
       LIMIT 300`,
    )
    .all();
  return { disputes: results };
}

async function resolveDispute(db: D1Database, req: z.infer<typeof ResolveSchema>): Promise<Response> {
  const now = Date.now();
  const sample = await db
    .prepare(`SELECT raw_answer FROM disputes WHERE prompt_id = ? AND normalized = ? AND status = 'open' LIMIT 1`)
    .bind(req.promptId, req.normalized)
    .first<{ raw_answer: string }>();
  if (!sample) return apiError('CANNOT_DISPUTE', 'That dispute is already resolved.', 404);
  const close = (status: string, answerId: string | null) =>
    db
      .prepare(`UPDATE disputes SET status = ?, resolved_answer_id = ? WHERE prompt_id = ? AND normalized = ? AND status = 'open'`)
      .bind(status, answerId, req.promptId, req.normalized);

  if (req.action === 'reject') {
    await close('rejected', null).run();
    return json({ ok: true });
  }

  const prompt = await loadPromptById(db, req.promptId);
  if (!prompt) return apiError('BAD_MESSAGE', 'Prompt no longer exists.', 404);
  const index = buildIndex(prompt);
  const raw = sample.raw_answer.trim();
  // An exact form already owned by another answer would be an alias collision.
  const owner = index.primary.get(normalize(raw));

  if (req.action === 'accept_alias') {
    const target = prompt.answers.find((a) => a.id === req.answerId);
    if (!target) return apiError('BAD_MESSAGE', 'No such answer.', 404);
    if (owner && owner.id !== target.id) return apiError('BAD_MESSAGE', `"${raw}" already belongs to ${owner.label}.`, 409);
    const aliases = owner ? target.aliases : [...target.aliases, raw];
    await db.batch([
      db
        .prepare(`UPDATE answers SET aliases = ?, source = 'admin', updated_at = ? WHERE prompt_id = ? AND id = ?`)
        .bind(JSON.stringify(aliases), now, req.promptId, target.id),
      close('accepted_alias', target.id),
    ]);
    return json({ ok: true, answerId: target.id });
  }

  // accept_new
  const id = slugify(req.label);
  if (!id) return apiError('BAD_MESSAGE', 'Label needs letters or numbers.');
  if (prompt.answers.some((a) => a.id === id)) return apiError('BAD_MESSAGE', `An answer "${id}" already exists.`, 409);
  if (index.primary.has(normalize(req.label))) return apiError('BAD_MESSAGE', 'That label collides with an existing answer.', 409);
  if (owner) return apiError('BAD_MESSAGE', `"${raw}" already matches ${owner.label}.`, 409);
  // Warn-free sanity check: the label itself should not fuzzy-match something else into a rarer tier.
  const fuzzy = matchAnswer(index, req.label);
  const tier: TierRank = isTierRank(req.tier) ? req.tier : 4;
  const aliases = normalize(raw) !== normalize(req.label) ? [raw] : [];
  const answer: Answer = { id, label: req.label.trim(), aliases, tier };
  await db.batch([
    db
      .prepare(`INSERT INTO answers (prompt_id, id, label, aliases, tier, deleted, source, updated_at) VALUES (?, ?, ?, ?, ?, 0, 'admin', ?)`)
      .bind(req.promptId, answer.id, answer.label, JSON.stringify(answer.aliases), answer.tier, now),
    close('accepted_new', answer.id),
  ]);
  return json({ ok: true, answerId: answer.id, nearMatch: fuzzy.ok ? fuzzy.label : null });
}
