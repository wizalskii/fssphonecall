import type { useControllerPhone } from '../../hooks/useControllerPhone';
import Handset from './Handset';
import Keypad from './Keypad';
import PhoneScreen from './PhoneScreen';
import Softkeys, { type Softkey } from './Softkeys';

interface DeskPhoneProps {
  phone: ReturnType<typeof useControllerPhone>;
  position: string;
  onPositionChange: (position: string) => void;
  alert: string | null;
}

export default function DeskPhone({ phone, position, onPositionChange, alert }: DeskPhoneProps) {
  const { state, voice, isConnected } = phone;
  const { phase } = state;
  const ringing = phase === 'incoming';
  const talking = phase === 'connecting' || phase === 'connected';
  const canGoOnline = isConnected && position.trim() !== '';

  const goOnline = () => { if (canGoOnline) phone.goOnline(position); };
  const goOffline: Softkey = { label: 'Go Offline', onPress: phone.goOffline };
  const end: Softkey = { label: 'End', onPress: phone.hangUp };
  const softkeys: Softkey[] = {
    offline: [{ label: 'Go Online', onPress: goOnline, disabled: !canGoOnline }],
    registering: [{ label: 'Cancel', onPress: phone.goOffline }],
    ready: [goOffline],
    incoming: [{ label: 'Answer', onPress: phone.answer }, { label: 'Decline', onPress: phone.decline }],
    answering: [end],
    connecting: [end],
    connected: [end],
  }[phase];

  const line = ringing ? 'ringing' : state.call ? 'active' : phase === 'ready' ? 'idle' : 'off';

  return (
    <div className="desk-phone">
      <Handset phase={phase} onAnswer={phone.answer} onHangUp={phone.hangUp} />

      <div className="desk-body">
        <div className="desk-brand">
          <span>vFSS</span>
          <span className={`desk-light ${ringing ? 'desk-flash desk-light-on' : ''}`} aria-hidden="true" />
        </div>

        <div className="desk-display">
          <div className="desk-display-glass">
            <PhoneScreen
              state={state}
              isConnected={isConnected}
              isMuted={voice.isMuted}
              audioBlocked={voice.audioBlocked}
              alert={alert}
              position={position}
              onPositionChange={onPositionChange}
              onSubmit={goOnline}
              onEnableAudio={voice.playRemoteAudio}
            />
            <Softkeys keys={softkeys} />
          </div>
          <button type="button" className="desk-line" disabled={!ringing} onClick={phone.answer}
            aria-label={ringing ? 'Line 1, ringing. Answer' : `Line 1, ${line}`}>
            <span className={`desk-line-light desk-line-${line} ${ringing ? 'desk-flash' : ''}`} />
            Line 1
          </button>
        </div>

        <div className="desk-controls">
          <Keypad />
          <div className="desk-side-keys">
            <button type="button" className="desk-key desk-mute" aria-label="Mute" aria-pressed={voice.isMuted}
              disabled={!talking} onClick={voice.toggleMute}>
              Mute
            </button>
            <div className="desk-volume" role="group" aria-label={`Volume ${Math.round(voice.volume * 100)}%`}>
              <button type="button" className="desk-key" aria-label="Volume down" onClick={() => phone.changeVolume(-0.1)}>−</button>
              <span aria-hidden="true">Vol {Math.round(voice.volume * 10)}</span>
              <button type="button" className="desk-key" aria-label="Volume up" onClick={() => phone.changeVolume(0.1)}>+</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
