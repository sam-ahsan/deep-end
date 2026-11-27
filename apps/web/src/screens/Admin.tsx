import { useEffect, useMemo, useState } from 'react';
import { TIERS, type TierRank } from '@deep-end/game-core';
import { Logo } from '../components/Logo.tsx';
import { useDepth } from '../components/Ocean.tsx';
import { TierBadge } from '../components/TierBadge.tsx';
import { useToast } from '../components/Toast.tsx';

interface DisputeGroup {
  promptId: string;
  promptText: string | null;
  normalized: string;
  raw: string;
  count: number;
  notes: string | null;
  firstAt: number;
  lastAt: number;
}

interface PromptAnswers {
  promptId: string;
  text: string;
  answers: { id: string; label: string; tier: TierRank; aliases: string[] }[];
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'content-type': 'application/json' }, credentials: 'include' });
  const body = (await res.json().catch(() => null)) as (T & { error?: { message: string } }) | null;
  if (!res.ok || !body) throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  return body;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** /admin/disputes — behind Cloudflare Access in production. */
export default function Admin() {
  useDepth(0.6);
  const toast = useToast();
  const [me, setMe] = useState<string | null>(null);
  const [groups, setGroups] = useState<DisputeGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([adminFetch<{ email: string }>('/api/admin/me'), adminFetch<{ disputes: DisputeGroup[] }>('/api/admin/disputes')])
      .then(([who, list]) => {
        if (!live) return;
        setMe(who.email);
        setGroups(list.disputes);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  const byPrompt = useMemo(() => {
    const map = new Map<string, DisputeGroup[]>();
    for (const g of groups ?? []) map.set(g.promptId, [...(map.get(g.promptId) ?? []), g]);
    return [...map.entries()];
  }, [groups]);

  const resolve = async (body: Record<string, unknown>, g: DisputeGroup) => {
    try {
      await adminFetch('/api/admin/disputes/resolve', { method: 'POST', body: JSON.stringify({ promptId: g.promptId, normalized: g.normalized, ...body }) });
      setGroups((xs) => xs?.filter((x) => !(x.promptId === g.promptId && x.normalized === g.normalized)) ?? null);
      toast(body.action === 'reject' ? 'Rejected.' : 'Accepted — live on the next prompt load.', 'good');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 lg:px-8" style={{ paddingTop: 'calc(var(--safe-top) + 20px)' }}>
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <a href="/" aria-label="Home">
          <Logo size="sm" />
        </a>
        <div className="text-right">
          <p className="kicker">Admin · disputes</p>
          {me && <p className="text-sm text-mist">{me}</p>}
        </div>
      </header>

      {error && (
        <div className="glass rounded-[24px] p-6">
          <p className="display text-2xl">Can't load disputes</p>
          <p className="mt-2 text-mist">{error}</p>
          <p className="mt-2 text-sm text-fog">In production this page sits behind Cloudflare Access. Locally, set ADMIN_DEV_BYPASS=1 in apps/worker/.dev.vars.</p>
        </div>
      )}
      {groups && groups.length === 0 && (
        <div className="glass rounded-[24px] p-8 text-center">
          <p className="display text-2xl">No open disputes</p>
          <p className="mt-2 text-mist">The lists are holding up. 🎉</p>
        </div>
      )}

      <div className="flex flex-col gap-6">
        {byPrompt.map(([promptId, list]) => (
          <section key={promptId} className="glass rounded-[28px] p-4 sm:p-6">
            <h2 className="display text-2xl">{list[0]!.promptText ?? promptId}</h2>
            <p className="mb-4 text-xs text-fog">{promptId}</p>
            <ul className="flex flex-col gap-3">
              {list.map((g) => (
                <DisputeRow key={g.normalized} g={g} onResolve={(body) => resolve(body, g)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}

function DisputeRow({ g, onResolve }: { g: DisputeGroup; onResolve: (body: Record<string, unknown>) => void }) {
  const [mode, setMode] = useState<'idle' | 'new' | 'alias'>('idle');
  const [label, setLabel] = useState(titleCase(g.raw));
  const [tier, setTier] = useState<TierRank>(4);
  const [answers, setAnswers] = useState<PromptAnswers['answers'] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (mode !== 'alias' || answers) return;
    void adminFetch<PromptAnswers>(`/api/admin/prompts/${g.promptId}/answers`).then((r) => setAnswers(r.answers));
  }, [mode, answers, g.promptId]);

  const filtered = (answers ?? []).filter((a) => !query || a.label.toLowerCase().includes(query.toLowerCase()) || a.aliases.some((x) => x.toLowerCase().includes(query.toLowerCase()))).slice(0, 30);

  return (
    <li className="rounded-[20px] bg-black/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xl font-bold">“{g.raw}”</p>
          <p className="text-sm text-mist">
            Disputed {g.count}× · last {new Date(g.lastAt).toLocaleDateString()}
          </p>
          {g.notes && <p className="mt-1 text-sm text-ink/80 italic">“{g.notes}”</p>}
        </div>
        {mode === 'idle' && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-sea btn-sm" onClick={() => setMode('new')}>
              Accept as new
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setMode('alias')}>
              Accept as alias
            </button>
            <button className="btn btn-ghost btn-sm text-danger" onClick={() => onResolve({ action: 'reject' })}>
              Reject
            </button>
          </div>
        )}
      </div>

      {mode === 'new' && (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            onResolve({ action: 'accept_new', label: label.trim(), tier });
          }}
        >
          <label className="sr-only" htmlFor={`label-${g.normalized}`}>
            Label
          </label>
          <input id={`label-${g.normalized}`} className="field" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} />
          <select className="field !w-auto" value={tier} onChange={(e) => setTier(Number(e.target.value) as TierRank)} aria-label="Tier">
            {TIERS.map((t) => (
              <option key={t.rank} value={t.rank} className="bg-sea-900">
                {t.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button className="btn btn-sm" type="submit" disabled={!label.trim()}>
              Add
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setMode('idle')}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === 'alias' && (
        <div className="mt-4">
          <div className="flex gap-2">
            <input className="field" placeholder="Search answers…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus aria-label="Search answers" />
            <button className="btn btn-ghost btn-sm" onClick={() => setMode('idle')}>
              Cancel
            </button>
          </div>
          <ul className="mt-3 grid max-h-72 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {answers === null && <li className="text-mist">Loading…</li>}
            {filtered.map((a) => (
              <li key={a.id}>
                <button className="flex w-full items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2.5 text-left hover:bg-white/10" onClick={() => onResolve({ action: 'accept_alias', answerId: a.id })}>
                  <span className="truncate font-semibold">{a.label}</span>
                  <TierBadge tier={a.tier} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
