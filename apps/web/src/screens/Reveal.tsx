import { useEffect, useMemo, useState } from 'react';
import { tierByRank, type PublicPlayer, type PublicSubmission, type RoundOutcome } from '@deep-end/game-core';
import { Modal } from '../components/Modal.tsx';
import { Avatar, GhostIcon } from '../components/Player.tsx';
import { TierBadge, tierClass } from '../components/TierBadge.tsx';
import { useToast } from '../components/Toast.tsx';
import { useCountdown, useServerNow } from '../hooks/useCountdown.ts';
import { haptic } from '../hooks/useDevice.ts';
import { revealOrder, revealTimeline } from '../lib/reveal.ts';
import { RoundMeta } from './PromptPhase.tsx';
import type { RoomProps } from './RoomScreen.tsx';

const REASON_TEXT = { invalid: 'Not on the list', missing: 'No answer', most_common: 'Most common' } as const;

export function Reveal({ state, me, send, offset }: RoomProps) {
  const round = state.match!.current!;
  const subs = round.submissions;
  const outcome = round.outcome!;
  const { living, ghosts } = useMemo(() => revealOrder(subs ?? []), [subs]);
  const now = useServerNow(offset, 60);
  const tl = revealTimeline(state.phaseEndsAt ?? now, subs?.length ?? 0);
  const shownCount = (i: number) => now >= tl.cardAt(i);
  const elimShown = now >= tl.eliminationsAt;
  const left = useCountdown(state.phaseEndsAt, offset);
  const byId = useMemo(() => new Map(state.players.map((p) => [p.id, p])), [state.players]);
  const [disputeFor, setDisputeFor] = useState<PublicSubmission | null>(null);

  const iWasOut = outcome.eliminated.includes(me.id);
  useEffect(() => {
    if (elimShown && iWasOut) haptic([30, 60, 30]);
  }, [elimShown, iWasOut]);

  const survivors = state.players.filter((p) => p.status === 'alive');
  const gameOver = survivors.length <= 1 || (outcome.void && state.match!.consecutiveVoids >= 3);

  return (
    <div className="flex flex-1 flex-col pb-8">
      <div className="text-center lg:text-left">
        <RoundMeta state={state} className="justify-center lg:justify-start" />
        <h1 className="display mt-2 text-3xl sm:text-4xl">{round.promptText}</h1>
      </div>

      <ol className="mt-6 grid gap-3 md:grid-cols-2" aria-label="Answers, rarest first">
        {living.map((s, i) => (
          <AnswerCard
            key={s.playerId}
            sub={s}
            player={byId.get(s.playerId)}
            you={s.playerId === me.id}
            shown={shownCount(i)}
            outcome={outcome}
            elimShown={elimShown}
            onDispute={() => setDisputeFor(s)}
          />
        ))}
      </ol>

      <div className="mt-6 min-h-[84px]" aria-live="polite">
        {elimShown && (
          <div className="pop-in glass rounded-[24px] px-5 py-4 text-center">
            {outcome.void ? (
              <>
                <p className="display text-2xl text-sand">Everyone fell — replaying</p>
                <p className="mt-1 text-sm text-mist">Nobody sinks when everybody would. New prompt incoming.</p>
              </>
            ) : (
              <>
                <p className="display text-2xl">
                  {outcome.eliminated.length === 0
                    ? 'Nobody sank!'
                    : `${outcome.eliminated.map((id) => byId.get(id)?.nickname ?? '?').join(', ')} ${outcome.eliminated.length === 1 ? 'sinks' : 'sink'}`}
                </p>
                <p className="mt-1 text-sm text-mist">
                  {gameOver ? 'And that’s the match…' : `${survivors.length} still afloat`}
                  {left !== null && left > 0 && !gameOver ? ` · next prompt in ${Math.ceil(left / 1000)}` : ''}
                </p>
              </>
            )}
          </div>
        )}
      </div>

      {ghosts.length > 0 && (
        <section className="mt-4" aria-label="Ghost answers">
          <h2 className="label mb-2 flex items-center gap-2">
            <GhostIcon size={16} /> From the ghosts
          </h2>
          <ul className="grid gap-2 md:grid-cols-2">
            {ghosts.map((s) => (
              <AnswerCard key={s.playerId} sub={s} player={byId.get(s.playerId)} you={s.playerId === me.id} shown={elimShown} outcome={outcome} elimShown={false} onDispute={() => setDisputeFor(s)} />
            ))}
          </ul>
        </section>
      )}

      <DisputeModal key={disputeFor?.playerId ?? 'none'} sub={disputeFor} onClose={() => setDisputeFor(null)} onSend={(note) => send({ type: 'dispute', roundId: round.id, ...(note ? { note } : {}) })} />
    </div>
  );
}

