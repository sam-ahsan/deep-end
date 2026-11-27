import { useMemo, useState } from 'react';
import { BOT_PREFIX, type PublicPlayer, type PublicRound } from '@deep-end/game-core';
import { Avatar, GhostIcon } from '../components/Player.tsx';
import { TierBadge } from '../components/TierBadge.tsx';
import { haptic } from '../hooks/useDevice.ts';
import { revealOrder } from '../lib/reveal.ts';
import { AnswerCard } from './Reveal.tsx';
import type { RoomProps } from './RoomScreen.tsx';

export function Results({ state, me, send, isHost }: RoomProps) {
  const m = state.match!;
  const byId = useMemo(() => new Map(state.players.map((p) => [p.id, p])), [state.players]);
  const winners = (m.winnerIds ?? []).map((id) => byId.get(id)).filter((p): p is PublicPlayer => !!p);
  const iWon = m.winnerIds?.includes(me.id) ?? false;
  const shared = winners.length > 1;
  const host = state.players.find((p) => p.isHost);

  const headline =
    winners.length === 0
      ? 'Match over'
      : shared
        ? 'Shared win!'
        : iWon
          ? 'You stayed afloat!'
          : `${winners[0]!.nickname} ${winners[0]!.nickname.startsWith(BOT_PREFIX) ? 'wins. Beep boop.' : 'stays afloat!'}`;
  const sub =
    m.endReason === 'void_cap'
      ? 'Three wipeouts in a row — the survivors share the win.'
      : m.endReason === 'prompts_exhausted'
        ? "We ran out of prompts! Everyone left standing shares the win."
        : m.endReason === 'ended_by_host'
          ? 'The host ended the match early.'
          : me.status === 'eliminated'
            ? `You sank in round ${me.eliminatedInRound}.`
            : me.status === 'spectator'
              ? 'You watched this one — you’re in the next match.'
              : 'Last one standing.';

  return (
    <div className="grid flex-1 content-start gap-6 pb-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
      <section className="flex flex-col gap-5 lg:sticky lg:top-6 lg:self-start">
        <div className="glass rise-in relative overflow-hidden rounded-[32px] p-6 text-center sm:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full opacity-50 blur-3xl"
            style={{ background: 'radial-gradient(circle, #fff4d6, #f3d9ff 40%, transparent 70%)' }}
          />
          <p className="kicker relative">Results</p>
          <div className="relative mt-5 flex justify-center -space-x-3">
            {winners.slice(0, 5).map((w) => (
              <span key={w.id} className="pop-in rounded-full ring-4 ring-[#fff4d6]/70">
                <Avatar player={w} size={winners.length > 2 ? 64 : 88} />
              </span>
            ))}
          </div>
          <h1 className="display relative mt-5 text-4xl sm:text-5xl">{headline}</h1>
          {shared && <p className="relative mt-2 font-bold text-sand">{winners.map((w) => w.nickname).join(' · ')}</p>}
          <p className="relative mt-3 text-mist">{sub}</p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
          {isHost ? (
            <>
              <button
                className="btn flex-1"
                onClick={() => {
                  haptic([10, 40, 10]);
                  send({ type: 'start_match' });
                }}
              >
                Rematch
              </button>
              <button className="btn btn-ghost flex-1" onClick={() => send({ type: 'return_to_lobby' })}>
                Back to lobby
              </button>
            </>
          ) : (
            <p className="glass rounded-2xl px-4 py-4 text-center font-semibold text-mist">
              Waiting for <span className="text-ink">{host?.nickname ?? 'the host'}</span> to pick the next dive…
            </p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="display text-2xl">How it went down</h2>
        <ol className="flex flex-col gap-3">
          {m.history.map((r) => (
            <RoundSummary key={r.id} round={r} byId={byId} meId={me.id} showRarest={state.settings.showRarest} />
          ))}
          {m.history.length === 0 && <li className="text-mist">No rounds were played.</li>}
        </ol>
      </section>
    </div>
  );
}

function RoundSummary({ round, byId, meId, showRarest }: { round: PublicRound; byId: Map<string, PublicPlayer>; meId: string; showRarest: boolean }) {
  const [open, setOpen] = useState(false);
  const outcome = round.outcome!;
  const { living, ghosts } = revealOrder(round.submissions ?? []);
  const sunk = outcome.eliminated.map((id) => byId.get(id)?.nickname ?? '?');
  return (
    <li className="glass rise-in rounded-[24px] p-4 sm:p-5">
      <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 font-display text-sm font-extrabold">{round.index}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-bold">{round.promptText}</span>
          <span className="block text-sm text-mist">
            {outcome.void ? 'Everyone fell — replayed' : sunk.length ? `Sunk: ${sunk.join(', ')}` : 'Nobody sank'}
          </span>
        </span>
        <span className={`mt-1 text-mist transition ${open ? 'rotate-180' : ''}`} aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="mt-4 flex flex-col gap-3">
          <ul className="grid gap-2">
            {living.map((s) => (
              <AnswerCard key={s.playerId} sub={s} player={byId.get(s.playerId)} you={s.playerId === meId} shown outcome={outcome} elimShown />
            ))}
          </ul>
          {ghosts.length > 0 && (
            <>
              <p className="label flex items-center gap-2">
                <GhostIcon size={14} /> Ghosts
              </p>
              <ul className="grid gap-2">
                {ghosts.map((s) => (
                  <AnswerCard key={s.playerId} sub={s} player={byId.get(s.playerId)} you={s.playerId === meId} shown outcome={outcome} elimShown={false} />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {showRarest && round.rarest && round.rarest.length > 0 && (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="label mb-2">Rarest answers</p>
          <div className="flex flex-wrap gap-2">
            {round.rarest.map((r) => (
              <span key={r.label} className="inline-flex items-center gap-2 rounded-full bg-white/[0.05] py-1 pr-1 pl-3 text-sm font-semibold">
                {r.label}
                <TierBadge tier={r.tier} />
              </span>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}
