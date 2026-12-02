import { SignJWT, jwtVerify } from 'jose';
import type { JWTPayload } from 'jose';
import type { VatsimUser } from '@fssphone/shared';
import { parseUser } from './user';
import { parseDesktopLogin, type DesktopLogin } from './desktopLogin';

/**
 * Each token has one purpose and is only accepted for that purpose.
 * Always sign and check tokens with the two functions below.
 */
type Purpose = 'session' | 'ws-ticket' | 'oauth-state' | 'desktop-code';

function getSecret(jwtSecret: string): Uint8Array {
  return new TextEncoder().encode(jwtSecret);
}

function sign(purpose: Purpose, claims: JWTPayload, expiresIn: string, jwtSecret: string): Promise<string> {
  return new SignJWT({ ...claims, purpose })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setJti(crypto.randomUUID())
    .setExpirationTime(expiresIn)
    .sign(getSecret(jwtSecret));
}

async function verify(purpose: Purpose, token: string, jwtSecret: string): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, getSecret(jwtSecret), {
    algorithms: ['HS256'],
    requiredClaims: ['exp', 'jti'],
  });
  if (payload.purpose !== purpose) throw new Error('Wrong kind of token');
  return payload;
}

function requireUser(payload: JWTPayload): VatsimUser {
  const user = parseUser(payload);
  if (!user) throw new Error('Missing or invalid user details');
  return user;
}

export function signToken(user: VatsimUser, jwtSecret: string): Promise<string> {
  return sign('session', { ...user }, '8h', jwtSecret);
}

/** Checks a login session. Older sessions without a purpose are refused, so those users must sign in again. */
export async function verifyToken(token: string, jwtSecret: string): Promise<VatsimUser> {
  return requireUser(await verify('session', token, jwtSecret));
}

/** Signs a 60-second WebSocket ticket. LobbyDO uses its JTI to make sure it's only used once. */
export function signWsTicket(user: VatsimUser, jwtSecret: string): Promise<string> {
  return sign('ws-ticket', { ...user }, '60s', jwtSecret);
}

export interface WsTicketResult {
  user: VatsimUser;
  jti: string;
}

export async function verifyWsTicket(ticket: string, jwtSecret: string): Promise<WsTicketResult> {
  const payload = await verify('ws-ticket', ticket, jwtSecret);
  return { user: requireUser(payload), jti: payload.jti! };
}

/** Signs the OAuth state, which protects the login redirect. */
export function signState(jwtSecret: string, desktop?: DesktopLogin): Promise<string> {
  return sign('oauth-state', desktop ? { desktop } : {}, '10m', jwtSecret);
}

/** Checks the OAuth state. Returns the desktop login it was started for, if any, or null if the state is bad. */
export async function readState(state: string, jwtSecret: string): Promise<{ desktop?: DesktopLogin } | null> {
  try {
    const payload = await verify('oauth-state', state, jwtSecret);
    if (payload.desktop === undefined) return {};
    const desktop = parseDesktopLogin(payload.desktop);
    return desktop ? { desktop } : null;
  } catch {
    return null;
  }
}

/** Signs the 60-second code the desktop app swaps for a session. It only works with the app's verifier. */
export function signDesktopCode(user: VatsimUser, challenge: string, jwtSecret: string): Promise<string> {
  return sign('desktop-code', { ...user, challenge }, '60s', jwtSecret);
}

export async function verifyDesktopCode(
  code: string, jwtSecret: string,
): Promise<{ user: VatsimUser; challenge: string; jti: string }> {
  const payload = await verify('desktop-code', code, jwtSecret);
  if (typeof payload.challenge !== 'string') throw new Error('Missing challenge');
  return { user: requireUser(payload), challenge: payload.challenge, jti: payload.jti! };
}

export async function verifyState(state: string, jwtSecret: string): Promise<boolean> {
  try {
    await verify('oauth-state', state, jwtSecret);
    return true;
  } catch {
    return false;
  }
}
