/**
 * One Durable Object per room code: the single authority for that room. It only performs I/O —
 * sockets, storage, D1, alarms — and executes the effects the pure game-core reducer returns.
 */
import { DurableObject } from 'cloudflare:workers';
import {
  buildIndex,
  ClientMessageSchema,
  createRoom,
  nextWakeAt,
  requiredPromptId,
  shouldDeleteRoom,
  step,
  toPublicState,
  type Effect,
  type ErrorCode,
  type Event,
  type LoadedPrompt,
  type PackSummary,
  type PromptIndex,
  type RoomState,
  type ServerMessage,
  type StepResult,
} from '@deep-end/game-core';
import { insertDispute, loadPromptById, pickPromptId, recordMatch } from './d1.ts';
import { newId, newToken, safeEqual, sha256Hex } from './crypto.ts';

const STATE_KEY = 'state';
/** The current prompt's answers live in their own key so a post-eviction reload needs no D1 read. */
const PROMPT_KEY = 'prompt';

interface Attachment {
  playerId: string;
}

export type JoinResult =
  | { ok: true; playerId: string; token: string }
  | { ok: false; code: ErrorCode; message: string };

export interface RoomSummary {
  exists: boolean;
  phase?: RoomState['phase'];
  playerCount?: number;
}

export class Room extends DurableObject<Env> {
  private state: RoomState | null = null;
  private prompt: PromptIndex | null = null;
  /** Test hook: integration tests shift the clock instead of sleeping through phase timers. */
  clockOffset = 0;

