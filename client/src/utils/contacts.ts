import { coveringSector, facilityOfPosition, type Controller } from '@fssphone/shared';

/** What the pilot's phone knows about a contact. Status and CID are left out on purpose. */
export interface Contact {
  id: string;
  name: string;
}

/**
 * The name the pilot's phone shows for a call. It names the facility, never the position:
 * "ZLC FLIGHT DATA" for SLC_44_CTR and "ZMO FLIGHT DATA" for ZMO_58_CTR.
 */
export function callDisplayName(position: string | null | undefined): string {
  return `${facilityOfPosition(position)} FLIGHT DATA`;
}

export interface ContactSection {
  letter: string;
  contacts: Contact[];
}

export function toContacts(controllers: Controller[]): Contact[] {
  return controllers
    .map(c => ({ id: c.id, name: c.callsign.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

/**
 * The controller working the pilot's sector, following the top-down order, so a lone
 * SLC_44_CTR is suggested everywhere in ZLC. Null if the sector is unknown or nobody covers it.
 */
export function suggestedContactId(controllers: Controller[], sector: string | null | undefined): string | null {
  if (!sector) return null;
  const covering = coveringSector(sector, controllers.flatMap(c => c.sectors ?? []));
  if (!covering) return null;
  const working = controllers
    .filter(c => c.sectors?.includes(covering))
    .sort((a, b) => a.id.localeCompare(b.id));
  return working[0]?.id ?? null;
}

export function searchContacts(contacts: Contact[], query: string): Contact[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return contacts.filter(c => words.every(w => c.name.toLocaleLowerCase().includes(w)));
}

/** Groups sorted contacts under A-Z. Anything else goes under # at the end. */
export function groupContacts(contacts: Contact[]): ContactSection[] {
  const groups = new Map<string, Contact[]>();
  for (const contact of contacts) {
    const first = contact.name.normalize('NFD').charAt(0).toUpperCase();
    const letter = /^[A-Z]$/.test(first) ? first : '#';
    groups.set(letter, [...(groups.get(letter) ?? []), contact]);
  }
  return [...groups]
    .map(([letter, list]) => ({ letter, contacts: list }))
    .sort((a, b) => (a.letter === '#' ? 1 : b.letter === '#' ? -1 : a.letter.localeCompare(b.letter)));
}

export function initials(name: string): string {
  const words = name.split(/[\s_]+/).filter(Boolean);
  return words.slice(0, 2).map(w => [...w][0]).join('').toUpperCase();
}
