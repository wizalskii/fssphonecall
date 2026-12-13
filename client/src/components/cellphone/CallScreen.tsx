import { useCallTimer } from '../../hooks/useCallTimer';
import { isPilotBeingCalled, isPilotInCall, type PilotState } from '../../utils/callState';
import { callDisplayName } from '../../utils/contacts';
import { AnswerIcon, EndIcon, MuteIcon } from './Icons';

interface CallScreenProps {
  call: PilotState;
  isMuted: boolean;
  audioBlocked: boolean;
  onToggleMute: () => void;
  onEnableAudio: () => void;
  onAnswer: () => void;
  onEnd: () => void;
}

export default function CallScreen({
  call, isMuted, audioBlocked, onToggleMute, onEnableAudio, onAnswer, onEnd,
}: CallScreenProps) {
  const connected = call.phase === 'connected';
  const inCall = isPilotInCall(call.phase);
  const beingCalled = isPilotBeingCalled(call.phase);
  const timer = useCallTimer(connected);

  const text = {
    idle: '', 'requesting-mic': 'calling…', dialing: 'calling…', ringing: 'calling…',
    incoming: 'incoming call', answering: 'answering…', connecting: 'connecting…', connected: '',
    ended: call.endText,
  }[call.phase];

  return (
    <div className="cell-call">
      <div className="cell-call-avatar" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="currentColor">
          <path d="M14 5Q16 -1 18 5L18.5 12 30 19V22L18.5 18.5 18 25 22 28V30L16 29 10 30V28L14 25 13.5 18.5 2 22V19L13.5 12Z"/>
        </svg>
      </div>
      {connected
        ? <div className="cell-call-status" role="timer">{timer}</div>
        : <div className="cell-call-status" role="status">{text}</div>}
      <h1>{callDisplayName(call.contact?.name)}</h1>
      {call.held && <div className="cell-call-hold" role="status">On hold</div>}

      {audioBlocked && (
        <button type="button" className="cell-enable-audio" onClick={onEnableAudio}>Tap to enable audio</button>
      )}

      <div className="cell-call-buttons">
        {beingCalled ? (
          <div>
            <button type="button" className="cell-round cell-round-answer" aria-label="Answer call"
              disabled={call.phase !== 'incoming'} onClick={onAnswer}>
              <AnswerIcon />
            </button>
            <span aria-hidden="true">answer</span>
          </div>
        ) : (
          <div>
            <button type="button" className="cell-round" aria-label="Mute" aria-pressed={isMuted}
              disabled={call.phase !== 'connected' && call.phase !== 'connecting'} onClick={onToggleMute}>
              <MuteIcon />
            </button>
            <span aria-hidden="true">mute</span>
          </div>
        )}
        <div>
          <button type="button" className="cell-round cell-round-end" aria-label={beingCalled ? 'Decline call' : 'End call'}
            disabled={!inCall} onClick={onEnd}>
            <EndIcon />
          </button>
          <span aria-hidden="true">{beingCalled ? 'decline' : 'end'}</span>
        </div>
      </div>
    </div>
  );
}
