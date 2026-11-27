import { useEffect, useState } from 'react';
import type { ClientMessage, PublicPlayer, PublicState } from '@deep-end/game-core';
import { ConnectionBanner } from '../components/ConnectionBanner.tsx';
import { LogoMark } from '../components/Logo.tsx';
import { Modal } from '../components/Modal.tsx';
import { useDepth } from '../components/Ocean.tsx';
import { PlayerChip } from '../components/Player.tsx';
import { useToast } from '../components/Toast.tsx';
import { useIsWide, useWakeLock } from '../hooks/useDevice.ts';
import { useRoom } from '../hooks/useRoom.ts';
import { api } from '../net/api.ts';
import { session } from '../net/session.ts';
import { navigate } from '../router.ts';
import { Answering } from './Answering.tsx';
import { Home } from './Home.tsx';
import { Lobby } from './Lobby.tsx';
import { PromptPhase } from './PromptPhase.tsx';
import { Results } from './Results.tsx';
import { Reveal } from './Reveal.tsx';

export interface RoomProps {
  state: PublicState;
  me: PublicPlayer;
  send: (msg: ClientMessage) => boolean;
  offset: number;
  isHost: boolean;
}

export function RoomScreen({ code }: { code: string }) {
  const [storedSeat, setSeat] = useState(() => session.seat(code));
  const conn = useRoom(code, storedSeat);
  const seat = conn.fatal ? null : storedSeat;
  const toast = useToast();

  useEffect(() => {
    if (!conn.fatal) return;
    session.clearSeat(code);
    if (conn.fatal === 'kicked') {
      toast('The host removed you from the room.', 'error');
      navigate('/', true);
    } else if (conn.fatal === 'room_gone') {
      toast('That room has closed.', 'error');
      navigate('/', true);
    } else {
      toast('Your seat expired — join again.', 'info');
    }
  }, [conn.fatal, code, toast]);

  if (!seat) return <InviteGate code={code} onJoined={() => setSeat(session.seat(code))} />;
  if (!conn.state) {
    return (
      <>
        <ConnectionBanner status={conn.status === 'open' ? 'connecting' : conn.status} />
        <Loading />
      </>
    );
  }
  const me = conn.state.players.find((p) => p.id === conn.state!.you);
  if (!me) return <Loading />;
  return (
    <>
      <ConnectionBanner status={conn.status} />
      <RoomShell state={conn.state} me={me} send={conn.send} offset={conn.offset} isHost={conn.state.hostId === me.id} code={code} />
    </>
  );
}

function Loading() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <div className="bob">
        <LogoMark size={64} />
      </div>
    </div>
  );
}

function InviteGate({ code, onJoined }: { code: string; onJoined: () => void }) {
  const [exists, setExists] = useState<boolean | null>(null);
  useEffect(() => {
    api
      .roomSummary(code)
      .then((s) => setExists(s.exists))
      .catch(() => setExists(true)); // let the join attempt surface the real error
  }, [code]);
  if (exists === null) return <Loading />;
  if (!exists) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-5">
        <div className="glass rise-in w-full max-w-md rounded-[28px] p-7 text-center">
          <p className="kicker">Hmm</p>
          <h1 className="display mt-2 text-3xl">
            No room called <span className="text-sand">{code}</span>
          </h1>
          <p className="mt-3 text-mist">It may have closed after everyone left. Start a new one?</p>
          <button className="btn mt-6 w-full" onClick={() => navigate('/')}>
            Back to the surface
          </button>
        </div>
      </main>
    );
  }
  return <Home joinCode={code} onJoined={onJoined} />;
}

const PHASE_LABEL: Record<PublicState['phase'], string> = {
  lobby: 'Lobby',
  prompt: 'Get ready',
  answering: 'Answer!',
  reveal: 'Reveal',
  results: 'Results',
};

