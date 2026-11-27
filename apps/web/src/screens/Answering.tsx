import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_ANSWER_LENGTH } from '@deep-end/game-core';
import { GhostIcon, PlayerChip } from '../components/Player.tsx';
import { useCountdown } from '../hooks/useCountdown.ts';
import { haptic, useCoarsePointer } from '../hooks/useDevice.ts';
import { RoundMeta } from './PromptPhase.tsx';
import type { RoomProps } from './RoomScreen.tsx';

export function Answering({ state, me, send, offset, showStrip }: RoomProps & { showStrip: boolean }) {
  const round = state.match!.current!;
  const answerMs = state.settings.answerSeconds * 1000;
  const left = useCountdown(state.phaseEndsAt, offset, 50) ?? 0;
  const secs = Math.ceil(left / 1000);
  const urgent = left <= 5000;
  const ghost = me.status !== 'alive';
  const mine = round.yours;
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const coarse = useCoarsePointer();

  // Auto-focus the answer box (desktop always; on phones it pops the keyboard right away).
  useEffect(() => {
    if (!mine) inputRef.current?.focus({ preventScroll: !coarse });
  }, [round.id, mine, coarse]);

  // Screen-reader time warnings: the live region's text only changes at 10 s and 5 s.
  const announce = secs <= 5 ? '5 seconds left' : secs <= 10 ? '10 seconds left' : '';
  useEffect(() => {
    if (secs <= 3 && secs > 0 && !mine && !ghost) haptic(15);
  }, [secs, mine, ghost]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (mine || pending) return;
    if (!text.trim()) {
      inputRef.current?.focus();
      return;
    }
    const ok = send({ type: ghost ? 'ghost_answer' : 'submit_answer', roundId: round.id, text: text.trim() });
    if (ok) {
      setPending(true);
      // If the server rejects it (an error toast shows), let the player try again.
      setTimeout(() => setPending(false), 4000);
      haptic(20);
      inputRef.current?.blur();
    }
  };

  const alive = state.players.filter((p) => p.status === 'alive');
  const waitingOn = alive.filter((p) => !p.submitted).length;

  return (
    <div className="flex flex-1 flex-col">
      <div aria-live="assertive" className="sr-only">
        {announce}
      </div>

      {/* Timer */}
      <div className="flex items-center gap-3" aria-hidden="true">
        <div className="timer-track flex-1">
          <div className="timer-fill" data-urgent={urgent} style={{ transform: `scaleX(${Math.max(0, Math.min(1, left / answerMs))})` }} />
        </div>
        <span className={`w-12 text-right font-display text-2xl font-extrabold tabular-nums ${urgent ? 'text-[#ffb36b]' : 'text-ink'}`}>{secs}</span>
      </div>

      {showStrip && (
        <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Who has answered">
          {alive.map((p) => (
            <div key={p.id} className="max-w-[160px] shrink-0">
              <PlayerChip player={p} you={p.id === me.id} showSubmitted compact />
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-1 flex-col items-center justify-center py-8 text-center lg:py-12">
        <RoundMeta state={state} />
        <h1 className="display mt-3 max-w-4xl text-[2.3rem] sm:text-5xl lg:text-6xl">{round.promptText}</h1>
        {ghost && (
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/8 px-4 py-2 text-sm font-semibold text-mist">
            <GhostIcon size={18} /> You're a ghost — answer for fun, it won't count.
          </p>
        )}
      </div>

      <div className="action-bar -mx-4 px-4 pt-6 lg:static lg:mx-0 lg:bg-none lg:px-0 lg:pb-10">
        {mine ? (
          <div className="glass pop-in mx-auto flex w-full max-w-2xl items-center gap-4 rounded-[24px] p-4 sm:p-5" role="status">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-good/20 text-xl text-good" aria-hidden="true">
              ✓
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-xs font-bold tracking-widest text-mist uppercase">{mine.ghost ? 'Ghost answer' : 'Locked in'}</span>
              <span className="block truncate font-display text-2xl font-bold">{mine.raw || <em className="text-mist">(blank)</em>}</span>
            </span>
            {!ghost && (
              <span className="hidden shrink-0 text-sm text-mist sm:block">
                {waitingOn > 0 ? `Waiting on ${waitingOn}…` : 'Everyone’s in!'}
              </span>
            )}
          </div>
        ) : (
          <form onSubmit={submit} className="mx-auto flex w-full max-w-2xl gap-3">
            <label htmlFor="answer" className="sr-only">
              {ghost ? 'Ghost answer' : 'Your answer'}
            </label>
            <div className="relative min-w-0 flex-1">
              <input
                ref={inputRef}
                id="answer"
                className={`field !min-h-[60px] !text-xl ${ghost ? 'border-dashed' : ''}`}
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, MAX_ANSWER_LENGTH))}
                placeholder={ghost ? 'Ghost answer…' : 'Type your answer…'}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="send"
                maxLength={MAX_ANSWER_LENGTH}
                disabled={pending}
              />
              {text.length > MAX_ANSWER_LENGTH - 10 && (
                <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-xs font-bold text-fog">{MAX_ANSWER_LENGTH - text.length}</span>
              )}
            </div>
            <button type="submit" className={`btn shrink-0 !min-h-[60px] ${ghost ? 'btn-ghost' : 'btn-sea'}`} disabled={pending}>
              {pending ? '…' : ghost ? 'Haunt' : 'Lock in'}
            </button>
          </form>
        )}
        {!mine && !ghost && <p className="mt-2 text-center text-xs text-fog">One answer · no take-backs · typos are forgiven</p>}
      </div>
    </div>
  );
}
