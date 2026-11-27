import {
  JoinRequestSchema,
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  type CreateRoomResponse,
  type JoinResponse,
} from '@deep-end/game-core';
import { handleAdmin } from './admin/routes.ts';
import { dedupeDisputes, listPacks } from './d1.ts';
import { apiError, BUSY_MESSAGE, json } from './http.ts';

import type { Room } from './room.ts';

export { Room } from './room.ts';

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return [...bytes].map((b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') ?? 'local';
}

async function limited(limiter: RateLimit | undefined, key: string): Promise<boolean> {
  if (!limiter) return false;
  try {
    const { success } = await limiter.limit({ key });
    return !success;
  } catch {
    return false; // never block play because the limiter itself failed
  }
}

function roomStub(env: Env, code: string) {
  const ns = env.ROOMS as DurableObjectNamespace<Room>;
  return ns.get(ns.idFromName(code));
}

async function createRoom(request: Request, env: Env): Promise<Response> {
  if (await limited(env.CREATE_LIMITER, clientIp(request))) {
    return apiError('RATE_LIMITED', 'Too many rooms created — wait a moment and try again.');
  }
  let packs;
  try {
    packs = await listPacks(env.DB);
  } catch (err) {
    console.error('listPacks failed', err);
    return apiError('SERVER_BUSY', BUSY_MESSAGE);
  }
  if (packs.length === 0) {
    return apiError('SERVER_BUSY', 'No prompt packs are loaded yet. (Developers: run `npm run content:sync`.)');
  }
  // Retry on collision; 23^4 ≈ 280k codes, so this almost never loops.
  for (let i = 0; i < 10; i++) {
    const code = randomCode();
    if (await roomStub(env, code).init(code, packs)) {
      const body: CreateRoomResponse = { code };
      return json(body, 201);
    }
  }
  return apiError('SERVER_BUSY', BUSY_MESSAGE);
}

async function joinRoom(request: Request, env: Env, code: string): Promise<Response> {
  if (await limited(env.JOIN_LIMITER, clientIp(request))) {
    return apiError('RATE_LIMITED', 'Too many join attempts — wait a moment and try again.');
  }
  const parsed = JoinRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError('INVALID_NICKNAME', 'Pick a nickname (1–16 characters).');
  const r = await roomStub(env, code).join(parsed.data.nickname);
  if (!r.ok) return apiError(r.code, r.message);
  const body: JoinResponse = { playerId: r.playerId, token: r.token };
  return json(body, 201);
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === '/api/health') return json({ ok: true });
      if (path === '/api/rooms' && request.method === 'POST') return await createRoom(request, env);
      if (path.startsWith('/api/admin/')) return await handleAdmin(request, env, path);

      const m = path.match(/^\/api\/rooms\/([A-Za-z]{4})(\/join|\/ws)?$/);
      if (m) {
        const code = normalizeRoomCode(m[1]!);
        if (!code) return apiError('ROOM_NOT_FOUND', 'Room codes are 4 letters.');
        const sub = m[2] ?? '';
        if (sub === '' && request.method === 'GET') return json(await roomStub(env, code).summary());
        if (sub === '/join' && request.method === 'POST') return await joinRoom(request, env, code);
        if (sub === '/ws' && request.method === 'GET') {
          if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
            return new Response('Expected a WebSocket upgrade', { status: 426 });
          }
          return roomStub(env, code).fetch(request);
        }
      }
      return apiError('BAD_MESSAGE', 'Not found.', 404);
    } catch (err) {
      // Free-tier limits surface as thrown errors from DO/D1 calls: answer with a friendly 503.
      console.error('request failed', err);
      return apiError('SERVER_BUSY', BUSY_MESSAGE);
    }
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(dedupeDisputes(env.DB));
  },
} satisfies ExportedHandler<Env>;
