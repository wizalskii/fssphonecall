import { useCallTimer } from '../../hooks/useCallTimer';
import { isPilotInCall, type PilotState } from '../../utils/callState';
import { EndIcon, MuteIcon } from './Icons';

interface CallScreenProps {
  call: PilotState;
  isMuted: boolean;
  audioBlocked: boolean;
  onToggleMute: () => void;
  onEnableAudio: () => void;
  onEnd: () => void;
}

export default function CallScreen({ call, isMuted, audioBlocked, onToggleMute, onEnableAudio, onEnd }: CallScreenProps) {
  const connected = call.phase === 'connected';
  const inCall = isPilotInCall(call.phase);
  const timer = useCallTimer(connected);

  const text = call.phase === 'ended' ? call.endText : call.phase === 'connecting' ? 'connecting…' : 'calling…';

  return (
    <div className="cell-call">
      {connected
        ? <div className="cell-call-status" role="timer">{timer}</div>
        : <div className="cell-call-status" role="status">{text}</div>}
      <h1>{call.contact?.name}</h1>

      {audioBlocked && (
        <button type="button" className="cell-enable-audio" onClick={onEnableAudio}>Tap to enable audio</button>
      )}

      <div className="cell-call-buttons">
        <div>
          <button type="button" className="cell-round" aria-label="Mute" aria-pressed={isMuted}
            disabled={call.phase !== 'connected' && call.phase !== 'connecting'} onClick={onToggleMute}>
            <MuteIcon />
          </button>
          <span aria-hidden="true">mute</span>
        </div>
        <div>
          <button type="button" className="cell-round cell-round-end" aria-label="End call"
            disabled={!inCall} onClick={onEnd}>
            <EndIcon />
          </button>
          <span aria-hidden="true">end</span>
        </div>
      </div>
    </div>
  );
}
