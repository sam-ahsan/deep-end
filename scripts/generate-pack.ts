/**
 * Generate (or extend) a prompt pack with Claude, following the design doc's pipeline:
 *   1. Prompts   — Claude proposes N prompts for the theme, skipping existing ids and near-duplicates.
 *   2. Answers   — per prompt, an exhaustive valid-answer list with aliases (+ familiarity estimates).
 *   3. Familiarity — wordfreq for `frequency` prompts (multi-word labels use Claude's estimate),
 *                  Claude's estimate for `llm` prompts.
 *   4. Tiering   — percentile split, then a Claude pass picks Red Herrings and exactly one Pearl
 *                  from the Twilight/Abyss answers.
 *   5. Validation + review — writes content/drafts, content/packs and content/reviews.
 *
 *   npm run content:generate -- --pack food --count 25 [--name "Food & Drink"] [--theme "..."]
 *
 * Needs Anthropic credentials (ANTHROPIC_API_KEY or an `ant auth login` profile).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { normalize } from '@deep-end/game-core';
import { buildAndWrite, scoreDraftPrompt } from './build-pack.ts';
import { DraftSchema, slugify, type Draft, type DraftPrompt } from './lib/draft.ts';
import { readPack } from './lib/packs.ts';
import { DRAFTS_DIR } from './lib/paths.ts';
import { percentileTiers } from './lib/tiering.ts';

const MODEL = 'claude-opus-5-5';
const client = new Anthropic();

const DESIGN_RULES = `Deep End is a party word game. Every living player answers the same open-ended prompt;
whoever's valid answer is the most common gets eliminated, and invalid answers are eliminated outright.

Prompt design rules:
- Prefer closed, checkable sets with a long tail (countries, chemical elements, dog breeds, fruits).
- Avoid subjective or unbounded prompts ("something red", "a famous person") — no list can cover them.
- No trademarked franchises, brands or products.
- Each prompt needs at least 40 valid answers, ideally 80+, so every rarity tier has members.
- Prompt text is short and imperative, e.g. "Name a fruit".
- rarityMethod: "frequency" when most answers are single common words whose everyday word
  frequency reflects familiarity; "llm" when answers are multi-word, ambiguous with common words
  (e.g. "date", "sage"), or proper names.`;

/** Generic call: structured output validated by zod, with refusal fallbacks. */
async function ask<T extends z.ZodType>(schema: T, system: string, user: string): Promise<z.infer<T>> {
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: betaZodOutputFormat(schema) },
    system,
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') throw new Error(`model declined: ${response.stop_details?.explanation ?? 'refusal'}`);
  if (response.stop_reason === 'max_tokens') throw new Error('response hit max_tokens; try a narrower prompt');
  if (!response.parsed_output) throw new Error('structured output failed to parse');
  return response.parsed_output as z.infer<T>;
}

// Generation schemas are deliberately loose (no regex/min/max): the strict DraftSchema validates after.
const ProposedPrompts = z.object({
  prompts: z.array(z.object({ text: z.string(), rarityMethod: z.enum(['frequency', 'llm']), notes: z.string() })),
});
const AnswerList = z.object({
  answers: z.array(
    z.object({
      label: z.string(),
      aliases: z.array(z.string()),
      familiarity: z.number(),
    }),
  ),
});
const TierPass = z.object({
  redHerrings: z.array(z.string()),
  pearl: z.object({ label: z.string(), reason: z.string() }),
});

async function proposePrompts(theme: string, count: number, existing: string[]) {
  const out = await ask(
    ProposedPrompts,
    DESIGN_RULES,
    `Theme: ${theme}\nPropose ${count} new prompts for this pack.\n` +
      `Do not repeat or closely paraphrase any of these existing prompts:\n${existing.map((t) => `- ${t}`).join('\n') || '(none)'}\n` +
      `In "notes", name the authoritative list the answers can start from, if one exists (e.g. ISO 3166, the periodic table).`,
  );
  const seen = new Set(existing.map(normalize));
  return out.prompts.filter((p) => {
    const n = normalize(p.text);
    if (seen.has(n)) return false;
    seen.add(n);
    return true;
  });
}

