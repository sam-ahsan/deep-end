import { useEffect } from 'react';
import { LogoMark } from '../components/Logo.tsx';
import { useCountdown } from '../hooks/useCountdown.ts';
import { haptic } from '../hooks/useDevice.ts';
import type { RoomProps } from './RoomScreen.tsx';

export function RoundMeta({ state, className = 'justify-center' }: Pick<RoomProps, 'state'> & { className?: string }) {
  const alive = state.players.filter((p) => p.status === 'alive').length;
  const round = state.match?.current?.index ?? state.match?.roundCount ?? 0;
  return (
    <p className={`kicker flex items-center gap-2 ${className}`}>
      <span>Round {round}</span>
      <span className="h-1 w-1 rounded-full bg-sea-200/60" aria-hidden="true" />
      <span>{alive} afloat</span>
    </p>
  );
}

export function PromptPhase({ state, offset, send, isHost }: RoomProps) {
  const m = state.match!;
  const left = useCountdown(state.phaseEndsAt, offset);
  const n = left === null ? null : Math.max(1, Math.ceil(left / 1000));
  useEffect(() => {
    if (n !== null) haptic(8);
  }, [n]);

  if (m.paused) {
    return (
      <Center>
        <div className="glass rise-in w-full max-w-lg rounded-[28px] p-7 text-center">
          <p className="kicker">Choppy waters</p>
          <h1 className="display mt-2 text-3xl">Servers are busy</h1>
          <p className="mt-3 text-mist">We couldn't fetch the next prompt. {isHost ? 'Try again, or end the match here.' : 'Waiting for the host…'}</p>
          {isHost && (
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button className="btn flex-1" onClick={() => send({ type: 'retry_prompt' })}>
                Try again
              </button>
              <button className="btn btn-ghost flex-1" onClick={() => send({ type: 'end_match' })}>
                End match
              </button>
            </div>
          )}
        </div>
      </Center>
    );
  }

  if (m.loadingPrompt || !m.current) {
    return (
      <Center>
        <div className="bob">
          <LogoMark size={72} />
        </div>
        <p className="display mt-6 text-2xl text-mist">Diving for a prompt…</p>
      </Center>
    );
  }

  return (
    <Center>
      <RoundMeta state={state} />
      <h1 key={m.current.id} className="display pop-in mt-4 max-w-4xl text-center text-[2.6rem] sm:text-6xl lg:text-7xl" aria-live="assertive">
        {m.current.promptText}
      </h1>
      <div className="mt-10 flex h-28 items-center justify-center" aria-hidden="true">
        {n !== null && (
          <span key={n} className="count-pulse display text-8xl text-sand">
            {n}
          </span>
        )}
      </div>
      <p className="text-mist">Get your answer ready…</p>
    </Center>
  );
}

export function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center px-2 pb-16 text-center">{children}</div>;
}
