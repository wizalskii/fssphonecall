/** How a call's audio travels: through the Realtime media server, or directly between the two browsers. */
export type VoiceTransport = 'sfu' | 'p2p';

/** How many calls a controller can have at once: one in progress and the rest on hold or ringing. */
export const MAX_LINES = 4;

/** 'inbound' is a pilot calling a controller. 'outbound' is a controller calling a pilot back. */
export type CallDirection = 'inbound' | 'outbound';

export interface Call {
  id: string;
  pilotConnectionId: string;
  /**
   * The pilot's CID. Set by the server from the pilot's login. When the server's test
   * setting is on, a tester can choose it instead, and `testCid` is then true.
   */
  pilotCid: string;
  /** True when `pilotCid` was chosen by a tester and isn't verified. */
  testCid?: boolean;
  /** @deprecated Always `CID <pilotCid>`. Only kept for older controller screens. */
  pilotCallsign: string;
  controllerId: string;
  controllerConnectionId: string;
  /** Missing means 'inbound'. */
  direction?: CallDirection;
  /** A controller has at most one 'active' call. The rest are 'held' or 'ringing'. */
  status: 'ringing' | 'active' | 'held' | 'ended';
  createdAt: number;
  /** Chosen by the server when the call is answered. Missing means 'p2p'. */
  voice?: VoiceTransport;
}

export interface CallInitiation {
  controllerId: string;
  /** @deprecated Sent by older clients and ignored. */
  pilotCallsign?: string;
}
