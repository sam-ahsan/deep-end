import { describe, expect, it } from 'vitest';
import {
  buildIndex,
  createRoom,
  nextWakeAt,
  PROMPT_COUNTDOWN_MS,
  requiredPromptId,
  seededRng,
  shouldDeleteRoom,
  step,
  SUBMIT_GRACE_MS,
  toPublicState,
  type ClientMessage,
  type Effect,
  type Event,
  type LoadedPrompt,
  type RoomState,
  type StepResult,
} from '../src/index.ts';
import { fruitPrompt } from './fixtures.ts';

/** Small harness that plays the DO's role: executes load_prompt effects synchronously. */
class Harness {
  state: RoomState;
  now = 1_000_000;
  rng = seededRng(99);
  idSeq = 0;
  prompts: LoadedPrompt[];
  loaded: LoadedPrompt | null = null;
  effects: Effect[] = [];
  last!: StepResult;
  autoLoad = true;

  constructor(prompts: LoadedPrompt[] = [fruitPrompt, { ...fruitPrompt, promptId: 'p2', text: 'Another fruit' }, { ...fruitPrompt, promptId: 'p3', text: 'Fruit 3' }, { ...fruitPrompt, promptId: 'p4', text: 'Fruit 4' }, { ...fruitPrompt, promptId: 'p5', text: 'Fruit 5' }]) {
    this.prompts = prompts;
    this.state = createRoom('ABCD', [{ id: 'food', name: 'Food', promptCount: prompts.length }], this.now);
  }

  dispatch(event: Event): StepResult {
    const r = step(this.state, event, {
      now: this.now,
      rng: this.rng,
      prompt: this.loaded ? buildIndex(this.loaded) : null,
      newId: () => `id${++this.idSeq}`,
    });
    this.state = r.state;
    this.last = r;
    this.effects.push(...r.effects);
    for (const e of r.effects) {
      if (e.type === 'load_prompt' && this.autoLoad) this.load(e.excludeIds);
    }
    return r;
  }

  load(exclude: string[]) {
    const next = this.prompts.find((p) => !exclude.includes(p.promptId));
    if (!next) return this.dispatch({ type: 'prompts_exhausted' });
    this.loaded = next;
    this.dispatch({ type: 'prompt_loaded' });
  }

  join(id: string, nickname = id) {
    const r = this.dispatch({ type: 'join', playerId: id, nickname, tokenHash: `h-${id}` });
    if (!r.error) this.dispatch({ type: 'connect', playerId: id });
    return r;
  }
  intent(playerId: string, msg: ClientMessage) {
    return this.dispatch({ type: 'intent', playerId, msg });
  }
  advance(ms: number) {
    this.now += ms;
    return this.dispatch({ type: 'tick' });
  }
  /** Jump to the next scheduled wake-up and tick. */
  wake() {
    const at = nextWakeAt(this.state);
    if (at === null) throw new Error('nothing scheduled');
    this.now = Math.max(this.now, at);
    return this.dispatch({ type: 'tick' });
  }
  get round() {
    const m = this.state.match!;
    return m.rounds[m.rounds.length - 1]!;
  }
  toAnswering() {
    expect(this.state.phase).toBe('prompt');
    this.advance(PROMPT_COUNTDOWN_MS);
    expect(this.state.phase).toBe('answering');
  }
  submit(id: string, text: string) {
    return this.intent(id, { type: 'submit_answer', roundId: this.round.id, text });
  }
}

function lobbyWith(...ids: string[]) {
  const h = new Harness();
  for (const id of ids) h.join(id);
  return h;
}

