import { canControl } from '@fssphone/shared';
import type { Call, ClientMessage, Controller, ErrorPayload } from '@fssphone/shared';

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasText = (value: Fields, ...keys: string[]) => keys.every(key => typeof value[key] === 'string');

/** Returns null for anything incomplete or unknown, so a bad message can't crash the handler. */
export function parseClientMessage(text: string): ClientMessage | null {
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(msg)) return null;
  const payload = isObject(msg.payload) ? msg.payload : {};

  const isValid = () => {
    switch (msg.type) {
      case 'controller:unregister':
      case 'controller:register': // checkRegistration() replies with a clear error
        return true;
      case 'call:initiate':
        return hasText(payload, 'controllerId');
      case 'call:answer':
      case 'call:reject':
      case 'call:hangup':
        return hasText(payload, 'callId');
      case 'webrtc:offer':
      case 'webrtc:answer':
        return hasText(payload, 'callId', 'from', 'to') && isObject(payload.sdp);
      case 'webrtc:ice-candidate':
        return hasText(payload, 'callId', 'from', 'to') && isObject(payload.candidate);
      default:
        return false;
    }
  };
  return isValid() ? (msg as unknown as ClientMessage) : null;
}

/** Matches the limit on the desk phone's position field. */
export const MAX_CALLSIGN_LENGTH = 40;

/** Returns the trimmed position name, or null if it is empty, too long or has control characters. */
export function cleanCallsign(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const callsign = value.trim();
  if (!callsign || [...callsign].length > MAX_CALLSIGN_LENGTH) return null;
  return /[\u0000-\u001f\u007f-\u009f]/.test(callsign) ? null : callsign;
}

/**
 * Returns why a controller can't sign on, or null if the request is fine.
 * The rating must come from the user's verified login, never from their message.
 */
export function checkRegistration(data: unknown, rating: unknown): ErrorPayload | null {
  if (!canControl(rating)) {
    return { code: 'registration_failed', message: 'You need an S1 rating or higher to be a controller' };
  }
  const callsign = (data as { callsign?: unknown } | null | undefined)?.callsign;
  if (typeof callsign !== 'string' || !callsign.trim()) {
    return { code: 'registration_failed', message: 'Callsign is required' };
  }
  if (cleanCallsign(callsign) === null) {
    return { code: 'registration_failed', message: `Callsign must be ${MAX_CALLSIGN_LENGTH} characters or fewer` };
  }
  return null;
}

/** Returns why a call can't be placed, or null if it can ring. */
export function checkCallRequest(
  controller: Controller | undefined,
  pilotsCurrentCall: Call | undefined,
): ErrorPayload | null {
  if (!controller) return { code: 'unavailable', message: 'Controller not found' };
  if (controller.status === 'busy') return { code: 'busy', message: 'Controller is busy' };
  if (pilotsCurrentCall) return { code: 'call_failed', message: 'You already have an active call' };
  return null;
}
