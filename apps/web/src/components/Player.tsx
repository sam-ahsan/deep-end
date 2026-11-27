import type { PublicPlayer } from '@deep-end/game-core';

function hue(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function CrownIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="#ffd36b" stroke="#a87a1c" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

export function BotIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="5" y="8" width="14" height="11" rx="3.5" />
      <path d="M12 8V5M9.5 13h.01M14.5 13h.01M9.5 16h5" />
      <circle cx="12" cy="4" r="1" fill="currentColor" />
    </svg>
  );
}

export function GhostIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M5 20V11a7 7 0 0114 0v9l-2.3-1.6L14.3 20 12 18.4 9.7 20l-2.4-1.6z" fill="currentColor" fillOpacity=".15" />
      <circle cx="9.5" cy="11" r=".8" fill="currentColor" />
      <circle cx="14.5" cy="11" r=".8" fill="currentColor" />
    </svg>
  );
}

export function Avatar({ player, size = 40 }: { player: Pick<PublicPlayer, 'id' | 'nickname' | 'isBot'>; size?: number }) {
  const h = hue(player.id);
  const initial = player.nickname.replace(/^Bot\s+/, '').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full font-display font-extrabold text-[#06121f]"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.44,
        background: player.isBot
          ? `linear-gradient(135deg, hsl(${h} 25% 78%), hsl(${h} 18% 58%))`
          : `linear-gradient(135deg, hsl(${h} 85% 78%), hsl(${(h + 40) % 360} 75% 62%))`,
        boxShadow: 'inset 0 -3px 0 rgba(0,0,0,.18), 0 4px 10px -4px rgba(0,0,0,.5)',
      }}
      aria-hidden="true"
    >
      {player.isBot ? <BotIcon size={size * 0.55} /> : initial}
    </span>
  );
}

const DIFF_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' } as const;

/** Compact player pill used in rails and strips. */
export function PlayerChip({
  player,
  you,
  showSubmitted = false,
  compact = false,
}: {
  player: PublicPlayer;
  you: boolean;
  showSubmitted?: boolean;
  compact?: boolean;
}) {
  const out = player.status === 'eliminated';
  const spectator = player.status === 'spectator';
  return (
    <div
      className={`flex min-w-0 items-center gap-2.5 rounded-2xl px-2.5 py-2 transition ${
        you ? 'bg-white/10 ring-1 ring-sea-200/40' : 'bg-white/[0.04]'
      } ${out ? 'opacity-55' : ''} ${!player.connected && !player.isBot ? 'opacity-50' : ''}`}
    >
      <span className="relative">
        <Avatar player={player} size={compact ? 32 : 38} />
        {showSubmitted && player.status === 'alive' && (
          <span
            className={`absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-sea-900 text-[10px] font-black ${
              player.submitted ? 'pop-in bg-good text-[#05301c]' : 'bg-white/20 text-transparent'
            }`}
            aria-hidden="true"
          >
            ✓
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={`truncate font-semibold ${out ? 'line-through decoration-danger/70 decoration-2' : ''}`}>{player.nickname}</span>
          {player.isHost && !compact && <CrownIcon />}
          {you && !compact && <span className="rounded-md bg-sea-200/20 px-1.5 text-[10px] font-extrabold tracking-wider text-sea-200 uppercase">You</span>}
        </span>
        {!compact && (
          <span className="block truncate text-xs text-mist">
            {player.isBot
              ? `Bot · ${DIFF_LABEL[player.botDifficulty ?? 'normal']}`
              : !player.connected
                ? 'Reconnecting…'
                : out
                  ? `Out in round ${player.eliminatedInRound}`
                  : spectator
                    ? 'Watching'
                    : showSubmitted
                      ? player.submitted
                        ? 'Locked in'
                        : 'Thinking…'
                      : 'Ready'}
          </span>
        )}
      </span>
      {showSubmitted && <span className="sr-only">{player.submitted ? 'has answered' : 'has not answered yet'}</span>}
    </div>
  );
}
