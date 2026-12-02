import { initials, type Contact } from '../../utils/contacts';
import { BackIcon, CallIcon } from './Icons';

interface ContactCardProps {
  contact: Contact;
  onBack: () => void;
  onCall: () => void;
}

export default function ContactCard({ contact, onBack, onCall }: ContactCardProps) {
  return (
    <div className="cell-card">
      <button type="button" className="cell-back" onClick={onBack}><BackIcon />Contacts</button>
      <div className="cell-avatar" aria-hidden="true">{initials(contact.name)}</div>
      <h1>{contact.name}</h1>
      <button type="button" className="cell-card-call" onClick={onCall}><CallIcon />call</button>
    </div>
  );
}
