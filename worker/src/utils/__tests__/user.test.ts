import { describe, expect, it } from 'vitest';
import { hasValidIdentity, parseVatsimResponse } from '../user';

describe('hasValidIdentity', () => {
  it('accepts a real CID with any whole-number rating', () => {
    expect(hasValidIdentity({ cid: '1234567', rating: 1 })).toBe(true);
  });

  it.each([
    null, undefined, {}, { cid: '', rating: 5 }, { cid: 'undefined', rating: NaN },
    { cid: '1234567', rating: NaN }, { cid: 1234567, rating: 5 }, { cid: '0', rating: 5 },
    { cid: '12 34', rating: 5 }, { cid: '1234567', rating: '5' },
  ])('refuses %j', user => expect(hasValidIdentity(user)).toBe(false));
});

describe('parseVatsimResponse', () => {
  const response = (changes = {}) => ({
    data: {
      cid: '1234567',
      personal: { name_full: 'Test User' },
      vatsim: { rating: { id: 2, short: 'S1', long: 'Tower Trainee' } },
      ...changes,
    },
  });

  it('reads a normal response, with the CID as text or a number', () => {
    const user = { cid: '1234567', name: 'Test User', rating: 2, ratingShort: 'S1', ratingLong: 'Tower Trainee' };
    expect(parseVatsimResponse(response())).toEqual(user);
    expect(parseVatsimResponse(response({ cid: 1234567 }))).toEqual(user);
  });

  it('uses the CID if there is no name', () => {
    expect(parseVatsimResponse(response({ personal: undefined }))?.name).toBe('1234567');
  });

  it.each([
    ['nothing', null],
    ['an error', { message: 'Unauthenticated' }],
    ['no CID', response({ cid: undefined })],
    ['no rating', response({ vatsim: {} })],
    ['a text rating', response({ vatsim: { rating: { id: '5', short: 'C1', long: 'x' } } })],
  ])('refuses %s', (_, body) => expect(parseVatsimResponse(body)).toBeNull());
});