function RoomShell(props: RoomProps & { code: string }) {
  const { state, me, send, code } = props;
  const wide = useIsWide();
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);
  const inMatch = state.phase !== 'lobby' && state.phase !== 'results';
  useWakeLock(state.phase !== 'lobby');

  // The water darkens as players sink.
  const seated = state.players.filter((p) => p.status === 'alive' || p.status === 'eliminated');
  const sunk = seated.filter((p) => p.status === 'eliminated').length;
  useDepth(state.match && seated.length > 1 ? Math.min(1, (sunk + 0.35 * (state.match.roundCount > 0 ? 1 : 0)) / (seated.length - 1)) : 0);

  const share = async () => {
    const url = `${location.origin}/r/${code}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: 'Deep End', text: `Join my Deep End room: ${code}`, url });
        return;
      } catch {
        /* cancelled → fall through to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('Invite link copied!', 'good');
    } catch {
      toast(url, 'info');
    }
  };

  const leave = () => {
    send({ type: 'leave' });
    session.clearSeat(code);
    navigate('/');
  };

  const showRail = wide && inMatch;
  const screen =
    state.phase === 'lobby' ? (
      <Lobby {...props} onShare={share} />
    ) : state.phase === 'prompt' ? (
      <PromptPhase {...props} />
    ) : state.phase === 'answering' ? (
      <Answering key={state.match?.current?.id} {...props} showStrip={!showRail} />
    ) : state.phase === 'reveal' ? (
      <Reveal {...props} />
    ) : (
      <Results {...props} />
    );

  return (
    <div
      className="flex min-h-dvh flex-col"
      style={{ paddingTop: 'var(--safe-top)', paddingLeft: 'var(--safe-left)', paddingRight: 'var(--safe-right)' }}
    >
      <header className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3 lg:px-8 lg:py-5">
        <button
          className="flex shrink-0 items-center gap-2 rounded-xl"
          onClick={() => (inMatch ? setLeaving(true) : navigate('/'))}
          aria-label="Deep End home"
        >
          <LogoMark size={34} />
          <span className="display hidden text-xl sm:inline">Deep End</span>
        </button>
        <button
          onClick={share}
          className="glass ml-1 flex items-center gap-2 rounded-full py-1.5 pr-3 pl-3.5 text-sm font-bold"
          aria-label={`Room code ${code}. Share invite link`}
        >
          <span className="text-mist">Room</span>
          <span className="font-display text-base tracking-[0.22em] text-sand">{code}</span>
          <ShareIcon />
        </button>
        <span className="ml-auto hidden text-sm font-bold text-mist sm:inline">{PHASE_LABEL[state.phase]}</span>
        <button className="btn btn-ghost btn-sm ml-auto !min-h-[40px] !px-3 sm:ml-2" onClick={() => setLeaving(true)} aria-label="Leave room">
          <LeaveIcon />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </header>

      <div className={`mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 lg:px-8 ${showRail ? 'grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
        <div className="flex min-w-0 flex-col">{screen}</div>
        {showRail && <PlayerRail state={state} />}
      </div>

      <Modal open={leaving} onClose={() => setLeaving(false)} title="Leave this room?">
        <p className="text-mist">
          {inMatch && me.status === 'alive' ? "You'll count as a missing answer and sink at the next deadline." : 'You can rejoin with the room code.'}
        </p>
        <div className="mt-5 flex gap-3">
          <button className="btn btn-ghost flex-1" onClick={() => setLeaving(false)} autoFocus>
            Stay
          </button>
          <button className="btn btn-danger flex-1" onClick={leave}>
            Leave
          </button>
        </div>
      </Modal>
    </div>
  );
}

function PlayerRail({ state }: { state: PublicState }) {
  const alive = state.players.filter((p) => p.status === 'alive');
  const out = state.players.filter((p) => p.status === 'eliminated').sort((a, b) => (b.eliminatedInRound ?? 0) - (a.eliminatedInRound ?? 0));
  const watching = state.players.filter((p) => p.status === 'spectator' || p.status === 'waiting');
  const section = (title: string, list: PublicPlayer[]) =>
    list.length > 0 && (
      <section>
        <h3 className="label mb-2">
          {title} · {list.length}
        </h3>
        <div className="space-y-1.5">
          {list.map((p) => (
            <PlayerChip key={p.id} player={p} you={p.id === state.you} showSubmitted={state.phase === 'answering'} />
          ))}
        </div>
      </section>
    );
  return (
    <aside className="sticky top-4 flex max-h-[calc(100dvh-120px)] flex-col gap-5 self-start overflow-y-auto pb-6" aria-label="Players">
      {section('Afloat', alive)}
      {section('Sunk', out)}
      {section('Watching', watching)}
    </aside>
  );
}

function ShareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-mist">
      <path d="M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13" />
    </svg>
  );
}

function LeaveIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l-5-5 5-5M5 12h11" />
    </svg>
  );
}
