import { describe, expect, it } from 'vitest';
import type { AuditEntry } from '@fssphone/shared';
import { describeEntry, entryDetails, formatDuration } from '../audit';

const entry = (extra: Partial<AuditEntry>): AuditEntry => ({ id: 'log:1', at: 1, event: 'call', cid: '1000001', ...extra });

describe('activity log text', () => {
  it('formats call lengths', () => {
    expect([5, 60, 125, 3725].map(formatDuration)).toEqual(['5 s', '1 min 0 s', '2 min 5 s', '1 h 2 min']);
  });

  it('describes each kind of entry', () => {
    expect(describeEntry(entry({ event: 'sign-on', position: 'SLC_44_CTR' }))).toBe('Signed on as SLC_44_CTR');
    expect(describeEntry(entry({ event: 'call', position: 'SLC_44_CTR' }))).toBe('Called SLC_44_CTR');
    expect(describeEntry(entry({ event: 'ended', seconds: 125 }))).toBe('Call ended after 2 min 5 s');
    expect(describeEntry(entry({ event: 'ended' }))).toBe('Call ended');
    for (const event of ['sign-off', 'kicked', 'allowed', 'disallowed', 'callback', 'answered', 'declined', 'banned', 'unbanned'] as const) {
      expect(describeEntry(entry({ event }))).not.toBe('');
    }
  });

  it('says when a test caller ID was shown', () => {
    expect(entryDetails(entry({ shownAs: '7654321', note: 'Not answered' }))).toBe('Shown as CID 7654321 (test ID). Not answered');
    expect(entryDetails(entry({}))).toBe('');
  });
});