describe('lobby', () => {
  it('first joiner is host; duplicate nicknames get #2', () => {
    const h = new Harness();
    h.join('a', 'Sam');
    h.join('b', 'Sam');
    expect(h.state.hostId).toBe('a');
    expect(h.state.players.b!.nickname).toBe('Sam #2');
  });

  it('rejects blank nicknames and full rooms', () => {
    const h = new Harness();
    expect(h.join('a', '   ').error?.code).toBe('INVALID_NICKNAME');
    h.join('a');
    h.intent('a', { type: 'update_settings', settings: { maxPlayers: 2 } });
    h.join('b');
    expect(h.join('c').error?.code).toBe('ROOM_FULL');
  });

  it('only the host may change settings, and values are validated', () => {
    const h = lobbyWith('a', 'b');
    expect(h.intent('b', { type: 'update_settings', settings: { answerSeconds: 30 } }).error?.code).toBe('NOT_HOST');
    expect(h.intent('a', { type: 'update_settings', settings: { answerSeconds: 12 } }).error?.code).toBe('INVALID_SETTINGS');
    expect(h.intent('a', { type: 'update_settings', settings: { answerSeconds: 50 } }).error?.code).toBe('INVALID_SETTINGS');
    expect(h.intent('a', { type: 'update_settings', settings: { packIds: [] } }).error?.code).toBe('INVALID_SETTINGS');
    expect(h.intent('a', { type: 'update_settings', settings: { packIds: ['nope'] } }).error?.code).toBe('INVALID_SETTINGS');
    expect(h.intent('a', { type: 'update_settings', settings: { maxPlayers: 1 } }).error?.code).toBe('INVALID_SETTINGS');
    h.intent('a', { type: 'update_settings', settings: { answerSeconds: 30, showRarest: false } });
    expect(h.state.settings).toMatchObject({ answerSeconds: 30, showRarest: false });
  });

  it('host passes to the earliest connected human on disconnect, and does not return automatically', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.dispatch({ type: 'disconnect', playerId: 'a' });
    expect(h.state.hostId).toBe('b');
    h.dispatch({ type: 'connect', playerId: 'a' });
    expect(h.state.hostId).toBe('b');
  });

  it('bots: add, change difficulty, remove; start needs 2 participants', () => {
    const h = lobbyWith('a');
    expect(h.intent('a', { type: 'start_match' }).error?.code).toBe('NOT_ENOUGH_PLAYERS');
    h.intent('a', { type: 'add_bot', difficulty: 'easy' });
    const bot = Object.values(h.state.players).find((p) => p.isBot)!;
    expect(bot.nickname.startsWith('Bot ')).toBe(true);
    h.intent('a', { type: 'set_bot_difficulty', playerId: bot.id, difficulty: 'hard' });
    expect(h.state.players[bot.id]!.botDifficulty).toBe('hard');
    h.intent('a', { type: 'remove_bot', playerId: bot.id });
    expect(h.state.players[bot.id]).toBeUndefined();
  });

  it('kick removes the player and emits a kick effect', () => {
    const h = lobbyWith('a', 'b');
    const r = h.intent('a', { type: 'kick', playerId: 'b' });
    expect(h.state.players.b).toBeUndefined();
    expect(r.effects).toContainEqual({ type: 'kick', playerId: 'b' });
  });
});

