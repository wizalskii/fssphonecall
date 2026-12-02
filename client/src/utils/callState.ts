import type { ErrorCode } from '@fssphone/shared';
import type { Contact } from './contacts';

// Both reducers return the same object when they ignore an action. Callers use
// that to tell whether a message belonged to the current call.

// ── Pilot ──────────────────────────────────────────────

export type PilotPhase =
  | 'idle' | 'requesting-mic' | 'dialing' | 'ringing' | 'connecting' | 'connected' | 'ended';

export interface PilotState {
  phase: PilotPhase;
  contact: Contact | null;
  callId: string | null;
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
  | { type: 'established'; callId: string }
  | { type: 'audio-connected' }
  | { type: 'ended'; callId: string; reason?: string }
  | { type: 'server-error'; code?: ErrorCode }
  | { type: 'hangup' }
  | { type: 'fail'; text: string }
  | { type: 'disconnected' }
  | { type: 'dismiss' };

export const initialPilotState: PilotState = {
  phase: 'idle', contact: null, callId: null, endText: null, busy: false, cancelPending: false,
};

export function isPilotInCall(phase: PilotPhase): boolean {
  return phase !== 'idle' && phase !== 'ended';
}

export function pilotReducer(state: PilotState, action: PilotAction): PilotState {
  const end = (endText: string, extra: Partial<PilotState> = {}): PilotState =>
    ({ ...state, phase: 'ended', callId: null, endText, busy: false, ...extra });
  const isCurrent = (callId: string) => state.callId !== null && state.callId === callId;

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

    case 'established':
      return state.phase === 'ringing' && isCurrent(action.callId) ? { ...state, phase: 'connecting' } : state;

    case 'audio-connected':
      return state.phase === 'connecting' ? { ...state, phase: 'connected' } : state;

    case 'ended':
      if (!isCurrent(action.callId)) return state;
      return end(action.reason === 'Call rejected' ? 'Call Declined' : 'Call Ended');

    case 'server-error':
      if (state.cancelPending) return { ...state, cancelPending: false };
      if (state.phase !== 'dialing') return state;
      if (action.code === 'busy') return end('User Busy', { busy: true });
      return end(action.code === 'unavailable' ? 'Unavailable' : 'Call Failed');

    case 'hangup':
      if (!isPilotInCall(state.phase)) return state;
      return end('Call Ended', { cancelPending: state.phase === 'dialing' });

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

export type DeskPhase =
  | 'offline' | 'registering' | 'ready' | 'incoming' | 'answering' | 'connecting' | 'connected';

export interface DeskCall {
  id: string;
  cid: string;
}

export interface DeskState {
  phase: DeskPhase;
  position: string;
  call: DeskCall | null;
  /** Short message on the phone's screen. */
  notice: string | null;
  /** True when getting back online after losing the connection. */
  reconnecting: boolean;
}

export type DeskAction =
  | { type: 'go-online'; position: string }
  | { type: 'registered' }
  | { type: 'server-error'; code?: ErrorCode; message: string }
  | { type: 'go-offline' }
  | { type: 'incoming'; call: DeskCall }
  | { type: 'answer' }
  | { type: 'mic-failed'; callId: string; text: string }
  | { type: 'established'; callId: string }
  | { type: 'audio-connected' }
  | { type: 'ended'; callId: string; text: string }
  | { type: 'disconnected' }
  | { type: 'clear-notice' };

export const initialDeskState: DeskState = {
  phase: 'offline', position: '', call: null, notice: null, reconnecting: false,
};

export function deskReducer(state: DeskState, action: DeskAction): DeskState {
  const isCurrent = (callId: string) => state.call?.id === callId;

  switch (action.type) {
    case 'go-online': {
      const position = action.position.trim();
      if (state.phase !== 'offline' || !position) return state;
      return { ...initialDeskState, phase: 'registering', position };
    }

    case 'registered':
      return state.phase === 'registering'
        ? { ...state, phase: 'ready', notice: null, reconnecting: false }
        : state;

    case 'server-error':
      if (state.phase === 'registering' && action.code === 'registration_failed') {
        return { ...initialDeskState, position: state.position, notice: action.message };
      }
      if (state.phase === 'answering' && action.code === 'call_failed') {
        return { ...state, phase: 'ready', call: null, notice: 'Call Ended' };
      }
      return state;

    case 'go-offline':
      return state.phase === 'offline' ? state : { ...initialDeskState, position: state.position };

    case 'incoming':
      return state.phase === 'ready'
        ? { ...state, phase: 'incoming', call: action.call, notice: null }
        : state;

    case 'answer':
      return state.phase === 'incoming' ? { ...state, phase: 'answering', notice: null } : state;

    case 'mic-failed':
      // Keep ringing so the controller can fix the mic or decline
      return state.phase === 'answering' && isCurrent(action.callId)
        ? { ...state, phase: 'incoming', notice: action.text }
        : state;

    case 'established':
      return state.phase === 'answering' && isCurrent(action.callId)
        ? { ...state, phase: 'connecting' }
        : state;

    case 'audio-connected':
      return state.phase === 'connecting' ? { ...state, phase: 'connected' } : state;

    case 'ended':
      return isCurrent(action.callId)
        ? { ...state, phase: 'ready', call: null, notice: action.text }
        : state;

    case 'disconnected':
      if (state.phase === 'offline') return state;
      return { ...state, phase: 'registering', call: null, notice: null, reconnecting: true };

    case 'clear-notice':
      return state.notice ? { ...state, notice: null } : state;
  }
}
