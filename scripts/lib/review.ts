import { TIERS, type Pack } from '@deep-end/game-core';

/** Markdown summary for a human skim in the PR: each prompt's answers grouped by tier. */
export function reviewMarkdown(pack: Pack, scores: Record<string, Record<string, number>>): string {
  const lines: string[] = [`# ${pack.name} (\`${pack.id}\`, v${pack.version})`, '', `${pack.prompts.length} prompts.`, ''];
  for (const p of pack.prompts) {
    lines.push(`## ${p.text}`, '', `\`${p.id}\` · ${p.answers.length} answers · rarity: ${p.rarityMethod}`, '');
    if (p.pearlReason) lines.push(`> Pearl: ${p.pearlReason}`, '');
    for (const t of [...TIERS].reverse()) {
      const inTier = p.answers.filter((a) => a.tier === t.key);
      if (inTier.length === 0) continue;
      const s = scores[p.id] ?? {};
      const items = inTier
        .sort((a, b) => (s[b.id] ?? 0) - (s[a.id] ?? 0))
        .map((a) => (s[a.id] !== undefined ? `${a.label} (${s[a.id]!.toFixed(2)})` : a.label));
      lines.push(`- **${t.label}** (${inTier.length}): ${items.join(', ')}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