describe('match flow', () => {
  it('plays a full 3-player match to a winner', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    expect(h.state.phase).toBe('prompt');
    expect(h.state.phaseEndsAt).toBe(h.now + PROMPT_COUNTDOWN_MS);
    h.toAnswering();

    // a: Shallows, b: Reef, c: Twilight → a out
    h.submit('a', 'apple');
    h.submit('b', 'mango');
    expect(h.state.phase).toBe('answering');
    h.submit('c', 'lychee');
    expect(h.state.phase).toBe('reveal'); // ends early once everyone has submitted
    expect(h.round.outcome!.eliminated).toEqual(['a']);
    expect(h.state.players.a!.status).toBe('eliminated');
    expect(h.state.players.a!.eliminatedInRound).toBe(1);

    h.wake(); // reveal → next prompt (loaded synchronously)
    expect(h.state.phase).toBe('prompt');
    expect(h.state.match!.rounds).toHaveLength(2);
    h.toAnswering();

    // ghost answer from eliminated a doesn't count
    expect(h.intent('a', { type: 'submit_answer', roundId: h.round.id, text: 'durian' }).error?.code).toBe('NOT_ALIVE');
    h.intent('a', { type: 'ghost_answer', roundId: h.round.id, text: 'banana' });
    h.submit('b', 'durian');
    h.submit('c', 'kiwi');
    expect(h.round.outcome!.eliminated).toEqual(['c']);
    h.wake();
    expect(h.state.phase).toBe('results');
    expect(h.state.match!.winnerIds).toEqual(['b']);
    expect(h.state.match!.endReason).toBe('last_standing');
    expect(h.effects.some((e) => e.type === 'record_match')).toBe(true);
  });

  it('missing answers are eliminated at the deadline (+ grace)', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'durian');
    h.submit('b', 'salak');
    const deadline = h.state.phaseEndsAt!;
    h.now = deadline + SUBMIT_GRACE_MS - 1;
    // a late submit within the grace window is accepted
    expect(h.submit('c', 'mango').error).toBeUndefined();
    expect(h.state.phase).toBe('reveal');
  });

  it('rejects submissions after the grace window, wrong round ids and duplicates', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    expect(h.intent('a', { type: 'submit_answer', roundId: 'nope', text: 'apple' }).error?.code).toBe('WRONG_ROUND');
    h.submit('a', 'apple');
    expect(h.submit('a', 'durian').error?.code).toBe('ALREADY_SUBMITTED');
    expect(h.round.submissions.a!.raw).toBe('apple');
    h.now = h.state.phaseEndsAt! + SUBMIT_GRACE_MS + 1;
    expect(h.submit('b', 'apple').error?.code).toBe('WRONG_PHASE');
    h.dispatch({ type: 'tick' });
    expect(h.state.phase).toBe('reveal');
    expect(h.round.outcome!.reason).toMatchObject({ b: 'missing', c: 'missing' });
  });

  it('void rounds replay, and 3 in a row end in a shared win', () => {
    const h = lobbyWith('a', 'b');
    h.intent('a', { type: 'start_match' });
    for (let i = 0; i < 3; i++) {
      h.toAnswering();
      h.submit('a', 'apple');
      h.submit('b', 'banana');
      expect(h.round.outcome!.void).toBe(true);
      expect(h.state.players.a!.status).toBe('alive');
      h.wake();
    }
    expect(h.state.phase).toBe('results');
    expect(h.state.match!.endReason).toBe('void_cap');
    expect(h.state.match!.winnerIds!.sort()).toEqual(['a', 'b']);
  });

  it('a non-void round resets the void streak', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'apple');
    h.submit('b', 'banana');
    h.submit('c', 'orange');
    expect(h.state.match!.consecutiveVoids).toBe(1);
    h.wake();
    h.toAnswering();
    h.submit('a', 'apple');
    h.submit('b', 'durian');
    h.submit('c', 'salak');
    expect(h.state.match!.consecutiveVoids).toBe(0);
  });

  it('no prompt repeats; exhausting prompts ends in a shared win', () => {
    const h = new Harness([fruitPrompt]);
    h.join('a');
    h.join('b');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'apple');
    h.submit('b', 'banana');
    h.wake();
    expect(h.state.phase).toBe('results');
    expect(h.state.match!.endReason).toBe('prompts_exhausted');
    const loads = h.effects.filter((e) => e.type === 'load_prompt');
    expect(loads[1]).toMatchObject({ excludeIds: ['food-fruit'] });
  });

  it('a failed prompt load pauses; the host can retry', () => {
    const h = lobbyWith('a', 'b');
    h.autoLoad = false;
    h.intent('a', { type: 'start_match' });
    expect(h.state.match!.loadingPrompt).toBe(true);
    expect(requiredPromptId(h.state)).toBeNull();
    h.dispatch({ type: 'prompt_failed' });
    expect(h.state.match!.paused).toEqual({ reason: 'server_busy' });
    expect(h.intent('b', { type: 'retry_prompt' }).error?.code).toBe('NOT_HOST');
    h.autoLoad = true;
    h.intent('a', { type: 'retry_prompt' });
    expect(h.state.match!.paused).toBeUndefined();
    expect(h.state.phaseEndsAt).not.toBeNull();
  });

  it('a lost prompt load is retried after a timeout', () => {
    const h = lobbyWith('a', 'b');
    h.autoLoad = false;
    h.intent('a', { type: 'start_match' });
    const before = h.effects.filter((e) => e.type === 'load_prompt').length;
    h.wake();
    expect(h.effects.filter((e) => e.type === 'load_prompt').length).toBe(before + 1);
  });

  it('bots answer on their own and an all-bot remainder finishes the match', () => {
    const h = lobbyWith('a');
    h.intent('a', { type: 'add_bot', difficulty: 'hard' });
    h.intent('a', { type: 'add_bot', difficulty: 'easy' });
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', ''); // human submits blank → out
    let guard = 0;
    while (h.state.phase !== 'results' && guard++ < 200) {
      if (h.state.phase === 'answering' || h.state.phase === 'prompt' || h.state.phase === 'reveal') h.wake();
    }
    expect(h.state.phase).toBe('results');
    expect(h.state.players.a!.status).toBe('eliminated');
    const winners = h.state.match!.winnerIds!;
    expect(winners.every((id) => h.state.players[id]!.isBot)).toBe(true);
  });

  it('host can end a match early', () => {
    const h = lobbyWith('a', 'b');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.intent('a', { type: 'end_match' });
    expect(h.state.phase).toBe('results');
    expect(h.state.match!.rounds).toHaveLength(0);
  });

  it('mid-match joiners are spectators and get a seat next match', () => {
    const h = lobbyWith('a', 'b');
    h.intent('a', { type: 'start_match' });
    h.join('late');
    expect(h.state.players.late!.status).toBe('spectator');
    h.intent('a', { type: 'end_match' });
    h.intent('a', { type: 'return_to_lobby' });
    expect(h.state.players.late!.status).toBe('waiting');
    h.intent('a', { type: 'start_match' });
    expect(h.state.players.late!.status).toBe('alive');
  });

  it('rematch from results starts a fresh match', () => {
    const h = lobbyWith('a', 'b');
    h.intent('a', { type: 'start_match' });
    h.intent('a', { type: 'end_match' });
    const firstId = h.state.match!.id;
    h.intent('a', { type: 'start_match' });
    expect(h.state.match!.id).not.toBe(firstId);
    expect(h.state.phase).toBe('prompt');
  });

  it('leaving mid-match counts as missing at the deadline', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.intent('c', { type: 'leave' });
    h.submit('a', 'durian');
    h.submit('b', 'salak');
    h.wake();
    expect(h.round.outcome!.reason.c).toBe('missing');
    h.intent('a', { type: 'end_match' });
    h.intent('a', { type: 'return_to_lobby' });
    expect(h.state.players.c).toBeUndefined();
  });
});

