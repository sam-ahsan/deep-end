/**
 * The room state machine. A pure reducer: (state, event, ctx) → { state, effects, error }.
 * The Durable Object only performs I/O (sockets, storage, D1, alarms) and executes effects;
 * every game rule lives here.
 *
 * DECISION (doc's state-machine diagram was missing; derived from the round flow):
 *   lobby → prompt → answering → reveal → (prompt | results) → lobby
 *   A void round goes reveal ("Everyone fell — replaying") → prompt.
 *   Results → prompt is also allowed (host "Rematch").
 */
import { nextBotName, planBots } from './bots.ts';
import { resolveRound, VOID_ROUND_CAP } from './eliminate.ts';
import { matchAnswer, rarestAnswers, type PromptIndex } from './match.ts';
import { normalize } from './normalize.ts';
import type { Rng } from './rng.ts';
import type { ClientMessage, ErrorCode } from './schemas.ts';
import {
  applySettings,
  cleanNickname,
  defaultSettings,
  IDLE_CLEANUP_MS,
  MAX_ROSTER,
  PROMPT_COUNTDOWN_MS,
  revealDurationMs,
  SUBMIT_GRACE_MS,
  uniqueNickname,
} from './settings.ts';
import type { Match, PackSummary, Player, RoomState, Round, Submission } from './types.ts';

/** If a prompt load hasn't come back in this long (e.g. the DO was evicted mid-load), retry it. */
export const PROMPT_LOAD_RETRY_MS = 10_000;

export interface Ctx {
  now: number;
  rng: Rng;
  /** The current round's prompt index, loaded by the DO. Required for submit/answering. */
  prompt: PromptIndex | null;
  newId: () => string;
}

export type Event =
  | { type: 'join'; playerId: string; nickname: string; tokenHash: string }
  | { type: 'connect'; playerId: string }
  | { type: 'disconnect'; playerId: string }
  | { type: 'intent'; playerId: string; msg: ClientMessage }
  /** ctx.prompt holds the freshly loaded prompt. */
  | { type: 'prompt_loaded' }
  | { type: 'prompt_failed' }
  | { type: 'prompts_exhausted' }
  | { type: 'tick' };

export interface MatchSummary {
  id: string;
  roomCode: string;
  startedAt: number;
  endedAt: number;
  playerCount: number;
  botCount: number;
  rounds: number;
  voidRounds: number;
}

export type Effect =
  | { type: 'load_prompt'; packIds: string[]; excludeIds: string[]; fallbackPackIds: string[] }
  | {
      type: 'dispute';
      promptId: string;
      rawAnswer: string;
      normalized: string;
      note: string | null;
      roomCode: string;
    }
  | { type: 'record_match'; summary: MatchSummary }
  | { type: 'kick'; playerId: string };

export interface StepError {
  code: ErrorCode;
  message: string;
}

export interface StepResult {
  state: RoomState;
  effects: Effect[];
  error?: StepError;
}

// ---------------------------------------------------------------------------

export function createRoom(code: string, packs: PackSummary[], now: number): RoomState {
  return {
    code,
    createdAt: now,
    hostId: null,
    settings: defaultSettings(packs),
    availablePacks: packs,
    players: {},
    phase: 'lobby',
    phaseEndsAt: null,
    match: null,
    emptySince: now,
  };
}

class Draft {
  effects: Effect[] = [];
  error?: StepError;
  constructor(
    public s: RoomState,
    public ctx: Ctx,
  ) {}
  fail(code: ErrorCode, message: string): void {
    this.error = { code, message };
  }
}

