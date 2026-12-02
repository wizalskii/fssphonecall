import type { Controller, ControllerRegistration } from './controller';
import type { Call, CallInitiation } from './call';

export interface WebRTCSignal {
  callId: string;
  from: string;
  to: string;
  sdp: { type: string; sdp?: string };
}

export interface ICECandidateData {
  callId: string;
  from: string;
  to: string;
  candidate: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null };
}

export interface SessionDescription {
  type: string;
  sdp?: string;
}

/** The caller's microphone offer for the media server. `mid` identifies the mic in the offer. */
export interface VoicePublish {
  callId: string;
  sdp: SessionDescription;
  mid: string;
}

export interface VoiceDescription {
  callId: string;
  sdp: SessionDescription;
}

export type ErrorCode =
  | 'busy' | 'unavailable' | 'call_failed' | 'registration_failed' | 'cooldown'
  /** The pilot isn't connected to VATSIM, or isn't in ZLC airspace. The message says which. */
  | 'not_eligible';

export interface ErrorPayload {
  message: string;
  code?: ErrorCode;
  /** With 'cooldown': seconds until the pilot can call again. */
  retryAfter?: number;
}

export interface Welcome {
  connectionId: string;
  /** The server lets testers choose their caller ID. */
  testCallerId?: boolean;
}

export interface WsMessage<T extends string = string, P = unknown> {
  type: T;
  payload?: P;
}

export type ClientMessage =
  | WsMessage<'controller:register', ControllerRegistration>
  | WsMessage<'controller:unregister'>
  | WsMessage<'call:initiate', CallInitiation>
  | WsMessage<'call:answer', { callId: string }>
  | WsMessage<'call:reject', { callId: string }>
  | WsMessage<'call:hangup', { callId: string }>
  | WsMessage<'call:hold', { callId: string }>
  | WsMessage<'call:resume', { callId: string }>
  /** A signed-on controller calls a pilot by CID. */
  | WsMessage<'call:dial', { cid: string }>
  /** The pilot's phone is open on this page and can ring. */
  | WsMessage<'phone:ready', { ready: boolean }>
  /** Test setting only: the caller ID to use for this connection, or null for the login's CID. */
  | WsMessage<'test:caller-id', { cid: string | null }>
  | WsMessage<'webrtc:offer', WebRTCSignal>
  | WsMessage<'webrtc:answer', WebRTCSignal>
  | WsMessage<'webrtc:ice-candidate', ICECandidateData>
  | WsMessage<'voice:publish', VoicePublish>
  | WsMessage<'voice:ready', { callId: string }>
  | WsMessage<'voice:answer', VoiceDescription>;

export type ServerMessage =
  | WsMessage<'controllers:list', Controller[]>
  | WsMessage<'controller:updated', Controller>
  | WsMessage<'controller:removed', { controllerId: string }>
  | WsMessage<'call:incoming', Call>
  | WsMessage<'call:ringing', Call>
  | WsMessage<'call:established', Call>
  | WsMessage<'call:held', Call>
  | WsMessage<'call:resumed', Call>
  | WsMessage<'call:ended', { callId: string; reason?: string }>
  | WsMessage<'webrtc:offer', WebRTCSignal>
  | WsMessage<'webrtc:answer', WebRTCSignal>
  | WsMessage<'webrtc:ice-candidate', ICECandidateData>
  | WsMessage<'voice:published', VoiceDescription>
  | WsMessage<'voice:subscribe', VoiceDescription>
  | WsMessage<'voice:failed', { callId: string }>
  | WsMessage<'error', ErrorPayload>
  | WsMessage<'welcome', Welcome>;
