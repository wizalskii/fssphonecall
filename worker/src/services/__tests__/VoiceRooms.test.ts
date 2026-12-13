import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Call, ServerMessage, SessionDescription } from '@fssphone/shared';
import { SfuError } from '../RealtimeSfu';
import type { MediaServer } from '../RealtimeSfu';
import { VoiceRooms, roleOf } from '../VoiceRooms';
import type { VoiceRoom } from '../VoiceRooms';

const call: Call = {
  id: 'call', pilotConnectionId: 'pilot-conn', pilotCid: '2', pilotCallsign: 'CID 2',
  controllerId: 'c', controllerConnectionId: 'ctrl-conn', status: 'active', createdAt: 1, voice: 'sfu',
};
const offer: SessionDescription = { type: 'offer', sdp: 'mic' };
const answer: SessionDescription = { type: 'answer', sdp: 'listen' };

class FakeMedia implements MediaServer {
  sessions = 0;
  published: Array<{ sessionId: string; mid: string; trackName: string }> = [];
  subscriptions: Array<{ sessionId: string; from: string; trackName: string }> = [];
  completed: Array<{ sessionId: string; answer: SessionDescription }> = [];
  subscribeErrors: Error[] = [];
  publishError: Error | null = null;

  async createSession() { return `session-${++this.sessions}`; }
  async publish(sessionId: string, _offer: SessionDescription, mid: string, trackName: string) {
    if (this.publishError) throw this.publishError;
    this.published.push({ sessionId, mid, trackName });
    return { type: 'answer', sdp: `answer-for-${sessionId}` };
  }
  async subscribe(sessionId: string, from: string, trackName: string) {
    const error = sessionId === 'session-1' ? this.subscribeErrors.shift() : undefined;
    if (error) throw error;
    this.subscriptions.push({ sessionId, from, trackName });
    return { type: 'offer', sdp: `${trackName}-for-${sessionId}` };
  }
  async complete(sessionId: string, description: SessionDescription) {
    this.completed.push({ sessionId, answer: description });
  }
}

describe('roleOf', () => {
  it('names each side and refuses anyone else', () => {
    expect(roleOf(call, 'pilot-conn')).toBe('pilot');
    expect(roleOf(call, 'ctrl-conn')).toBe('controller');
    expect(roleOf(call, 'someone-else')).toBeNull();
  });
});