  private now(): number {
    return Date.now() + this.clockOffset;
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get<RoomState>(STATE_KEY)) ?? null;
    });
    // Heartbeats are answered by the runtime without waking the object (no billing, no wake-ups).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
  }

  // ---------------------------------------------------------------- RPC (called by the Worker)

  /** Create the room under this code. false = the code is already taken. */
  async init(code: string, packs: PackSummary[]): Promise<boolean> {
    if (this.state) return false;
    this.state = createRoom(code, packs, this.now());
    await this.persist();
    await this.scheduleAlarm();
    return true;
  }

  async summary(): Promise<RoomSummary> {
    if (!this.state) return { exists: false };
    return { exists: true, phase: this.state.phase, playerCount: Object.keys(this.state.players).length };
  }

  async join(nickname: string): Promise<JoinResult> {
    if (!this.state) return { ok: false, code: 'ROOM_NOT_FOUND', message: 'No room with that code.' };
    const playerId = newId();
    const token = newToken();
    const r = await this.dispatch({ type: 'join', playerId, nickname, tokenHash: await sha256Hex(token) });
    if (r?.error) return { ok: false, code: r.error.code, message: r.error.message };
    return { ok: true, playerId, token };
  }

  // ---------------------------------------------------------------- WebSockets

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 });
    }
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId') ?? '';
    const token = url.searchParams.get('token') ?? '';
    const player = this.state?.players[playerId];
    // Reject with a 1008 close after accepting, so browsers can tell "seat gone" from a network error.
    const ok = !!player && !player.isBot && safeEqual(player.tokenHash, await sha256Hex(token));

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    if (!ok) {
      server.accept();
      const code: ErrorCode = this.state ? 'UNKNOWN_PLAYER' : 'ROOM_NOT_FOUND';
      server.send(JSON.stringify({ type: 'error', code, message: 'Your seat in this room is gone.' } satisfies ServerMessage));
      server.close(4004, code);
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server, [playerId]);
    server.serializeAttachment({ playerId } satisfies Attachment);
    await this.dispatch({ type: 'connect', playerId });
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att || typeof message !== 'string' || message.length > 4096) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      return this.send(ws, { type: 'error', code: 'BAD_MESSAGE', message: 'Malformed message.' });
    }
    const msg = ClientMessageSchema.safeParse(parsed);
    if (!msg.success) return this.send(ws, { type: 'error', code: 'BAD_MESSAGE', message: 'Unknown message.' });
    if (msg.data.type === 'ping') return this.send(ws, { type: 'pong' });
    const r = await this.dispatch({ type: 'intent', playerId: att.playerId, msg: msg.data });
    // Duplicate submits are idempotent: no need to bother the client with an error toast.
    if (r?.error && r.error.code !== 'ALREADY_SUBMITTED') {
      this.send(ws, { type: 'error', code: r.error.code, message: r.error.message });
    }
    if (msg.data.type === 'leave') ws.close(1000, 'left');
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  private async onSocketGone(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att || !this.state?.players[att.playerId]) return;
    const others = this.ctx
      .getWebSockets(att.playerId)
      .filter((s) => s !== ws && s.readyState === WebSocket.OPEN);
    if (others.length === 0) await this.dispatch({ type: 'disconnect', playerId: att.playerId });
  }

  // ---------------------------------------------------------------- alarms

  override async alarm(): Promise<void> {
    if (!this.state) return;
    if (shouldDeleteRoom(this.state, this.now())) {
      for (const ws of this.ctx.getWebSockets()) ws.close(4000, 'room closed');
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.state = null;
      this.prompt = null;
      return;
    }
    await this.dispatch({ type: 'tick' });
  }

  // ---------------------------------------------------------------- core loop

  private async dispatch(event: Event): Promise<StepResult | null> {
    if (!this.state) return null;
    await this.ensurePrompt();
    const state = this.state;
    if (!state) return null;
    const r = step(state, event, { now: this.now(), rng: Math.random, prompt: this.prompt, newId: () => newId() });
    this.state = r.state;
    // Persist before broadcasting: hibernation can evict memory at any time.
    await this.persist();
    this.broadcast();
    await this.scheduleAlarm();
    for (const e of r.effects) await this.runEffect(e);
    return r;
  }

  private async runEffect(e: Effect): Promise<void> {
    switch (e.type) {
      case 'load_prompt':
        return this.loadNextPrompt(e.packIds, e.excludeIds, e.fallbackPackIds);
      case 'kick':
        for (const ws of this.ctx.getWebSockets(e.playerId)) {
          this.send(ws, { type: 'kicked' });
          ws.close(4001, 'kicked');
        }
        return;
      case 'dispute':
        try {
          await insertDispute(this.env.DB, e);
        } catch (err) {
          console.error('dispute insert failed', err);
        }
        return;
      case 'record_match':
        try {
          await recordMatch(this.env.DB, e.summary);
        } catch (err) {
          console.error('match summary insert failed', err);
        }
        return;
    }
  }

  /** D1 unavailable or over the free-tier limit: retry once, then pause with "server busy". */
  private async loadNextPrompt(packIds: string[], excludeIds: string[], fallbackPackIds: string[]) {
    let loaded: LoadedPrompt | null = null;
    let exhausted = false;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        // Selected packs first; if they're used up, fall back to all enabled packs.
        const id = (await pickPromptId(this.env.DB, packIds, excludeIds)) ?? (await pickPromptId(this.env.DB, fallbackPackIds, excludeIds));
        if (!id) {
          exhausted = true;
          break;
        }
        loaded = await loadPromptById(this.env.DB, id);
        if (loaded) break;
      } catch (err) {
        console.error(`prompt load failed (attempt ${attempt})`, err);
      }
    }
    if (exhausted) {
      await this.dispatch({ type: 'prompts_exhausted' });
      return;
    }
    if (!loaded) {
      await this.dispatch({ type: 'prompt_failed' });
      return;
    }
    this.prompt = buildIndex(loaded);
    await this.ctx.storage.put(PROMPT_KEY, loaded);
    await this.dispatch({ type: 'prompt_loaded' });
  }

  /** After eviction, reload the current round's answer list (DO storage first, then D1). */
  private async ensurePrompt() {
    const id = this.state ? requiredPromptId(this.state) : null;
    if (!id || this.prompt?.prompt.promptId === id) return;
    let loaded = (await this.ctx.storage.get<LoadedPrompt>(PROMPT_KEY)) ?? null;
    if (loaded?.promptId !== id) {
      try {
        loaded = await loadPromptById(this.env.DB, id);
      } catch (err) {
        console.error('prompt reload failed', err);
        loaded = null;
      }
    }
    if (loaded) this.prompt = buildIndex(loaded);
  }

  private async persist() {
    if (this.state) await this.ctx.storage.put(STATE_KEY, this.state);
  }

  private async scheduleAlarm() {
    const at = this.state ? nextWakeAt(this.state) : null;
    if (at === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(at - this.clockOffset);
  }

  private broadcast() {
    const state = this.state;
    if (!state) return;
    const now = this.now();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (!att || !state.players[att.playerId]) continue;
      this.send(ws, { type: 'state', state: toPublicState(state, att.playerId, now) });
    }
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already closing; the close handler will clean up.
    }
  }
}
