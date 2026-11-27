import { tierByRank } from './branding.ts';
import type {
  PublicMatch,
  PublicPlayer,
  PublicRound,
  PublicState,
  PublicSubmission,
  RoomState,
  Round,
} from './types.ts';

/**
 * Build the per-viewer broadcast state. Enforces the doc's secrecy rules:
 * - while answering, others appear only as submitted true/false (never their text)
 * - the answer list is never sent; tiers appear only on revealed answers
 * - token hashes and bot plans never leave the server
 */
export function toPublicState(s: RoomState, viewerId: string, now: number): PublicState {
  const m = s.match;
  const last = m?.rounds[m.rounds.length - 1];
  const inRound =
    !!last &&
    ((s.phase === 'prompt' && !m!.loadingPrompt && !m!.paused) || s.phase === 'answering' || s.phase === 'reveal');
  const current = inRound ? last : undefined;

  const players: PublicPlayer[] = Object.values(s.players)
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map((p) => {
      const sub = s.phase === 'answering' ? current?.submissions[p.id] : undefined;
      const pub: PublicPlayer = {
        id: p.id,
        nickname: p.nickname,
        isBot: p.isBot,
        connected: p.connected && !p.left,
        joinedAt: p.joinedAt,
        status: p.status,
        isHost: s.hostId === p.id,
        submitted: !!sub && !sub.ghost,
      };
      if (p.botDifficulty) pub.botDifficulty = p.botDifficulty;
      if (p.eliminatedInRound !== undefined) pub.eliminatedInRound = p.eliminatedInRound;
      return pub;
    });

  let match: PublicMatch | null = null;
  if (m) {
    const showAll = s.phase === 'results';
    const history = m.rounds
      .filter((r) => r !== current && r.outcome)
      .map((r) => publicRound(s, r, viewerId, showAll, showAll && s.settings.showRarest));
    match = {
      id: m.id,
      roundCount: m.rounds.length,
      consecutiveVoids: m.consecutiveVoids,
      current: current ? publicRound(s, current, viewerId, true, false) : null,
      history,
      winnerIds: m.winnerIds ?? null,
      endReason: m.endReason ?? null,
      paused: m.paused ?? null,
      loadingPrompt: !!m.loadingPrompt,
    };
  }

  return {
    code: s.code,
    you: viewerId,
    hostId: s.hostId,
    settings: s.settings,
    availablePacks: s.availablePacks,
    players,
    phase: s.phase,
    phaseEndsAt: s.phaseEndsAt,
    serverNow: now,
    match,
  };
}

function publicRound(
  s: RoomState,
  r: Round,
  viewerId: string,
  includeSubmissions: boolean,
  includeRarest: boolean,
): PublicRound {
  const mine = r.submissions[viewerId];
  return {
    id: r.id,
    index: r.index,
    promptText: r.promptText,
    submissions: includeSubmissions && r.outcome ? revealedSubmissions(s, r) : null,
    outcome: r.outcome ?? null,
    yours: mine ? { raw: mine.raw, ghost: mine.ghost } : null,
    rarest: includeRarest ? r.rarest : null,
  };
}

function revealedSubmissions(s: RoomState, r: Round): PublicSubmission[] {
  const out: PublicSubmission[] = [];
  const counted = new Set<string>();
  // Every player alive when the round resolved gets a card, including the missing ones.
  const aliveIds = r.outcome ? [...new Set([...r.aliveAtStart, ...Object.keys(r.outcome.reason)])] : r.aliveAtStart;
  for (const id of aliveIds) {
    counted.add(id);
    const sub = r.submissions[id];
    if (!sub || sub.ghost) {
      out.push({ playerId: id, raw: '', matchedLabel: null, tier: null, tierKey: null, fuzzy: false, ghost: false, verdict: 'missing', disputed: false });
      continue;
    }
    out.push(toPublicSubmission(id, sub));
  }
  for (const [id, sub] of Object.entries(r.submissions)) {
    if (counted.has(id) || !sub.ghost) continue;
    if (!s.players[id]) continue;
    out.push(toPublicSubmission(id, sub));
  }
  return out;
}

function toPublicSubmission(playerId: string, sub: Round['submissions'][string]): PublicSubmission {
  return {
    playerId,
    raw: sub.raw,
    matchedLabel: sub.matchedLabel,
    tier: sub.tier,
    tierKey: sub.tier ? tierByRank(sub.tier).key : null,
    fuzzy: sub.fuzzy,
    ghost: sub.ghost,
    verdict: sub.matchedAnswerId ? 'valid' : 'invalid',
    disputed: !!sub.disputed,
  };
}
