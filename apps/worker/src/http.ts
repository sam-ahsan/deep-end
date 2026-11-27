import type { ApiError, ErrorCode } from '@deep-end/game-core';

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const STATUS: Partial<Record<ErrorCode, number>> = {
  BAD_MESSAGE: 400,
  INVALID_NICKNAME: 400,
  INVALID_SETTINGS: 400,
  UNAUTHORIZED: 401,
  NOT_HOST: 403,
  ROOM_NOT_FOUND: 404,
  UNKNOWN_PLAYER: 404,
  ROOM_FULL: 409,
  MATCH_IN_PROGRESS: 409,
  RATE_LIMITED: 429,
  SERVER_BUSY: 503,
};

export function apiError(code: ErrorCode, message: string, status = STATUS[code] ?? 400): Response {
  const body: ApiError = { error: { code, message } };
  return json(body, status, code === 'RATE_LIMITED' ? { 'retry-after': '30' } : {});
}

export const BUSY_MESSAGE = 'Servers are busy right now — try again in a little while.';
