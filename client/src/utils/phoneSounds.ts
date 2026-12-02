import { routeToSavedSpeaker } from './audioSettings';

// Every sound is generated here. None are copied from a real phone.

interface Note {
  freqs: number[];
  start: number;
  length: number;
}

interface Pattern {
  notes: Note[];
  /** Seconds before the pattern repeats. */
  repeat: number;
  volume: number;
}

// Two quick rising trills, then a pause
const OFFICE_RING: Pattern = {
  notes: [0, 0.75].flatMap(offset =>
    Array.from({ length: 6 }, (_, i) => ({
      freqs: i % 2 === 0 ? [740, 1110] : [880, 1320],
      start: offset + i * 0.085,
      length: 0.08,
    }))),
  repeat: 3.6,
  volume: 0.16,
};
const RINGBACK: Pattern = { notes: [{ freqs: [440, 480], start: 0, length: 2 }], repeat: 6, volume: 0.08 };
const BUSY: Pattern = { notes: [{ freqs: [480, 620], start: 0, length: 0.5 }], repeat: 1, volume: 0.08 };

const KEY_ROWS = [697, 770, 852, 941];
const KEY_COLUMNS = [1209, 1336, 1477];
const KEYS = '123456789*0#';

let ctx: AudioContext | null = null;
let volume = 1;
let stopCurrent: (() => void) | null = null;

/** Call from a click. Browsers block sound until the user interacts with the page. */
export function enableSounds(): void {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  void routeToSavedSpeaker(ctx);
}

function schedule(audio: AudioContext, output: AudioNode, note: Note, from: number): OscillatorNode[] {
  const begin = from + note.start;
  const end = begin + note.length;
  const envelope = audio.createGain();
  envelope.gain.setValueAtTime(0, begin);
  envelope.gain.linearRampToValueAtTime(1 / note.freqs.length, begin + 0.01);
  envelope.gain.setValueAtTime(1 / note.freqs.length, end - 0.01);
  envelope.gain.linearRampToValueAtTime(0, end);
  envelope.connect(output);
  return note.freqs.map(freq => {
    const osc = audio.createOscillator();
    osc.frequency.value = freq;
    osc.connect(envelope);
    osc.start(begin);
    osc.stop(end);
    osc.onended = () => osc.disconnect();
    return osc;
  });
}

function loop(pattern: Pattern): void {
  stopTones();
  enableSounds();
  const audio = ctx!;
  const output = audio.createGain();
  output.gain.value = pattern.volume * volume;
  output.connect(audio.destination);

  let playing: OscillatorNode[] = [];
  const play = () => {
    playing = pattern.notes.flatMap(note => schedule(audio, output, note, audio.currentTime + 0.02));
  };
  play();
  const timer = setInterval(play, pattern.repeat * 1000);

  stopCurrent = () => {
    clearInterval(timer);
    playing.forEach(osc => osc.stop());
    output.disconnect();
  };
}

export const startOfficeRing = () => loop(OFFICE_RING);
export const startRingback = () => loop(RINGBACK);
export const startBusyTone = () => loop(BUSY);

export function stopTones(): void {
  stopCurrent?.();
  stopCurrent = null;
}

export function playKeyTone(key: string): void {
  const index = KEYS.indexOf(key);
  if (key.length !== 1 || index < 0) return;
  enableSounds();
  const output = ctx!.createGain();
  output.gain.value = 0.1 * volume;
  output.connect(ctx!.destination);
  const freqs = [KEY_ROWS[Math.floor(index / 3)], KEY_COLUMNS[index % 3]];
  schedule(ctx!, output, { freqs, start: 0, length: 0.14 }, ctx!.currentTime);
}

/** Applies from the next tone, from 0 to 1. */
export function setToneVolume(next: number): void {
  volume = next;
}
