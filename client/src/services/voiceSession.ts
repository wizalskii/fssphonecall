import type {
  ClientMessage, ICECandidateData, VoiceDescription, VoiceTransport, WebRTCSignal,
} from '@fssphone/shared';

const activePeers = new Set<RTCPeerConnection>();
export async function diagnostics() {
  return Promise.all([...activePeers].map(async pc => {
    const stats = await pc.getStats();
    let latency = '–', loss = '–';
    stats.forEach(report => {
      if (report.type === 'candidate-pair' && report.nominated && report.currentRoundTripTime != null)
        latency = Math.round(report.currentRoundTripTime * 1000) + ' ms';
      if (report.type === 'inbound-rtp' && report.packetsReceived > 0 && report.packetsLost != null) {
        const lost = Math.max(0, report.packetsLost);
        loss = (100 * lost / (lost + report.packetsReceived)).toFixed(1) + '% loss';
      }
    });
    return [pc.connectionState, latency, loss].join(' · ');
  }));
}

const CONNECT_TIMEOUT_MS = 30_000;
/** The media server needs our network routes inside the offer, so wait briefly for the browser to find them. */
const GATHER_TIMEOUT_MS = 2_000;

/** Relay credentials only. This never opens the microphone or a peer connection. */
export function requestRoutes(getServers: () => Promise<RTCIceServer[]>) {
  return { requestedAt: Date.now(), servers: getServers().catch(() => []) };
}

type DirectSignal = 'webrtc:offer' | 'webrtc:answer' | 'webrtc:ice-candidate';
type MediaServerSignal = 'voice:published' | 'voice:subscribe';
type SignalType = DirectSignal | MediaServerSignal;
type SignalPayload = WebRTCSignal | ICECandidateData | VoiceDescription;

export interface VoiceSessionOptions {
  isInitiator: boolean;
  openMicrophone: () => Promise<MediaStream>;
  getIceServers: () => Promise<RTCIceServer[]>;
  getConnectionId: () => string | null;
  send: (msg: ClientMessage) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onFailed: () => void;
}

