import { describe, expect, it } from 'vitest';
import type { Controller } from '@fssphone/shared';
import { groupContacts, initials, searchContacts, toContacts } from '../contacts';

const controller = (id: string, callsign: string, status: Controller['status'] = 'online'): Controller =>
  ({ id, callsign, status, cid: `cid-${id}`, connectionId: `conn-${id}` });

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
