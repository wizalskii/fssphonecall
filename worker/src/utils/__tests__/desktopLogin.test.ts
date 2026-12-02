import { describe, it, expect } from 'vitest';
import { desktopReturnUrl, matchesChallenge, parseDesktopLogin, wantsDesktopLogin } from '../desktopLogin';
import { readState, signDesktopCode, signState, signToken, signWsTicket, verifyDesktopCode, verifyToken } from '../jwt';

const SECRET = 'test-secret-that-is-long-enough-for-hs256';
const user = { cid: '1234567', name: 'Test User', rating: 5, ratingShort: 'C1', ratingLong: 'Controller' };
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function pair() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

describe('desktop login request', () => {
  const nonce = 'abcdefghijklmnop_-12';

  it('accepts a port, challenge and nonce', async () => {
    const { challenge } = await pair();
    expect(parseDesktopLogin({ port: '49152', challenge, nonce })).toEqual({ port: 49152, challenge, nonce });
    expect(parseDesktopLogin({ port: 49152, challenge, nonce })).toEqual({ port: 49152, challenge, nonce });
  });

  it('refuses bad ports, challenges and nonces', async () => {
    const { challenge } = await pair();
    for (const port of ['80', '1023', '65536', '4915a', '', null, 49152.5, '0049152']) {
      expect(parseDesktopLogin({ port, challenge, nonce })).toBeNull();
    }
    for (const bad of ['', 'short', `${challenge}x`, challenge.replace(/.$/, '+'), null]) {
      expect(parseDesktopLogin({ port: '49152', challenge: bad, nonce })).toBeNull();
    }
    for (const bad of ['', 'short', 'has space in it 1234', 'x'.repeat(65), null]) {
      expect(parseDesktopLogin({ port: '49152', challenge, nonce: bad })).toBeNull();
    }
    expect(parseDesktopLogin(null)).toBeNull();
  });

  it('notices a desktop request even when it is incomplete', () => {
    expect(wantsDesktopLogin(new URLSearchParams('desktop_port=49152'))).toBe(true);
    expect(wantsDesktopLogin(new URLSearchParams('challenge=x'))).toBe(true);
    expect(wantsDesktopLogin(new URLSearchParams(''))).toBe(false);
  });

  it('only ever returns to this computer', async () => {
    const { challenge } = await pair();
    const url = new URL(desktopReturnUrl({ port: 49152, challenge, nonce }, { code: 'a.b.c' }));
    expect(url.origin).toBe('http://127.0.0.1:49152');
    expect(url.pathname).toBe('/callback');
    expect(url.searchParams.get('code')).toBe('a.b.c');
    expect(url.searchParams.get('nonce')).toBe(nonce);
    expect(new URL(desktopReturnUrl({ port: 49152, challenge, nonce }, { error: 'auth_failed' })).searchParams.get('code')).toBeNull();
  });
});

describe('verifier', () => {
  it('matches only its own challenge', async () => {
    const a = await pair();
    const b = await pair();
    expect(await matchesChallenge(a.verifier, a.challenge)).toBe(true);
    expect(await matchesChallenge(b.verifier, a.challenge)).toBe(false);
    expect(await matchesChallenge(a.challenge, a.challenge)).toBe(false);
    for (const bad of [undefined, null, '', 'short', 5, `${a.verifier}!`]) {
      expect(await matchesChallenge(bad, a.challenge)).toBe(false);
    }
  });
});

describe('desktop tokens', () => {
  it('carries the desktop login through the state', async () => {
    const { challenge } = await pair();
    const desktop = { port: 49152, challenge, nonce: 'abcdefghijklmnop' };
    expect(await readState(await signState(SECRET, desktop), SECRET)).toEqual({ desktop });
    expect(await readState(await signState(SECRET), SECRET)).toEqual({});
    expect(await readState('nonsense', SECRET)).toBeNull();
    expect(await readState(await signState('another-secret-that-is-long-enough', desktop), SECRET)).toBeNull();
  });

  it('issues a code that is only good as a desktop code', async () => {
    const { challenge } = await pair();
    const code = await signDesktopCode(user, challenge, SECRET);
    const login = await verifyDesktopCode(code, SECRET);
    expect(login.user.cid).toBe('1234567');
    expect(login.challenge).toBe(challenge);
    expect(login.jti).toBeTruthy();
    await expect(verifyToken(code, SECRET)).rejects.toThrow();
    await expect(readState(code, SECRET)).resolves.toBeNull();
  });

  it('refuses other tokens as a desktop code', async () => {
    await expect(verifyDesktopCode(await signToken(user, SECRET), SECRET)).rejects.toThrow();
    await expect(verifyDesktopCode(await signWsTicket(user, SECRET), SECRET)).rejects.toThrow();
    await expect(verifyDesktopCode(await signState(SECRET), SECRET)).rejects.toThrow();
  });
});
