import { tierByRank, type TierKey, type TierRank } from '@deep-end/game-core';
import { TierIcon } from './TierIcon.tsx';

export function TierBadge({ tier, className = '' }: { tier: TierRank; className?: string }) {
  const t = tierByRank(tier);
  return (
    <span className={`tier-badge tier-${t.key} ${className}`} title={t.blurb}>
      <TierIcon tier={t.key} size={16} />
      {t.label}
    </span>
  );
}

export function tierClass(key: TierKey | null) {
  return key ? `tier-${key}` : '';
}
