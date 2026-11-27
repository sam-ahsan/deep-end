import type { SocketStatus } from '../net/socket.ts';

export function ConnectionBanner({ status }: { status: SocketStatus }) {
  if (status === 'open' || status === 'closed') return null;
  return (
    <div
      className="fixed inset-x-0 z-40 flex justify-center px-4"
      style={{ top: 'calc(var(--safe-top) + 8px)' }}
      role="status"
      aria-live="polite"
    >
      <div className="glass pop-in flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-sand" />
        {status === 'connecting' ? 'Diving in…' : 'Reconnecting…'}
      </div>
    </div>
  );
}
