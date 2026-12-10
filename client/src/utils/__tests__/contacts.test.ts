import { describe, expect, it } from 'vitest';
import type { Controller } from '@fssphone/shared';
import { callDisplayName, groupContacts, initials, searchContacts, suggestedContactId, toContacts } from '../contacts';

const controller = (id: string, callsign: string, status: Controller['status'] = 'online'): Controller =>
  ({ id, callsign, status, cid: `cid-${id}`, connectionId: `conn-${id}` });

describe('suggested contact', () => {
  const center = (id: string, sectors: string[]): Controller => ({ ...controller(id, 'SLC_' + id + '_CTR'), sectors });

  it('suggests the lone center position anywhere in ZLC', () => {
    const only = [controller('radio', 'Seattle Radio'), center('44', ['44'])];
    for (const sector of ['03', '15', '33', '47']) expect(suggestedContactId(only, sector)).toBe('44');
  });

  it('suggests the closest position that is on', () => {
    const staffed = [center('44', ['44']), center('04', ['04']), center('18', ['18'])];
    expect(suggestedContactId(staffed, '07')).toBe('18');
    expect(suggestedContactId(staffed, '03')).toBe('04');
    expect(suggestedContactId(staffed, '33')).toBe('44');
  });

  it('follows sectors a controller chose by hand', () => {
    expect(suggestedContactId([center('44', ['44']), controller('x', 'Desk 2'), center('combined', ['03', '04'])], '03')).toBe('combined');
  });

  it('suggests nobody without a sector or a covering position', () => {
    const staffed = [controller('radio', 'Seattle Radio'), center('04', ['04'])];
    expect(suggestedContactId(staffed, null)).toBeNull();
    expect(suggestedContactId(staffed, undefined)).toBeNull();
    expect(suggestedContactId(staffed, '33')).toBeNull();
    expect(suggestedContactId([], '03')).toBeNull();
  });
});

describe('contacts', () => {
  it('includes controllers on a call and exposes only an id and position name', () => {
    expect(toContacts([controller('1', ' Seattle Radio ', 'busy'), controller('2', 'Boise Radio')])).toEqual([
      { id: '2', name: 'Boise Radio' },
      { id: '1', name: 'Seattle Radio' },
    ]);
  });

  it('keeps contacts that share a name', () => {
    expect(toContacts([controller('b', 'Boise Radio'), controller('a', 'Boise Radio')]).map(c => c.id))
      .toEqual(['a', 'b']);
  });

  it('groups by letter, ignoring accents, with everything else under # at the end', () => {
    const contacts = toContacts(['Seattle', 'Éire', '1 Desk', 'Elko'].map((name, i) => controller(`${i}`, name)));
    expect(groupContacts(contacts).map(s => [s.letter, s.contacts.length])).toEqual([['E', 2], ['S', 1], ['#', 1]]);
  });

  it('searches every word, ignoring case and order', () => {
    const contacts = toContacts([controller('1', 'Seattle Radio'), controller('2', 'Boise Radio')]);
    expect(searchContacts(contacts, 'RADIO sea').map(c => c.id)).toEqual(['1']);
    expect(searchContacts(contacts, '  ')).toHaveLength(2);
    expect(searchContacts(contacts, 'zzz')).toEqual([]);
  });

  it('makes initials from names and VATSIM positions', () => {
    expect(initials('Seattle Radio')).toBe('SR');
    expect(initials('SLC_DEL')).toBe('SD');
    expect(initials('')).toBe('');
  });
});

describe('call display name', () => {
  it('names the facility of the position on the call', () => {
    expect(callDisplayName('SLC_44_CTR')).toBe('ZLC FLIGHT DATA');
    expect(callDisplayName('BOI_TWR')).toBe('ZLC FLIGHT DATA');
    expect(callDisplayName('ZMO_58_CTR')).toBe('ZMO FLIGHT DATA');
    expect(callDisplayName(' zmo_ctr ')).toBe('ZMO FLIGHT DATA');
    expect(callDisplayName('MYNN_APP')).toBe('ZMA FLIGHT DATA');
    expect(callDisplayName('NAS_N_APP')).toBe('ZMA FLIGHT DATA');
  });

  it('falls back to ZLC and leaves a finished name alone', () => {
    expect(callDisplayName(null)).toBe('ZLC FLIGHT DATA');
    expect(callDisplayName('')).toBe('ZLC FLIGHT DATA');
    expect(callDisplayName('ZMO FLIGHT DATA')).toBe('ZMO FLIGHT DATA');
    expect(callDisplayName('ZLC FLIGHT DATA')).toBe('ZLC FLIGHT DATA');
  });
});
