import { useEffect, useMemo } from 'react';

/** Darken the water: 0 = surface, 1 = the deep. Screens call this as a match progresses. */
export function useDepth(depth: number) {
  useEffect(() => {
    document.documentElement.style.setProperty('--depth', String(Math.max(0, Math.min(1, depth))));
  }, [depth]);
}

/** Fixed underwater backdrop with rising bubbles. */
export function Ocean() {
  const bubbles = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => {
        // Deterministic pseudo-random spread so SSR/CSR and re-renders agree.
        const r = (n: number) => ((Math.sin(i * 91.7 + n * 13.3) + 1) / 2);
        return {
          left: `${(r(1) * 100).toFixed(1)}%`,
          size: 6 + Math.round(r(2) * 16),
          duration: 12 + r(3) * 16,
          delay: -r(4) * 28,
          hideOnMobile: i % 2 === 1,
        };
      }),
    [],
  );

  return (
    <div className="ocean" aria-hidden="true">
      {bubbles.map((b, i) => (
        <span
          key={i}
          className={`bubble ${b.hideOnMobile ? 'hidden md:block' : ''}`}
          style={{ left: b.left, width: b.size, height: b.size, animationDuration: `${b.duration}s`, animationDelay: `${b.delay}s` }}
        />
      ))}
    </div>
  );
}
