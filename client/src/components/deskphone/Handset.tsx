interface HandsetProps {
  ringing: boolean;
  lifted: boolean;
  onAnswer: () => void;
  onHangUp: () => void;
}

export default function Handset({ ringing, lifted, onAnswer, onHangUp }: HandsetProps) {
  return (
    <div className="desk-cradle">
      <span className={`desk-lamp ${ringing ? 'desk-lamp-on desk-flash' : ''}`} aria-hidden="true" />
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
