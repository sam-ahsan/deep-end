import { TIERS } from '@deep-end/game-core';
import { TierIcon } from './TierIcon.tsx';

/** The six tiers as a dive: common at the surface, rare at the bottom. */
export function DepthLadder() {
  return (
    <div className="relative">
      <p className="label mb-3">Rarity tiers · deeper is safer</p>
      <ul className="relative space-y-1.5 pl-5">
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-0 w-1.5 rounded-full"
          style={{ background: 'linear-gradient(180deg, #8fe3da, #4fd69c 35%, #8b97ff 60%, #c27dff 82%, #fff4d6)' }}
        />
        {TIERS.map((t) => (
          <li key={t.key} className={`tier-${t.key} flex items-center gap-3 rounded-xl px-2 py-1.5`}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ color: 'var(--tier)', background: 'color-mix(in oklab, var(--tier) 14%, transparent)' }}>
              <TierIcon tier={t.key} size={20} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-extrabold" style={{ color: 'var(--tier)' }}>
                {t.label}
              </span>
              <span className="block text-xs leading-snug text-mist">{t.blurb}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
