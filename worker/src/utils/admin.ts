import { LOG_RETENTION_MS, MAX_BAN_REASON_LENGTH, type AuditEntry } from '@fssphone/shared';
import { isCid } from './requests';

export const LOG_PREFIX = 'log:';
export const BAN_PREFIX = 'ban:';
/** CIDs an admin has allowed to sign on as a controller. */
export const ALLOW_PREFIX = 'allow:';

/** The CIDs in a comma-separated setting such as "1234567, 7654321". */
export function parseAdminCids(setting: string | undefined): Set<string> {
  return new Set((setting ?? '').split(/[\s,]+/).filter(isCid));
}

export function isAdmin(cid: unknown, setting: string | undefined): boolean {
  return typeof cid === 'string' && parseAdminCids(setting).has(cid);
}

/**
 * Keys sort by time, so the oldest entries can be listed and deleted without reading the rest.
 * `tag` keeps entries written in the same millisecond apart.
 */
export function logKey(at: number, tag: string): string {
  return `${LOG_PREFIX}${String(Math.floor(at)).padStart(15, '0')}:${tag}`;
}

/** Every key below this one is older than the retention period. */
export function oldestLogKey(now: number): string {
  return logKey(now - LOG_RETENTION_MS, '');
}

/** Checks a ban sent by an admin. Returns what to save, or a message saying what's wrong. */
export function checkBan(body: unknown, adminCid: string, admins: Set<string>): { cid: string; reason: string } | string {
  const { cid, reason } = (body ?? {}) as { cid?: unknown; reason?: unknown };
  if (!isCid(cid)) return 'Enter a valid CID';
  if (cid === adminCid) return 'You can\'t ban yourself';
  if (admins.has(cid)) return 'Admins can\'t be banned';
  if (reason !== undefined && typeof reason !== 'string') return 'Invalid reason';
  return { cid, reason: (reason ?? '').trim().slice(0, MAX_BAN_REASON_LENGTH) };
}

/** Whether an entry involves this CID, as the person acting, the other party or a test caller ID. */
export function involves(entry: AuditEntry, cid: string): boolean {
  return entry.cid === cid || entry.other === cid || entry.shownAs === cid;
}
