import { MAX_LINES, type ErrorCode } from '@fssphone/shared';
import type { Contact } from './contacts';

// Both reducers return the same object when they ignore an action. Callers use
// that to tell whether a message belonged to the current call.

// ── Pilot ──────────────────────────────────────────────

export type PilotPhase =
  | 'idle' | 'requesting-mic' | 'dialing' | 'ringing'
  | 'incoming' | 'answering'
  | 'connecting' | 'connected' | 'ended';

export interface PilotState {
  phase: PilotPhase;
  contact: Contact | null;
  callId: string | null;
  /** The controller put this call on hold. */
  held: boolean;
  /** Shown on the call screen after the call ends. */
  endText: string | null;
  busy: boolean;
  /** Canceled before the server replied. The reply must be dealt with before calling again. */
  cancelPending: boolean;
}

export type PilotAction =
  | { type: 'dial'; contact: Contact }
  | { type: 'mic-ready' }
  | { type: 'ringing'; callId: string }
  | { type: 'incoming'; callId: string; contact: Contact }
  | { type: 'answer' }
  | { type: 'established'; callId: string }
  | { type: 'audio-connected' }
  | { type: 'held'; callId: string }
  | { type: 'resumed'; callId: string }
  | { type: 'ended'; callId: string; reason?: string }
  | { type: 'server-error'; code?: ErrorCode; retryAfter?: number; message?: string }
  | { type: 'hangup' }
  | { type: 'fail'; text: string }
  | { type: 'disconnected' }
  | { type: 'dismiss' };

export const initialPilotState: PilotState = {
  phase: 'idle', contact: null, callId: null, held: false, endText: null, busy: false, cancelPending: false,
};

export function isPilotInCall(phase: PilotPhase): boolean {
  return phase !== 'idle' && phase !== 'ended';
}

/** The pilot's phone is being rung, or the pilot is picking up. */
export function isPilotBeingCalled(phase: PilotPhase): boolean {
  return phase === 'incoming' || phase === 'answering';
}

export function pilotReducer(state: PilotState, action: PilotAction): PilotState {
  const end = (endText: string, extra: Partial<PilotState> = {}): PilotState =>
    ({ ...state, phase: 'ended', callId: null, held: false, endText, busy: false, ...extra });
  const isCurrent = (callId: string) => state.callId !== null && state.callId === callId;
  const talking = state.phase === 'connecting' || state.phase === 'connected';

  switch (action.type) {
    case 'dial':
      if (isPilotInCall(state.phase) || state.cancelPending) return state;
      return { ...initialPilotState, phase: 'requesting-mic', contact: action.contact };

    case 'mic-ready':
      return state.phase === 'requesting-mic' ? { ...state, phase: 'dialing' } : state;

    case 'ringing':
      // The caller hangs up this call, since the pilot already canceled it
      if (state.cancelPending) return { ...state, cancelPending: false };
      return state.phase === 'dialing' ? { ...state, phase: 'ringing', callId: action.callId } : state;

    case 'incoming':
      // A callback only rings a phone that isn't doing anything else
      if (isPilotInCall(state.phase) || state.cancelPending) return state;
      return { ...initialPilotState, phase: 'incoming', callId: action.callId, contact: action.contact };

    case 'answer':
      return state.phase === 'incoming' ? { ...state, phase: 'answering' } : state;

    case 'established':
      return (state.phase === 'ringing' || state.phase === 'answering') && isCurrent(action.callId)
        ? { ...state, phase: 'connecting' }
        : state;

    case 'audio-connected':
      return state.phase === 'connecting' ? { ...state, phase: 'connected' } : state;

    case 'held':
      return talking && isCurrent(action.callId) && !state.held ? { ...state, held: true } : state;

    case 'resumed':
      return isCurrent(action.callId) && state.held ? { ...state, held: false } : state;

    case 'ended':
      if (!isCurrent(action.callId)) return state;
      if (state.phase === 'incoming') return end('Missed Call');
      return end(action.reason === 'Call rejected' ? 'Call Declined' : 'Call Ended');

    case 'server-error':
      if (state.cancelPending) return { ...state, cancelPending: false };
      if (state.phase === 'answering' && action.code === 'call_failed') return end('Call Ended');
      if (state.phase !== 'dialing') return state;
      if (action.code === 'busy') return end('User Busy', { busy: true });
      if (action.code === 'cooldown') {
        return end(action.retryAfter ? `Try again in ${action.retryAfter} s` : 'Try again shortly');
      }
      if (action.code === 'not_eligible') return end(action.message || 'Call Failed');
      return end(action.code === 'unavailable' ? 'Unavailable' : 'Call Failed');

    case 'hangup':
      if (!isPilotInCall(state.phase)) return state;
      return end(state.phase === 'incoming' ? 'Call Declined' : 'Call Ended', { cancelPending: state.phase === 'dialing' });

    case 'fail':
      if (!isPilotInCall(state.phase)) return state;
      return end(action.text, { cancelPending: state.phase === 'dialing' });

    case 'disconnected':
      // The server drops this connection's calls, so no reply is coming
      if (isPilotInCall(state.phase)) return end('Call Failed', { cancelPending: false });
      return state.cancelPending ? { ...state, cancelPending: false } : state;

    case 'dismiss':
      return state.phase === 'ended'
        ? { ...initialPilotState, cancelPending: state.cancelPending }
        : state;
  }
}

