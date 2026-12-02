/** How a call's audio travels: through the Realtime media server, or directly between the two browsers. */
export type VoiceTransport = 'sfu' | 'p2p';

export interface Call {
  id: string;
  pilotConnectionId: string;
  /** Caller ID. Set by the server from the pilot's login, never from client data. */
  pilotCid: string;
  /** @deprecated Always `CID <pilotCid>`. Only kept for older controller screens. */
  pilotCallsign: string;
  controllerId: string;
  controllerConnectionId: string;
  status: 'ringing' | 'active' | 'ended';
  createdAt: number;
  /** Chosen by the server when the call is answered. Missing means 'p2p'. */
  voice?: VoiceTransport;
}

export interface CallInitiation {
  controllerId: string;
  /** @deprecated Sent by older clients and ignored. */
  pilotCallsign?: string;
}
