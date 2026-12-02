import { MAX_LINES } from '@fssphone/shared';
import type { Call, Controller } from '@fssphone/shared';

/**
 * How long a client can go without pinging before its connection counts as dead.
 * Clients ping every 25 seconds, but background tabs can slow to about once a minute.
 */
export const STALE_AFTER_MS = 150_000;

/** Older clients never ping, so a connection with no pings is never stale. */
export function isStale(lastPing: Date | null, now: number): boolean {
  return lastPing !== null && now - lastPing.getTime() > STALE_AFTER_MS;
}

/**
 * True if no cleanup is scheduled, or if it's over a minute late. Otherwise, a missed
 * alarm would look like it was still scheduled, and cleanup would never run again.
 */
export function needsAlarm(scheduledFor: number | null, now: number): boolean {
  return scheduledFor === null || now - scheduledFor > 60_000;
}

/** Some close codes are only for reporting and throw if sent. Close without a code instead. */
export function canSendCloseCode(code: number): boolean {
  return code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code);
}

/** Reads the page ID a client uses when it reconnects. Older clients don't send one. */
export function readClientId(url: string): string | undefined {
  const id = new URL(url).searchParams.get('client');
  return id && /^[\w-]{8,64}$/.test(id) ? id : undefined;
}

/** True if both connections come from the same page and the same signed-in user. */
export function isSamePage(
  a: { clientId?: string; user: { cid: string } },
  b: { clientId?: string; user: { cid: string } },
): boolean {
  return a.clientId !== undefined && a.clientId === b.clientId && a.user.cid !== '' && a.user.cid === b.user.cid;
}

/** Compares saved state with live connections to find what to keep after a restart. */
/** True if the page said it can send call audio through the media server. Older pages don't say. */
export function supportsSfu(url: string): boolean {
  return new URL(url).searchParams.get('voice') === 'sfu';
}

/** True when two stored records hold the same fields and values, whatever the key order. */
export function sameRecord(a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return false;
  const sortKeys = (_key: string, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)))
      : value;
  return JSON.stringify(a, sortKeys) === JSON.stringify(b, sortKeys);
}

export function reconcile(controllers: Controller[], calls: Call[], live: Set<string>) {
  const keptControllers = controllers.filter(c => live.has(c.connectionId));
  const controllerIds = new Set(keptControllers.map(c => c.id));
  const isWhole = (call: Call) =>
    call.status !== 'ended' && live.has(call.pilotConnectionId) &&
    live.has(call.controllerConnectionId) && controllerIds.has(call.controllerId);

  const keptCalls = calls.filter(isWhole);
  const lines = new Map<string, number>();
  for (const call of keptCalls) lines.set(call.controllerId, (lines.get(call.controllerId) ?? 0) + 1);
  return {
    // A controller is only busy once every line is in use
    controllers: keptControllers.map((c): Controller =>
      ({ ...c, status: (lines.get(c.id) ?? 0) >= MAX_LINES ? 'busy' : 'online' })),
    calls: keptCalls,
    brokenCalls: calls.filter(call => !isWhole(call)),
  };
}