async function buildAnswers(text: string, rarityMethod: 'frequency' | 'llm', notes: string) {
  const out = await ask(
    AnswerList,
    DESIGN_RULES,
    `Prompt: "${text}"\nSource hint: ${notes}\n\n` +
      `List EVERY valid answer you can — be exhaustive, the way a merged dictionary + encyclopedia would. ` +
      `A valid answer missing from this list eliminates a player who was right, so coverage is the main quality bar.\n` +
      `For each answer give:\n` +
      `- label: the canonical display name\n` +
      `- aliases: alternative names, regional names, common misspellings and spacing variants (lowercase is fine). ` +
      `Regular plurals are handled automatically; don't list them. An alias must never also be another answer's label or alias.\n` +
      `- familiarity: how familiar the answer is to a typical English speaker on a Zipf-like 0–8 scale ` +
      `(~4.5 = everyone says it first, ~3 = well known, ~2 = uncommon, ~1 = specialist, 0 = obscure).`,
  );
  return out.answers;
}

async function tierPass(text: string, tiered: { label: string; tier: string }[]) {
  const byTier = (t: string) => tiered.filter((a) => a.tier === t).map((a) => a.label).join(', ');
  return ask(
    TierPass,
    DESIGN_RULES,
    `Prompt: "${text}". The answers are tiered by familiarity:\n` +
      `Shallows (most common): ${byTier('shallows')}\nReef: ${byTier('reef')}\nTwilight: ${byTier('twilight')}\nAbyss: ${byTier('abyss')}\n\n` +
      `1. redHerrings: answers that feel unusual but are the predictable "clever" pick lots of people reach for ` +
      `(e.g. "tomato" for "Name a fruit"). 0–4 labels, any tier. Use exact labels.\n` +
      `2. pearl: exactly one answer from Twilight or Abyss, chosen for being fun to land on, not only for obscurity, ` +
      `with a one-line reason. Use the exact label.`,
  );
}

