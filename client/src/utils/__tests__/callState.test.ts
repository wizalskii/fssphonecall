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

  it('waits on hold and comes back', () => {
    const talking = pilot(...connecting, { type: 'audio-connected' });
    const held = pilotReducer(talking, { type: 'held', callId: 'a' });
    expect(held).toMatchObject({ phase: 'connected', held: true });
    expect(pilotReducer(held, { type: 'held', callId: 'a' })).toBe(held);
    expect(pilotReducer(talking, { type: 'held', callId: 'other' })).toBe(talking);
    expect(pilotReducer(held, { type: 'resumed', callId: 'a' }).held).toBe(false);
    expect(pilotReducer(held, { type: 'ended', callId: 'a' })).toMatchObject({ phase: 'ended', held: false });
  });

  it('cannot be put on hold before the call is answered', () => {
    const state = pilot(...ringing);
    expect(pilotReducer(state, { type: 'held', callId: 'a' })).toBe(state);
  });

  it('shows how long to wait after calling too often', () => {
    expect(pilot(...dialing, { type: 'server-error', code: 'cooldown', retryAfter: 12 }))
      .toMatchObject({ phase: 'ended', endText: 'Try again in 12 s', busy: false });
    expect(pilot(...dialing, { type: 'server-error', code: 'cooldown' }).endText).toBe('Try again shortly');
  });

  describe('a call from a controller', () => {
    const incoming: PilotAction[] = [{ type: 'incoming', callId: 'b', contact }];

    it('rings, is answered and connects', () => {
      expect(pilot(...incoming)).toMatchObject({ phase: 'incoming', callId: 'b', contact });
      const answering = pilot(...incoming, { type: 'answer' });
      expect(answering.phase).toBe('answering');
      expect(pilotReducer(answering, { type: 'established', callId: 'b' }).phase).toBe('connecting');
    });

    it('only rings an idle phone', () => {
      for (const steps of [[dialing[0]], dialing, ringing, connecting, incoming]) {
        const state = pilot(...steps);
        expect(pilotReducer(state, { type: 'incoming', callId: 'c', contact })).toBe(state);
      }
      const ended = pilot(...ringing, { type: 'ended', callId: 'a' });
      expect(pilotReducer(ended, { type: 'incoming', callId: 'c', contact }).phase).toBe('incoming');
    });

    it('does not connect before it is answered', () => {
      const state = pilot(...incoming);
      expect(pilotReducer(state, { type: 'established', callId: 'b' })).toBe(state);
    });

    it('shows a missed call if the controller gives up', () => {
      expect(pilot(...incoming, { type: 'ended', callId: 'b' }).endText).toBe('Missed Call');
    });

    it('shows a declined call', () => {
      expect(pilot(...incoming, { type: 'hangup' })).toMatchObject({ phase: 'ended', endText: 'Call Declined', cancelPending: false });
    });

    it('ends if the controller hung up just before the answer', () => {
      expect(pilot(...incoming, { type: 'answer' }, { type: 'server-error', code: 'call_failed' }))
        .toMatchObject({ phase: 'ended', endText: 'Call Ended' });
    });
  });
});

