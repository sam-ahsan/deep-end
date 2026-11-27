import type { TierKey } from '@deep-end/game-core';

const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** Hand-drawn depth creatures, one per tier: shell, herring, coral, jellyfish, anglerfish, pearl. */
export function TierIcon({ tier, size = 18, className = '' }: { tier: TierKey; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true">
      {tier === 'shallows' && (
        <g {...common}>
          <path d="M4 13.2C4 8 7.6 4.5 12 4.5s8 3.5 8 8.7l-6.2 6.3h-3.6z" fill="currentColor" fillOpacity=".15" />
          <path d="M12 19.3V5M12 19l-4.6-12.6M12 19l4.6-12.6M12 19L5 10.3M12 19l7-8.7" strokeWidth="1.3" />
          <path d="M10 19.5h4" />
        </g>
      )}
      {tier === 'red_herring' && (
        <g {...common}>
          <path d="M5 12c2.4-3.6 5.3-5.3 8.6-5.3 3.4 0 5.9 2.2 7.4 5.3-1.5 3.1-4 5.3-7.4 5.3-3.3 0-6.2-1.7-8.6-5.3z" fill="currentColor" fillOpacity=".18" />
          <path d="M5 12L2 8.8v6.4z" fill="currentColor" fillOpacity=".35" />
          <path d="M11 9.5c.8 1.6.8 3.4 0 5" strokeWidth="1.3" />
          <circle cx="17" cy="11.2" r="1" fill="currentColor" stroke="none" />
        </g>
      )}
      {tier === 'reef' && (
        <g {...common}>
          <path d="M12 21v-8M12 15.5c-2.8-.8-4-2.8-4-6M8 11.5c-1.8-.5-2.8-1.9-3-4M12 13c3-.8 4-3 4-6.2M16 9.6c1.6-.4 2.6-1.6 3-3.6M12 17.5c2-.4 3.4-1.6 4-3.6" />
          <path d="M7.5 21h9" />
          <circle cx="8" cy="9" r=".9" fill="currentColor" stroke="none" />
          <circle cx="16" cy="6.6" r=".9" fill="currentColor" stroke="none" />
        </g>
      )}
      {tier === 'twilight' && (
        <g {...common}>
          <path d="M5 12c0-4.5 3-7.5 7-7.5s7 3 7 7.5z" fill="currentColor" fillOpacity=".2" />
          <path d="M5 12q1.75 1.4 3.5 0t3.5 0 3.5 0 3.5 0" />
          <path d="M8 13.6c-1 2 1 3.4 0 5.9M12 13.6c-1 2.1 1 3.6 0 6.4M16 13.6c-1 2 1 3.4 0 5.9" strokeWidth="1.4" />
        </g>
      )}
      {tier === 'abyss' && (
        <g {...common}>
          <path d="M4.5 14c0-4 3.3-6.5 7.2-6.5 4.2 0 7 2.8 7 6.2s-3.2 5.8-7 5.8-7.2-1.8-7.2-5.5z" fill="currentColor" fillOpacity=".18" />
          <path d="M18.7 13.7l3-2.9v6z" fill="currentColor" fillOpacity=".3" />
          <path d="M9.5 7.6C9 5 7 3.6 4.8 4.2" strokeWidth="1.4" />
          <circle cx="4.4" cy="4.6" r="1.6" fill="currentColor" stroke="none" />
          <path d="M4.7 13.2l1.3 1.2 1.2-1.1 1.2 1.1 1.2-1.1" strokeWidth="1.3" />
          <circle cx="9.6" cy="11.2" r="1" fill="currentColor" stroke="none" />
        </g>
      )}
      {tier === 'pearl' && (
        <g {...common}>
          <path d="M3 14.2c1.8 4.6 16.2 4.6 18 0z" fill="currentColor" fillOpacity=".15" />
          <path d="M3.5 12.3C5 6.8 19 6.8 20.5 12.3" />
          <circle cx="12" cy="12.6" r="3" fill="currentColor" stroke="none" />
          <circle cx="11" cy="11.6" r=".9" fill="#fff" stroke="none" opacity=".85" />
        </g>
      )}
    </svg>
  );
}
