interface HandsetProps {
  ringing: boolean;
  lifted: boolean;
  onAnswer: () => void;
  onHangUp: () => void;
}

export default function Handset({ ringing, lifted, onAnswer, onHangUp }: HandsetProps) {
  return (
    <div className="desk-cradle">
      <svg className="desk-cord" viewBox="0 0 116 80" overflow="visible" aria-hidden="true">
        <defs>
          <linearGradient id="coil">
            <stop stopColor="#090a0b" />
            <stop offset=".23" stopColor="#606166" />
            <stop offset=".55" stopColor="#282a2e" />
            <stop offset="1" stopColor="#060709" />
          </linearGradient>
        </defs>
        <path d="M15 -20V24a40 40 0 0 0 80 0V0" fill="none" stroke="#101113" strokeWidth="10" />
        {Array.from({ length: 26 }, (_, i) => (
          <rect key={i} x="6" y="20" width="18" height="7" rx="3.5"
            transform={`rotate(${-i * 7.2} 55 24) rotate(-10 15 24)`}
            fill="url(#coil)" stroke="#090a0b" strokeWidth=".8" />
        ))}
      </svg>
      <button
        type="button"
        className={`desk-handset ${lifted ? 'desk-handset-lifted' : ''}`}
        aria-label={ringing ? 'Pick up handset to answer' : lifted ? 'Put down handset to hang up' : 'Handset'}
        disabled={!ringing && !lifted}
        onClick={ringing ? onAnswer : onHangUp}
      >
        {ringing && <span className="desk-lamp desk-flash" aria-hidden="true" />}
      </button>
    </div>
  );
}
