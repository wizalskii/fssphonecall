import { describe, expect, it } from 'vitest';
import {
  deskReducer, initialDeskState, initialPilotState, pilotReducer,
  type DeskAction, type DeskState, type PilotAction, type PilotState,
} from '../callState';

const contact = { id: 'ctrl', name: 'Seattle Radio' };
const pilot = (...actions: PilotAction[]): PilotState => actions.reduce(pilotReducer, initialPilotState);
const desk = (...actions: DeskAction[]): DeskState => actions.reduce(deskReducer, initialDeskState);

describe('pilot phone', () => {
  const dialing: PilotAction[] = [{ type: 'dial', contact }, { type: 'mic-ready' }];
  const ringing: PilotAction[] = [...dialing, { type: 'ringing', callId: 'a' }];
  const connecting: PilotAction[] = [...ringing, { type: 'established', callId: 'a' }];

  it('goes through a normal call', () => {
    expect(pilot(...connecting).phase).toBe('connecting');
    expect(pilot(...connecting, { type: 'audio-connected' }).phase).toBe('connected');
    expect(pilot(...connecting, { type: 'audio-connected' }, { type: 'ended', callId: 'a' }))
      .toMatchObject({ phase: 'ended', endText: 'Call Ended', callId: null, contact });
  });

  it('ignores a second click on Call', () => {
    const state = pilot({ type: 'dial', contact });
    expect(pilotReducer(state, { type: 'dial', contact })).toBe(state);
  });

  it('ignores messages from other calls', () => {
    const state = pilot(...ringing);
    expect(pilotReducer(state, { type: 'established', callId: 'old' })).toBe(state);
    expect(pilotReducer(state, { type: 'ended', callId: 'old' })).toBe(state);
    expect(pilotReducer(state, { type: 'ringing', callId: 'other' })).toBe(state);
    expect(pilotReducer(initialPilotState, { type: 'ringing', callId: 'a' })).toBe(initialPilotState);
  });

  it('does not dial if the pilot hangs up at the mic prompt', () => {
    const state = pilot({ type: 'dial', contact }, { type: 'hangup' });
    expect(state).toMatchObject({ phase: 'ended', cancelPending: false });
    expect(pilotReducer(state, { type: 'mic-ready' })).toBe(state);
  });

  it('waits for the reply to a canceled call before dialing again', () => {
    const canceled = pilot(...dialing, { type: 'hangup' }, { type: 'dismiss' });
    expect(canceled).toMatchObject({ phase: 'idle', cancelPending: true });
    expect(pilotReducer(canceled, { type: 'dial', contact })).toBe(canceled);

    const replies: PilotAction[] = [
      { type: 'ringing', callId: 'late' }, { type: 'server-error', code: 'busy' }, { type: 'disconnected' },
    ];
    for (const reply of replies) {
      const ready = pilotReducer(canceled, reply);
      expect(ready).toMatchObject({ phase: 'idle', callId: null, cancelPending: false });
      expect(pilotReducer(ready, { type: 'dial', contact }).phase).toBe('requesting-mic');
    }
  });

  it.each([
    ['busy', 'User Busy', true],
    ['unavailable', 'Unavailable', false],
    ['call_failed', 'Call Failed', false],
    [undefined, 'Call Failed', false],
  ] as const)('shows error %s as "%s"', (code, endText, busy) => {
    expect(pilot(...dialing, { type: 'server-error', code })).toMatchObject({ phase: 'ended', endText, busy });
  });

  it('shows when a call is declined', () => {
    expect(pilot(...ringing, { type: 'ended', callId: 'a', reason: 'Call rejected' }).endText).toBe('Call Declined');
  });

  it('ends the call when the connection drops, at any stage', () => {
    for (const steps of [[dialing[0]], dialing, ringing, connecting]) {
      expect(pilot(...steps, { type: 'disconnected' }))
        .toMatchObject({ phase: 'ended', endText: 'Call Failed', cancelPending: false });
    }
  });

  it('is not disturbed by unrelated errors during a call', () => {
    const state = pilot(...connecting);
    expect(pilotReducer(state, { type: 'server-error' })).toBe(state);
  });
});

describe('controller phone', () => {
  const call = { id: 'a', cid: '1234567' };
  const ready: DeskAction[] = [{ type: 'go-online', position: ' Seattle Radio ' }, { type: 'registered' }];
  const answering: DeskAction[] = [...ready, { type: 'incoming', call }, { type: 'answer' }];

  it('is online only after the server confirms', () => {
    expect(desk(ready[0])).toMatchObject({ phase: 'registering', position: 'Seattle Radio' });
    expect(desk(...ready).phase).toBe('ready');
    expect(desk({ type: 'go-online', position: '  ' })).toBe(initialDeskState);
  });

  it('returns to offline and keeps the position if sign-on fails', () => {
    expect(desk(ready[0], { type: 'server-error', code: 'registration_failed', message: 'No' }))
      .toMatchObject({ phase: 'offline', position: 'Seattle Radio', notice: 'No' });
  });

  it('goes through a normal call', () => {
    const connecting = desk(...answering, { type: 'established', callId: 'a' });
    expect(connecting).toMatchObject({ phase: 'connecting', call });
    const connected = deskReducer(connecting, { type: 'audio-connected' });
    expect(connected.phase).toBe('connected');
    expect(deskReducer(connected, { type: 'ended', callId: 'a', text: 'Call Ended' }))
      .toMatchObject({ phase: 'ready', call: null });
  });

  it('refuses calls unless it is ready', () => {
    for (const steps of [[], [ready[0]], answering]) {
      const state = desk(...steps);
      expect(deskReducer(state, { type: 'incoming', call: { id: 'b', cid: '2' } })).toBe(state);
    }
  });

  it('keeps ringing if the mic fails, so the call can still be declined', () => {
    expect(desk(...answering, { type: 'mic-failed', callId: 'a', text: 'Blocked' }))
      .toMatchObject({ phase: 'incoming', call, notice: 'Blocked' });
  });

  it('ignores late results from an earlier call', () => {
    const state = desk(...answering);
    expect(deskReducer(state, { type: 'mic-failed', callId: 'old', text: 'x' })).toBe(state);
    expect(deskReducer(state, { type: 'established', callId: 'old' })).toBe(state);
    expect(deskReducer(state, { type: 'ended', callId: 'old', text: 'x' })).toBe(state);
    expect(deskReducer(state, { type: 'answer' })).toBe(state);
  });

  it('frees the line if the pilot hung up just before the answer', () => {
    expect(desk(...answering, { type: 'server-error', code: 'call_failed', message: 'Call not found' }))
      .toMatchObject({ phase: 'ready', call: null });
  });

  it('drops the call and signs on again after losing the connection', () => {
    const lost = desk(...answering, { type: 'disconnected' });
    expect(lost).toMatchObject({ phase: 'registering', call: null, reconnecting: true, position: 'Seattle Radio' });
    expect(deskReducer(lost, { type: 'registered' })).toMatchObject({ phase: 'ready', reconnecting: false });
    expect(desk({ type: 'disconnected' })).toBe(initialDeskState);
  });
});
