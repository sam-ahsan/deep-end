import { z } from 'zod';
import { slugify } from '@deep-end/game-core';

export { slugify };

/**
 * Compact answer syntax for drafts: "Label|alias|alias@familiarity" (aliases and @score optional).
 * Expanded to the object form; the id is the slugified label.
 */
export function parseCompactAnswer(s: string) {
  const at = s.lastIndexOf('@');
  const body = at >= 0 ? s.slice(0, at) : s;
  const fam = at >= 0 ? Number(s.slice(at + 1)) : undefined;
  const [label, ...aliases] = body.split('|').map((x) => x.trim()).filter(Boolean);
  return {
    id: slugify(label ?? ''),
    label: label ?? '',
    aliases,
    ...(fam !== undefined && Number.isFinite(fam) ? { familiarity: fam } : {}),
  };
}

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/**
 * A draft is what the generation pass (Claude via the API, or Claude Code in-session) produces.
 * build-pack turns it into a tiered pack: familiarity → percentile tiers → Red Herring/Pearl overrides.
 */
const DraftAnswerObject = z.object({
  id: slug,
  label: z.string().min(1).max(60),
  aliases: z.array(z.string().min(1).max(60)).default([]),
  /**
   * Zipf-like familiarity (0–8). Required for `llm` prompts; for `frequency` prompts it overrides
   * wordfreq when set (useful for ambiguous words such as "date" or "orange").
   */
  familiarity: z.number().min(0).max(8).optional(),
});
export const DraftAnswerSchema = z.union([
  DraftAnswerObject,
  z.string().min(1).transform((s) => DraftAnswerObject.parse(parseCompactAnswer(s))),
]);

export const DraftPromptSchema = z.object({
  id: slug,
  text: z.string().min(3).max(120),
  rarityMethod: z.enum(['frequency', 'llm']),
  answers: z.array(DraftAnswerSchema).min(1),
  /** Predictable "clever" picks, moved to Red Herring. */
  redHerrings: z.array(slug).default([]),
  /** Exactly one Pearl, chosen from Twilight/Abyss for being fun to land on. */
  pearl: z.object({ id: slug, reason: z.string().min(1).max(200) }),
});

export const DraftSchema = z.object({
  id: slug,
  name: z.string().min(1).max(60),
  prompts: z.array(DraftPromptSchema),
});

export type DraftAnswer = z.infer<typeof DraftAnswerSchema>;
export type DraftPrompt = z.infer<typeof DraftPromptSchema>;
export type Draft = z.infer<typeof DraftSchema>;