describe('disputes', () => {
  it('only an invalid answer can be disputed, once', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'chair');
    h.submit('b', 'durian');
    h.submit('c', 'mango');
    const roundId = h.round.id;
    expect(h.intent('b', { type: 'dispute', roundId }).error?.code).toBe('CANNOT_DISPUTE');
    const r = h.intent('a', { type: 'dispute', roundId, note: 'it is a fruit!' });
    expect(r.error).toBeUndefined();
    expect(r.effects).toContainEqual({ type: 'dispute', promptId: 'food-fruit', rawAnswer: 'chair', normalized: 'chair', note: 'it is a fruit!', roomCode: 'ABCD' });
    expect(h.intent('a', { type: 'dispute', roundId }).error?.code).toBe('CANNOT_DISPUTE');
  });

  it('disputes are rejected outside reveal/results', () => {
    const h = lobbyWith('a', 'b');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'chair');
    expect(h.intent('a', { type: 'dispute', roundId: h.round.id }).error?.code).toBe('WRONG_PHASE');
  });
});

describe('scheduling + cleanup', () => {
  it('wakes for bot plans before the deadline', () => {
    const h = lobbyWith('a');
    h.intent('a', { type: 'add_bot', difficulty: 'hard' });
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    const plan = h.round.botPlans[0]!;
    expect(nextWakeAt(h.state)).toBe(plan.at);
  });

  it('deletes the room 30 minutes after the last socket closes', () => {
    const h = lobbyWith('a');
    h.dispatch({ type: 'disconnect', playerId: 'a' });
    expect(h.state.emptySince).toBe(h.now);
    expect(shouldDeleteRoom(h.state, h.now + 29 * 60_000)).toBe(false);
    expect(nextWakeAt(h.state)).toBe(h.now + 30 * 60_000);
    expect(shouldDeleteRoom(h.state, h.now + 30 * 60_000)).toBe(true);
  });
});

describe('toPublicState secrecy', () => {
  it('never leaks other answers before reveal, tokens, plans or answer lists', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'add_bot', difficulty: 'normal' });
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'zzzsecretzzz');
    const forB = JSON.stringify(toPublicState(h.state, 'b', h.now));
    expect(forB).not.toContain('zzzsecretzzz');
    expect(forB).not.toContain('h-a');
    expect(forB).not.toContain('tokenHash');
    expect(forB).not.toContain('botPlans');
    expect(forB).not.toContain('Mangosteen'); // rarest list / answer labels
    expect(forB).not.toContain('"tier"');
    const pub = toPublicState(h.state, 'b', h.now);
    expect(pub.players.find((p) => p.id === 'a')!.submitted).toBe(true);
    // a sees their own answer
    expect(toPublicState(h.state, 'a', h.now).match!.current!.yours).toEqual({ raw: 'zzzsecretzzz', ghost: false });
  });

  it('reveals submissions with tiers and missing cards after resolve', () => {
    const h = lobbyWith('a', 'b', 'c');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'bananna');
    h.submit('b', 'durian');
    h.wake(); // deadline: c missing
    const pub = toPublicState(h.state, 'b', h.now);
    const subs = pub.match!.current!.submissions!;
    expect(subs.find((s) => s.playerId === 'a')).toMatchObject({ matchedLabel: 'Banana', fuzzy: true, tierKey: 'shallows', verdict: 'valid' });
    expect(subs.find((s) => s.playerId === 'c')).toMatchObject({ verdict: 'missing' });
  });

  it('shows rarest answers on results only when enabled', () => {
    const h = lobbyWith('a', 'b');
    h.intent('a', { type: 'start_match' });
    h.toAnswering();
    h.submit('a', 'apple');
    h.submit('b', 'durian');
    h.wake();
    expect(h.state.phase).toBe('results');
    const pub = toPublicState(h.state, 'a', h.now);
    expect(pub.match!.history[0]!.rarest![0]).toEqual({ label: 'Salak', tier: 6 });
    h.state.settings.showRarest = false;
    expect(toPublicState(h.state, 'a', h.now).match!.history[0]!.rarest).toBeNull();
  });
});