export function step(state: RoomState, event: Event, ctx: Ctx): StepResult {
  const d = new Draft(JSON.parse(JSON.stringify(state)) as RoomState, ctx);
  switch (event.type) {
    case 'join':
      onJoin(d, event.playerId, event.nickname, event.tokenHash);
      break;
    case 'connect':
      onConnect(d, event.playerId);
      break;
    case 'disconnect':
      onDisconnect(d, event.playerId);
      break;
    case 'intent':
      onIntent(d, event.playerId, event.msg);
      break;
    case 'prompt_loaded':
      onPromptLoaded(d);
      break;
    case 'prompt_failed':
      if (d.s.match && d.s.phase === 'prompt') {
        d.s.match.loadingPrompt = false;
        delete d.s.match.loadStartedAt;
        d.s.match.paused = { reason: 'server_busy' };
      }
      break;
    case 'prompts_exhausted':
      if (d.s.match && d.s.phase === 'prompt') endMatch(d, 'prompts_exhausted');
      break;
    case 'tick':
      onTick(d);
      break;
  }
  const result: StepResult = { state: d.s, effects: d.effects };
  if (d.error) result.error = d.error;
  return result;
}

// ---------------------------------------------------------------------------
// helpers

const players = (s: RoomState) => Object.values(s.players);
const alive = (s: RoomState) =>
  players(s)
    .filter((p) => p.status === 'alive')
    .sort((a, b) => a.joinedAt - b.joinedAt);
const currentRound = (s: RoomState): Round | undefined => s.match?.rounds[s.match.rounds.length - 1];
const isHost = (d: Draft, playerId: string) => d.s.hostId === playerId;

function ensureHost(s: RoomState) {
  const host = s.hostId ? s.players[s.hostId] : undefined;
  const candidates = players(s)
    .filter((p) => !p.isBot && p.connected && !p.left)
    .sort((a, b) => a.joinedAt - b.joinedAt);
  if (!host || host.left) {
    // Prefer a connected human; otherwise any remaining human keeps the crown warm.
    const fallback = players(s)
      .filter((p) => !p.isBot && !p.left)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    s.hostId = candidates[0]?.id ?? fallback[0]?.id ?? null;
    return;
  }
  // Host disconnected → earliest-joined connected human. Handing it back is not automatic.
  if (!host.connected && candidates.length > 0) s.hostId = candidates[0]!.id;
}

function updateEmptySince(s: RoomState, now: number) {
  const anyone = players(s).some((p) => !p.isBot && p.connected);
  if (anyone) s.emptySince = null;
  else if (s.emptySince === null) s.emptySince = now;
}

function seatedCount(s: RoomState) {
  return players(s).filter((p) => !p.left).length;
}

// ---------------------------------------------------------------------------
// membership

function onJoin(d: Draft, playerId: string, rawNickname: string, tokenHash: string) {
  const s = d.s;
  const nick = cleanNickname(rawNickname);
  if (!nick) return d.fail('INVALID_NICKNAME', 'Pick a nickname (1–16 characters).');
  if (players(s).length >= MAX_ROSTER) return d.fail('ROOM_FULL', 'This room is full.');
  const inLobby = s.phase === 'lobby';
  if (inLobby && seatedCount(s) >= s.settings.maxPlayers) return d.fail('ROOM_FULL', 'This room is full.');

  const player: Player = {
    id: playerId,
    nickname: uniqueNickname(
      nick,
      players(s).map((p) => p.nickname),
    ),
    isBot: false,
    tokenHash,
    connected: false,
    joinedAt: d.ctx.now,
    // Joining mid-match is spectator-only; the seat starts with the next match.
    status: inLobby ? 'waiting' : 'spectator',
  };
  s.players[playerId] = player;
  if (!s.hostId) s.hostId = playerId;
}

function onConnect(d: Draft, playerId: string) {
  const p = d.s.players[playerId];
  if (!p) return;
  p.connected = true;
  updateEmptySince(d.s, d.ctx.now);
  ensureHost(d.s);
}

function onDisconnect(d: Draft, playerId: string) {
  const p = d.s.players[playerId];
  if (!p) return;
  p.connected = false;
  updateEmptySince(d.s, d.ctx.now);
  ensureHost(d.s);
}

function removePlayer(d: Draft, playerId: string) {
  delete d.s.players[playerId];
  ensureHost(d.s);
}

// ---------------------------------------------------------------------------
// intents

