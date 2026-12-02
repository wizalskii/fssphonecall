import { groupContacts, searchContacts, type Contact } from '../../utils/contacts';
import { SearchIcon } from './Icons';

interface ContactsAppProps {
  contacts: Contact[];
  /** The contact for where the pilot is now, if known. */
  suggested?: Contact;
  query: string;
  onSearch: (query: string) => void;
  onSelect: (contact: Contact) => void;
}

export default function ContactsApp({ contacts, suggested, query, onSearch, onSelect }: ContactsAppProps) {
  const sections = groupContacts(searchContacts(contacts, query));
  return (
    <div className="cell-contacts">
      <h1>Contacts</h1>
      <label className="cell-search">
        <SearchIcon />
        <input type="search" placeholder="Search" aria-label="Search contacts" autoComplete="off"
          value={query} onChange={e => onSearch(e.target.value)} />
      </label>
      {suggested && !query.trim() && (
        <section aria-label="Suggested" className="cell-suggested">
          <h2>Suggested</h2>
          <ul>
            <li>
              <button type="button" onClick={() => onSelect(suggested)}>
                {suggested.name}
                <small>For your location</small>
              </button>
            </li>
          </ul>
        </section>
      )}
      {sections.length === 0 ? (
        <p className="cell-empty">{contacts.length === 0 ? 'No Contacts' : 'No Results'}</p>
      ) : sections.map(({ letter, contacts: list }) => (
        <section key={letter} aria-label={letter}>
          <h2>{letter}</h2>
          <ul>
            {list.map(contact => (
              <li key={contact.id}>
                <button type="button" onClick={() => onSelect(contact)}>{contact.name}</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
