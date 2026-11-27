import { z } from 'zod';
import { TIER_KEYS, tierByKey, type TierKey } from './branding.ts';
import { normalize } from './normalize.ts';
import type { Answer, LoadedPrompt } from './types.ts';

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase-kebab slug');

export const PackAnswerSchema = z.object({
  id: slug,
  label: z.string().min(1).max(60),
  aliases: z.array(z.string().min(1).max(60)),
  tier: z.enum(TIER_KEYS),
});
export const PackPromptSchema = z.object({
  id: slug,
  text: z.string().min(3).max(120),
  rarityMethod: z.enum(['frequency', 'llm']),
  answers: z.array(PackAnswerSchema),
  /** One-line reason the Pearl was chosen (from the generation pass). */
  pearlReason: z.string().max(200).optional(),
});
export const PackSchema = z.object({
  id: slug,
  name: z.string().min(1).max(60),
  version: z.number().int().min(1),
  prompts: z.array(PackPromptSchema),
});
export type PackAnswer = z.infer<typeof PackAnswerSchema>;
export type PackPrompt = z.infer<typeof PackPromptSchema>;
export type Pack = z.infer<typeof PackSchema>;

export const MIN_ANSWERS_PER_PROMPT = 40;
export const MAX_TIER_SHARE = 0.5;

export interface ContentIssue {
  where: string;
  message: string;
}

/** Content rules from the doc's validate-content step. */
export function validatePrompt(p: PackPrompt, where = p.id): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const add = (message: string) => issues.push({ where, message });

  if (p.answers.length < MIN_ANSWERS_PER_PROMPT) {
    add(`only ${p.answers.length} answers (need ≥ ${MIN_ANSWERS_PER_PROMPT})`);
  }
  const ids = new Set<string>();
  const forms = new Map<string, string>();
  for (const a of p.answers) {
    if (ids.has(a.id)) add(`duplicate answer id "${a.id}"`);
    ids.add(a.id);
    for (const f of new Set([a.label, ...a.aliases].map(normalize))) {
      if (!f) {
        add(`answer "${a.id}" has a form that normalises to nothing`);
        continue;
      }
      const owner = forms.get(f);
      if (owner && owner !== a.id) add(`alias collision: "${f}" is claimed by "${owner}" and "${a.id}"`);
      forms.set(f, a.id);
    }
  }
  const counts = Object.fromEntries(TIER_KEYS.map((k) => [k, 0])) as Record<TierKey, number>;
  for (const a of p.answers) counts[a.tier]++;
  for (const k of TIER_KEYS) {
    if (k !== 'red_herring' && counts[k] === 0) add(`tier "${k}" is empty`);
    if (p.answers.length > 0 && counts[k] / p.answers.length > MAX_TIER_SHARE) {
      add(`tier "${k}" holds ${counts[k]}/${p.answers.length} answers (> 50%)`);
    }
  }
  if (counts.pearl !== 1) add(`needs exactly one pearl, found ${counts.pearl}`);
  return issues;
}

export function validatePack(pack: Pack): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const promptIds = new Set<string>();
  for (const p of pack.prompts) {
    if (promptIds.has(p.id)) issues.push({ where: `${pack.id}/${p.id}`, message: 'duplicate prompt id' });
    promptIds.add(p.id);
    issues.push(...validatePrompt(p, `${pack.id}/${p.id}`));
  }
  return issues;
}

export function toLoadedPrompt(pack: Pick<Pack, 'id' | 'version'>, p: PackPrompt): LoadedPrompt {
  return {
    promptId: p.id,
    packId: pack.id,
    packVersion: pack.version,
    text: p.text,
    answers: p.answers.map(
      (a): Answer => ({ id: a.id, label: a.label, aliases: a.aliases, tier: tierByKey(a.tier).rank }),
    ),
  };
}
