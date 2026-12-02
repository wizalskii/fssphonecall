import { playKeyTone } from '../../utils/phoneSounds';

const KEYS = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
  ['*', ''], ['0', ''], ['#', ''],
];

/** The keys play tones but don't dial. */
export default function Keypad() {
  return (
    <div className="desk-keypad" role="group" aria-label="Keypad">
      {KEYS.map(([key, letters]) => (
        <button key={key} type="button" className="desk-key" aria-label={key} onClick={() => playKeyTone(key)}>
          {key}<small>{letters}</small>
        </button>
      ))}
    </div>
  );
}
