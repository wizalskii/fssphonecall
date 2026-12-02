import { describe, it, expect } from 'vitest';
import { MAX_CALLSIGN_LENGTH } from '@fssphone/shared';
import type { Call, Controller } from '@fssphone/shared';
import {
  CALL_COOLDOWN_MS, checkCallRequest, checkRegistration, cleanCallsign, cooldownLeft, isCid, parseClientMessage,
} from '../requests';

const controller: Controller = { id: 'c', cid: '1', callsign: 'SEA_RAD', connectionId: 'x', status: 'online' };
const call: Call = {
  id: 'call', pilotConnectionId: 'p', pilotCid: '2', pilotCallsign: 'CID 2',
  controllerId: 'c', controllerConnectionId: 'x', status: 'ringing', createdAt: 1,
};

describe('checkRegistration', () => {
  it('allows sign-on without a frequency', () => {
    expect(checkRegistration({ callsign: 'Seattle Radio' }, 2)).toBeNull();
  });

  it('still accepts older clients that send a frequency', () => {
    expect(checkRegistration({ callsign: 'Seattle Radio', frequency: 'anything' }, 2)).toBeNull();
  });

  it.each([undefined, null, {}, { callsign: '   ' }, { callsign: 5 }])('rejects %j', (data) => {
    expect(checkRegistration(data, 2)?.code).toBe('registration_failed');
  });
});

describe('controller ratings', () => {
  const sea = { callsign: 'Seattle Radio' };

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('allows rating %i (S1 or higher)', (rating) => {
    expect(checkRegistration(sea, rating)).toBeNull();
  });

  it.each([-1, 0, 1, 13, 999, 2.5, NaN, Infinity, '5', null, undefined, true, [5], {}])('refuses %j', (rating) => {
    expect(checkRegistration(sea, rating)?.code).toBe('registration_failed');
  });

  it('ignores a rating sent in the message', () => {
    expect(checkRegistration({ ...sea, rating: 12 }, 1)?.code).toBe('registration_failed');
  });
});

describe('checkCallRequest', () => {
  it('allows a call to a free controller', () => {
    expect(checkCallRequest(controller, undefined)).toBeNull();
  });

  it('reports unavailable when the controller has signed off', () => {
    expect(checkCallRequest(undefined, undefined)?.code).toBe('unavailable');
  });

  it('reports busy when the controller is on a call', () => {
    expect(checkCallRequest({ ...controller, status: 'busy' }, undefined)?.code).toBe('busy');
  });

  it('refuses a second call from the same pilot', () => {
    expect(checkCallRequest(controller, call)?.code).toBe('call_failed');
  });
});

describe('lines', () => {
  it('lets a call ring while the controller has a free line', () => {
    expect(checkCallRequest({ id: 'c', cid: '1', callsign: 'SEA', status: 'online', connectionId: 'x' }, undefined, 3)).toBeNull();
  });

  it('reports busy once every line is in use', () => {
    expect(checkCallRequest({ id: 'c', cid: '1', callsign: 'SEA', status: 'online', connectionId: 'x' }, undefined, 4))
      .toMatchObject({ code: 'busy' });
  });
});

describe('cooldown', () => {
  it('counts down in whole seconds and ends on time', () => {
    expect(cooldownLeft(undefined, 1000)).toBe(0);
    expect(cooldownLeft(1000 + CALL_COOLDOWN_MS, 1000)).toBe(15);
    expect(cooldownLeft(2500, 1000)).toBe(2);
    expect(cooldownLeft(1000, 1000)).toBe(0);
    expect(cooldownLeft(999, 1000)).toBe(0);
  });
});

describe('isCid', () => {
  it.each(['1', '1234567', '9999999999'])('accepts %s', value => expect(isCid(value)).toBe(true));
  it.each(['', '0', '012', '12a', ' 12', '12345678901', 12, null, undefined])('refuses %s', value => {
    expect(isCid(value)).toBe(false);
  });
});

