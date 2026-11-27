import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { PackSchema, type Pack } from '@deep-end/game-core';
import { PACKS_DIR } from './paths.ts';

export function packPath(id: string) {
  return path.join(PACKS_DIR, `${id}.json`);
}

export function readPack(id: string): Pack | null {
  const p = packPath(id);
  if (!existsSync(p)) return null;
  return PackSchema.parse(JSON.parse(readFileSync(p, 'utf8')));
}

export function listPackIds(): string[] {
  if (!existsSync(PACKS_DIR)) return [];
  return readdirSync(PACKS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .sort();
}

/** Packs are written one answer per line so PR diffs stay readable. */
export function formatPack(pack: Pack): string {
  const out: string[] = ['{'];
  out.push(`  "id": ${JSON.stringify(pack.id)},`);
  out.push(`  "name": ${JSON.stringify(pack.name)},`);
  out.push(`  "version": ${pack.version},`);
  out.push('  "prompts": [');
  pack.prompts.forEach((p, pi) => {
    out.push('    {');
    out.push(`      "id": ${JSON.stringify(p.id)},`);
    out.push(`      "text": ${JSON.stringify(p.text)},`);
    out.push(`      "rarityMethod": ${JSON.stringify(p.rarityMethod)},`);
    if (p.pearlReason) out.push(`      "pearlReason": ${JSON.stringify(p.pearlReason)},`);
    out.push('      "answers": [');
    p.answers.forEach((a, ai) => {
      const comma = ai < p.answers.length - 1 ? ',' : '';
      out.push(`        ${JSON.stringify({ id: a.id, label: a.label, aliases: a.aliases, tier: a.tier })}${comma}`);
    });
    out.push('      ]');
    out.push(`    }${pi < pack.prompts.length - 1 ? ',' : ''}`);
  });
  out.push('  ]');
  out.push('}');
  return out.join('\n') + '\n';
}

export function writePack(pack: Pack) {
  mkdirSync(PACKS_DIR, { recursive: true });
  writeFileSync(packPath(pack.id), formatPack(pack));
}

/** Content equality ignoring the version number. */
export function samePackContent(a: Pack, b: Pack): boolean {
  return JSON.stringify({ ...a, version: 0 }) === JSON.stringify({ ...b, version: 0 });
}