function toDraftPrompt(packId: string, text: string, rarityMethod: 'frequency' | 'llm', answers: z.infer<typeof AnswerList>['answers']): DraftPrompt {
  const seenIds = new Set<string>();
  const seenForms = new Set<string>();
  const cleaned: DraftPrompt['answers'] = [];
  for (const a of answers) {
    const id = slugify(a.label);
    if (!id || seenIds.has(id)) continue;
    const forms = [a.label, ...a.aliases].map(normalize).filter(Boolean);
    if (forms.some((f) => seenForms.has(f))) {
      // Drop colliding aliases rather than the answer.
      a.aliases = a.aliases.filter((al) => !seenForms.has(normalize(al)));
      if (seenForms.has(normalize(a.label))) continue;
    }
    seenIds.add(id);
    [a.label, ...a.aliases].map(normalize).forEach((f) => seenForms.add(f));
    const multiWord = /\s/.test(a.label.trim());
    const fam = Math.max(0, Math.min(8, a.familiarity));
    cleaned.push({
      id,
      label: a.label.trim(),
      aliases: [...new Set(a.aliases.map((x) => x.trim()).filter((x) => x && normalize(x) !== normalize(a.label)))],
      // wordfreq handles single words in frequency prompts; Claude's estimate covers the rest.
      ...(rarityMethod === 'llm' || multiWord ? { familiarity: fam } : {}),
    });
  }
  return {
    id: `${packId}-${slugify(text.replace(/^name an? /i, '').replace(/^name the /i, ''))}`.slice(0, 60).replace(/-+$/, ''),
    text,
    rarityMethod,
    answers: cleaned,
    redHerrings: [],
    pearl: { id: '', reason: '' },
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      pack: { type: 'string' },
      count: { type: 'string', default: '25' },
      name: { type: 'string' },
      theme: { type: 'string' },
    },
  });
  if (!values.pack) {
    console.error('usage: content:generate -- --pack <id> [--count 25] [--name "Pack Name"] [--theme "..."]');
    process.exit(2);
  }
  const packId = slugify(values.pack);
  const draftFile = path.join(DRAFTS_DIR, `${packId}.json`);
  const draft: Draft = existsSync(draftFile)
    ? DraftSchema.parse(JSON.parse(readFileSync(draftFile, 'utf8')))
    : { id: packId, name: values.name ?? values.pack, prompts: [] };
  if (values.name) draft.name = values.name;
  const existingTexts = [...draft.prompts.map((p) => p.text), ...(readPack(packId)?.prompts.map((p) => p.text) ?? [])];

  const theme = values.theme ?? draft.name;
  console.log(`→ proposing ${values.count} prompts for "${theme}"…`);
  const proposed = await proposePrompts(theme, Number(values.count), existingTexts);

  for (const p of proposed) {
    process.stdout.write(`→ ${p.text}: answers… `);
    try {
      const answers = await buildAnswers(p.text, p.rarityMethod, p.notes);
      const dp = toDraftPrompt(packId, p.text, p.rarityMethod, answers);
      if (draft.prompts.some((x) => x.id === dp.id)) {
        console.log('skipped (id exists)');
        continue;
      }
      if (dp.answers.length < 40) {
        console.log(`skipped (only ${dp.answers.length} answers)`);
        continue;
      }
      process.stdout.write(`${dp.answers.length}; tiering… `);
      const { tiers } = percentileTiers(scoreDraftPrompt(dp));
      const tiered = dp.answers.map((a) => ({ label: a.label, tier: tiers.get(a.id)! }));
      const pass = await tierPass(p.text, tiered);
      const idOf = (label: string) => dp.answers.find((a) => normalize(a.label) === normalize(label))?.id;
      dp.redHerrings = pass.redHerrings.map(idOf).filter((x): x is string => !!x);
      const pearlId = idOf(pass.pearl.label);
      const pearlTier = pearlId ? tiers.get(pearlId) : undefined;
      if (!pearlId || (pearlTier !== 'twilight' && pearlTier !== 'abyss')) {
        // Fall back to the least familiar answer rather than dropping the prompt; flagged for review.
        const fallback = dp.answers.find((a) => tiers.get(a.id) === 'abyss')!;
        dp.pearl = { id: fallback.id, reason: `REVIEW: auto-picked (model chose "${pass.pearl.label}").` };
      } else {
        dp.pearl = { id: pearlId, reason: pass.pearl.reason };
      }
      dp.redHerrings = dp.redHerrings.filter((id) => id !== dp.pearl.id);
      draft.prompts.push(DraftSchema.shape.prompts.element.parse(dp));
      mkdirSync(DRAFTS_DIR, { recursive: true });
      writeFileSync(draftFile, JSON.stringify(draft, null, 2) + '\n');
      console.log('✓');
    } catch (e) {
      console.log(`✗ ${(e as Error).message}`);
    }
  }

  const { pack, problems } = buildAndWrite(draft);
  if (problems.length) {
    console.error(`✗ ${problems.length} problem(s); draft saved at ${draftFile} — fix and run content:build.`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`✓ ${pack.id} v${pack.version}: ${pack.prompts.length} prompts. Review content/reviews/${pack.id}.md, then content:sync.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    if (e instanceof Anthropic.AuthenticationError) console.error('No Anthropic credentials: set ANTHROPIC_API_KEY or run `ant auth login`.');
    else if (e instanceof Anthropic.RateLimitError) console.error('Rate limited — try again shortly.');
    else console.error(e);
    process.exit(1);
  });
}
