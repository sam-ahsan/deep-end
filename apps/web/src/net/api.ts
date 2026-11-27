import type { ApiError, CreateRoomResponse, ErrorCode, JoinResponse } from '@deep-end/game-core';

export class ApiFailure extends Error {
  constructor(
    public code: ErrorCode | 'NETWORK',
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

const BUSY = 'Servers are busy right now — try again in a little while.';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  } catch {
    throw new ApiFailure('NETWORK', "Can't reach the server. Check your connection.");
  }
  const body = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (!res.ok || !body) {
    const err = body?.error;
    if (err) throw new ApiFailure(err.code, err.message, res.status);
    throw new ApiFailure('SERVER_BUSY', BUSY, res.status);
  }
  return body;
}

export const api = {
  createRoom: () => request<CreateRoomResponse>('/api/rooms', { method: 'POST' }),
  joinRoom: (code: string, nickname: string) =>
    request<JoinResponse>(`/api/rooms/${code}/join`, { method: 'POST', body: JSON.stringify({ nickname }) }),
  roomSummary: (code: string) => request<{ exists: boolean; phase?: string; playerCount?: number }>(`/api/rooms/${code}`),
};