describe('VoiceRooms', () => {
  let media: FakeMedia;
  let saved: Map<string, VoiceRoom>;
  let sent: Array<{ to: string; msg: ServerMessage }>;
  let active: boolean;
  let rooms: VoiceRooms;

  const messages = (to: string) => sent.filter(each => each.to === to).map(each => each.msg);

  beforeEach(() => {
    media = new FakeMedia();
    saved = new Map();
    sent = [];
    active = true;
    rooms = new VoiceRooms({
      media,
      store: {
        get: async id => structuredClone(saved.get(id)),
        put: async (id, room) => { saved.set(id, structuredClone(room)); },
        delete: async id => { saved.delete(id); },
      },
      send: (to, msg) => { sent.push({ to, msg }); },
      isActive: () => active,
      wait: async () => {},
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  const bothPublished = async () => {
    await rooms.publish(call, 'pilot', offer, '0');
    await rooms.publish(call, 'controller', offer, '0');
  };

  it('gives each side its own session and sends back its answer', async () => {
    await bothPublished();
    expect(media.published).toEqual([
      { sessionId: 'session-1', mid: '0', trackName: 'pilot-mic' },
      { sessionId: 'session-2', mid: '0', trackName: 'controller-mic' },
    ]);
    expect(messages('pilot-conn')).toEqual([
      { type: 'voice:published', payload: { callId: 'call', sdp: { type: 'answer', sdp: 'answer-for-session-1' } } },
    ]);
    expect(messages('ctrl-conn')).toHaveLength(1);
  });

  it('ignores a second microphone from the same side', async () => {
    await rooms.publish(call, 'pilot', offer, '0');
    await rooms.publish(call, 'pilot', offer, '1');
    expect(media.sessions).toBe(1);
    expect(messages('pilot-conn')).toHaveLength(1);
  });

  it('waits until both sides are ready before connecting them', async () => {
    await bothPublished();
    await rooms.ready(call, 'pilot');
    expect(media.subscriptions).toEqual([]);
    await rooms.ready(call, 'controller');
    expect(media.subscriptions).toEqual([
      { sessionId: 'session-1', from: 'session-2', trackName: 'controller-mic' },
      { sessionId: 'session-2', from: 'session-1', trackName: 'pilot-mic' },
    ]);
    expect(messages('pilot-conn').at(-1)).toEqual({
      type: 'voice:subscribe', payload: { callId: 'call', sdp: { type: 'offer', sdp: 'controller-mic-for-session-1' } },
    });
    expect(messages('ctrl-conn').at(-1)?.type).toBe('voice:subscribe');
  });

  it('ignores "ready" from a side that hasn\'t sent a microphone', async () => {
    await rooms.publish(call, 'pilot', offer, '0');
    await rooms.ready(call, 'controller');
    await rooms.ready(call, 'pilot');
    expect(media.subscriptions).toEqual([]);
  });

  it('connects each side only once', async () => {
    await bothPublished();
    await rooms.ready(call, 'pilot');
    await rooms.ready(call, 'controller');
    await rooms.ready(call, 'controller');
    expect(media.subscriptions).toHaveLength(2);
  });

  it('passes an answer to that side\'s own session', async () => {
    await bothPublished();
    await rooms.ready(call, 'pilot');
    await rooms.ready(call, 'controller');
    await rooms.answer(call, 'controller', answer);
    expect(media.completed).toEqual([{ sessionId: 'session-2', answer }]);
  });

  it('ignores an answer nobody asked for', async () => {
    await bothPublished();
    await rooms.answer(call, 'pilot', answer);
    expect(media.completed).toEqual([]);
  });

  it('asks again when the other side\'s audio hasn\'t arrived yet', async () => {
    media.subscribeErrors = [new SfuError('empty_track_error', 200), new SfuError('not_found_track_error', 200)];
    await bothPublished();
    await rooms.ready(call, 'pilot');
    await rooms.ready(call, 'controller');
    expect(media.subscriptions).toHaveLength(2);
    expect(sent.some(each => each.msg.type === 'voice:failed')).toBe(false);
  });

  it('tells both sides when the audio can\'t be connected', async () => {
    media.subscribeErrors = Array.from({ length: 5 }, () => new SfuError('empty_track_error', 200));
    await bothPublished();
    await rooms.ready(call, 'pilot');
    await rooms.ready(call, 'controller');
    const failed = { type: 'voice:failed', payload: { callId: 'call' } };
    expect(messages('pilot-conn').at(-1)).toEqual(failed);
    expect(messages('ctrl-conn').at(-1)).toEqual(failed);
  });

  it('does not retry an error that will not fix itself', async () => {
    media.subscribeErrors = [new SfuError('unauthorized', 401)];
    await bothPublished();
    await rooms.ready(call, 'pilot');
    await rooms.ready(call, 'controller');
    expect(messages('ctrl-conn').some(msg => msg.type === 'voice:subscribe')).toBe(false);
    expect(messages('pilot-conn').at(-1)?.type).toBe('voice:failed');
  });

  it('tells both sides when a microphone can\'t be published', async () => {
    media.publishError = new SfuError('internal_error', 500);
    await rooms.publish(call, 'pilot', offer, '0');
    expect(messages('pilot-conn')).toEqual([{ type: 'voice:failed', payload: { callId: 'call' } }]);
    expect(messages('ctrl-conn')).toEqual([{ type: 'voice:failed', payload: { callId: 'call' } }]);
    expect(saved.has('call')).toBe(false);
  });

  it('sends nothing if the call ended while talking to the media server', async () => {
    const original = media.publish.bind(media);
    media.publish = async (...args) => {
      active = false;
      return original(...args);
    };
    await rooms.publish(call, 'pilot', offer, '0');
    expect(sent).toEqual([]);
    expect(saved.has('call')).toBe(false);
  });

  it('does nothing for a call that has already ended', async () => {
    active = false;
    await rooms.publish(call, 'pilot', offer, '0');
    expect(media.sessions).toBe(0);
  });

  it('lets the controller publish while the pilot is still waiting and deduplicates retries', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const publish = media.publish.bind(media);
    media.publish = async (...args) => {
      if (args[3] === 'pilot-mic') await gate;
      return publish(...args);
    };
    const pilot = rooms.publish(call, 'pilot', offer, '0');
    const duplicate = rooms.publish(call, 'pilot', offer, '0');
    await rooms.publish(call, 'controller', offer, '0');
    expect(messages('ctrl-conn')[0].type).toBe('voice:published');
    expect(messages('pilot-conn')).toEqual([]);
    release();
    await Promise.all([pilot, duplicate]);
    expect(media.sessions).toBe(2);
    expect(saved.get(call.id)).toMatchObject({ pilot: {}, controller: {} });
  });

  it('starts both subscriptions together and drops late results after hangup', async () => {
    await bothPublished();
    await rooms.ready(call, 'pilot');
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const subscribe = media.subscribe.bind(media);
    media.subscribe = async (...args) => {
      const result = await subscribe(...args);
      await gate;
      return result;
    };
    const ready = rooms.ready(call, 'controller');
    await vi.waitFor(() => expect(media.subscriptions).toHaveLength(2));
    active = false;
    await rooms.end(call.id);
    release();
    await ready;
    expect(saved.has(call.id)).toBe(false);
    expect(sent.some(each => each.msg.type === 'voice:subscribe')).toBe(false);
  });

  it('handles both sides publishing at the same moment', async () => {
    await Promise.all([rooms.publish(call, 'pilot', offer, '0'), rooms.publish(call, 'controller', offer, '0')]);
    expect(saved.get('call')).toMatchObject({
      pilot: { sessionId: 'session-1' },
      controller: { sessionId: 'session-2' },
    });
  });

  it('forgets a call when it ends', async () => {
    await bothPublished();
    await rooms.end('call');
    expect(saved.has('call')).toBe(false);
  });

  it('never logs session descriptions', async () => {
    const log = vi.mocked(console.log);
    media.publishError = new Error('sdp: v=0 secret');
    await rooms.publish(call, 'pilot', offer, '0');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });
});
