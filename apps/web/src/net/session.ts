/** Small localStorage wrapper: remembered nickname + one seat per room code. */
const NICK_KEY = 'deep-end:nickname';
const seatKey = (code: string) => `deep-end:seat:${code}`;

export interface Seat {
  playerId: string;
  token: string;
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback; // private mode / storage disabled
  }
}

export const session = {
  nickname: (): string => safe(() => localStorage.getItem(NICK_KEY) ?? '', ''),
  setNickname: (n: string) => safe(() => localStorage.setItem(NICK_KEY, n), undefined),
  seat: (code: string): Seat | null =>
    safe(() => {
      const raw = localStorage.getItem(seatKey(code));
      if (!raw) return null;
      const v = JSON.parse(raw) as Partial<Seat>;
      return v.playerId && v.token ? { playerId: v.playerId, token: v.token } : null;
    }, null),
  setSeat: (code: string, seat: Seat) => safe(() => localStorage.setItem(seatKey(code), JSON.stringify(seat)), undefined),
  clearSeat: (code: string) => safe(() => localStorage.removeItem(seatKey(code)), undefined),
};
