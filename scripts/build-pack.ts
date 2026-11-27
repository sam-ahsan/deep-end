/**
 * Draft → tiered pack.
 *   npm run content:build -- food            # content/drafts/food.json → content/packs/food.json
 *   npm run content:build -- --all
 * Steps: familiarity (wordfreq or the draft's LLM estimates) → percentile tiers → Red Herring and
 * Pearl overrides → validate-content rules → write pack JSON + a markdown review summary.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { validatePack, type Pack } from '@deep-end/game-core';
import { DraftSchema, type Draft } from './lib/draft.ts';
import { zipfScores } from './lib/familiarity.ts';
import { readPack, samePackContent, writePack } from './lib/packs.ts';
import { DRAFTS_DIR, REVIEWS_DIR } from './lib/paths.ts';
import { reviewMarkdown } from './lib/review.ts';
import { tierPrompt, type ScoredAnswer } from './lib/tiering.ts';

export function buildFromDraft(draft: Draft): { pack: Pack; problems: string[]; scores: Record<string, Record<string, number>> } {
  const problems: string[] = [];
  const scores: Record<string, Record<string, number>> = {};

  // Batch every wordfreq lookup into one Python call.
  // DECISION: frequency prompts score the label only. Aliases include misspellings and descriptive
  // phrases ("snake fruit") that would distort familiarity; drafts can set `familiarity` to override.
  const needZipf = draft.prompts.flatMap((p) =>
    p.rarityMethod === 'frequency' ? p.answers.filter((a) => a.familiarity === undefined).map((a) => a.label) : [],
  );
  const zipf = zipfScores(needZipf);
  let zi = 0;

  const prompts = draft.prompts.map((p) => {
    const scored: ScoredAnswer[] = p.answers.map((a) => {
      let score: number;
      if (a.familiarity !== undefined) score = a.familiarity;
      else if (p.rarityMethod === 'frequency') {
        score = zipf[zi++]!;
        // wordfreq combines phrase words harmonically, so "wood apple" scores like "apple".
        if (/\s/.test(a.label.trim())) {
          problems.push(`${p.id}/${a.id}: multi-word label "${a.label}" needs a familiarity override in a frequency prompt`);
        }
      }
      else {
        problems.push(`${p.id}/${a.id}: llm prompt answer is missing "familiarity"`);
        score = 0;
      }
      return { id: a.id, label: a.label, aliases: a.aliases, score };
    });
    const r = tierPrompt(p, scored);
    problems.push(...r.problems.map((m) => `${p.id}: ${m}`));
    scores[p.id] = r.scores;
    return r.prompt;
  });

  const existing = readPack(draft.id);
  let pack: Pack = { id: draft.id, name: draft.name, version: existing?.version ?? 1, prompts };
  if (existing && !samePackContent(existing, pack)) pack = { ...pack, version: existing.version + 1 };
  problems.push(...validatePack(pack).map((i) => `${i.where}: ${i.message}`));
  return { pack, problems, scores };
}

/** Build one draft into content/packs + content/reviews. Returns the problems found. */
export function buildAndWrite(draft: Draft, force = false): { pack: Pack; problems: string[] } {
  const { pack, problems, scores } = buildFromDraft(draft);
  if (problems.length === 0 || force) {
    writePack(pack);
    mkdirSync(REVIEWS_DIR, { recursive: true });
    writeFileSync(path.join(REVIEWS_DIR, `${draft.id}.md`), reviewMarkdown(pack, scores));
  }
  return { pack, problems };
}

/** Familiarity score per answer, as build-pack computes it (exported for generate-pack's tier pass). */
export function scoreDraftPrompt(p: Draft['prompts'][number]): ScoredAnswer[] {
  const need = p.rarityMethod === 'frequency' ? p.answers.filter((a) => a.familiarity === undefined).map((a) => a.label) : [];
  const zipf = zipfScores(need);
  let zi = 0;
  return p.answers.map((a) => ({
    id: a.id,
    label: a.label,
    aliases: a.aliases,
    score: a.familiarity ?? (p.rarityMethod === 'frequency' ? zipf[zi++]! : 0),
  }));
}

function main() {
  const args = process.argv.slice(2);
  const ids = args.includes('--all')
    ? readdirSync(DRAFTS_DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
    : args.filter((a) => !a.startsWith('--'));
  if (ids.length === 0) {
    console.error('usage: content:build -- <draft-id ...> | --all');
    process.exit(2);
  }
  let failed = false;
  for (const id of ids) {
    const file = path.join(DRAFTS_DIR, `${id}.json`);
    if (!existsSync(file)) {
      console.error(`✗ no draft at ${file}`);
      failed = true;
      continue;
    }
    const draft = DraftSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    const { pack, problems } = buildAndWrite(draft, args.includes('--force'));
    if (problems.length > 0) {
      failed = true;
      console.error(`✗ ${id}: ${problems.length} problem(s)`);
      for (const p of problems) console.error(`  - ${p}`);
      if (!args.includes('--force')) continue;
    }
    const n = pack.prompts.reduce((s, p) => s + p.answers.length, 0);
    console.log(`✓ ${id} v${pack.version}: ${pack.prompts.length} prompts, ${n} answers`);
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
