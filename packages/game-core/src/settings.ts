import type { PackSummary, Settings } from './types.ts';

export const SETTINGS_LIMITS = {
  answerSeconds: { min: 10, max: 45, step: 5, default: 25 },
  maxPlayers: { min: 2, max: 12, default: 8 },
} as const;

/** DECISION: total roster cap (seats + mid-match spectators) keeps stored state bounded. */
export const MAX_ROSTER = 16;
export const NICKNAME_MAX = 16;

export const PROMPT_COUNTDOWN_MS = 3000;
export const SUBMIT_GRACE_MS = 300;
export const IDLE_CLEANUP_MS = 30 * 60 * 1000;
/** Reveal timing: ~600 ms per card + 1.5 s for eliminations, plus time to read. */
export const REVEAL_PER_CARD_MS = 600;
export const REVEAL_ELIM_PAUSE_MS = 1500;
/** DECISION: 2.5 s intro/read buffer so a 6-player reveal lands near the doc's "about 8 s". */
export const REVEAL_BASE_MS = 2500;

export function revealDurationMs(cardCount: number): number {
  return REVEAL_BASE_MS + REVEAL_PER_CARD_MS * cardCount + REVEAL_ELIM_PAUSE_MS;
}

export function defaultSettings(packs: readonly PackSummary[]): Settings {
  return {
    answerSeconds: SETTINGS_LIMITS.answerSeconds.default,
    packIds: packs.map((p) => p.id),
    maxPlayers: SETTINGS_LIMITS.maxPlayers.default,
    showRarest: true,
  };
}

export type SettingsError = 'INVALID_SETTINGS';

/** Merge a partial update, validating every field. Returns null when invalid. */
export function applySettings(
  current: Settings,
  patch: Partial<Settings>,
  ctx: { availablePackIds: readonly string[]; seatedCount: number },
): Settings | null {
  const next: Settings = { ...current, ...patch, packIds: patch.packIds ? [...new Set(patch.packIds)] : current.packIds };
  const a = SETTINGS_LIMITS.answerSeconds;
  if (!Number.isInteger(next.answerSeconds) || next.answerSeconds < a.min || next.answerSeconds > a.max) return null;
  if ((next.answerSeconds - a.min) % a.step !== 0) return null;
  const m = SETTINGS_LIMITS.maxPlayers;
  if (!Number.isInteger(next.maxPlayers) || next.maxPlayers < m.min || next.maxPlayers > m.max) return null;
  if (next.maxPlayers < ctx.seatedCount) return null;
  if (next.packIds.length === 0) return null;
  if (!next.packIds.every((id) => ctx.availablePackIds.includes(id))) return null;
  if (typeof next.showRarest !== 'boolean') return null;
  return next;
}

/** Trim, collapse whitespace, strip control chars, cap length. Returns null when empty. */
export function cleanNickname(raw: string): string | null {
  const s = raw.replace(/\p{C}+/gu, '').replace(/\s+/g, ' ').trim().slice(0, NICKNAME_MAX).trim();
  return s.length > 0 ? s : null;
}

/** "Sam" → "Sam #2" when taken (the doc's duplicate-nickname rule). */
export function uniqueNickname(wanted: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  if (!used.has(wanted.toLowerCase())) return wanted;
  for (let i = 2; ; i++) {
    const n = `${wanted} #${i}`;
    if (!used.has(n.toLowerCase())) return n;
  }
}
