export interface Softkey {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

const SLOTS = 4;

/** Each button includes its on-screen label and the key below, so clicking either one works. */
export default function Softkeys({ keys }: { keys: Softkey[] }) {
  return (
    <div className="desk-softkeys">
      {Array.from({ length: SLOTS }, (_, i) => {
        const key = keys[i];
        return key ? (
          <button key={key.label} type="button" disabled={key.disabled} onClick={key.onPress}>
            <span className="desk-softkey-label">{key.label}</span>
            <span className="desk-softkey-cap" />
          </button>
        ) : (
          <div key={i} aria-hidden="true">
            <span className="desk-softkey-label" />
            <span className="desk-softkey-cap" />
          </div>
        );
      })}
    </div>
  );
}
