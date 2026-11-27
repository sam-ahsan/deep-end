import { GAME_NAME } from '@deep-end/game-core';

export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="lm-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3fc3c9" />
          <stop offset="1" stopColor="#06213a" />
        </linearGradient>
        <radialGradient id="lm-p" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#ece2ff" />
          <stop offset="1" stopColor="#a5e6f6" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="url(#lm-g)" />
      <path d="M6 22c6-4 10-4 16 0s10 4 16 0 10-4 16 0" fill="none" stroke="#c6f6f2" strokeWidth="3.2" strokeLinecap="round" opacity=".75" />
      <circle cx="44" cy="32" r="2.4" fill="#c6f6f2" opacity=".6" />
      <circle cx="40" cy="26" r="1.5" fill="#c6f6f2" opacity=".5" />
      <circle cx="31" cy="43" r="11" fill="url(#lm-p)" />
      <circle cx="27.5" cy="39" r="3" fill="#fff" opacity=".9" />
    </svg>
  );
}

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const mark = size === 'lg' ? 64 : size === 'md' ? 44 : 32;
  const text = size === 'lg' ? 'text-5xl md:text-6xl' : size === 'md' ? 'text-3xl' : 'text-xl';
  return (
    <span className="inline-flex items-center gap-3">
      <LogoMark size={mark} />
      <span className={`display ${text} tracking-tight`}>{GAME_NAME}</span>
    </span>
  );
}