describe('parseClientMessage', () => {
  const route = { callId: 'a', from: 'x', to: 'y' };

  it.each([
    { type: 'controller:register', payload: { callsign: 'SEA' } },
    { type: 'controller:unregister' },
    { type: 'call:initiate', payload: { controllerId: 'c', pilotCallsign: 'old client' } },
    { type: 'call:answer', payload: { callId: 'a' } },
    { type: 'webrtc:offer', payload: { ...route, sdp: { type: 'offer' } } },
    { type: 'webrtc:ice-candidate', payload: { ...route, candidate: {} } },
  ])('accepts $type', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toEqual(msg);
  });

  it.each([
    'not json', 'null', '5', '[]', '{}', '{"type":"unknown"}',
    '{"type":"call:initiate"}', '{"type":"call:answer","payload":null}',
    '{"type":"call:hangup","payload":{"callId":5}}',
    '{"type":"webrtc:offer"}', '{"type":"webrtc:answer","payload":{"callId":"a","from":"x","to":"y"}}',
    '{"type":"webrtc:ice-candidate","payload":{"callId":"a","from":"x","candidate":{}}}',
  ])('ignores %s', (text) => {
    expect(parseClientMessage(text)).toBeNull();
  });

  it.each([
    { type: 'call:hold', payload: { callId: 'a' } },
    { type: 'call:resume', payload: { callId: 'a' } },
    { type: 'call:dial', payload: { cid: '1234567' } },
    { type: 'phone:ready', payload: { ready: false } },
    { type: 'test:caller-id', payload: { cid: '1234567' } },
    { type: 'test:caller-id', payload: { cid: null } },
  ])('accepts $type', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toEqual(msg);
  });

  it.each([
    { type: 'call:hold', payload: {} },
    { type: 'call:resume', payload: { callId: 4 } },
    { type: 'call:dial', payload: { cid: 'N123AB' } },
    { type: 'call:dial', payload: { cid: 1234567 } },
    { type: 'phone:ready', payload: { ready: 'yes' } },
    { type: 'test:caller-id', payload: {} },
    { type: 'test:caller-id', payload: { cid: '0' } },
  ])('ignores a malformed $type', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toBeNull();
  });

  it.each([
    { type: 'voice:publish', payload: { callId: 'a', sdp: { type: 'offer', sdp: 'v=0' }, mid: '0' } },
    { type: 'voice:ready', payload: { callId: 'a' } },
    { type: 'voice:answer', payload: { callId: 'a', sdp: { type: 'answer', sdp: 'v=0' } } },
  ])('accepts $type', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toEqual(msg);
  });

  it.each([
    { type: 'voice:publish', payload: { callId: 'a', sdp: { type: 'answer', sdp: 'v=0' }, mid: '0' } },
    { type: 'voice:publish', payload: { callId: 'a', sdp: { type: 'offer', sdp: 'v=0' } } },
    { type: 'voice:publish', payload: { callId: 'a', sdp: { type: 'offer', sdp: 'v=0' }, mid: 'x'.repeat(17) } },
    { type: 'voice:publish', payload: { callId: 'a', sdp: { type: 'offer' }, mid: '0' } },
    { type: 'voice:publish', payload: { callId: 'a', sdp: { type: 'offer', sdp: 'x'.repeat(20_001) }, mid: '0' } },
    { type: 'voice:ready', payload: {} },
    { type: 'voice:answer', payload: { callId: 'a', sdp: { type: 'offer', sdp: 'v=0' } } },
    { type: 'voice:answer', payload: { callId: 'a' } },
  ])('ignores a malformed $type', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toBeNull();
  });
});

describe('callsign limits', () => {
  it('trims the callsign', () => {
    expect(cleanCallsign('  Seattle Radio  ')).toBe('Seattle Radio');
  });

  it('accepts a callsign at the limit', () => {
    const callsign = 'A'.repeat(MAX_CALLSIGN_LENGTH);
    expect(cleanCallsign(callsign)).toBe(callsign);
    expect(checkRegistration({ callsign }, 2)).toBeNull();
  });

  it('refuses a callsign over the limit', () => {
    const callsign = 'A'.repeat(MAX_CALLSIGN_LENGTH + 1);
    expect(cleanCallsign(callsign)).toBeNull();
    expect(checkRegistration({ callsign }, 2)?.code).toBe('registration_failed');
  });

  it.each(['Seattle\nRadio', 'Seattle\u0000Radio', 'Seattle\u007fRadio'])('refuses control characters in %j', (callsign) => {
    expect(checkRegistration({ callsign }, 2)?.code).toBe('registration_failed');
  });

  it.each([undefined, null, 5, '', '   '])('cleans %j to null', (value) => {
    expect(cleanCallsign(value)).toBeNull();
  });
});
