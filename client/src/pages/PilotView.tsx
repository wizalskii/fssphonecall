import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CallScreen from '../components/cellphone/CallScreen';
import ContactCard from '../components/cellphone/ContactCard';
import ContactsApp from '../components/cellphone/ContactsApp';
import HomeScreen from '../components/cellphone/HomeScreen';
import PhoneFrame from '../components/cellphone/PhoneFrame';
import PageFooter from '../components/common/PageFooter';
import { usePilotCall } from '../hooks/usePilotCall';
import { useVatsimStatus } from '../hooks/useVatsimStatus';
import socketService, { getTestCallerId } from '../services/socketService';
import { suggestedContactId } from '../utils/contacts';
import '../components/common/phonePage.css';
import '../components/cellphone/cellphone.css';

export default function PilotView() {
  const navigate = useNavigate();
  const { isConnected, controllers, contacts, state, voice, call, answer, hangUp } = usePilotCall();

  // A tester's caller ID also decides whose position is looked up
  const { status } = useVatsimStatus(isConnected && socketService.allowsTestCallerId ? getTestCallerId() : undefined);
  const suggestedId = useMemo(() => suggestedContactId(controllers, status?.sector), [controllers, status?.sector]);

  const [app, setApp] = useState<'home' | 'contacts'>('home');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // If this contact signs off, the card closes and Contacts is shown again
  const selected = contacts.find(c => c.id === selectedId);
  const onCallScreen = state.phase !== 'idle';

  const goHome = () => {
    setApp('home');
    setSelectedId(null);
    setQuery('');
  };

  return (
    <main className="phone-page phone-page-cell">
      <PhoneFrame
        connected={isConnected}
        darkScreen={onCallScreen || app === 'home'}
        onHome={onCallScreen ? undefined : goHome}
        alert={!status?.requireConnection ? null
          : status.type !== 'pilot' ? 'Connect to VATSIM as a pilot to call'
          : status.zlc === false ? 'Calls only work inside ZLC, Nassau or Miami Oceanic airspace' : null}
      >
        {onCallScreen ? (
          <CallScreen
            call={state}
            isMuted={voice.isMuted}
            audioBlocked={voice.audioBlocked}
            onToggleMute={voice.toggleMute}
            onEnableAudio={voice.playRemoteAudio}
            onAnswer={answer}
            onEnd={hangUp}
          />
        ) : app === 'home' ? (
          <HomeScreen onOpenContacts={() => setApp('contacts')} onOpenSettings={() => navigate('/settings', { state: { from: '/pilot' } })} />
        ) : selected ? (
          <ContactCard contact={selected} onBack={() => setSelectedId(null)} onCall={() => call(selected)} />
        ) : (
          <ContactsApp contacts={contacts} suggested={contacts.find(c => c.id === suggestedId)} query={query} onSearch={setQuery} onSelect={c => setSelectedId(c.id)} />
        )}
      </PhoneFrame>
      <PageFooter />
      <audio ref={voice.audioRef} autoPlay />
    </main>
  );
}