export function AnswerCard({
  sub,
  player,
  you,
  shown,
  outcome,
  elimShown,
  onDispute,
  as = 'li',
}: {
  sub: PublicSubmission;
  player: PublicPlayer | undefined;
  you: boolean;
  shown: boolean;
  outcome: RoundOutcome;
  elimShown: boolean;
  onDispute?: () => void;
  as?: 'li' | 'div';
}) {
  const sunk = elimShown && !outcome.void && outcome.eliminated.includes(sub.playerId);
  const wouldFall = elimShown && outcome.void && outcome.reason[sub.playerId];
  const invalid = sub.verdict !== 'valid';
  const name = player?.nickname ?? 'Someone';
  const Tag = as;
  const canDispute = you && sub.verdict === 'invalid' && sub.raw.length > 0 && onDispute;
  const label = `${name}: ${sub.verdict === 'missing' ? 'no answer' : sub.raw}${sub.tier ? `, ${tierByRank(sub.tier).label}` : invalid ? ', invalid' : ''}${sunk ? ', sunk' : ''}`;

  return (
    <Tag className="card-flip" data-shown={shown} aria-hidden={!shown} aria-label={shown ? label : undefined}>
      <div
        className={`card-inner answer-card glass relative flex items-center gap-3 rounded-[20px] py-3 pr-3 pl-3.5 ${tierClass(sub.tierKey)} ${invalid ? 'is-invalid' : ''} ${sub.ghost ? 'is-ghost' : ''} ${you ? 'ring-1 ring-sea-200/35' : ''}`}
      >
        {player && <Avatar player={player} size={40} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm text-mist">
            <span className="truncate font-semibold">{name}</span>
            {you && <span className="text-[10px] font-extrabold tracking-wider text-sea-200 uppercase">You</span>}
          </div>
          <div className={`truncate font-display text-xl font-bold ${sunk ? 'strike' : ''}`}>
            {sub.verdict === 'missing' ? <span className="text-fog italic">no answer</span> : sub.raw || <span className="text-fog italic">(blank)</span>}
          </div>
          {sub.fuzzy && sub.matchedLabel && (
            <div className="truncate text-xs text-mist">
              {sub.raw} → <span className="font-bold text-ink">{sub.matchedLabel}</span>
            </div>
          )}
          {!sub.fuzzy && sub.matchedLabel && sub.matchedLabel.toLowerCase() !== sub.raw.toLowerCase() && (
            <div className="truncate text-xs text-mist">= {sub.matchedLabel}</div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {sub.tier ? (
            <TierBadge tier={sub.tier} />
          ) : (
            <span className="tier-badge" style={{ ['--tier' as string]: 'var(--color-danger)' }}>
              {sub.verdict === 'missing' ? 'No answer' : 'Not on list'}
            </span>
          )}
          {canDispute && (
            <button className="rounded-lg px-2 py-1 text-xs font-bold text-sand underline-offset-2 hover:underline disabled:opacity-60" onClick={onDispute} disabled={sub.disputed}>
              {sub.disputed ? 'Disputed ✓' : 'Dispute'}
            </button>
          )}
        </div>
        {sunk && (
          <span className="stamp pointer-events-none absolute -top-3 right-3 rounded-md border-2 border-danger bg-sea-950/90 px-2 py-0.5 font-display text-xs font-black tracking-widest text-danger uppercase" aria-hidden="true">
            Sunk · {REASON_TEXT[outcome.reason[sub.playerId] ?? 'most_common']}
          </span>
        )}
        {wouldFall && <span className="sr-only">would have fallen</span>}
      </div>
    </Tag>
  );
}

function DisputeModal({ sub, onClose, onSend }: { sub: PublicSubmission | null; onClose: () => void; onSend: (note: string) => void }) {
  const [note, setNote] = useState('');
  const toast = useToast();
  return (
    <Modal open={!!sub} onClose={onClose} title="Dispute this answer?">
      <p className="text-mist">
        Think <span className="font-bold text-ink">“{sub?.raw}”</span> should count? We'll review it and add it to the list for future games. It won't change this round.
      </p>
      <label htmlFor="dispute-note" className="label mt-4 mb-2">
        Note (optional)
      </label>
      <textarea
        id="dispute-note"
        className="field !min-h-[88px] resize-none py-3 !text-base"
        maxLength={280}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. It's the Australian name for it"
      />
      <div className="mt-5 flex gap-3">
        <button className="btn btn-ghost flex-1" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn flex-1"
          onClick={() => {
            onSend(note.trim());
            toast('Thanks! Dispute sent for review.', 'good');
            onClose();
          }}
        >
          Send
        </button>
      </div>
    </Modal>
  );
}
