import PhoneTools from '../components/common/PhoneTools';
import { statusFrame, useCockpit } from '../hooks/useCockpit';
import { useClock } from '../hooks/useClock';
import { useCallTimer } from '../hooks/useCallTimer';
import { useEffect, useMemo, useState } from 'react';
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

  const [app, setApp] = useState<'home' | 'contacts' | 'lock'>('home');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // If this contact signs off, the card closes and Contacts is shown again
  const selected = contacts.find(c => c.id === selectedId);
  const [missed, setMissed] = useState('');
  useEffect(() => {
    if (state.phase === 'ended' && state.endText === 'Missed Call') {
      setMissed(state.contact?.name ?? 'Flight Service');
    }
  }, [state]);
  const openContacts = () => {
    setMissed('');
    setSelectedId(null);
    setApp('contacts');
  };
  const now = useClock();
  const connected = state.phase === 'connected';
  const timer = useCallTimer(connected);
  const [mini, minimize] = useState(false);
  const compact = connected && mini;
  const onCallScreen = state.phase !== 'idle' && !compact;
  const lighting = localStorage.getItem('lighting');
  const sun = useCockpit(statusFrame(isConnected, state.phase, voice.isMuted, state.held));
  const day = (lighting === 'Simulator' && sun === 1) || lighting === 'Day' || (lighting === 'Auto' && now.getHours() >= 7 && now.getHours() < 19);

  useEffect(() => { if (!connected) minimize(false); }, [connected]);
  const goHome = () => {
    setApp('home');
    setSelectedId(null);
    setQuery('');
  };

  return (
    <main className="phone-page phone-page-cell" data-aircraft={localStorage.getItem('aircraft')} data-day={day}
      data-finish={localStorage.getItem('finish')} data-wall={localStorage.getItem('wall')}>
      <PhoneFrame
        connected={isConnected}
        island={connected && <button className="cell-camera island" onClick={() => minimize(!compact)}
          aria-label={compact ? 'Return to call' : 'Minimize call'}>{state.held ? 'Hold' : voice.isMuted ? 'Muted' : timer} {compact ? '↗' : '⌄'}</button>}
        darkScreen={onCallScreen || compact || app === 'home' || app === 'lock'}
        onHome={connected ? () => minimize(!compact) : onCallScreen ? undefined : goHome}
        alert={!status?.requireConnection ? null
          : status.type !== 'pilot' ? 'Connect to VATSIM as a pilot to call'
          : status.zlc === false ? 'Calls only work inside ZLC, Nassau or Miami Oceanic airspace' : null}
      >
        {onCallScreen ? (
          <CallScreen elapsed={timer}
            call={state}
            isMuted={voice.isMuted}
            audioBlocked={voice.audioBlocked}
            onToggleMute={voice.toggleMute}
            onEnableAudio={voice.playRemoteAudio}
            onAnswer={answer}
            onEnd={hangUp}
          />
        ) : compact ? (
          <div className="cell-home">
            <div className="cell-clock"><div>{now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}</div>
              <time>{now.toISOString().slice(11,16)}<small>Z</small></time>
            </div>
            <div className="cell-mini">
              <button onClick={() => minimize(false)}>
                <strong>{state.held ? 'On hold' : voice.isMuted ? 'Muted' : 'Call in progress'}</strong>
                <small>Return to call</small>
              </button>
              <button onClick={voice.toggleMute}>{voice.isMuted ? 'Unmute' : 'Mute'}</button>
              <button className="miss" onClick={hangUp}>End call</button>
            </div>
          </div>
        ) : app === 'home' || app === 'lock' ? (
          <HomeScreen locked={app === 'lock'} lock={() => setApp(app === 'lock' ? 'home' : 'lock')}
            missed={missed} onOpenContacts={openContacts}
            onOpenSettings={() => navigate('/settings', { state: { from: '/pilot' } })} />
        ) : selected ? (
          <ContactCard contact={selected} onBack={() => setSelectedId(null)} onCall={() => call(selected)} />
        ) : (
          <ContactsApp contacts={contacts} suggested={contacts.find(c => c.id === suggestedId)} query={query} onSearch={setQuery} onSelect={c => setSelectedId(c.id)} />
        )}
      </PhoneFrame>
      <PhoneTools ringing={state.phase === 'incoming' ? state.callId ?? undefined : undefined}
        answer={answer} mute={voice.toggleMute} end={hangUp} />
      {sun === -1 && <small className="phone-tools">MSFS link unavailable</small>}
      <PageFooter />
      <audio ref={voice.audioRef} autoPlay />
    </main>
  );
}
