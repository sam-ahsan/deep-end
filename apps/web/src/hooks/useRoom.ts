import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, PublicState } from '@deep-end/game-core';
import { RoomSocket, type SocketStatus } from '../net/socket.ts';
import type { Seat } from '../net/session.ts';
import { useToast } from '../components/Toast.tsx';

export type FatalReason = 'seat_gone' | 'kicked' | 'room_gone';

export interface RoomConnection {
  state: PublicState | null;
  status: SocketStatus;
  /** serverNow − localNow at receipt; add to Date.now() to get server time. */
  offset: number;
  fatal: FatalReason | null;
  send: (msg: ClientMessage) => boolean;
}

export function useRoom(code: string, seat: Seat | null): RoomConnection {
  const [state, setState] = useState<PublicState | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [offset, setOffset] = useState(0);
  const [fatal, setFatal] = useState<{ token: string; reason: FatalReason } | null>(null);
  const socketRef = useRef<RoomSocket | null>(null);
  const toast = useToast();

  useEffect(() => {
    if (!seat) return;
    const socket = new RoomSocket(
      `/api/rooms/${code}/ws?playerId=${encodeURIComponent(seat.playerId)}&token=${encodeURIComponent(seat.token)}`,
      {
        onState: (s, off) => {
          setState(s);
          setOffset(off);
        },
        onStatus: setStatus,
        onError: (_code, message) => toast(message, 'error'),
        onFatal: (reason) => setFatal({ token: seat.token, reason }),
      },
    );
    socketRef.current = socket;
    socket.start();
    return () => {
      socket.stop();
      socketRef.current = null;
    };
  }, [code, seat, toast]);

  const send = useCallback((msg: ClientMessage) => {
    const ok = socketRef.current?.send(msg) ?? false;
    if (!ok && msg.type !== 'ping') toast('Reconnecting… try again in a second.', 'error');
    return ok;
  }, [toast]);

  return { state, status, offset, fatal: fatal && fatal.token === seat?.token ? fatal.reason : null, send };
}
