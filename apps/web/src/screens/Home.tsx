import { useState, type FormEvent } from 'react';
import { GAME_TAGLINE, NICKNAME_MAX, normalizeRoomCode, ROOM_CODE_ALPHABET } from '@deep-end/game-core';
import { Logo } from '../components/Logo.tsx';
import { useDepth } from '../components/Ocean.tsx';
import { useToast } from '../components/Toast.tsx';
import { DepthLadder } from '../components/DepthLadder.tsx';
import { api, ApiFailure } from '../net/api.ts';
import { session } from '../net/session.ts';
import { navigate } from '../router.ts';

function cleanCode(v: string) {
  return v
    .toUpperCase()
    .split('')
    .filter((c) => ROOM_CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, 4);
}

/** Join a room by code with a nickname, store the seat, and go to the room. */
export async function joinAndGo(code: string, nickname: string) {
  const nick = nickname.trim();
  session.setNickname(nick);
  const seat = await api.joinRoom(code, nick);
  session.setSeat(code, seat);
  navigate(`/r/${code}`);
}

export function Home({ joinCode, onJoined }: { joinCode?: string; onJoined?: () => void }) {
  useDepth(0);
  const toast = useToast();
  const [nickname, setNickname] = useState(session.nickname);
  const [code, setCode] = useState(joinCode ?? '');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [nickError, setNickError] = useState(false);

  const needNick = () => {
    if (nickname.trim()) return false;
    setNickError(true);
    document.getElementById('nickname')?.focus();
    toast('Pick a nickname first.', 'error');
    return true;
  };

  const fail = (e: unknown) => toast(e instanceof ApiFailure ? e.message : 'Something went wrong.', 'error');

  const create = async () => {
    if (needNick()) return;
    setBusy('create');
    try {
      const { code: newCode } = await api.createRoom();
      await joinAndGo(newCode, nickname);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const join = async (e?: FormEvent) => {
    e?.preventDefault();
    if (needNick()) return;
    const c = normalizeRoomCode(code);
    if (!c) {
      toast('Room codes are 4 letters.', 'error');
      document.getElementById('room-code')?.focus();
      return;
    }
    setBusy('join');
    try {
      await joinAndGo(c, nickname);
      onJoined?.();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const inviteMode = !!joinCode;

  const card = (
    <form onSubmit={join} className="glass rise-in w-full rounded-[28px] p-5 sm:p-7" aria-label={inviteMode ? `Join room ${joinCode}` : 'Play'}>
      {inviteMode && (
        <div className="mb-5">
          <p className="kicker">You're invited</p>
          <h2 className="display mt-1 text-3xl">
            Room <span className="tracking-[0.2em] text-sand">{joinCode}</span>
          </h2>
        </div>
      )}
      <label htmlFor="nickname" className="label mb-2">
        Your name
      </label>
      <input
        id="nickname"
        className={`field ${nickError ? 'shake border-danger' : ''}`}
        value={nickname}
        maxLength={NICKNAME_MAX}
        autoComplete="nickname"
        autoCapitalize="words"
        enterKeyHint={inviteMode ? 'go' : 'done'}
        placeholder="e.g. Captain Squid"
        onChange={(e) => {
          setNickname(e.target.value);
          setNickError(false);
        }}
      />

      {inviteMode ? (
        <>
          <button type="submit" className="btn btn-sea mt-5 w-full" disabled={busy !== null}>
            {busy === 'join' ? 'Diving in…' : 'Join the game'}
          </button>
          <button type="button" className="mt-4 w-full text-center text-sm font-semibold text-mist underline-offset-4 hover:underline" onClick={() => navigate('/')}>
            Start your own room instead
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn mt-5 w-full" onClick={create} disabled={busy !== null}>
            {busy === 'create' ? 'Filling the pool…' : 'Create a room'}
          </button>
          <div className="my-5 flex items-center gap-3 text-xs font-bold tracking-[0.2em] text-fog uppercase" aria-hidden="true">
            <span className="h-px flex-1 bg-white/10" />
            or join friends
            <span className="h-px flex-1 bg-white/10" />
          </div>
          <label htmlFor="room-code" className="label mb-2">
            Room code
          </label>
          <div className="flex gap-3">
            <input
              id="room-code"
              className="field min-w-0 flex-1 text-center !text-2xl tracking-[0.45em] uppercase"
              value={code}
              placeholder="ABCD"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              maxLength={4}
              onChange={(e) => setCode(cleanCode(e.target.value))}
            />
            <button type="submit" className="btn btn-sea shrink-0" disabled={busy !== null || code.length !== 4}>
              {busy === 'join' ? '…' : 'Join'}
            </button>
          </div>
        </>
      )}
    </form>
  );

  return (
    <main
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 lg:px-10"
      style={{ paddingTop: 'calc(var(--safe-top) + 28px)', paddingBottom: 'calc(var(--safe-bottom) + 28px)' }}
    >
      {/* One form in the DOM; the grid moves it beside the hero on wide screens and between hero and how-to on phones. */}
      <div className="grid flex-1 content-center gap-8 lg:grid-cols-[1.1fr_minmax(380px,0.9fr)] lg:grid-rows-[auto_auto] lg:gap-x-16 lg:gap-y-8">
        <section className="flex flex-col gap-6 lg:col-start-1 lg:row-start-1 lg:gap-8">
          <div className="rise-in">
            <Logo size="lg" />
          </div>
          <h1 className="display rise-in max-w-xl text-[2.6rem] leading-[0.98] sm:text-6xl lg:text-7xl" style={{ animationDelay: '60ms' }}>
            {GAME_TAGLINE.replace('.', '')}
            <span className="text-sea-200">.</span>
          </h1>
          <p className="rise-in max-w-lg text-lg text-mist" style={{ animationDelay: '120ms' }}>
            Everyone answers the same prompt. The most common answer sinks. Dive deep, stay rare, be the last one afloat.
          </p>
        </section>
        <aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">{card}</aside>
        <div className="lg:col-start-1 lg:row-start-2">
          <HowToPlay />
        </div>
      </div>
      <footer className="mt-10 text-center text-xs text-fog">2–12 players · phones welcome · no accounts</footer>
    </main>
  );
}

function HowToPlay() {
  return (
    <details className="group glass rise-in rounded-[24px] p-5 open:pb-6 lg:open:pb-7" open style={{ animationDelay: '180ms' }}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-display text-lg font-bold">
        How to play
        <span className="text-mist transition group-open:rotate-180" aria-hidden="true">
          ▾
        </span>
      </summary>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <ol className="space-y-4 text-[0.98rem]">
          {[
            ['Same prompt for all', '“Name a fruit.” You get 25 seconds to answer.'],
            ['The obvious sinks', 'Whoever lands in the most common tier is out. Same tier = same fate.'],
            ['Wrong answers sink too', 'Not a real fruit? Out. Typos are forgiven.'],
            ['Last one afloat wins', 'Knocked out? Stay and play as a ghost.'],
          ].map(([title, body], i) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sea-400/20 font-display text-sm font-extrabold text-sea-200">
                {i + 1}
              </span>
              <span>
                <span className="block font-bold">{title}</span>
                <span className="text-mist">{body}</span>
              </span>
            </li>
          ))}
        </ol>
        <DepthLadder />
      </div>
    </details>
  );
}
