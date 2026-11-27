/**
 * Cloudflare Access protects /admin/* and /api/admin/* at the edge. As defence in depth the Worker
 * also verifies the Access JWT (`Cf-Access-Jwt-Assertion`) against the team's public keys.
 * Local dev: set ADMIN_DEV_BYPASS=1 in .dev.vars (honoured only for localhost requests).
 */

interface Jwk extends JsonWebKey {
  kid: string;
}

let jwksCache: { domain: string; keys: Jwk[]; at: number } | null = null;

async function getKeys(teamDomain: string): Promise<Jwk[]> {
  if (jwksCache && jwksCache.domain === teamDomain && Date.now() - jwksCache.at < 10 * 60_000) return jwksCache.keys;
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  jwksCache = { domain: teamDomain, keys: body.keys, at: Date.now() };
  return body.keys;
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export interface AdminIdentity {
  email: string;
}

export async function verifyAdmin(request: Request, env: Env & { ADMIN_DEV_BYPASS?: string }): Promise<AdminIdentity | null> {
  const url = new URL(request.url);
  if (env.ADMIN_DEV_BYPASS === '1' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
    return { email: 'dev@localhost' };
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const [h, p, sig] = token.split('.');
  if (!h || !p || !sig) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h))) as { kid?: string; alg?: string };
    if (header.alg !== 'RS256') return null;
    const jwk = (await getKeys(env.ACCESS_TEAM_DOMAIN)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(sig), new TextEncoder().encode(`${h}.${p}`));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(p))) as { aud?: string | string[]; exp?: number; email?: string };
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
    if (!claims.exp || claims.exp * 1000 < Date.now()) return null;
    return { email: claims.email ?? 'unknown' };
  } catch {
    return null;
  }
}
