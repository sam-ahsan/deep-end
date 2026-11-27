import type { TierKey, TierRank } from './branding.ts';

export type Phase = 'lobby' | 'prompt' | 'answering' | 'reveal' | 'results';
export type BotDifficulty = 'easy' | 'normal' | 'hard';
export type PlayerStatus = 'waiting' | 'alive' | 'eliminated' | 'spectator';
export type EliminationReason = 'invalid' | 'missing' | 'most_common';

export interface Settings {
  answerSeconds: number;
  packIds: string[];
  maxPlayers: number;
  showRarest: boolean;
}

export interface PackSummary {
  id: string;
  name: string;
  promptCount: number;
}

export interface Player {
  id: string;
  nickname: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  /** SHA-256 hex of the seat token. Never broadcast. Empty for bots. */
  tokenHash: string;
  connected: boolean;
  joinedAt: number;
  status: PlayerStatus;
  eliminatedInRound?: number;
  /** Player pressed "Leave" mid-match; removed when the room returns to the lobby. */
  left?: boolean;
}

/** Answer as stored in packs / D1. */
export interface Answer {
  id: string;
  label: string;
  aliases: string[];
  tier: TierRank;
}

/** A prompt with its full answer list. Lives only in server memory, never in broadcast state. */
export interface LoadedPrompt {
  promptId: string;
  packId: string;
  packVersion: number;
  text: string;
  answers: Answer[];
}

export interface Submission {
  raw: string;
  matchedAnswerId: string | null;
  /** Denormalised at submit time so reveal/results never need the answer list. */
  matchedLabel: string | null;
  tier: TierRank | null;
  /** True when the match needed the fuzzy fallback (shown as "bananna → Banana"). */
  fuzzy: boolean;
  ghost: boolean;
  at: number;
  disputed?: boolean;
}

export interface RoundOutcome {
  eliminated: string[];
  reason: Record<string, EliminationReason>;
  void: boolean;
}

export interface BotPlan {
  playerId: string;
  at: number;
  /** null = this bot "misses" the round. */
  text: string | null;
}

export interface RareAnswer {
  label: string;
  tier: TierRank;
}

export interface Round {
  /** Opaque id clients echo back on submit/dispute. */
  id: string;
  index: number;
  promptId: string;
  promptText: string;
  packVersion: number;
  submissions: Record<string, Submission>;
  /** Living player ids at the moment answering started. */
  aliveAtStart: string[];
  botPlans: BotPlan[];
  /** The 5 rarest valid answers, revealed on Results only when settings.showRarest. */
  rarest: RareAnswer[];
  outcome?: RoundOutcome;
}

export interface Match {
  id: string;
  startedAt: number;
  endedAt?: number;
  usedPromptIds: string[];
  consecutiveVoids: number;
  voidRounds: number;
  rounds: Round[];
  /** Set when the match ends. A single id = outright win; several = shared win. */
  winnerIds?: string[];
  endReason?: 'last_standing' | 'void_cap' | 'prompts_exhausted' | 'ended_by_host';
  /** Prompt loading failed twice; the host can retry or end the match. */
  paused?: { reason: 'server_busy' };
  /** True while a prompt load is in flight (phase = prompt, phaseEndsAt = null). */
  loadingPrompt?: boolean;
  loadStartedAt?: number;
}

export interface RoomState {
  code: string;
  createdAt: number;
  hostId: string | null;
  settings: Settings;
  availablePacks: PackSummary[];
  players: Record<string, Player>;
  phase: Phase;
  phaseEndsAt: number | null;
  match: Match | null;
  /** Epoch ms when the last socket closed; null while anyone is connected. */
  emptySince: number | null;
}

// ---------------------------------------------------------------------------
// Public (broadcast) shapes. Built per viewer by toPublicState().
// ---------------------------------------------------------------------------

export interface PublicPlayer {
  id: string;
  nickname: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  connected: boolean;
  joinedAt: number;
  status: PlayerStatus;
  eliminatedInRound?: number;
  isHost: boolean;
  /** Only meaningful during answering: has this player locked an answer in? */
  submitted: boolean;
}

export type SubmissionVerdict = 'valid' | 'invalid' | 'missing';

export interface PublicSubmission {
  playerId: string;
  raw: string;
  matchedLabel: string | null;
  tier: TierRank | null;
  tierKey: TierKey | null;
  fuzzy: boolean;
  ghost: boolean;
  verdict: SubmissionVerdict;
  disputed: boolean;
}

export interface PublicRound {
  id: string;
  index: number;
  promptText: string;
  /** Present only once the round is resolved (reveal/results or history). */
  submissions: PublicSubmission[] | null;
  outcome: RoundOutcome | null;
  /** The viewer's own answer, visible to them before reveal. */
  yours: { raw: string; ghost: boolean } | null;
  rarest: RareAnswer[] | null;
}

export interface PublicMatch {
  id: string;
  roundCount: number;
  consecutiveVoids: number;
  current: PublicRound | null;
  /** All rounds, fully revealed, only on the Results screen; otherwise past rounds without the current one. */
  history: PublicRound[];
  winnerIds: string[] | null;
  endReason: Match['endReason'] | null;
  paused: Match['paused'] | null;
  loadingPrompt: boolean;
}

export interface PublicState {
  code: string;
  you: string;
  hostId: string | null;
  settings: Settings;
  availablePacks: PackSummary[];
  players: PublicPlayer[];
  phase: Phase;
  phaseEndsAt: number | null;
  serverNow: number;
  match: PublicMatch | null;
}
