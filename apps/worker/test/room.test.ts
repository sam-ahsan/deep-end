import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { ClientMessage, PublicState, ServerMessage } from '@deep-end/game-core';
import type { Room } from '../src/room.ts';

const BASE = 'http://localhost';

async function api<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await exports.default.fetch(`${BASE}${path}`, init);
  return { status: res.status, body: (await res.json()) as T };
}

async function createRoom(): Promise<string> {
  const r = await api<{ code: string }>('/api/rooms', { method: 'POST' });
  expect(r.status).toBe(201);
  return r.body.code;
}

async function join(code: string, nickname: string) {
  const r = await api<{ playerId: string; token: string }>(`/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname }),
  });
  expect(r.status).toBe(201);
  return r.body;
}

class Client {
  frames: string[] = [];
  messages: ServerMessage[] = [];
  closed: { code: number } | null = null;
  constructor(public ws: WebSocket, public playerId: string) {
    ws.addEventListener('message', (e) => {
      const data = e.data as string;
      this.frames.push(data);
      this.messages.push(JSON.parse(data) as ServerMessage);
    });
    ws.addEventListener('close', (e) => {
      this.closed = { code: e.code };
    });
  }
  get state(): PublicState | undefined {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i]!;
      if (m.type === 'state') return m.state;
    }
    return undefined;
  }
  send(msg: ClientMessage) {
    this.ws.send(JSON.stringify(msg));
  }
  async waitFor(pred: (s: PublicState) => boolean, label = 'state'): Promise<PublicState> {
    for (let i = 0; i < 200; i++) {
      const s = this.state;
      if (s && pred(s)) return s;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`timed out waiting for ${label}; last phase=${this.state?.phase}`);
  }
}

async function connect(code: string, playerId: string, token: string): Promise<Client> {
  const res = await exports.default.fetch(`${BASE}/api/rooms/${code}/ws?playerId=${playerId}&token=${token}`, {
    headers: { Upgrade: 'websocket' },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket!;
  const client = new Client(ws, playerId);
  ws.accept();
  return client;
}

function stub(code: string) {
  const ns = env.ROOMS as DurableObjectNamespace<Room>;
  return ns.get(ns.idFromName(code));
}

/** Jump the room's clock to its next deadline and fire the alarm. */
async function advanceToDeadline(code: string, s: PublicState) {
  const target = (s.phaseEndsAt ?? s.serverNow) + 400;
  await runInDurableObject(stub(code), (room: Room) => {
    room.clockOffset += Math.max(0, target - (Date.now() + room.clockOffset));
  });
  await runDurableObjectAlarm(stub(code));
}

describe('rooms over HTTP', () => {
  it('creates, summarises and rejects unknown rooms', async () => {
    const code = await createRoom();
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
    expect((await api<{ exists: boolean }>(`/api/rooms/${code}`)).body.exists).toBe(true);
    const missing = await api<{ error: { code: string } }>(`/api/rooms/ZZZZ/join`, {
      method: 'POST',
      body: JSON.stringify({ nickname: 'x' }),
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('ROOM_NOT_FOUND');
  });

  it('validates nicknames', async () => {
    const code = await createRoom();
    const r = await api<{ error: { code: string } }>(`/api/rooms/${code}/join`, { method: 'POST', body: JSON.stringify({ nickname: '  ' }) });
    expect(r.status).toBe(400);
  });

  it('rejects a bad token with a close frame', async () => {
    const code = await createRoom();
    const a = await join(code, 'Ana');
    const c = await connect(code, a.playerId, 'not-the-token');
    for (let i = 0; i < 50 && !c.closed; i++) await new Promise((r) => setTimeout(r, 10));
    expect(c.messages[0]).toMatchObject({ type: 'error', code: 'UNKNOWN_PLAYER' });
    expect(c.closed?.code).toBe(4004);
  });
});

describe('a full match over WebSockets', () => {
  it('plays to a winner, keeps answers secret until reveal, and resumes seats on reconnect', async () => {
    const code = await createRoom();
    const seats = [await join(code, 'Ana'), await join(code, 'Ben'), await join(code, 'Cy')];
    const [a, b, c] = await Promise.all(seats.map((s) => connect(code, s.playerId, s.token)));
    const all = [a!, b!, c!];
    await a!.waitFor((s) => s.players.length === 3 && s.players.every((p) => p.connected), 'all connected');
    expect(a!.state!.hostId).toBe(a!.playerId);
    // tokens never broadcast
    for (const cl of all) for (const s of seats) expect(cl.frames.join('')).not.toContain(s.token);

    // non-host can't start
    b!.send({ type: 'start_match' });
    await new Promise((r) => setTimeout(r, 30));
    expect(b!.messages.some((m) => m.type === 'error' && m.code === 'NOT_HOST')).toBe(true);

    a!.send({ type: 'start_match' });
    let s = await a!.waitFor((st) => st.phase === 'prompt' && st.phaseEndsAt !== null, 'prompt');
    expect(s.match!.current!.promptText.length).toBeGreaterThan(3);

    // Round 1: Ana gives a unique secret-looking invalid answer to check secrecy.
    await advanceToDeadline(code, s);
    s = await a!.waitFor((st) => st.phase === 'answering', 'answering');
    const roundId = s.match!.current!.id;
    a!.send({ type: 'submit_answer', roundId, text: 'qqzzsecretqq' });
    await b!.waitFor((st) => st.players.find((p) => p.id === a!.playerId)!.submitted, 'a submitted');
    expect(b!.frames.join('')).not.toContain('qqzzsecretqq');
    expect(a!.state!.match!.current!.yours).toEqual({ raw: 'qqzzsecretqq', ghost: false });

    // Ben reconnects mid-round and keeps his seat.
    b!.ws.close(1000, 'bye');
    await a!.waitFor((st) => !st.players.find((p) => p.id === b!.playerId)!.connected, 'b disconnected');
    const b2 = await connect(code, seats[1]!.playerId, seats[1]!.token);
    const sb = await b2.waitFor((st) => st.phase === 'answering', 'b2 state');
    expect(sb.you).toBe(seats[1]!.playerId);
    expect(sb.players.find((p) => p.id === b2.playerId)!.status).toBe('alive');

    // Ben and Cy don't answer → deadline: everyone invalid/missing → void round.
    await advanceToDeadline(code, s);
    s = await a!.waitFor((st) => st.phase === 'reveal', 'reveal');
    expect(s.match!.current!.outcome!.void).toBe(true);
    // Secrets are revealed only now.
    expect(b2.frames.join('')).toContain('qqzzsecretqq');

    // Ana disputes her invalid answer.
    a!.send({ type: 'dispute', roundId, note: 'trust me' });
    for (let i = 0; i < 50; i++) {
      const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM disputes WHERE raw_answer = ?').bind('qqzzsecretqq').first<{ n: number }>();
      if (row?.n) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    const row = await env.DB.prepare('SELECT raw_answer, normalized, note FROM disputes').first();
    expect(row).toMatchObject({ raw_answer: 'qqzzsecretqq', note: 'trust me' });

    // Play on: Ana answers something rare, the others go missing → Ana wins.
    const clients = [a!, b2, c!];
    for (let guard = 0; guard < 20; guard++) {
      s = a!.state!;
      if (s.phase === 'results') break;
      if (s.phase === 'answering') {
        const rid = s.match!.current!.id;
        const me = s.players.find((p) => p.id === a!.playerId)!;
        if (me.status === 'alive' && !s.match!.current!.yours) {
          // An answer from the Pearl/Abyss end of any food prompt is unlikely; a blank is invalid.
          a!.send({ type: 'submit_answer', roundId: rid, text: 'salak' });
          await a!.waitFor((st) => !!st.match?.current?.yours || st.phase !== 'answering', 'own answer');
        }
      }
      await advanceToDeadline(code, a!.state!);
      await new Promise((r) => setTimeout(r, 20));
    }
    s = await a!.waitFor((st) => st.phase === 'results', 'results');
    expect(s.match!.winnerIds!.length).toBeGreaterThanOrEqual(1);
    expect(clients.every((cl) => cl.state?.phase === 'results')).toBe(true);
    // Results show the rarest answers (showRarest defaults on) and the full history.
    expect(s.match!.history.length).toBeGreaterThan(0);
    const summary = await env.DB.prepare('SELECT player_count, rounds FROM matches WHERE id = ?').bind(s.match!.id).first();
    expect(summary).toMatchObject({ player_count: 3 });

    // Host returns everyone to the lobby.
    a!.send({ type: 'return_to_lobby' });
    await c!.waitFor((st) => st.phase === 'lobby' && st.match === null, 'lobby');
  });

  it('solo play against bots finishes on alarms alone', async () => {
    const code = await createRoom();
    const seat = await join(code, 'Solo');
    const me = await connect(code, seat.playerId, seat.token);
    await me.waitFor((s) => s.players.length === 1);
    me.send({ type: 'add_bot', difficulty: 'hard' });
    me.send({ type: 'add_bot', difficulty: 'easy' });
    await me.waitFor((s) => s.players.length === 3, 'bots');
    me.send({ type: 'start_match' });
    await me.waitFor((s) => s.phase === 'prompt' && s.phaseEndsAt !== null);
    for (let guard = 0; guard < 60 && me.state!.phase !== 'results'; guard++) {
      await advanceToDeadline(code, me.state!);
      await new Promise((r) => setTimeout(r, 10));
    }
    const s = me.state!;
    expect(s.phase).toBe('results');
    expect(s.players.find((p) => p.id === me.playerId)!.status).toBe('eliminated');
  });
});

describe('admin', () => {
  it('lists and resolves disputes (dev bypass on localhost)', async () => {
    await env.DB.prepare(
      `INSERT INTO disputes (prompt_id, raw_answer, normalized, note, room_code, created_at) VALUES ('food-fruit', 'Snozzberry', 'snozzberry', NULL, 'ABCD', 1)`,
    ).run();
    const list = await api<{ disputes: { promptId: string; normalized: string; count: number }[] }>('/api/admin/disputes');
    expect(list.status).toBe(200);
    expect(list.body.disputes.find((d) => d.normalized === 'snozzberry')).toMatchObject({ promptId: 'food-fruit', count: 1 });

    const res = await api<{ ok: boolean; answerId: string }>('/api/admin/disputes/resolve', {
      method: 'POST',
      body: JSON.stringify({ action: 'accept_new', promptId: 'food-fruit', normalized: 'snozzberry', label: 'Snozzberry', tier: 5 }),
    });
    expect(res.body).toMatchObject({ ok: true, answerId: 'snozzberry' });
    const ans = await env.DB.prepare(`SELECT tier, source FROM answers WHERE prompt_id = 'food-fruit' AND id = 'snozzberry'`).first();
    expect(ans).toMatchObject({ tier: 5, source: 'admin' });
  });

  it('refuses non-local requests without an Access JWT', async () => {
    const res = await exports.default.fetch('https://deep-end.example.com/api/admin/disputes');
    expect(res.status).toBe(401);
  });
});
