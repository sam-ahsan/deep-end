import { useState } from 'react';
import { SETTINGS_LIMITS, type BotDifficulty, type ClientMessage, type PublicPlayer } from '@deep-end/game-core';
import { Avatar, BotIcon, CrownIcon } from '../components/Player.tsx';
import { haptic } from '../hooks/useDevice.ts';
import type { RoomProps } from './RoomScreen.tsx';

const DIFFS: { key: BotDifficulty; label: string; hint: string }[] = [
  { key: 'easy', label: 'Easy', hint: 'Goes for the obvious' },
  { key: 'normal', label: 'Normal', hint: 'A bit of everything' },
  { key: 'hard', label: 'Hard', hint: 'Dives deep' },
];

export function Lobby({ state, me, send, isHost, onShare }: RoomProps & { onShare: () => void }) {
  const [botDiff, setBotDiff] = useState<BotDifficulty>('normal');
  const seated = state.players.length;
  const participants = state.players.filter((p) => p.isBot || p.connected).length;
  const canStart = isHost && participants >= 2;
  const host = state.players.find((p) => p.isHost);
  const full = seated >= state.settings.maxPlayers;

  const start = () => {
    haptic([10, 40, 10]);
    send({ type: 'start_match' });
  };

  const startArea = (
    <div className="flex flex-col gap-2">
      {isHost ? (
        <>
          <button className="btn w-full" disabled={!canStart} onClick={start}>
            Start the dive
          </button>
          <p className="text-center text-sm text-mist" aria-live="polite">
            {participants < 2 ? 'Invite a friend or add a bot to start.' : `${participants} players ready.`}
          </p>
        </>
      ) : (
        <p className="glass rounded-2xl px-4 py-4 text-center font-semibold text-mist" aria-live="polite">
          Waiting for <span className="text-ink">{host?.nickname ?? 'the host'}</span> to start…
        </p>
      )}
    </div>
  );

  return (
    <div className="flex flex-1 flex-col">
      <div className="grid flex-1 content-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:grid-rows-[auto_1fr] lg:gap-8">
        {/* Invite + players */}
        <section className="flex flex-col gap-5 lg:row-span-2">
          <div className="glass rise-in flex flex-col items-start gap-4 rounded-[28px] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="kicker">Invite your crew</p>
              <p className="display mt-1 text-5xl tracking-[0.18em] text-sand sm:text-6xl" aria-label={`Room code ${state.code.split('').join(' ')}`}>
                {state.code}
              </p>
            </div>
            <button className="btn btn-sea w-full sm:w-auto" onClick={onShare}>
              Share invite link
            </button>
          </div>

          <div className="glass rise-in rounded-[28px] p-4 sm:p-5" style={{ animationDelay: '60ms' }}>
            <div className="mb-3 flex items-baseline justify-between px-1">
              <h2 className="display text-2xl">Players</h2>
              <span className="text-sm font-bold text-mist">
                {seated}/{state.settings.maxPlayers}
              </span>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {state.players.map((p) => (
                <LobbyPlayer key={p.id} player={p} you={p.id === me.id} isHost={isHost} send={send} />
              ))}
            </ul>
            {isHost && (
              <div className="mt-4 flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center">
                <div role="radiogroup" aria-label="Bot difficulty" className="flex flex-1 rounded-2xl bg-black/25 p-1">
                  {DIFFS.map((d) => (
                    <button
                      key={d.key}
                      role="radio"
                      aria-checked={botDiff === d.key}
                      title={d.hint}
                      onClick={() => setBotDiff(d.key)}
                      className={`min-h-[44px] flex-1 rounded-xl text-sm font-bold transition ${botDiff === d.key ? 'bg-white/15 text-ink' : 'text-mist'}`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <button className="btn btn-ghost btn-sm" disabled={full} onClick={() => send({ type: 'add_bot', difficulty: botDiff })}>
                  <BotIcon size={18} /> Add bot
                </button>
              </div>
            )}
          </div>
        </section>

        <Settings {...{ state, send, isHost }} />
        {/* Rendered once: a sticky bottom bar on phones, under the settings on wide screens. */}
        <div className="action-bar -mx-4 px-4 pt-6 lg:static lg:mx-0 lg:self-start lg:bg-none lg:p-0">{startArea}</div>
      </div>
    </div>
  );
}

function LobbyPlayer({ player, you, isHost, send }: { player: PublicPlayer; you: boolean; isHost: boolean; send: RoomProps['send'] }) {
  return (
    <li className={`pop-in flex items-center gap-3 rounded-2xl px-3 py-2.5 ${you ? 'bg-white/10 ring-1 ring-sea-200/40' : 'bg-white/[0.04]'} ${!player.connected && !player.isBot ? 'opacity-55' : ''}`}>
      <Avatar player={player} size={40} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-bold">{player.nickname}</span>
          {player.isHost && <CrownIcon />}
          {you && <span className="rounded-md bg-sea-200/20 px-1.5 text-[10px] font-extrabold tracking-wider text-sea-200 uppercase">You</span>}
        </span>
        <span className="block text-xs text-mist">
          {player.isBot ? (
            isHost ? (
              <select
                aria-label={`${player.nickname} difficulty`}
                className="-ml-1 rounded-md bg-transparent py-0.5 text-xs font-bold text-mist"
                value={player.botDifficulty ?? 'normal'}
                onChange={(e) => send({ type: 'set_bot_difficulty', playerId: player.id, difficulty: e.target.value as BotDifficulty })}
              >
                {DIFFS.map((d) => (
                  <option key={d.key} value={d.key} className="bg-sea-900">
                    Bot · {d.label}
                  </option>
                ))}
              </select>
            ) : (
              `Bot · ${DIFFS.find((d) => d.key === player.botDifficulty)?.label ?? 'Normal'}`
            )
          ) : player.connected ? (
            player.isHost ? 'Host' : 'Ready'
          ) : (
            'Away'
          )}
        </span>
      </span>
      {isHost && !you && (
        <button
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-mist hover:bg-white/10 hover:text-danger"
          onClick={() => send(player.isBot ? { type: 'remove_bot', playerId: player.id } : { type: 'kick', playerId: player.id })}
          aria-label={player.isBot ? `Remove ${player.nickname}` : `Kick ${player.nickname}`}
          title={player.isBot ? 'Remove bot' : 'Kick'}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </li>
  );
}

function Stepper({
  label,
  value,
  suffix,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  suffix: string;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-semibold">{label}</span>
      <div className="flex items-center gap-1 rounded-2xl bg-black/25 p-1" role="group" aria-label={label}>
        <button className="h-11 w-11 rounded-xl text-xl font-bold text-mist enabled:hover:bg-white/10 disabled:opacity-30" disabled={disabled || value <= min} onClick={() => onChange(value - step)} aria-label={`Decrease ${label}`}>
          −
        </button>
        <span className="min-w-[4.5rem] text-center font-display text-lg font-extrabold tabular-nums" aria-live="polite">
          {value}
          {suffix}
        </span>
        <button className="h-11 w-11 rounded-xl text-xl font-bold text-mist enabled:hover:bg-white/10 disabled:opacity-30" disabled={disabled || value >= max} onClick={() => onChange(value + step)} aria-label={`Increase ${label}`}>
          +
        </button>
      </div>
    </div>
  );
}

function Settings({ state, send, isHost }: Pick<RoomProps, 'state' | 'send' | 'isHost'>) {
  const s = state.settings;
  const update = (patch: Extract<ClientMessage, { type: 'update_settings' }>['settings']) => send({ type: 'update_settings', settings: patch });
  const a = SETTINGS_LIMITS.answerSeconds;
  const m = SETTINGS_LIMITS.maxPlayers;
  return (
    <div className="glass rise-in rounded-[28px] p-5" style={{ animationDelay: '120ms' }}>
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="display text-2xl">Settings</h2>
        {!isHost && <span className="text-xs font-semibold text-fog">Host only</span>}
      </div>
      <fieldset disabled={!isHost} className="space-y-4">
        <Stepper label="Answer timer" value={s.answerSeconds} suffix="s" min={a.min} max={a.max} step={a.step} disabled={!isHost} onChange={(v) => update({ answerSeconds: v })} />
        <Stepper
          label="Max players"
          value={s.maxPlayers}
          suffix=""
          min={Math.max(m.min, state.players.length)}
          max={m.max}
          step={1}
          disabled={!isHost}
          onChange={(v) => update({ maxPlayers: v })}
        />
        <div>
          <span className="mb-2 block font-semibold">Prompt packs</span>
          <div className="flex flex-wrap gap-2">
            {state.availablePacks.map((p) => {
              const on = s.packIds.includes(p.id);
              const only = on && s.packIds.length === 1;
              return (
                <button
                  key={p.id}
                  aria-pressed={on}
                  disabled={!isHost || only}
                  title={only ? 'Keep at least one pack' : `${p.promptCount} prompts`}
                  onClick={() => update({ packIds: on ? s.packIds.filter((x) => x !== p.id) : [...s.packIds, p.id] })}
                  className={`min-h-[44px] rounded-full border px-4 text-sm font-bold transition ${
                    on ? 'border-sea-200/60 bg-sea-400/20 text-ink' : 'border-white/12 bg-transparent text-mist'
                  } ${!isHost ? 'cursor-default' : ''}`}
                >
                  {on ? '✓ ' : ''}
                  {p.name}
                </button>
              );
            })}
          </div>
        </div>
        <label className="flex min-h-[44px] items-center justify-between gap-3">
          <span>
            <span className="block font-semibold">Show rarest answers</span>
            <span className="block text-xs text-mist">After the match, reveal the 5 rarest answers per prompt.</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={s.showRarest}
            onChange={(e) => update({ showRarest: e.target.checked })}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className="relative h-8 w-14 shrink-0 rounded-full bg-white/15 transition peer-checked:bg-sea-400 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-sand after:absolute after:top-1 after:left-1 after:h-6 after:w-6 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-6"
          />
        </label>
      </fieldset>
    </div>
  );
}
