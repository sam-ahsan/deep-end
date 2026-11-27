import type { ClientMessage, ErrorCode, PublicState, ServerMessage } from '@deep-end/game-core';

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface SocketEvents {
  onState: (state: PublicState, clockOffset: number) => void;
  onStatus: (status: SocketStatus) => void;
  onError: (code: ErrorCode, message: string) => void;
  /** Seat gone (bad token / room deleted) or kicked: stop reconnecting. */
  onFatal: (reason: 'seat_gone' | 'kicked' | 'room_gone') => void;
}

const HEARTBEAT_MS = 20_000;
const MIN_BACKOFF = 500;
const MAX_BACKOFF = 5_000;

/**
 * WebSocket with automatic exponential-backoff reconnects (0.5 s → 5 s), a 20 s heartbeat,
 * and an eager reconnect when the tab becomes visible again (mobile browsers kill background sockets).
 */
export class RoomSocket {
  private ws: WebSocket | null = null;
  private backoff = MIN_BACKOFF;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private lastMessageAt = 0;
  private stopped = false;
  private everOpened = false;

  constructor(
    private url: string,
    private events: SocketEvents,
  ) {}

  start() {
    this.stopped = false;
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onOnline);
    this.open();
  }

  stop() {
    this.stopped = true;
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onOnline);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.ws?.close(1000, 'bye');
    this.ws = null;
    this.events.onStatus('closed');
  }

  send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private open() {
    if (this.stopped) return;
    this.events.onStatus(this.everOpened ? 'reconnecting' : 'connecting');
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${this.url}`);
    this.ws = ws;

    ws.onopen = () => {
      this.everOpened = true;
      this.backoff = MIN_BACKOFF;
      this.lastMessageAt = Date.now();
      this.events.onStatus('open');
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        // No traffic for two heartbeats → the socket is probably dead (e.g. phone slept). Recycle it.
        if (Date.now() - this.lastMessageAt > HEARTBEAT_MS * 2.5) ws.close(4100, 'stale');
        else this.send({ type: 'ping' });
      }, HEARTBEAT_MS);
    };

    ws.onmessage = (e) => {
      const receivedAt = Date.now();
      this.lastMessageAt = receivedAt;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(e.data as string) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'state') this.events.onState(msg.state, msg.state.serverNow - receivedAt);
      else if (msg.type === 'error') {
        if (msg.code === 'UNKNOWN_PLAYER' || msg.code === 'ROOM_NOT_FOUND') return; // followed by a fatal close
        this.events.onError(msg.code, msg.message);
      } else if (msg.type === 'kicked') {
        this.stopped = true;
        this.events.onFatal('kicked');
      }
    };

    ws.onclose = (e) => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      if (this.ws !== ws) return;
      this.ws = null;
      if (e.code === 4004) {
        this.stopped = true;
        return this.events.onFatal(e.reason === 'ROOM_NOT_FOUND' ? 'room_gone' : 'seat_gone');
      }
      if (e.code === 4000) {
        this.stopped = true;
        return this.events.onFatal('room_gone');
      }
      if (e.code === 4001 || this.stopped) return;
      this.scheduleRetry();
    };
  }

  private scheduleRetry() {
    if (this.stopped || this.retryTimer) return;
    this.events.onStatus('reconnecting');
    const delay = this.backoff;
    this.backoff = Math.min(MAX_BACKOFF, this.backoff * 2);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  private reconnectNow() {
    if (this.stopped) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      // Visible again: verify liveness quickly rather than trusting a possibly-dead socket.
      this.send({ type: 'ping' });
      return;
    }
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.backoff = MIN_BACKOFF;
    this.open();
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') this.reconnectNow();
  };
  private onOnline = () => this.reconnectNow();
}
