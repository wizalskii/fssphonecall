import { MAX_CALLSIGN_LENGTH } from '@fssphone/shared';
import { useCallTimer } from '../../hooks/useCallTimer';
import { formatTime, useClock } from '../../hooks/useClock';
import type { DeskState } from '../../utils/callState';

interface PhoneScreenProps {
  state: DeskState;
  isConnected: boolean;
  isMuted: boolean;
  audioBlocked: boolean;
  alert: string | null;
  position: string;
  onPositionChange: (position: string) => void;
  onSubmit: () => void;
  onEnableAudio: () => void;
}

export default function PhoneScreen({
  state, isConnected, isMuted, audioBlocked, alert, position, onPositionChange, onSubmit, onEnableAudio,
}: PhoneScreenProps) {
  const { phase, call, notice, reconnecting } = state;
  const now = useClock();
  const connected = phase === 'connected';
  const timer = useCallTimer(connected);

  const status = {
    offline: isConnected ? 'Signed off' : 'Connecting to network…',
    registering: reconnecting ? 'Reconnecting…' : 'Signing on…',
    ready: 'Ready',
    incoming: 'Incoming call',
    answering: 'Answering…',
    connecting: 'Connecting…',
    connected: 'Connected',
  }[phase];

  return (
    <div className="desk-screen">
      <div className="desk-screen-top">
        <span>{phase === 'offline' ? 'vFSS' : state.position}</span>
        <time>{formatTime(now)}</time>
      </div>
      {alert && <div className="desk-screen-alert" role="alert">{alert}</div>}

      <div className="desk-screen-main">
        <div className="desk-screen-status" role="status">{status}</div>
        {phase === 'offline' ? (
          <form onSubmit={e => { e.preventDefault(); onSubmit(); }}>
            <label htmlFor="desk-position">Position</label>
            <input id="desk-position" value={position} maxLength={MAX_CALLSIGN_LENGTH} placeholder="e.g. Seattle Radio"
              autoComplete="off" onChange={e => onPositionChange(e.target.value)} />
          </form>
        ) : call ? (
          <>
            <div className="desk-caller">CID {call.cid}</div>
            {connected && <div role="timer">{timer}</div>}
            {isMuted && <div className="desk-muted">Muted</div>}
            {audioBlocked && (
              <button type="button" className="desk-enable-audio" onClick={onEnableAudio}>Tap to enable audio</button>
            )}
          </>
        ) : phase === 'ready' && (
          <div className="desk-idle-date">
            {now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
          </div>
        )}
        {notice && <div className="desk-notice" role="alert">{notice}</div>}
      </div>
    </div>
  );
}