/** Resolves once the browser has listed its network routes, or after the timeout. */
function waitForRoutes(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

/**
 * The audio for one call attempt. Make a new one for every call.
 *
 * The server picks how audio travels when the call is answered: through the media
 * server ('sfu'), or directly between the two browsers ('p2p').
 *
 * Once close() runs, this session can't turn the mic on or reopen the connection.
 * Every step that waits checks `closed` afterward, because the call can end while
 * the browser is still asking for mic permission or setting up the connection.
 */
export class VoiceSession {
  private closed = false;
  private muted = false;
  private held = false;
  private live = false;
  private replacing: MediaStream | null = null;
  private stream: MediaStream | null = null;
  // The Worker issues five-minute TURN credentials. Refresh after long permission prompts.
  private routes?: ReturnType<typeof requestRoutes>;
  private pc: RTCPeerConnection | null = null;
  private callId: string | null = null;
  private remoteId: string | null = null;
  private transport: VoiceTransport = 'p2p';
  private earlySignals: Array<{ type: SignalType; payload: SignalPayload }> = [];
  private earlyCandidates: RTCIceCandidateInit[] = [];
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  /** Media server only: we've told the server our mic is flowing. */
  private announced = false;
  /** Media server only: the other side's audio has been attached. */
  private hearing = false;
  private reported = false;

  constructor(private readonly options: VoiceSessionOptions) {}

  /** Opens the mic but keeps it silent. Returns false if the call ended while waiting. */
  async prepareMicrophone(prefetched?: ReturnType<typeof requestRoutes>): Promise<boolean> {
    if (this.closed) return false;
    // Overlap the credential request with mic permission and ringing. No peer or audio yet.
    this.routes = prefetched ?? requestRoutes(this.options.getIceServers);
    const stream = await this.options.openMicrophone();
    stream.getAudioTracks().forEach(track => { track.enabled = false; });
    if (this.closed) {
      stream.getTracks().forEach(track => track.stop());
      return false;
    }
    this.stream = stream;
    this.watchMic(stream);
    return true;
  }

  /** Connects the audio. Only call this once the other side has answered. */
  async start(remoteId: string, callId: string, transport: VoiceTransport = 'p2p'): Promise<void> {
    if (this.closed || this.callId) return;
    this.callId = callId;
    this.remoteId = remoteId;
    this.transport = transport;
    this.connectTimer = setTimeout(() => this.fail(), CONNECT_TIMEOUT_MS);

    try {
      if (!this.stream) throw new Error('Microphone is not ready');
      const routes = this.routes;
      const iceServers = routes && Date.now() - routes.requestedAt < 240_000
        ? await routes.servers
        : await this.options.getIceServers();
      if (this.closed) return;

      if (transport === 'sfu') await this.startThroughMediaServer(iceServers, this.stream);
      else await this.startDirect(iceServers, this.stream);
      if (this.closed) return;

      for (const signal of this.earlySignals.splice(0)) {
        await this.processSignal(signal.type, signal.payload);
      }
    } catch (err) {
      console.error('Could not set up call audio:', err);
      this.fail();
    }
  }

  async handleSignal(type: SignalType, payload: SignalPayload): Promise<void> {
    if (this.closed) return;
    if (!this.pc) {
      this.earlySignals.push({ type, payload });
      return;
    }
    try {
      await this.processSignal(type, payload);
    } catch (err) {
      console.error('Could not process call audio setup:', err);
      this.fail();
    }
  }

  /** The server couldn't connect this call's audio. */
  handleServerFailure(callId: string): void {
    if (callId === this.callId) this.fail();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMute();
  }

  /** On hold, the mic is off whatever the mute setting is. The connection stays up. */
  setHeld(held: boolean): void {
    this.held = held;
    this.applyMute();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.replacing?.getTracks().forEach(t => t.stop());
    this.replacing = null;
    this.live = false;
    this.clearConnectTimer();
    this.stream?.getTracks().forEach(track => {
      track.enabled = false;
      track.stop();
    });
    this.stream = null;
    this.routes = undefined;
    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      activePeers.delete(this.pc);
      this.pc = null;
    }
    this.earlySignals = [];
    this.earlyCandidates = [];
  }

  /** Browser to browser: the two sides exchange an offer, an answer and network routes. */
  private async startDirect(iceServers: RTCIceServer[], stream: MediaStream): Promise<void> {
    const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 10 });
    this.pc = pc;
    activePeers.add(pc);
    pc.ontrack = (event) => {
      if (!this.closed) this.options.onRemoteStream(event.streams[0]);
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignal('webrtc:ice-candidate', { candidate: event.candidate.toJSON() });
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'connected') {
        this.clearConnectTimer();
        this.options.onConnected();
      } else if (pc.connectionState === 'failed') {
        this.fail();
      }
    };
    for (const track of stream.getTracks()) pc.addTrack(track, stream);

    this.live = true;
    this.applyMute();

    if (this.options.isInitiator) {
      const offer = await pc.createOffer();
      if (this.closed) return;
      await pc.setLocalDescription(offer);
      if (this.closed) return;
      this.sendSignal('webrtc:offer', { sdp: { type: offer.type, sdp: offer.sdp } });
    }
  }

  /**
   * Through the media server: send our mic, tell the server once it's flowing,
   * then answer the server's offer of the other side's audio.
   */
  private async startThroughMediaServer(iceServers: RTCIceServer[], stream: MediaStream): Promise<void> {
    const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
    this.pc = pc;
    activePeers.add(pc);
    pc.ontrack = (event) => {
      if (this.closed) return;
      this.options.onRemoteStream(event.streams[0] ?? new MediaStream([event.track]));
      this.hearing = true;
      this.reportConnected(pc);
    };
    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'connected') {
        this.announceReady();
        this.reportConnected(pc);
      } else if (pc.connectionState === 'failed') {
        this.fail();
      }
    };
    const [mic] = stream.getAudioTracks();
    if (!mic) throw new Error('Microphone is not ready');
    const transceiver = pc.addTransceiver(mic, { direction: 'sendonly', streams: [stream] });

    this.live = true;
    this.applyMute();

    const description = await pc.createOffer();
    if (this.closed) return;
    await pc.setLocalDescription(description);
    if (this.closed) return;
    await waitForRoutes(pc, GATHER_TIMEOUT_MS);
    if (this.closed) return;

    const offer = pc.localDescription;
    if (!offer?.sdp || transceiver.mid === null) throw new Error('Could not describe the microphone');
    this.sendVoice({
      type: 'voice:publish',
      payload: { callId: this.callId!, sdp: { type: offer.type, sdp: offer.sdp }, mid: transceiver.mid },
    });
  }

  private async processSignal(type: SignalType, payload: SignalPayload): Promise<void> {
    if (type === 'voice:published' || type === 'voice:subscribe') {
      await this.processMediaServerSignal(type, payload as VoiceDescription);
    } else {
      await this.processDirectSignal(type, payload as WebRTCSignal | ICECandidateData);
    }
  }

  private async processMediaServerSignal(type: MediaServerSignal, payload: VoiceDescription): Promise<void> {
    const pc = this.pc;
    if (!pc || this.transport !== 'sfu' || payload.callId !== this.callId) return;

    await pc.setRemoteDescription(payload.sdp as RTCSessionDescriptionInit);
    if (this.closed || type === 'voice:published') return;

    const answer = await pc.createAnswer();
    if (this.closed) return;
    await pc.setLocalDescription(answer);
    if (this.closed) return;
    this.sendVoice({ type: 'voice:answer', payload: { callId: payload.callId, sdp: { type: answer.type, sdp: answer.sdp } } });
  }

  private async processDirectSignal(type: DirectSignal, payload: WebRTCSignal | ICECandidateData): Promise<void> {
    const pc = this.pc;
    if (!pc || this.transport !== 'p2p' || payload.callId !== this.callId || payload.from !== this.remoteId) return;

    if (type === 'webrtc:ice-candidate') {
      const { candidate } = payload as ICECandidateData;
      if (pc.remoteDescription) await this.addCandidate(pc, candidate);
      else this.earlyCandidates.push(candidate);
      return;
    }

    await pc.setRemoteDescription((payload as WebRTCSignal).sdp as RTCSessionDescriptionInit);
    if (this.closed) return;

    if (type === 'webrtc:offer') {
      const answer = await pc.createAnswer();
      if (this.closed) return;
      await pc.setLocalDescription(answer);
      if (this.closed) return;
      this.sendSignal('webrtc:answer', { sdp: { type: answer.type, sdp: answer.sdp } });
    }

    for (const candidate of this.earlyCandidates.splice(0)) await this.addCandidate(pc, candidate);
  }

  private async addCandidate(pc: RTCPeerConnection, candidate: RTCIceCandidateInit): Promise<void> {
    try {
      await pc.addIceCandidate(candidate);
    } catch (err) {
      // One bad network route doesn't mean the call has failed
      if (!this.closed) console.warn('Skipped a network route:', err);
    }
  }

  private sendSignal(type: DirectSignal, body: { sdp: WebRTCSignal['sdp'] } | { candidate: ICECandidateData['candidate'] }): void {
    const from = this.options.getConnectionId();
    if (this.closed || !from || !this.callId || !this.remoteId) return;
    const payload = { callId: this.callId, from, to: this.remoteId, ...body };
    this.options.send({ type, payload } as ClientMessage);
  }

  private sendVoice(msg: ClientMessage): void {
    if (!this.closed) this.options.send(msg);
  }

  /** Tells the server our mic is reaching the media server, so the other side can be given it. */
  private announceReady(): void {
    if (this.announced || !this.callId) return;
    this.announced = true;
    this.sendVoice({ type: 'voice:ready', payload: { callId: this.callId } });
  }

  /** The call counts as connected once we're connected and the other side's audio is attached. */
  private reportConnected(pc: RTCPeerConnection): void {
    if (this.reported || !this.hearing || pc.connectionState !== 'connected') return;
    this.reported = true;
    this.clearConnectTimer();
    this.options.onConnected();
  }

  private watchMic(stream: MediaStream) {
    const track = stream.getAudioTracks()[0];
    track?.addEventListener?.('ended', () => {
      if (this.closed || this.stream !== stream) return;
      const sender = this.pc?.getSenders().find(s => s.track === track);
      if (!sender || !this.live) return this.fail();
      void this.recover(stream, sender);
    }, { once: true });
  }

  private async recover(previous: MediaStream, sender: RTCRtpSender) {
    let replacement: MediaStream | undefined;
    try {
      replacement = await this.options.openMicrophone();
      replacement.getTracks().forEach(track => { track.enabled = false; });
      if (this.closed || previous !== this.stream) return;
      const [track] = replacement.getAudioTracks();
      if (!track) throw new Error('No replacement microphone');
      this.replacing = replacement;
      await sender.replaceTrack(track);
      if (this.closed || previous !== this.stream) return;
      if (track.readyState === 'ended') throw new Error('Replacement microphone disconnected');
      this.stream = replacement;
      replacement = undefined;
      previous.getTracks().forEach(t => t.stop());
      this.watchMic(this.stream);
      this.applyMute();
    } catch {
      if (this.stream === previous) this.fail();
    } finally {
      this.replacing = null;
      replacement?.getTracks().forEach(t => t.stop());
    }
  }

  private applyMute(): void {
    const enabled = this.live && !this.muted && !this.held;
    this.stream?.getAudioTracks().forEach(track => { track.enabled = enabled; });
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private fail(): void {
    if (this.closed) return;
    this.close();
    this.options.onFailed();
  }
}
