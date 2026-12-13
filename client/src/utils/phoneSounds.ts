import { routeToSavedSpeaker } from './audioSettings';

import holdUrl from './hold.mp3?url';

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

// A soft two-note chime for the pilot's phone
const CELL_RING: Pattern = {
  notes: [0, 0.5, 1.0].flatMap(offset => [
    { freqs: [784], start: offset, length: 0.16 },
    { freqs: [1047], start: offset + 0.18, length: 0.22 },
  ]),
  repeat: 3.2,
  volume: 0.14,
};
// One short blip while already on a call
const CALL_WAITING: Pattern = {
  notes: [{ freqs: [440], start: 0, length: 0.25 }, { freqs: [440], start: 0.4, length: 0.25 }],
  repeat: 8,
  volume: 0.05,
};

// Hold music: a short original tune written here as note names and beats.
const PITCH: Record<string, number> = {
  C3: 130.81, F3: 174.61, G3: 196, A3: 220,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, C5: 523.25, D5: 587.33, E5: 659.25,
};
const BEAT = 0.34;
const TUNE: Array<[note: string, beats: number]> = [
  ['E4', 1], ['G4', 1], ['C5', 1.5], ['A4', 0.5], ['G4', 1], ['E4', 1], ['D4', 2],
  ['F4', 1], ['A4', 1], ['D5', 1.5], ['C5', 0.5], ['A4', 1], ['G4', 1], ['E4', 2],
  ['E4', 1], ['G4', 1], ['C5', 1.5], ['E5', 0.5], ['D5', 1], ['C5', 1], ['A4', 2],
  ['G4', 1], ['A4', 0.5], ['G4', 0.5], ['E4', 1], ['D4', 1], ['C4', 3], ['', 1],
];
const BASS = ['C3', 'G3', 'F3', 'C3', 'C3', 'A3', 'G3', 'C3'];

function holdMusic(): Pattern {
  const notes: Note[] = [];
  let beat = 0;
  for (const [note, beats] of TUNE) {
    if (note) notes.push({ freqs: [PITCH[note]], start: beat * BEAT, length: beats * BEAT * 0.92 });
    beat += beats;
  }
  BASS.forEach((note, bar) => {
    notes.push({ freqs: [PITCH[note]], start: bar * 4 * BEAT, length: 3.6 * BEAT });
  });
  return { notes, repeat: beat * BEAT, volume: 0.07 };
}

const KEY_ROWS = [697, 770, 852, 941];
const KEY_COLUMNS = [1209, 1336, 1477];
const KEYS = '123456789*0#';

let ctx: AudioContext | null = null;
let volume = 1;
let bell: AudioContext | null = null;
export function keyClick() {
  if (localStorage.getItem('clicks') === 'Off' || !window.AudioContext) return;
  enableSounds();
  const out = ctx!.createGain();
  out.gain.value = volume * 0.045;
  out.connect(ctx!.destination);
  schedule(ctx!, out, { freqs: [225, 685, 1820], start: 0, length: .025 }, ctx!.currentTime);
  setTimeout(() => out.disconnect(), 100);
}
let stopCurrent: (() => void) | null = null;

/** Call from a click. Browsers block sound until the user interacts with the page. */
export function enableSounds(): void {
  bell ??= new AudioContext();
  if (bell.state === 'suspended') void bell.resume();
  void routeToSavedSpeaker(bell, localStorage.getItem('ringDevice') ?? undefined);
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

function loop(pattern: Pattern, ringing = false): void {
  stopTones();
  enableSounds();
  const audio = ringing ? bell! : ctx!;
  const output = audio.createGain();
  output.gain.value = pattern.volume * (ringing ? Number(localStorage.getItem('ringVolume') ?? 80) / 100 : volume);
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

function ring(defaultPattern: Pattern) {
  const tone = localStorage.getItem('ringtone');
  loop(tone === 'Chime' ? CELL_RING : tone === 'Trill' ? OFFICE_RING : tone === 'Beacon'
    ? { volume: .12, repeat: 3, notes: [523,659,784,1047].map((f,i) => ({freqs:[f], start:i*.14, length:.23})) }
    : defaultPattern, true);
}

export const startOfficeRing = () => ring(OFFICE_RING);
export const startRingback = () => loop(RINGBACK);
export const startBusyTone = () => loop(BUSY);
export const startCellRing = () => ring(CELL_RING);
export const startCallWaiting = () => loop(CALL_WAITING);
export function startHoldMusic(): void {
  stopTones();
  const music = new Audio(holdUrl);
  music.loop = true;
  music.volume = 0.36 * volume;
  const stop = () => {
    music.onerror = null;
    music.pause();
    music.removeAttribute('src');
    music.load();
  };
  stopCurrent = stop;
  const fallback = () => {
    if (stopCurrent === stop) loop(holdMusic());
  };
  music.onerror = fallback;
  void routeToSavedSpeaker(music).then(() => {
    if (stopCurrent === stop) return music.play();
  }).catch(fallback);
}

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