function onIntent(d: Draft, playerId: string, msg: ClientMessage) {
  const s = d.s;
  const me = s.players[playerId];
  if (!me) return d.fail('UNKNOWN_PLAYER', 'You are not in this room.');

  const hostOnly = () => {
    if (!isHost(d, playerId)) {
      d.fail('NOT_HOST', 'Only the host can do that.');
      return false;
    }
    return true;
  };
  const lobbyOnly = () => {
    if (s.phase !== 'lobby') {
      d.fail('MATCH_IN_PROGRESS', 'That can only be changed in the lobby.');
      return false;
    }
    return true;
  };

  switch (msg.type) {
    case 'ping':
      return;

    case 'update_settings': {
      if (!hostOnly() || !lobbyOnly()) return;
      const next = applySettings(s.settings, msg.settings, {
        availablePackIds: s.availablePacks.map((p) => p.id),
        seatedCount: seatedCount(s),
      });
      if (!next) return d.fail('INVALID_SETTINGS', 'Those settings are out of range.');
      s.settings = next;
      return;
    }

    case 'add_bot': {
      if (!hostOnly() || !lobbyOnly()) return;
      if (seatedCount(s) >= s.settings.maxPlayers || players(s).length >= MAX_ROSTER) {
        return d.fail('ROOM_FULL', 'No free seats for a bot.');
      }
      const id = d.ctx.newId();
      s.players[id] = {
        id,
        nickname: nextBotName(
          players(s).map((p) => p.nickname),
          d.ctx.rng,
        ),
        isBot: true,
        botDifficulty: msg.difficulty,
        tokenHash: '',
        connected: true,
        joinedAt: d.ctx.now,
        status: 'waiting',
      };
      return;
    }

    case 'remove_bot':
    case 'set_bot_difficulty': {
      if (!hostOnly() || !lobbyOnly()) return;
      const bot = s.players[msg.playerId];
      if (!bot?.isBot) return d.fail('UNKNOWN_PLAYER', 'No such bot.');
      if (msg.type === 'remove_bot') delete s.players[msg.playerId];
      else bot.botDifficulty = msg.difficulty;
      return;
    }

    case 'kick': {
      if (!hostOnly() || !lobbyOnly()) return;
      if (msg.playerId === playerId) return d.fail('UNKNOWN_PLAYER', "You can't kick yourself.");
      const target = s.players[msg.playerId];
      if (!target) return d.fail('UNKNOWN_PLAYER', 'No such player.');
      removePlayer(d, msg.playerId);
      if (!target.isBot) d.effects.push({ type: 'kick', playerId: msg.playerId });
      return;
    }

    case 'leave': {
      if (s.phase === 'lobby') {
        removePlayer(d, playerId);
      } else {
        // Mid-match: keep the seat so the round resolves normally (missing at the next deadline).
        me.left = true;
        me.connected = false;
        updateEmptySince(s, d.ctx.now);
        ensureHost(s);
      }
      return;
    }

    case 'start_match': {
      if (!hostOnly()) return;
      if (s.phase !== 'lobby' && s.phase !== 'results') {
        return d.fail('MATCH_IN_PROGRESS', 'A match is already running.');
      }
      startMatch(d);
      return;
    }

    case 'submit_answer':
    case 'ghost_answer':
      onSubmit(d, me, msg.roundId, msg.text, msg.type === 'ghost_answer');
      return;

    case 'dispute':
      onDispute(d, me, msg.roundId, msg.note ?? null);
      return;

    case 'return_to_lobby': {
      if (!hostOnly()) return;
      if (s.phase !== 'results') return d.fail('WRONG_PHASE', 'The match is still going.');
      for (const p of players(s)) if (p.left) delete s.players[p.id];
      for (const p of players(s)) {
        p.status = 'waiting';
        delete p.eliminatedInRound;
      }
      s.match = null;
      s.phase = 'lobby';
      s.phaseEndsAt = null;
      ensureHost(s);
      return;
    }

    case 'retry_prompt': {
      if (!hostOnly()) return;
      if (!s.match?.paused) return d.fail('WRONG_PHASE', 'Nothing to retry.');
      beginPromptLoad(d);
      return;
    }

    case 'end_match': {
      if (!hostOnly()) return;
      if (!s.match || s.phase === 'lobby' || s.phase === 'results') {
        return d.fail('WRONG_PHASE', 'No match to end.');
      }
      endMatch(d, 'ended_by_host');
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// match flow

function startMatch(d: Draft) {
  const s = d.s;
  for (const p of players(s)) if (p.left) delete s.players[p.id];
  const participants = players(s).filter((p) => p.isBot || p.connected);
  if (participants.length < 2) {
    return d.fail('NOT_ENOUGH_PLAYERS', 'You need at least 2 players (bots count).');
  }
  const seats = participants
    .sort((a, b) => Number(a.isBot) - Number(b.isBot) || a.joinedAt - b.joinedAt)
    .slice(0, s.settings.maxPlayers);
  const seatIds = new Set(seats.map((p) => p.id));
  for (const p of players(s)) {
    p.status = seatIds.has(p.id) ? 'alive' : 'spectator';
    delete p.eliminatedInRound;
  }
  s.match = {
    id: d.ctx.newId(),
    startedAt: d.ctx.now,
    usedPromptIds: [],
    consecutiveVoids: 0,
    voidRounds: 0,
    rounds: [],
  };
  beginPromptLoad(d);
}

function beginPromptLoad(d: Draft) {
  const s = d.s;
  const m = s.match!;
  s.phase = 'prompt';
  s.phaseEndsAt = null;
  delete m.paused;
  m.loadingPrompt = true;
  m.loadStartedAt = d.ctx.now;
  d.effects.push({
    type: 'load_prompt',
    packIds: [...s.settings.packIds],
    excludeIds: [...m.usedPromptIds],
    fallbackPackIds: s.availablePacks.map((p) => p.id),
  });
}

function onPromptLoaded(d: Draft) {
  const s = d.s;
  const m = s.match;
  const idx = d.ctx.prompt;
  if (!m || s.phase !== 'prompt' || !m.loadingPrompt || !idx) return;
  const p = idx.prompt;
  m.loadingPrompt = false;
  delete m.loadStartedAt;
  m.usedPromptIds.push(p.promptId);
  m.rounds.push({
    id: d.ctx.newId(),
    index: m.rounds.length + 1,
    promptId: p.promptId,
    promptText: p.text,
    packVersion: p.packVersion,
    submissions: {},
    aliveAtStart: [],
    botPlans: [],
    rarest: rarestAnswers(p, 5),
  });
  s.phaseEndsAt = d.ctx.now + PROMPT_COUNTDOWN_MS;
}

function startAnswering(d: Draft) {
  const s = d.s;
  const round = currentRound(s)!;
  const now = d.ctx.now;
  const answerMs = s.settings.answerSeconds * 1000;
  const living = alive(s);
  round.aliveAtStart = living.map((p) => p.id);
  const byTier = d.ctx.prompt?.byTier ?? new Map();
  round.botPlans = planBots(
    living.filter((p) => p.isBot).map((p) => ({ id: p.id, difficulty: p.botDifficulty ?? 'normal' })),
    byTier,
    now,
    answerMs,
    d.ctx.rng,
  );
  s.phase = 'answering';
  s.phaseEndsAt = now + answerMs;
}

function recordSubmission(d: Draft, round: Round, playerId: string, text: string, ghost: boolean) {
  const raw = text.trim();
  const sub: Submission = { raw, matchedAnswerId: null, matchedLabel: null, tier: null, fuzzy: false, ghost, at: d.ctx.now };
  if (d.ctx.prompt && d.ctx.prompt.prompt.promptId === round.promptId) {
    const r = matchAnswer(d.ctx.prompt, raw);
    if (r.ok) {
      sub.matchedAnswerId = r.answerId;
      sub.matchedLabel = r.label;
      sub.tier = r.tier;
      sub.fuzzy = r.fuzzy;
    }
  }
  round.submissions[playerId] = sub;
}

function onSubmit(d: Draft, me: Player, roundId: string, text: string, ghost: boolean) {
  const s = d.s;
  const round = currentRound(s);
  if (s.phase !== 'answering' || !round || s.phaseEndsAt === null) {
    return d.fail('WRONG_PHASE', 'Answers are closed.');
  }
  if (round.id !== roundId) return d.fail('WRONG_ROUND', 'That round is over.');
  if (d.ctx.now > s.phaseEndsAt + SUBMIT_GRACE_MS) return d.fail('WRONG_PHASE', 'Too late!');
  if (ghost) {
    if (me.status !== 'eliminated' && me.status !== 'spectator') {
      return d.fail('NOT_ALIVE', 'Ghost answers are for spectators.');
    }
  } else if (me.status !== 'alive') {
    return d.fail('NOT_ALIVE', "You're out this match — try a ghost answer.");
  }
  // Duplicate submits are idempotent per roundId: the first one stands.
  if (round.submissions[me.id]) return d.fail('ALREADY_SUBMITTED', 'Answer already locked in.');
  recordSubmission(d, round, me.id, text, ghost);
  if (!ghost) maybeResolveEarly(d);
}

function maybeResolveEarly(d: Draft) {
  const round = currentRound(d.s)!;
  const everyone = alive(d.s).every((p) => {
    const sub = round.submissions[p.id];
    return sub && !sub.ghost;
  });
  if (everyone) resolve(d);
}

function resolve(d: Draft) {
  const s = d.s;
  const m = s.match!;
  const round = currentRound(s)!;
  const living = alive(s).map((p) => p.id);
  const outcome = resolveRound(living, round.submissions);
  round.outcome = outcome;
  round.botPlans = [];
  if (outcome.void) {
    m.consecutiveVoids += 1;
    m.voidRounds += 1;
  } else {
    m.consecutiveVoids = 0;
    for (const id of outcome.eliminated) {
      const p = s.players[id];
      if (p) {
        p.status = 'eliminated';
        p.eliminatedInRound = round.index;
      }
    }
  }
  const ghostCount = Object.values(round.submissions).filter((x) => x.ghost).length;
  s.phase = 'reveal';
  s.phaseEndsAt = d.ctx.now + revealDurationMs(living.length + ghostCount);
}

function afterReveal(d: Draft) {
  const s = d.s;
  const m = s.match!;
  const living = alive(s);
  if (living.length <= 1) return endMatch(d, 'last_standing');
  // Void-round cap: after 3 void rounds in a row the survivors share the win (decided in the doc).
  if (m.consecutiveVoids >= VOID_ROUND_CAP) return endMatch(d, 'void_cap');
  beginPromptLoad(d);
}

function endMatch(d: Draft, reason: NonNullable<Match['endReason']>) {
  const s = d.s;
  const m = s.match!;
  // If the host ends mid-answering, discard the unresolved round.
  const last = currentRound(s);
  if (last && !last.outcome && reason === 'ended_by_host') m.rounds.pop();
  m.winnerIds = alive(s).map((p) => p.id);
  m.endReason = reason;
  m.endedAt = d.ctx.now;
  m.loadingPrompt = false;
  delete m.loadStartedAt;
  delete m.paused;
  s.phase = 'results';
  s.phaseEndsAt = null;
  const seated = players(s).filter((p) => p.status === 'alive' || p.status === 'eliminated');
  d.effects.push({
    type: 'record_match',
    summary: {
      id: m.id,
      roomCode: s.code,
      startedAt: m.startedAt,
      endedAt: d.ctx.now,
      playerCount: seated.filter((p) => !p.isBot).length,
      botCount: seated.filter((p) => p.isBot).length,
      rounds: m.rounds.length,
      voidRounds: m.voidRounds,
    },
  });
}

function onDispute(d: Draft, me: Player, roundId: string, note: string | null) {
  const s = d.s;
  if (s.phase !== 'reveal' && s.phase !== 'results') return d.fail('WRONG_PHASE', 'Disputes open at the reveal.');
  const round = s.match?.rounds.find((r) => r.id === roundId);
  const sub = round?.submissions[me.id];
  if (!round?.outcome || !sub || sub.raw.length === 0 || sub.matchedAnswerId !== null) {
    return d.fail('CANNOT_DISPUTE', 'Only answers ruled invalid can be disputed.');
  }
  if (sub.disputed) return d.fail('CANNOT_DISPUTE', 'Already disputed — thanks!');
  sub.disputed = true;
  d.effects.push({
    type: 'dispute',
    promptId: round.promptId,
    rawAnswer: sub.raw,
    normalized: normalize(sub.raw),
    note: note?.trim() ? note.trim() : null,
    roomCode: s.code,
  });
}

function onTick(d: Draft) {
  // Loop so a late alarm can advance through several due transitions in one go.
  for (let i = 0; i < 8; i++) {
    const s = d.s;
    const now = d.ctx.now;
    const before = `${s.phase}:${s.phaseEndsAt}:${s.match?.rounds.length ?? 0}`;

    if (s.phase === 'prompt' && s.match) {
      if (s.match.loadingPrompt && s.match.loadStartedAt !== undefined && now >= s.match.loadStartedAt + PROMPT_LOAD_RETRY_MS) {
        beginPromptLoad(d);
        return;
      }
      if (!s.match.loadingPrompt && !s.match.paused && s.phaseEndsAt !== null && now >= s.phaseEndsAt) {
        startAnswering(d);
      }
    } else if (s.phase === 'answering' && s.phaseEndsAt !== null) {
      const round = currentRound(s)!;
      for (const plan of [...round.botPlans].sort((a, b) => a.at - b.at)) {
        if (plan.at > now || round.submissions[plan.playerId]) continue;
        const bot = s.players[plan.playerId];
        if (bot?.status !== 'alive') continue;
        if (plan.text !== null) recordSubmission(d, round, plan.playerId, plan.text, false);
      }
      round.botPlans = round.botPlans.filter((p) => p.at > now && !round.submissions[p.playerId]);
      if (now >= s.phaseEndsAt + SUBMIT_GRACE_MS) resolve(d);
      else maybeResolveEarly(d);
    } else if (s.phase === 'reveal' && s.phaseEndsAt !== null && now >= s.phaseEndsAt) {
      afterReveal(d);
    }

    const after = `${s.phase}:${s.phaseEndsAt}:${s.match?.rounds.length ?? 0}`;
    if (after === before || d.effects.some((e) => e.type === 'load_prompt')) return;
  }
}

// ---------------------------------------------------------------------------
// scheduling

/** The single DO alarm should fire at the earliest of these. null = no alarm needed. */
export function nextWakeAt(s: RoomState): number | null {
  const times: number[] = [];
  if (s.phase === 'prompt' && s.match) {
    if (s.match.loadingPrompt && s.match.loadStartedAt !== undefined) times.push(s.match.loadStartedAt + PROMPT_LOAD_RETRY_MS);
    else if (s.phaseEndsAt !== null && !s.match.paused) times.push(s.phaseEndsAt);
  }
  if (s.phase === 'answering' && s.phaseEndsAt !== null) {
    times.push(s.phaseEndsAt + SUBMIT_GRACE_MS);
    const round = currentRound(s);
    for (const p of round?.botPlans ?? []) times.push(p.at);
  }
  if (s.phase === 'reveal' && s.phaseEndsAt !== null) times.push(s.phaseEndsAt);
  if (s.emptySince !== null) times.push(s.emptySince + IDLE_CLEANUP_MS);
  return times.length ? Math.min(...times) : null;
}

export function shouldDeleteRoom(s: RoomState, now: number): boolean {
  return s.emptySince !== null && now >= s.emptySince + IDLE_CLEANUP_MS;
}

/** The prompt id the DO must have loaded in memory to process events for this state. */
export function requiredPromptId(s: RoomState): string | null {
  if (s.phase !== 'prompt' && s.phase !== 'answering') return null;
  if (s.match?.loadingPrompt) return null;
  return currentRound(s)?.promptId ?? null;
}

