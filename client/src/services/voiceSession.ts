import type { ClientMessage, ICECandidateData, WebRTCSignal } from '@fssphone/shared';

const CONNECT_TIMEOUT_MS = 30_000;

type SignalType = 'webrtc:offer' | 'webrtc:answer' | 'webrtc:ice-candidate';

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

/**
 * The audio for one call attempt. Make a new one for every call.
 *
 * Once close() runs, this session can't turn the mic on or reopen the connection.
 * Every step that waits checks `closed` afterward, because the call can end while
 * the browser is still asking for mic permission or setting up the connection.
 */
export class VoiceSession {
  private closed = false;
  private muted = false;
  private live = false;
  private stream: MediaStream | null = null;
  private pc: RTCPeerConnection | null = null;
  private callId: string | null = null;
  private remoteId: string | null = null;
  private earlySignals: Array<{ type: SignalType; payload: WebRTCSignal | ICECandidateData }> = [];
  private earlyCandidates: RTCIceCandidateInit[] = [];
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: VoiceSessionOptions) {}

  /** Opens the mic but keeps it silent. Returns false if the call ended while waiting. */
  async prepareMicrophone(): Promise<boolean> {
    const stream = await this.options.openMicrophone();
    stream.getAudioTracks().forEach(track => { track.enabled = false; });
    if (this.closed) {
      stream.getTracks().forEach(track => track.stop());
      return false;
    }
    this.stream = stream;
    return true;
  }

  /** Connects the audio. Only call this once the other side has answered. */
  async start(remoteId: string, callId: string): Promise<void> {
    if (this.closed || this.callId) return;
    this.callId = callId;
    this.remoteId = remoteId;
    this.connectTimer = setTimeout(() => this.fail(), CONNECT_TIMEOUT_MS);

    try {
      if (!this.stream) throw new Error('Microphone is not ready');
      const iceServers = await this.options.getIceServers();
      if (this.closed) return;

      const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 10 });
      this.pc = pc;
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
      for (const track of this.stream.getTracks()) pc.addTrack(track, this.stream);

      this.live = true;
      this.applyMute();

      if (this.options.isInitiator) {
        const offer = await pc.createOffer();
        if (this.closed) return;
        await pc.setLocalDescription(offer);
        if (this.closed) return;
        this.sendSignal('webrtc:offer', { sdp: { type: offer.type, sdp: offer.sdp } });
      }

      for (const signal of this.earlySignals.splice(0)) {
        await this.processSignal(signal.type, signal.payload);
      }
    } catch (err) {
      console.error('Could not set up call audio:', err);
      this.fail();
    }
  }

  async handleSignal(type: SignalType, payload: WebRTCSignal | ICECandidateData): Promise<void> {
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

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMute();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.live = false;
    this.clearConnectTimer();
    this.stream?.getTracks().forEach(track => {
      track.enabled = false;
      track.stop();
    });
    this.stream = null;
    if (this.pc) {
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.onconnectionstatechange = null;
      this.pc.close();
      this.pc = null;
    }
    this.earlySignals = [];
    this.earlyCandidates = [];
  }

  private async processSignal(type: SignalType, payload: WebRTCSignal | ICECandidateData): Promise<void> {
    const pc = this.pc;
    if (!pc || payload.callId !== this.callId || payload.from !== this.remoteId) return;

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

  private sendSignal(type: SignalType, body: { sdp: WebRTCSignal['sdp'] } | { candidate: ICECandidateData['candidate'] }): void {
    const from = this.options.getConnectionId();
    if (this.closed || !from || !this.callId || !this.remoteId) return;
    const payload = { callId: this.callId, from, to: this.remoteId, ...body };
    this.options.send({ type, payload } as ClientMessage);
  }

  private applyMute(): void {
    const enabled = this.live && !this.muted;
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
