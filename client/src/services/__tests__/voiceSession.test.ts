import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '@fssphone/shared';
import { requestRoutes, VoiceSession, type VoiceSessionOptions } from '../voiceSession';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

function fakeMic() {
  const track = { enabled: true, stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  return { track, stream };
}

class FakePeer {
  static all: FakePeer[] = [];
  static offer: () => Promise<RTCSessionDescriptionInit> = async () => ({ type: 'offer', sdp: 'offer-sdp' });
  connectionState = 'new';
  remoteDescription: unknown = null;
  closed = false;
  candidates: unknown[] = [];
  ontrack: unknown = null;
  onicecandidate: unknown = null;
  onconnectionstatechange: (() => void) | null = null;
  constructor() { FakePeer.all.push(this); }
  addTrack() {}
  createOffer() { return FakePeer.offer(); }
  async createAnswer() { return { type: 'answer', sdp: 'answer-sdp' }; }
  async setLocalDescription() {}
  async setRemoteDescription(sdp: unknown) { this.remoteDescription = sdp; }
  async addIceCandidate(candidate: unknown) { this.candidates.push(candidate); }
  close() { this.closed = true; }
  become(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

describe('VoiceSession', () => {
  let mic: ReturnType<typeof fakeMic>;
  let sent: ClientMessage[];
  let onFailed: ReturnType<typeof vi.fn<() => void>>;
  let onConnected: ReturnType<typeof vi.fn<() => void>>;

  const create = (overrides: Partial<VoiceSessionOptions> = {}) => new VoiceSession({
    isInitiator: true,
    openMicrophone: async () => mic.stream,
    getIceServers: async () => [],
    getConnectionId: () => 'me',
    send: msg => { sent.push(msg); },
    onRemoteStream: () => {},
    onConnected,
    onFailed,
    ...overrides,
  });

  beforeEach(() => {
    mic = fakeMic();
    sent = [];
    onFailed = vi.fn<() => void>();
    onConnected = vi.fn<() => void>();
    FakePeer.all = [];
    FakePeer.offer = async () => ({ type: 'offer', sdp: 'offer-sdp' });
    vi.stubGlobal('RTCPeerConnection', FakePeer);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['mute','hold','close'])('keeps a replacement mic silent during %s', async mode => {
    const replacement = fakeMic();
    const prompt = deferred<MediaStream>();
    let disconnect!: () => void;
    Object.assign(mic.track, { addEventListener: (_: string, cb: () => void) => { disconnect = cb; } });
    const session = create({ openMicrophone: vi.fn().mockResolvedValueOnce(mic.stream).mockReturnValue(prompt.promise) });
    await session.prepareMicrophone();
    await session.start('them','call');
    const replaceTrack = vi.fn(async () => {});
    Object.assign(FakePeer.all[0], { getSenders: () => [{ track: mic.track, replaceTrack }] });
    disconnect();
    if (mode === 'mute') session.setMuted(true);
    if (mode === 'hold') session.setHeld(true);
    if (mode === 'close') session.close();
    prompt.resolve(replacement.stream);
    await prompt.promise;
    await Promise.resolve();
    expect(replacement.track.enabled).toBe(false);
    expect(replaceTrack).toHaveBeenCalledTimes(mode === 'close' ? 0 : 1);
    if (mode === 'close') expect(replacement.track.stopped).toBe(true);
    else {
      session.setHeld(false);
      session.setMuted(false);
      expect(replacement.track.enabled).toBe(true);
    }
    session.close();
    expect(replacement.track.stopped).toBe(true);
  });

  it('loads relay details during mic setup without starting audio or a peer', async () => {
    const prompt = deferred<MediaStream>();
    const getIceServers = vi.fn(async () => [{ urls: 'stun:example.org' }]);
    const session = create({ openMicrophone: () => prompt.promise, getIceServers });
    const opened = session.prepareMicrophone();
    expect(getIceServers).toHaveBeenCalledOnce();
    prompt.resolve(mic.stream);
    await opened;
    expect(mic.track.enabled).toBe(false);
    expect(FakePeer.all).toHaveLength(0);
    await session.start('them', 'call');
    expect(getIceServers).toHaveBeenCalledOnce();
    session.close();
  });

  it('uses the lookup from ringing without opening a microphone before Answer', async () => {
    const openMicrophone = vi.fn(async () => mic.stream);
    const getIceServers = vi.fn(async () => []);
    const session = create({ openMicrophone, getIceServers });
    const routes = requestRoutes(getIceServers);
    expect(openMicrophone).not.toHaveBeenCalled();
    await session.prepareMicrophone(routes);
    expect(mic.track.enabled).toBe(false);
    await session.start('them', 'call');
    expect(getIceServers).toHaveBeenCalledOnce();
    session.close();
  });

  it('refreshes credentials after a long permission prompt', async () => {
    vi.useFakeTimers();
    const getIceServers = vi.fn(async () => []);
    const session = create({ getIceServers });
    await session.prepareMicrophone();
    vi.advanceTimersByTime(300_000);
    await session.start('them', 'call');
    expect(getIceServers).toHaveBeenCalledTimes(2);
    session.close();
  });

  it('keeps the mic silent until the call is answered, then off after it ends', async () => {
    const session = create();
    expect(await session.prepareMicrophone()).toBe(true);
    expect(mic.track.enabled).toBe(false);
    await session.start('them', 'call');
    expect(mic.track.enabled).toBe(true);
    session.close();
    expect(mic.track).toMatchObject({ enabled: false, stopped: true });
    expect(FakePeer.all[0].closed).toBe(true);
  });

  it('turns off a mic that opens after the call ended', async () => {
    const prompt = deferred<MediaStream>();
    const session = create({ openMicrophone: () => prompt.promise });
    const result = session.prepareMicrophone();
    session.close();
    prompt.resolve(mic.stream);
    expect(await result).toBe(false);
    expect(mic.track).toMatchObject({ enabled: false, stopped: true });
  });

  it('never connects if the call ends while getting relay details', async () => {
    const relay = deferred<RTCIceServer[]>();
    const session = create({ getIceServers: () => relay.promise });
    await session.prepareMicrophone();
    const started = session.start('them', 'call');
    session.close();
    relay.resolve([]);
    await started;
    expect(FakePeer.all).toHaveLength(0);
    expect(mic.track).toMatchObject({ enabled: false, stopped: true });
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('sends nothing if the call ends while making the offer', async () => {
    const offer = deferred<RTCSessionDescriptionInit>();
    FakePeer.offer = () => offer.promise;
    const session = create();
    await session.prepareMicrophone();
    const started = session.start('them', 'call');
    await vi.waitFor(() => expect(FakePeer.all).toHaveLength(1));
    session.close();
    offer.resolve({ type: 'offer', sdp: 'late' });
    await started;
    expect(sent).toEqual([]);
    expect(FakePeer.all[0].closed).toBe(true);
  });

  it('mutes, unmutes, and cannot be unmuted before connecting or after ending', async () => {
    const session = create();
    await session.prepareMicrophone();
    session.setMuted(false);
    expect(mic.track.enabled).toBe(false);
    session.setMuted(true);
    await session.start('them', 'call');
    expect(mic.track.enabled).toBe(false);
    session.setMuted(false);
    expect(mic.track.enabled).toBe(true);
    session.close();
    session.setMuted(false);
    expect(mic.track.enabled).toBe(false);
  });

  it('answers an offer that arrived early and keeps its network routes', async () => {
    const session = create({ isInitiator: false });
    await session.prepareMicrophone();
    const base = { callId: 'call', from: 'them', to: 'me' };
    await session.handleSignal('webrtc:ice-candidate', { ...base, candidate: { candidate: 'route' } });
    await session.handleSignal('webrtc:offer', { ...base, sdp: { type: 'offer', sdp: 'x' } });
    await session.handleSignal('webrtc:offer', { ...base, callId: 'old', sdp: { type: 'offer', sdp: 'stale' } });
    await session.start('them', 'call');
    expect(FakePeer.all[0].remoteDescription).toEqual({ type: 'offer', sdp: 'x' });
    expect(FakePeer.all[0].candidates).toEqual([{ candidate: 'route' }]);
    expect(sent.map(m => m.type)).toEqual(['webrtc:answer']);
  });

  it('turns the mic off when the connection fails', async () => {
    const session = create();
    await session.prepareMicrophone();
    await session.start('them', 'call');
    FakePeer.all[0].become('failed');
    expect(onFailed).toHaveBeenCalledOnce();
    expect(mic.track.stopped).toBe(true);
  });

  it('gives up if audio never connects, but not once it has', async () => {
    vi.useFakeTimers();
    const stuck = create();
    await stuck.prepareMicrophone();
    await stuck.start('them', 'call');
    vi.advanceTimersByTime(30_000);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(mic.track.stopped).toBe(true);

    mic = fakeMic();
    const good = create();
    await good.prepareMicrophone();
    await good.start('them', 'call');
    FakePeer.all[1].become('connected');
    vi.advanceTimersByTime(60_000);
    expect(onConnected).toHaveBeenCalledOnce();
    expect(onFailed).toHaveBeenCalledOnce();
    expect(mic.track.stopped).toBe(false);
  });
});
