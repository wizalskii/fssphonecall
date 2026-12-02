import { describe, it, expect } from 'vitest';
import { SignJWT } from 'jose';
import { signState, signToken, signWsTicket, verifyState, verifyToken, verifyWsTicket } from '../jwt';

const testUser = {
  cid: '1234567',
  name: 'Test Pilot',
  rating: 3,
  ratingShort: 'S3',
  ratingLong: 'Senior Student 3',
};

const SECRET = 'test-secret-key-for-vitest';

describe('JWT utils', () => {
  it('round-trips a user through sign and verify', async () => {
    const token = await signToken(testUser, SECRET);
    const result = await verifyToken(token, SECRET);
    expect(result).toEqual(testUser);
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await signToken(testUser, SECRET);
    await expect(verifyToken(token, 'wrong-secret')).rejects.toThrow();
  });

  it('rejects a tampered token', async () => {
    const token = await signToken(testUser, SECRET);
    const parts = token.split('.');
    const sig = parts[2];
    const flipped = sig[0] === 'A' ? 'B' + sig.slice(1) : 'A' + sig.slice(1);
    const tampered = [parts[0], parts[1], flipped].join('.');
    await expect(verifyToken(tampered, SECRET)).rejects.toThrow();
  });

  it('produces a token with HS256 algorithm', async () => {
    const token = await signToken(testUser, SECRET);
    const header = JSON.parse(atob(token.split('.')[0]));
    expect(header.alg).toBe('HS256');
  });
});

describe('token purposes', () => {
  const custom = (claims: Record<string, unknown>, alg = 'HS256') =>
    new SignJWT(claims).setProtectedHeader({ alg }).setJti('id').setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET.repeat(3)));
  const verifyCustom = (token: string) => verifyToken(token, SECRET.repeat(3));

  it('accepts the OAuth state only as a state', async () => {
    const state = await signState(SECRET);
    expect(await verifyState(state, SECRET)).toBe(true);
    await expect(verifyToken(state, SECRET)).rejects.toThrow();
    await expect(verifyWsTicket(state, SECRET)).rejects.toThrow();
  });

  it('keeps sessions and tickets separate', async () => {
    const session = await signToken(testUser, SECRET);
    const ticket = await signWsTicket(testUser, SECRET);
    expect((await verifyWsTicket(ticket, SECRET)).user).toEqual(testUser);
    await expect(verifyToken(ticket, SECRET)).rejects.toThrow();
    await expect(verifyWsTicket(session, SECRET)).rejects.toThrow();
    expect(await verifyState(session, SECRET)).toBe(false);
    expect(await verifyState(ticket, SECRET)).toBe(false);
  });

  it('accepts a complete session, but not one without a purpose', async () => {
    expect(await verifyCustom(await custom({ ...testUser, purpose: 'session' }))).toEqual(testUser);
    await expect(verifyCustom(await custom({ ...testUser }))).rejects.toThrow('Wrong kind');
  });

  it('a user cannot change the purpose of a token through their details', async () => {
    const ticket = await signWsTicket({ ...testUser, purpose: 'session' } as typeof testUser, SECRET);
    await expect(verifyToken(ticket, SECRET)).rejects.toThrow('Wrong kind');
  });

  it.each([
    { cid: undefined }, { cid: 'undefined' }, { cid: 1234567 }, { name: undefined },
    { rating: undefined }, { rating: null }, { rating: '5' }, { rating: 2.5 }, { ratingShort: undefined },
  ])('refuses a session with %j', async (change) => {
    await expect(verifyCustom(await custom({ ...testUser, ...change, purpose: 'session' })))
      .rejects.toThrow('user details');
  });

  it('refuses other signing algorithms and tokens that never expire', async () => {
    await expect(verifyCustom(await custom({ ...testUser, purpose: 'session' }, 'HS512'))).rejects.toThrow();
    const forever = await new SignJWT({ ...testUser, purpose: 'session' })
      .setProtectedHeader({ alg: 'HS256' }).setJti('id').sign(new TextEncoder().encode(SECRET));
    await expect(verifyToken(forever, SECRET)).rejects.toThrow();
  });
});
