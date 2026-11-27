import { z } from 'zod';
import { MAX_ANSWER_LENGTH } from './normalize.ts';
import type { PublicState } from './types.ts';

const roundId = z.string().min(1).max(64);
const playerId = z.string().min(1).max(64);
const difficulty = z.enum(['easy', 'normal', 'hard']);

export const SettingsPatchSchema = z
  .object({
    answerSeconds: z.number().int(),
    packIds: z.array(z.string().max(64)).max(50),
    maxPlayers: z.number().int(),
    showRarest: z.boolean(),
  })
  .partial()
  .strict();

/** Client → server intents. */
export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('update_settings'), settings: SettingsPatchSchema }),
  z.object({ type: z.literal('add_bot'), difficulty }),
  z.object({ type: z.literal('remove_bot'), playerId }),
  z.object({ type: z.literal('set_bot_difficulty'), playerId, difficulty }),
  z.object({ type: z.literal('kick'), playerId }),
  z.object({ type: z.literal('start_match') }),
  // Answers are capped generously here; matching enforces the real 40-char rule (too long = invalid).
  z.object({ type: z.literal('submit_answer'), roundId, text: z.string().max(MAX_ANSWER_LENGTH * 4) }),
  z.object({ type: z.literal('ghost_answer'), roundId, text: z.string().max(MAX_ANSWER_LENGTH * 4) }),
  z.object({ type: z.literal('dispute'), roundId, note: z.string().max(280).optional() }),
  z.object({ type: z.literal('return_to_lobby') }),
  // DECISION: extra intents not in the doc's table, needed by doc'd behaviour:
  //  - retry_prompt / end_match: the host's choices when a prompt load fails ("server busy").
  //  - leave: the "Leave room" button.
  z.object({ type: z.literal('retry_prompt') }),
  z.object({ type: z.literal('end_match') }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('ping') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export const ERROR_CODES = [
  'BAD_MESSAGE',
  'NOT_HOST',
  'ROOM_FULL',
  'ROOM_NOT_FOUND',
  'ALREADY_SUBMITTED',
  'MATCH_IN_PROGRESS',
  'WRONG_PHASE',
  'WRONG_ROUND',
  'NOT_ALIVE',
  'NOT_ENOUGH_PLAYERS',
  'INVALID_SETTINGS',
  'INVALID_NICKNAME',
  'UNKNOWN_PLAYER',
  'CANNOT_DISPUTE',
  'SERVER_BUSY',
  'RATE_LIMITED',
  'UNAUTHORIZED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export type ServerMessage =
  | { type: 'state'; state: PublicState }
  | { type: 'error'; code: ErrorCode; message: string }
  | { type: 'pong' }
  | { type: 'kicked' };

export const JoinRequestSchema = z.object({ nickname: z.string().max(64) });
export interface JoinResponse {
  playerId: string;
  token: string;
}
export interface CreateRoomResponse {
  code: string;
}
export interface ApiError {
  error: { code: ErrorCode; message: string };
}

/** Room codes: 4 letters, no look-alikes (I, O, L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;

export function normalizeRoomCode(input: string): string | null {
  const c = input.trim().toUpperCase();
  return ROOM_CODE_RE.test(c) ? c : null;
}
