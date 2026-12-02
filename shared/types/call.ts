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
}

export interface CallInitiation {
  controllerId: string;
  /** @deprecated Sent by older clients and ignored. */
  pilotCallsign?: string;
}
