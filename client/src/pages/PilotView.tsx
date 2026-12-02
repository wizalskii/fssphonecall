import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CallScreen from '../components/cellphone/CallScreen';
import ContactCard from '../components/cellphone/ContactCard';
import ContactsApp from '../components/cellphone/ContactsApp';
import HomeScreen from '../components/cellphone/HomeScreen';
import PhoneFrame from '../components/cellphone/PhoneFrame';
import PageFooter from '../components/common/PageFooter';
import { usePilotCall } from '../hooks/usePilotCall';
import { useVatsimStatus } from '../hooks/useVatsimStatus';
import '../components/common/phonePage.css';
import '../components/cellphone/cellphone.css';

export default function PilotView() {
  const navigate = useNavigate();
  const { status } = useVatsimStatus();
  const { isConnected, contacts, state, voice, call, hangUp } = usePilotCall();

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
        alert={status?.requireConnection && !status.online ? 'Not connected to the VATSIM network' : null}
      >
        {onCallScreen ? (
          <CallScreen
            call={state}
            isMuted={voice.isMuted}
            audioBlocked={voice.audioBlocked}
            onToggleMute={voice.toggleMute}
            onEnableAudio={voice.playRemoteAudio}
            onEnd={hangUp}
          />
        ) : app === 'home' ? (
          <HomeScreen onOpenContacts={() => setApp('contacts')} onOpenSettings={() => navigate('/settings', { state: { from: '/pilot' } })} />
        ) : selected ? (
          <ContactCard contact={selected} onBack={() => setSelectedId(null)} onCall={() => call(selected)} />
        ) : (
          <ContactsApp contacts={contacts} query={query} onSearch={setQuery} onSelect={c => setSelectedId(c.id)} />
        )}
      </PhoneFrame>
      <PageFooter />
      <audio ref={voice.audioRef} autoPlay />
    </main>
  );
}
