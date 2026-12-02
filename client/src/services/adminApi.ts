import type { AdminSnapshot, AllowedController, AuditEntry, Ban } from '@fssphone/shared';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';

async function request<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SERVER_URL}/admin/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const body = await res.json().catch(() => null) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error || `Request failed (${res.status})`);
  return body;
}

export const adminApi = {
  now: (token: string) => request<AdminSnapshot>(token, 'now'),
  log: (token: string, options: { cid?: string; before?: string } = {}) => {
    const query = new URLSearchParams();
    if (options.cid) query.set('cid', options.cid);
    if (options.before) query.set('before', options.before);
    return request<{ entries: AuditEntry[]; more: boolean }>(token, `log?${query}`);
  },
  bans: (token: string) => request<{ bans: Ban[] }>(token, 'bans'),
  ban: (token: string, cid: string, reason: string) =>
    request<{ ban: Ban }>(token, 'bans', { method: 'POST', body: JSON.stringify({ cid, reason }) }),
  controllers: (token: string) => request<{ controllers: AllowedController[]; admins: string[] }>(token, 'controllers'),
  allow: (token: string, cid: string) =>
    request<{ ok: boolean }>(token, 'controllers', { method: 'POST', body: JSON.stringify({ cid }) }),
  disallow: (token: string, cid: string) =>
    request<{ ok: boolean }>(token, `controllers?cid=${encodeURIComponent(cid)}`, { method: 'DELETE' }),
  disconnect: (token: string, cid: string) =>
    request<{ closed: number }>(token, 'disconnect', { method: 'POST', body: JSON.stringify({ cid }) }),
  unban: (token: string, cid: string) =>
    request<{ ok: boolean }>(token, `bans?cid=${encodeURIComponent(cid)}`, { method: 'DELETE' }),
};
