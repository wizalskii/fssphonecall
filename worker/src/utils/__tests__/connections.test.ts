import { describe, expect, it } from 'vitest';
import type { Call, Controller } from '@fssphone/shared';
import { STALE_AFTER_MS, canSendCloseCode, isSamePage, isStale, needsAlarm, readClientId, reconcile, sameRecord, supportsSfu } from '../connections';

const controller = (id: string, status: Controller['status'] = 'busy'): Controller =>
  ({ id, cid: '1', callsign: id, connectionId: `conn-${id}`, status });
const call = (id: string, controllerId: string, pilot: string): Call => ({
  id, controllerId, controllerConnectionId: `conn-${controllerId}`, pilotConnectionId: pilot,
  pilotCid: '2', pilotCallsign: 'CID 2', status: 'active', createdAt: 1,
});

describe('isStale', () => {
  it('allows for slow background tabs and never drops clients that do not ping', () => {
    const now = 1_000_000;
    expect(isStale(null, now)).toBe(false);
    expect(isStale(new Date(now - 60_000), now)).toBe(false);
    expect(isStale(new Date(now - STALE_AFTER_MS), now)).toBe(false);
    expect(isStale(new Date(now - STALE_AFTER_MS - 1), now)).toBe(true);
  });
});

describe('needsAlarm', () => {
  it('keeps an upcoming or slightly late alarm, but replaces a missed one', () => {
    const now = 1_000_000;
    expect(needsAlarm(null, now)).toBe(true);
    expect(needsAlarm(now + 5_000, now)).toBe(false);
    expect(needsAlarm(now - 5_000, now)).toBe(false);
    expect(needsAlarm(now - 60_001, now)).toBe(true);
  });
});

describe('canSendCloseCode', () => {
  it.each([1000, 1001, 1011, 4000, 4999])('can send %i', code => expect(canSendCloseCode(code)).toBe(true));
  it.each([0, 999, 1004, 1005, 1006, 1015, 5000])('cannot send %i', code => expect(canSendCloseCode(code)).toBe(false));
});

describe('replacing an old connection', () => {
  it('reads valid page IDs only', () => {
    expect(readClientId('https://x/ws?ticket=t&client=abcd-1234')).toBe('abcd-1234');
    expect(readClientId('https://x/ws?ticket=t')).toBeUndefined();
    expect(readClientId('https://x/ws?client=short')).toBeUndefined();
    expect(readClientId(`https://x/ws?client=${'a'.repeat(65)}`)).toBeUndefined();
    expect(readClientId('https://x/ws?client=bad%20value!')).toBeUndefined();
  });

  it('requires both the same page and the same user', () => {
    const page = { clientId: 'page-one', user: { cid: '1' } };
    expect(isSamePage(page, { ...page })).toBe(true);
    expect(isSamePage(page, { ...page, user: { cid: '2' } })).toBe(false);
    expect(isSamePage(page, { ...page, clientId: 'page-two' })).toBe(false);
    expect(isSamePage({ user: { cid: '1' } }, { user: { cid: '1' } })).toBe(false);
    expect(isSamePage({ ...page, user: { cid: '' } }, { ...page, user: { cid: '' } })).toBe(false);
  });
});

describe('supportsSfu', () => {
  it('is true only when the page says it can use the media server', () => {
    expect(supportsSfu('https://x/ws?ticket=t&voice=sfu')).toBe(true);
    expect(supportsSfu('https://x/ws?ticket=t')).toBe(false);
    expect(supportsSfu('https://x/ws?voice=p2p')).toBe(false);
  });
});

describe('reconcile', () => {
  it('keeps a call when both people are still connected', () => {
    const result = reconcile([controller('a')], [call('1', 'a', 'pilot')], new Set(['conn-a', 'pilot']));
    expect(result.calls.map(c => c.id)).toEqual(['1']);
    expect(result.controllers[0].status).toBe('online');
    expect(result.brokenCalls).toEqual([]);
  });

  it('marks a controller busy only when every line is in use', () => {
    const pilots = ['p1', 'p2', 'p3', 'p4'];
    const calls = pilots.map((pilot, i) => call(String(i), 'a', pilot));
    const live = new Set(['conn-a', ...pilots]);
    expect(reconcile([controller('a', 'online')], calls.slice(0, 3), live).controllers[0].status).toBe('online');
    expect(reconcile([controller('a', 'online')], calls, live).controllers[0].status).toBe('busy');
  });

  it('frees the controller if the pilot is gone', () => {
    const result = reconcile([controller('a')], [call('1', 'a', 'gone')], new Set(['conn-a']));
    expect(result.controllers[0].status).toBe('online');
    expect(result.brokenCalls.map(c => c.id)).toEqual(['1']);
  });

  it('removes a controller who is gone and ends their call', () => {
    const result = reconcile([controller('a')], [call('1', 'a', 'pilot')], new Set(['pilot']));
    expect(result.controllers).toEqual([]);
    expect(result.brokenCalls).toHaveLength(1);
  });

  it('ends a call if the controller has signed off but is still connected', () => {
    expect(reconcile([], [call('1', 'a', 'pilot')], new Set(['conn-a', 'pilot'])).brokenCalls).toHaveLength(1);
  });

  it('frees a controller who is marked busy without a call', () => {
    expect(reconcile([controller('a')], [], new Set(['conn-a'])).controllers[0].status).toBe('online');
  });
});

describe('sameRecord', () => {
  const saved = { id: 'c', cid: '1', connectionId: 'x', callsign: 'SEA_RAD', status: 'online' };

  it('matches records with the same fields in a different order', () => {
    expect(sameRecord(saved, { status: 'online', callsign: 'SEA_RAD', connectionId: 'x', cid: '1', id: 'c' })).toBe(true);
  });

  it('sees a changed value', () => {
    expect(sameRecord(saved, { ...saved, status: 'busy' })).toBe(false);
  });

  it('sees a field that should be dropped', () => {
    expect(sameRecord({ ...saved, name: 'Someone' }, saved)).toBe(false);
  });

  it('treats a missing record as different', () => {
    expect(sameRecord(undefined, saved)).toBe(false);
  });
});
