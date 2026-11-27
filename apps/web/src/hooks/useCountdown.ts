import { useEffect, useState } from 'react';

/** Server "now" (local clock + server offset), re-rendering every tick. */
export function useServerNow(offset: number, tickMs = 100): number {
  const [local, setLocal] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setLocal(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [tickMs]);
  return local + offset;
}

/** Milliseconds left until `endsAt` (server epoch ms), corrected by the server clock offset. */
export function useCountdown(endsAt: number | null, offset: number, tickMs = 100): number | null {
  const now = useServerNow(offset, tickMs);
  return endsAt === null ? null : Math.max(0, endsAt - now);
}
