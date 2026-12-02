import type { DeskPhase } from '../../utils/callState';

interface HandsetProps {
  phase: DeskPhase;
  onAnswer: () => void;
  onHangUp: () => void;
}

export default function Handset({ phase, onAnswer, onHangUp }: HandsetProps) {
  const ringing = phase === 'incoming';
  const lifted = phase === 'answering' || phase === 'connecting' || phase === 'connected';
  return (
    <div className="desk-cradle">
      <button
        type="button"
        className={`desk-handset ${lifted ? 'desk-handset-lifted' : ''}`}
        aria-label={ringing ? 'Pick up handset to answer' : lifted ? 'Put down handset to hang up' : 'Handset'}
        disabled={!ringing && !lifted}
        onClick={ringing ? onAnswer : onHangUp}
      >
        <span className="desk-handset-end" />
        <span className="desk-handset-grip" />
        <span className="desk-handset-end" />
      </button>
    </div>
  );
}