// ── Controller ─────────────────────────────────────────

export type DeskPhase = 'offline' | 'registering' | 'ready';

/** 'calling' is a call the controller placed that hasn't been answered yet. */
export type LinePhase = 'incoming' | 'answering' | 'calling' | 'connecting' | 'connected';

/** One call on the desk phone. A controller has up to MAX_LINES of them. */
export interface DeskLine {
  id: string;
  cid: string;
  /** The caller ID was chosen by a tester and isn't verified. */
  testCid: boolean;
  /** The controller placed this call. */
  outbound: boolean;
  phase: LinePhase;
  held: boolean;
  /** When audio connected, for the call timer. */
  connectedAt: number | null;
}

export interface RecentCall {
  missed?: boolean;
  cid: string;
  at: number;
  outbound: boolean;
}

export const MAX_RECENTS = 12;
export const MAX_DIAL_LENGTH = 10;

export interface DeskState {
  phase: DeskPhase;
  position: string;
  /** Sectors the controller chose at sign-on. Null lets the server work them out from the position. */
  sectors: string[] | null;
  lines: DeskLine[];
  /** The line shown on the screen and acted on by the keys. */
  selectedId: string | null;
  /** Digits typed on the keypad. */
  dial: string;
  /** A CID the server has been asked to call, until it replies. */
  dialing: string | null;
  /** Kept for this visit only, so the controller can call someone back. */
  recents: RecentCall[];
  view: 'lines' | 'recents';
  recentIndex: number;
  /** Short message on the phone's screen. */
  notice: string | null;
  /** True when getting back online after losing the connection. */
  reconnecting: boolean;
}

export type DeskAction =
  | { type: 'go-online'; position: string; sectors?: string[] | null }
  | { type: 'registered' }
  | { type: 'server-error'; code?: ErrorCode; message: string }
  | { type: 'go-offline' }
  | { type: 'incoming'; call: { id: string; cid: string; testCid?: boolean }; at: number }
  | { type: 'answer'; callId: string }
  | { type: 'mic-failed'; callId: string; text: string }
  | { type: 'key'; key: string }
  | { type: 'backspace' }
  | { type: 'dial'; cid: string }
  | { type: 'calling'; call: { id: string; cid: string; testCid?: boolean }; at: number }
  | { type: 'established'; callId: string }
  | { type: 'audio-connected'; callId: string; at: number }
  | { type: 'held'; callId: string }
  | { type: 'resumed'; callId: string }
  | { type: 'ended'; callId: string; text: string }
  | { type: 'select'; callId: string }
  | { type: 'view'; view: DeskState['view'] }
  | { type: 'move'; step: number }
  | { type: 'disconnected' }
  | { type: 'clear-notice' };

export const initialDeskState: DeskState = {
  phase: 'offline', position: '', sectors: null, lines: [], selectedId: null, dial: '', dialing: null,
  recents: [], view: 'lines', recentIndex: 0, notice: null, reconnecting: false,
};

export const isLineTalking = (line: DeskLine): boolean =>
  (line.phase === 'connecting' || line.phase === 'connected') && !line.held;

export const selectedLine = (state: DeskState): DeskLine | null =>
  state.lines.find(line => line.id === state.selectedId) ?? null;

/** Newest first, one entry per CID. */
function remember(recents: RecentCall[], call: RecentCall): RecentCall[] {
  return [call, ...recents.filter(each => each.cid !== call.cid)].slice(0, MAX_RECENTS);
}

