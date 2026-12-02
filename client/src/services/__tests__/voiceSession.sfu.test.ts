import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '@fssphone/shared';
import { VoiceSession, type VoiceSessionOptions } from '../voiceSession';

function fakeMic() {
  const track = { enabled: true, stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  return { track, stream };
}

type TrackEvent = { streams: unknown[]; track: unknown };

class FakePeer {
  static all: FakePeer[] = [];
  static gathering: 'new' | 'complete' = 'complete';
  connectionState = 'new';
  iceGatheringState: string = FakePeer.gathering;
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescriptions: Array<{ type: string }> = [];
  transceivers: Array<{ direction?: string }> = [];
  closed = false;
  ontrack: ((event: TrackEvent) => void) | null = null;
  onicecandidate: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  constructor(readonly config: RTCConfiguration) { FakePeer.all.push(this); }
  addTransceiver(_track: unknown, init: { direction?: string }) {
    this.transceivers.push(init);
    return { mid: '0' };
  }
  async createOffer() { return { type: 'offer', sdp: 'mic-offer' }; }
  async createAnswer() { return { type: 'answer', sdp: 'listen-answer' }; }
  async setLocalDescription(description: { type: string; sdp: string }) { this.localDescription = description; }
  async setRemoteDescription(description: { type: string }) { this.remoteDescriptions.push(description); }
  addEventListener() {}
  removeEventListener() {}
  close() { this.closed = true; }
  become(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
  hear() {
    this.ontrack?.({ streams: [{ id: 'their-audio' }], track: {} });
  }
}

describe('VoiceSession through the media server', () => {
  let mic: ReturnType<typeof fakeMic>;
  let sent: ClientMessage[];
  let heard: unknown[];
  let onFailed: ReturnType<typeof vi.fn<() => void>>;
  let onConnected: ReturnType<typeof vi.fn<() => void>>;

  const create = (overrides: Partial<VoiceSessionOptions> = {}) => new VoiceSession({
    isInitiator: true,
    openMicrophone: async () => mic.stream,
    getIceServers: async () => [],
    getConnectionId: () => 'me',
    send: msg => { sent.push(msg); },
    onRemoteStream: stream => { heard.push(stream); },
    onConnected,
    onFailed,
    ...overrides,
  });

  const started = async (overrides: Partial<VoiceSessionOptions> = {}) => {
    const session = create(overrides);
    await session.prepareMicrophone();
    await session.start('them', 'call', 'sfu');
    return { session, peer: FakePeer.all[0] };
  };

  beforeEach(() => {
    mic = fakeMic();
    sent = [];
    heard = [];
    onFailed = vi.fn<() => void>();
    onConnected = vi.fn<() => void>();
    FakePeer.all = [];
    FakePeer.gathering = 'complete';
    vi.stubGlobal('RTCPeerConnection', FakePeer);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends only the microphone to the server, never to the other browser', async () => {
    const { peer } = await started();
    expect(peer.transceivers).toEqual([expect.objectContaining({ direction: 'sendonly' })]);
    expect(sent).toEqual([
      { type: 'voice:publish', payload: { callId: 'call', sdp: { type: 'offer', sdp: 'mic-offer' }, mid: '0' } },
    ]);
    expect(mic.track.enabled).toBe(true);
  });

  it('announces the mic once connected, and only once', async () => {
    const { session, peer } = await started();
    await session.handleSignal('voice:published', { callId: 'call', sdp: { type: 'answer', sdp: 'a' } });
    expect(peer.remoteDescriptions).toEqual([{ type: 'answer', sdp: 'a' }]);
    peer.become('connected');
    peer.become('connected');
    expect(sent.filter(msg => msg.type === 'voice:ready')).toEqual([
      { type: 'voice:ready', payload: { callId: 'call' } },
    ]);
    expect(onConnected).not.toHaveBeenCalled();
  });

  it('answers the offer of the other side\'s audio and then counts as connected', async () => {
    const { session, peer } = await started();
    await session.handleSignal('voice:published', { callId: 'call', sdp: { type: 'answer', sdp: 'a' } });
    peer.become('connected');
    await session.handleSignal('voice:subscribe', { callId: 'call', sdp: { type: 'offer', sdp: 'theirs' } });
    expect(sent[sent.length - 1]).toEqual({
      type: 'voice:answer', payload: { callId: 'call', sdp: { type: 'answer', sdp: 'listen-answer' } },
    });
    peer.hear();
    expect(heard).toEqual([{ id: 'their-audio' }]);
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it('ignores setup messages for another call', async () => {
    const { session, peer } = await started();
    await session.handleSignal('voice:subscribe', { callId: 'other', sdp: { type: 'offer', sdp: 'x' } });
    expect(peer.remoteDescriptions).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it('ignores browser-to-browser messages on a media-server call', async () => {
    const { session, peer } = await started();
    await session.handleSignal('webrtc:offer', { callId: 'call', from: 'them', to: 'me', sdp: { type: 'offer', sdp: 'x' } });
    expect(peer.remoteDescriptions).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it('gives up waiting for network routes after two seconds', async () => {
    vi.useFakeTimers();
    FakePeer.gathering = 'new';
    const session = create();
    await session.prepareMicrophone();
    const starting = session.start('them', 'call', 'sfu');
    await vi.advanceTimersByTimeAsync(1_999);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await starting;
    expect(sent.map(msg => msg.type)).toEqual(['voice:publish']);
  });

  it('sends nothing if the call ends while waiting for network routes', async () => {
    vi.useFakeTimers();
    FakePeer.gathering = 'new';
    const session = create();
    await session.prepareMicrophone();
    const starting = session.start('them', 'call', 'sfu');
    await vi.advanceTimersByTimeAsync(500);
    session.close();
    await vi.advanceTimersByTimeAsync(2_000);
    await starting;
    expect(sent).toEqual([]);
    expect(mic.track).toMatchObject({ enabled: false, stopped: true });
  });

  it('fails the call when the server reports a failure for it', async () => {
    const { session, peer } = await started();
    session.handleServerFailure('other');
    expect(onFailed).not.toHaveBeenCalled();
    session.handleServerFailure('call');
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(peer.closed).toBe(true);
    expect(mic.track).toMatchObject({ enabled: false, stopped: true });
  });

  it('fails the call when the connection to the media server fails', async () => {
    const { peer } = await started();
    peer.become('failed');
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(mic.track).toMatchObject({ enabled: false, stopped: true });
  });

  it('turns the mic off on hold, whatever the mute setting', async () => {
    const { session } = await started();
    expect(mic.track.enabled).toBe(true);
    session.setHeld(true);
    expect(mic.track.enabled).toBe(false);
    session.setMuted(false);
    expect(mic.track.enabled).toBe(false);
    session.setHeld(false);
    expect(mic.track.enabled).toBe(true);
    session.setMuted(true);
    session.setHeld(true);
    session.setHeld(false);
    expect(mic.track.enabled).toBe(false);
  });

  it('does nothing after the call ends', async () => {
    const { session, peer } = await started();
    session.close();
    await session.handleSignal('voice:subscribe', { callId: 'call', sdp: { type: 'offer', sdp: 'late' } });
    peer.become('connected');
    expect(sent).toHaveLength(1);
    expect(onConnected).not.toHaveBeenCalled();
  });
});
