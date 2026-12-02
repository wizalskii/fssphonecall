import { SignJWT, jwtVerify } from 'jose';
import type { JWTPayload } from 'jose';
import type { VatsimUser } from '@fssphone/shared';
import { parseUser } from './user';

/**
 * Each token has one purpose and is only accepted for that purpose.
 * Always sign and check tokens with the two functions below.
 */
type Purpose = 'session' | 'ws-ticket' | 'oauth-state';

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
export function signState(jwtSecret: string): Promise<string> {
  return sign('oauth-state', {}, '10m', jwtSecret);
}

export async function verifyState(state: string, jwtSecret: string): Promise<boolean> {
  try {
    await verify('oauth-state', state, jwtSecret);
    return true;
  } catch {
    return false;
  }
}
