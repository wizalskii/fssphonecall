import { playKeyTone } from '../../utils/phoneSounds';

const KEYS = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
  ['*', ''], ['0', '+'], ['#', ''],
];

/** Every key plays its tone. Digits are also passed on, so the controller can dial a CID. */
export default function Keypad({ onKey }: { onKey: (key: string) => void }) {
  return (
    <div className="desk-keypad" role="group" aria-label="Keypad">
      {KEYS.map(([key, letters]) => (
        <button key={key} type="button" className="desk-key desk-digit" aria-label={key}
          onClick={() => { playKeyTone(key); onKey(key); }}>
          {key}<small>{letters}</small>
        </button>
      ))}
    </div>
  );
}