describe('controller phone', () => {
  const call = { id: 'a', cid: '1234567' };
  const ready: DeskAction[] = [{ type: 'go-online', position: ' Seattle Radio ' }, { type: 'registered' }];
  const ringing: DeskAction[] = [...ready, { type: 'incoming', call, at: 1 }];
  const answering: DeskAction[] = [...ringing, { type: 'answer', callId: 'a' }];
  const talking: DeskAction[] = [
    ...answering, { type: 'established', callId: 'a' }, { type: 'audio-connected', callId: 'a', at: 50 },
  ];
  const line = (state: DeskState, id: string) => state.lines.find(each => each.id === id);

  it('is online only after the server confirms', () => {
    expect(desk(ready[0])).toMatchObject({ phase: 'registering', position: 'Seattle Radio' });
    expect(desk(...ready).phase).toBe('ready');
    expect(desk({ type: 'go-online', position: '  ' })).toBe(initialDeskState);
    expect(desk({ type: 'go-online', position: 'SLC_44_CTR' }).sectors).toBeNull();
    expect(desk({ type: 'go-online', position: 'SLC_44_CTR', sectors: ['44', '45'] }, { type: 'registered' }, { type: 'disconnected' }).sectors)
      .toEqual(['44', '45']);
  });

  it('returns to offline and keeps the position if sign-on fails', () => {
    expect(desk(ready[0], { type: 'server-error', code: 'registration_failed', message: 'No' }))
      .toMatchObject({ phase: 'offline', position: 'Seattle Radio', notice: 'No' });
  });

  it('goes through a normal call', () => {
    expect(desk(...ringing)).toMatchObject({ selectedId: 'a', lines: [{ id: 'a', cid: '1234567', phase: 'incoming', outbound: false }] });
    const connecting = desk(...answering, { type: 'established', callId: 'a' });
    expect(line(connecting, 'a')?.phase).toBe('connecting');
    const connected = deskReducer(connecting, { type: 'audio-connected', callId: 'a', at: 50 });
    expect(line(connected, 'a')).toMatchObject({ phase: 'connected', connectedAt: 50 });
    expect(deskReducer(connected, { type: 'ended', callId: 'a', text: 'Call Ended' }))
      .toMatchObject({ phase: 'ready', lines: [], selectedId: null, notice: 'Call Ended' });
  });

  it('refuses calls unless it is signed on', () => {
    for (const steps of [[], [ready[0]]]) {
      const state = desk(...steps);
      expect(deskReducer(state, { type: 'incoming', call: { id: 'b', cid: '2' }, at: 1 })).toBe(state);
    }
  });

  it('takes a second call while talking, without changing the call on screen', () => {
    const state = desk(...talking, { type: 'incoming', call: { id: 'b', cid: '2' }, at: 60 });
    expect(state.lines.map(each => each.phase)).toEqual(['connected', 'incoming']);
    expect(state.selectedId).toBe('a');
  });

  it('holds four calls and refuses a fifth', () => {
    const more: DeskAction[] = ['b', 'c', 'd'].map(id => ({ type: 'incoming', call: { id, cid: id }, at: 1 }));
    const full = desk(...ringing, ...more);
    expect(full.lines).toHaveLength(4);
    expect(deskReducer(full, { type: 'incoming', call: { id: 'e', cid: '5' }, at: 1 })).toBe(full);
    expect(deskReducer(full, { type: 'incoming', call: { id: 'b', cid: '2' }, at: 1 })).toBe(full);
  });

  it('puts a call on hold and takes it off', () => {
    const held = desk(...talking, { type: 'held', callId: 'a' });
    expect(line(held, 'a')).toMatchObject({ held: true, phase: 'connected' });
    expect(deskReducer(held, { type: 'held', callId: 'a' })).toBe(held);
    expect(line(deskReducer(held, { type: 'resumed', callId: 'a' }), 'a')?.held).toBe(false);
    const ringingState = desk(...ringing);
    expect(deskReducer(ringingState, { type: 'held', callId: 'a' })).toBe(ringingState);
  });

  it('shows the answered call and leaves the other on hold', () => {
    const state = desk(
      ...talking,
      { type: 'incoming', call: { id: 'b', cid: '2' }, at: 60 },
      { type: 'answer', callId: 'b' },
      { type: 'held', callId: 'a' },
      { type: 'established', callId: 'b' },
    );
    expect(state.selectedId).toBe('b');
    expect(line(state, 'a')?.held).toBe(true);
    expect(line(state, 'b')).toMatchObject({ phase: 'connecting', held: false });
  });

  it('moves to another call when the one on screen ends', () => {
    const two = desk(...talking, { type: 'incoming', call: { id: 'b', cid: '2' }, at: 60 });
    expect(deskReducer(two, { type: 'ended', callId: 'a', text: 'Call Ended' }).selectedId).toBe('b');
    expect(deskReducer(two, { type: 'ended', callId: 'b', text: 'Call Ended' }).selectedId).toBe('a');
  });

  it('keeps ringing if the mic fails, so the call can still be declined', () => {
    const state = desk(...answering, { type: 'mic-failed', callId: 'a', text: 'Blocked' });
    expect(state.notice).toBe('Blocked');
    expect(line(state, 'a')?.phase).toBe('incoming');
  });

  it('ignores late results from an earlier call', () => {
    const state = desk(...answering);
    expect(deskReducer(state, { type: 'mic-failed', callId: 'old', text: 'x' })).toBe(state);
    expect(deskReducer(state, { type: 'established', callId: 'old' })).toBe(state);
    expect(deskReducer(state, { type: 'audio-connected', callId: 'old', at: 1 })).toBe(state);
    expect(deskReducer(state, { type: 'ended', callId: 'old', text: 'x' })).toBe(state);
    expect(deskReducer(state, { type: 'answer', callId: 'a' })).toBe(state);
  });

  it('frees the line if the pilot hung up just before the answer', () => {
    expect(desk(...answering, { type: 'server-error', code: 'call_failed', message: 'Call not found' }))
      .toMatchObject({ phase: 'ready', lines: [] });
  });

  it('drops every call and signs on again after losing the connection', () => {
    const lost = desk(...talking, { type: 'disconnected' });
    expect(lost).toMatchObject({ phase: 'registering', lines: [], selectedId: null, reconnecting: true, position: 'Seattle Radio' });
    expect(lost.recents).toHaveLength(1);
    expect(deskReducer(lost, { type: 'registered' })).toMatchObject({ phase: 'ready', reconnecting: false });
    expect(desk({ type: 'disconnected' })).toBe(initialDeskState);
  });

  describe('calling a pilot', () => {
    const typed: DeskAction[] = [...ready, ...'1234567'.split('').map((key): DeskAction => ({ type: 'key', key }))];
    const dialed: DeskAction[] = [...typed, { type: 'dial', cid: '1234567' }];

    it('collects digits from the keypad', () => {
      expect(desk(...typed).dial).toBe('1234567');
      expect(desk(...typed, { type: 'backspace' }).dial).toBe('123456');
      const state = desk(...ready);
      expect(deskReducer(state, { type: 'key', key: '#' })).toBe(state);
      expect(deskReducer(state, { type: 'key', key: '0' })).toBe(state);
      expect(deskReducer(initialDeskState, { type: 'key', key: '1' })).toBe(initialDeskState);
    });

    it('stops at ten digits', () => {
      const keys = '12345678901'.split('').map((key): DeskAction => ({ type: 'key', key }));
      expect(desk(...ready, ...keys).dial).toBe('1234567890');
    });

    it('waits for the server before showing the call', () => {
      const waiting = desk(...dialed);
      expect(waiting).toMatchObject({ dialing: '1234567', dial: '', lines: [] });
      expect(deskReducer(waiting, { type: 'dial', cid: '2' })).toBe(waiting);
      const calling = deskReducer(waiting, { type: 'calling', call, at: 5 });
      expect(calling).toMatchObject({ dialing: null, selectedId: 'a', lines: [{ phase: 'calling', outbound: true }] });
      expect(calling.recents).toEqual([{ cid: '1234567', at: 5, outbound: true }]);
      expect(line(deskReducer(calling, { type: 'established', callId: 'a' }), 'a')?.phase).toBe('connecting');
    });

    it('ignores a call it did not place', () => {
      const state = desk(...ready);
      expect(deskReducer(state, { type: 'calling', call, at: 5 })).toBe(state);
    });

    it('shows why a call could not be placed', () => {
      expect(desk(...dialed, { type: 'server-error', code: 'unavailable', message: 'That phone isn\'t available' }))
        .toMatchObject({ dialing: null, notice: 'That phone isn\'t available', lines: [] });
    });

    it('refuses a bad number, or any number when the lines are full', () => {
      const state = desk(...ready);
      expect(deskReducer(state, { type: 'dial', cid: '' })).toBe(state);
      expect(deskReducer(state, { type: 'dial', cid: '012' })).toBe(state);
      const more: DeskAction[] = ['a', 'b', 'c', 'd'].map(id => ({ type: 'incoming', call: { id, cid: id }, at: 1 }));
      expect(desk(...ready, ...more, { type: 'dial', cid: '5' })).toMatchObject({ dialing: null, notice: 'All lines are in use' });
    });
  });

  describe('recent calls', () => {
    it('marks unanswered incoming calls without marking a deliberate decline as missed', () => {
      const state = desk(...ready,
        { type:'incoming', call:{id:'a',cid:'1'}, at:1 }, { type:'ended',callId:'a',text:'Call Ended' },
        { type:'incoming', call:{id:'b',cid:'2'}, at:2 }, { type:'ended',callId:'b',text:'Call Declined' });
      expect(state.recents.map(r => !!r.missed)).toEqual([false,true]);
    });
    it('lists each caller once, newest first, and survives signing off', () => {
      const state = desk(
        ...ready,
        { type: 'incoming', call: { id: 'a', cid: '1' }, at: 1 }, { type: 'ended', callId: 'a', text: 'x' },
        { type: 'incoming', call: { id: 'b', cid: '2' }, at: 2 }, { type: 'ended', callId: 'b', text: 'x' },
        { type: 'incoming', call: { id: 'c', cid: '1' }, at: 3 }, { type: 'ended', callId: 'c', text: 'x' },
        { type: 'go-offline' },
      );
      expect(state.phase).toBe('offline');
      expect(state.recents.map(recent => [recent.cid, recent.at])).toEqual([['1', 3], ['2', 2]]);
    });

    it('moves through the list without leaving it', () => {
      const listed = desk(
        ...ready,
        { type: 'incoming', call: { id: 'a', cid: '1' }, at: 1 }, { type: 'ended', callId: 'a', text: 'x' },
        { type: 'incoming', call: { id: 'b', cid: '2' }, at: 2 }, { type: 'ended', callId: 'b', text: 'x' },
        { type: 'view', view: 'recents' },
      );
      expect(listed).toMatchObject({ view: 'recents', recentIndex: 0 });
      const down = deskReducer(listed, { type: 'move', step: 1 });
      expect(down.recentIndex).toBe(1);
      expect(deskReducer(down, { type: 'move', step: 1 })).toBe(down);
      expect(deskReducer(listed, { type: 'move', step: -1 })).toBe(listed);
    });
  });
});
