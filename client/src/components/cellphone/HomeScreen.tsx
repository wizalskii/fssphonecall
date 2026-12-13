import { formatDate, formatTime, useClock } from '../../hooks/useClock';
import { PersonIcon, GearIcon } from './Icons';

interface HomeScreenProps {
  onOpenContacts: () => void;
  onOpenSettings: () => void;
}

export default function HomeScreen({ onOpenContacts, onOpenSettings }: HomeScreenProps) {
  const now = useClock();
  return (
    <div className="cell-home">
      <div className="cell-clock">
        <div>{formatDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <time>{formatTime(now).slice(0, 5)}<small>Z</small></time>
      </div>
      <div className="cell-apps">
        <button type="button" onClick={onOpenContacts}>
          <span className="cell-app-icon cell-app-contacts"><PersonIcon /></span>
          Contacts
        </button>
        <button type="button" onClick={onOpenSettings}>
          <span className="cell-app-icon cell-app-settings"><GearIcon /></span>
          Settings
        </button>
      </div>
    </div>
  );
}
