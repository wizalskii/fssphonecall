import { describe, it, expect } from 'vitest';
import { LOG_RETENTION_MS, MAX_BAN_REASON_LENGTH, type AuditEntry } from '@fssphone/shared';
import { checkBan, involves, isAdmin, logKey, oldestLogKey, parseAdminCids } from '../admin';

describe('admin list', () => {
  it('reads CIDs from the setting', () => {
    expect([...parseAdminCids('1000001, 1000002')]).toEqual(['1000001', '1000002']);
    expect(isAdmin('1000002', '1000001,1000002')).toBe(true);
  });

  it('allows nobody when the setting is missing or malformed', () => {
    for (const setting of [undefined, '', ' ', 'abc', '*']) {
      expect(isAdmin('1000001', setting)).toBe(false);
      expect(isAdmin('', setting)).toBe(false);
    }
    expect(isAdmin(undefined, '1000001')).toBe(false);
    expect(isAdmin(1000001, '1000001')).toBe(false);
    expect(isAdmin('100000', '1000001')).toBe(false);
  });
});

describe('log keys', () => {
  it('sort by time', () => {
    const keys = [logKey(1_700_000_000_000, 'b'), logKey(999, 'z'), logKey(1_700_000_000_000, 'a'), logKey(1_800_000_000_000, 'a')];
    expect([...keys].sort()).toEqual([keys[1], keys[2], keys[0], keys[3]]);
  });

  it('put entries past two weeks below the cutoff', () => {
    const now = 1_800_000_000_000;
    expect(LOG_RETENTION_MS).toBe(14 * 24 * 60 * 60 * 1000);
    expect(logKey(now - LOG_RETENTION_MS - 1, 'x') < oldestLogKey(now)).toBe(true);
    expect(logKey(now - LOG_RETENTION_MS, 'x') < oldestLogKey(now)).toBe(false);
    expect(logKey(now, 'x') < oldestLogKey(now)).toBe(false);
  });
});

describe('checkBan', () => {
  const admins = new Set(['1000001', '1000002']);

  it('accepts a CID with an optional reason', () => {
    expect(checkBan({ cid: '1234567', reason: '  Abusive on a call ' }, '1000001', admins))
      .toEqual({ cid: '1234567', reason: 'Abusive on a call' });
    expect(checkBan({ cid: '1234567' }, '1000001', admins)).toEqual({ cid: '1234567', reason: '' });
  });

  it('shortens a long reason', () => {
    const checked = checkBan({ cid: '1234567', reason: 'x'.repeat(500) }, '1000001', admins);
    expect(typeof checked === 'object' && checked.reason.length).toBe(MAX_BAN_REASON_LENGTH);
  });

  it('refuses admins, yourself and bad input', () => {
    expect(typeof checkBan({ cid: '1000001' }, '1000001', admins)).toBe('string');
    expect(typeof checkBan({ cid: '1000002' }, '1000001', admins)).toBe('string');
    for (const body of [null, {}, { cid: 1234567 }, { cid: 'abc' }, { cid: '' }, { cid: '1234567', reason: 5 }]) {
      expect(typeof checkBan(body, '1000001', admins)).toBe('string');
    }
  });
});

describe('involves', () => {
  const entry: AuditEntry = { id: 'log:1', at: 1, event: 'call', cid: '1', other: '2', shownAs: '3' };

  it('matches the person acting, the other party and a test caller ID', () => {
    expect(['1', '2', '3', '4'].map(cid => involves(entry, cid))).toEqual([true, true, true, false]);
  });
});
