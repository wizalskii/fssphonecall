import { MAX_CALLSIGN_LENGTH, MAX_LINES, canControl, cleanSectors } from '@fssphone/shared';
import type { Call, ClientMessage, Controller, ErrorPayload } from '@fssphone/shared';

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasText = (value: Fields, ...keys: string[]) => keys.every(key => typeof value[key] === 'string');

/** An audio-only session description is a few kilobytes. Anything much larger isn't one. */
export const MAX_SDP_LENGTH = 20_000;

const isDescription = (value: unknown, type: 'offer' | 'answer') =>
  isObject(value) && value.type === type
  && typeof value.sdp === 'string' && value.sdp.length > 0 && value.sdp.length <= MAX_SDP_LENGTH;

/** A VATSIM CID: digits only, no leading zero. */
export const isCid = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9][0-9]{0,9}$/.test(value);

/** A pilot must wait this long after placing a call before placing another. */
export const CALL_COOLDOWN_MS = 15_000;
/** A pilot whose call was declined must wait this long before calling again. */
export const DECLINE_COOLDOWN_MS = 60_000;

/** Whole seconds until a pilot can call again, or 0 if they can call now. */
export function cooldownLeft(allowedAt: number | undefined, now: number): number {
  return allowedAt && allowedAt > now ? Math.ceil((allowedAt - now) / 1000) : 0;
}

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
      case 'call:hold':
      case 'call:resume':
        return hasText(payload, 'callId');
      case 'call:dial':
        return isCid(payload.cid);
      case 'phone:ready':
        return typeof payload.ready === 'boolean';
      case 'test:caller-id':
        return payload.cid === null || isCid(payload.cid);
      case 'webrtc:offer':
      case 'webrtc:answer':
        return hasText(payload, 'callId', 'from', 'to') && isObject(payload.sdp);
      case 'webrtc:ice-candidate':
        return hasText(payload, 'callId', 'from', 'to') && isObject(payload.candidate);
      case 'voice:publish':
        return hasText(payload, 'callId', 'mid') && (payload.mid as string).length <= 16
          && isDescription(payload.sdp, 'offer');
      case 'voice:ready':
        return hasText(payload, 'callId');
      case 'voice:answer':
        return hasText(payload, 'callId') && isDescription(payload.sdp, 'answer');
      default:
        return false;
    }
  };
  return isValid() ? (msg as unknown as ClientMessage) : null;
}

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
  const sectors = (data as { sectors?: unknown }).sectors;
  if (sectors !== undefined && cleanSectors(sectors) === null) {
    return { code: 'registration_failed', message: 'Unknown sector' };
  }
  return null;
}

/** Returns why a call can't be placed, or null if it can ring. */
export function checkCallRequest(
  controller: Controller | undefined,
  pilotsCurrentCall: Call | undefined,
  linesInUse = 0,
): ErrorPayload | null {
  if (!controller) return { code: 'unavailable', message: 'Controller not found' };
  if (controller.status === 'busy' || linesInUse >= MAX_LINES) return { code: 'busy', message: 'Controller is busy' };
  if (pilotsCurrentCall) return { code: 'call_failed', message: 'You already have an active call' };
  return null;
}