export function deskReducer(state: DeskState, action: DeskAction): DeskState {
  const find = (callId: string) => state.lines.find(line => line.id === callId);
  const update = (callId: string, change: Partial<DeskLine>, extra: Partial<DeskState> = {}): DeskState => ({
    ...state,
    lines: state.lines.map(line => (line.id === callId ? { ...line, ...change } : line)),
    ...extra,
  });
  const remove = (callId: string, notice: string | null): DeskState => {
    const lines = state.lines.filter(line => line.id !== callId);
    const selectedId = state.selectedId === callId
      ? (lines.find(isLineTalking) ?? lines.find(line => line.phase === 'incoming') ?? lines[0])?.id ?? null
      : state.selectedId;
    const line = find(callId);
    const recents = line?.phase === 'incoming' && notice !== 'Call Declined'
      ? state.recents.map(r => r.cid === line.cid && !r.outbound ? { ...r, missed: true } : r)
      : state.recents;
    return { ...state, lines, selectedId, notice, recents };
  };
  const newLine = (call: { id: string; cid: string; testCid?: boolean }, outbound: boolean): DeskLine => ({
    id: call.id, cid: call.cid, testCid: Boolean(call.testCid), outbound,
    phase: outbound ? 'calling' : 'incoming', held: false, connectedAt: null,
  });
  /** Keeps what should survive signing off or reconnecting. */
  const reset = (extra: Partial<DeskState>): DeskState =>
    ({ ...initialDeskState, position: state.position, sectors: state.sectors, recents: state.recents, ...extra });

  switch (action.type) {
    case 'go-online': {
      const position = action.position.trim();
      if (state.phase !== 'offline' || !position) return state;
      return reset({ phase: 'registering', position, sectors: action.sectors ?? null });
    }

    case 'registered':
      return state.phase === 'registering'
        ? { ...state, phase: 'ready', notice: null, reconnecting: false }
        : state;

    case 'server-error': {
      if (state.phase === 'registering' && action.code === 'registration_failed') {
        return reset({ notice: action.message });
      }
      if (state.dialing) return { ...state, dialing: null, notice: action.message };
      const answering = state.lines.find(line => line.phase === 'answering');
      if (answering && action.code === 'call_failed') return remove(answering.id, 'Call Ended');
      return state;
    }

    case 'go-offline':
      return state.phase === 'offline' ? state : reset({});

    case 'incoming':
      if (state.phase !== 'ready' || state.lines.length >= MAX_LINES || find(action.call.id)) return state;
      return {
        ...state,
        lines: [...state.lines, newLine(action.call, false)],
        selectedId: state.selectedId ?? action.call.id,
        recents: remember(state.recents, { cid: action.call.cid, at: action.at, outbound: false }),
        notice: null,
      };

    case 'answer':
      return find(action.callId)?.phase === 'incoming'
        ? update(action.callId, { phase: 'answering' }, { selectedId: action.callId, view: 'lines', notice: null })
        : state;

    case 'mic-failed':
      // Keep ringing so the controller can fix the mic or decline
      return find(action.callId)?.phase === 'answering'
        ? update(action.callId, { phase: 'incoming' }, { notice: action.text })
        : state;

    case 'key':
      if (state.phase !== 'ready' || state.view !== 'lines' || !/^[0-9]$/.test(action.key)) return state;
      if (state.dial.length >= MAX_DIAL_LENGTH || (state.dial === '' && action.key === '0')) return state;
      return { ...state, dial: state.dial + action.key, notice: null };

    case 'backspace':
      return state.dial ? { ...state, dial: state.dial.slice(0, -1) } : state;

    case 'dial':
      if (state.phase !== 'ready' || state.dialing || !/^[1-9][0-9]{0,9}$/.test(action.cid)) return state;
      if (state.lines.length >= MAX_LINES) return { ...state, notice: 'All lines are in use' };
      return { ...state, dialing: action.cid, dial: '', view: 'lines', notice: null };

    case 'calling':
      if (state.dialing !== action.call.cid || find(action.call.id)) return state;
      return {
        ...state,
        dialing: null,
        lines: [...state.lines, newLine(action.call, true)],
        selectedId: action.call.id,
        recents: remember(state.recents, { cid: action.call.cid, at: action.at, outbound: true }),
      };

    case 'established': {
      const phase = find(action.callId)?.phase;
      return phase === 'answering' || phase === 'calling'
        ? update(action.callId, { phase: 'connecting', held: false }, { selectedId: action.callId })
        : state;
    }

    case 'audio-connected':
      return find(action.callId)?.phase === 'connecting'
        ? update(action.callId, { phase: 'connected', connectedAt: action.at })
        : state;

    case 'held': {
      const line = find(action.callId);
      return line && !line.held && (line.phase === 'connecting' || line.phase === 'connected')
        ? update(action.callId, { held: true })
        : state;
    }

    case 'resumed':
      return find(action.callId)?.held
        ? update(action.callId, { held: false }, { selectedId: action.callId, view: 'lines' })
        : state;

    case 'ended':
      return find(action.callId) ? remove(action.callId, action.text) : state;

    case 'select':
      return find(action.callId) && state.selectedId !== action.callId
        ? { ...state, selectedId: action.callId, view: 'lines' }
        : state;

    case 'view':
      if (state.phase !== 'ready' || state.view === action.view) return state;
      return { ...state, view: action.view, recentIndex: 0, dial: '' };

    case 'move': {
      if (state.view !== 'recents' || state.recents.length === 0) return state;
      const recentIndex = Math.min(state.recents.length - 1, Math.max(0, state.recentIndex + action.step));
      return recentIndex === state.recentIndex ? state : { ...state, recentIndex };
    }

    case 'disconnected':
      if (state.phase === 'offline') return state;
      return reset({ phase: 'registering', reconnecting: true });

    case 'clear-notice':
      return state.notice ? { ...state, notice: null } : state;
  }
}
