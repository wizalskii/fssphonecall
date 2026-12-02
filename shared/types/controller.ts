/** A signed-on position. Sent to every connected user, so it must never include a real name. */
export interface Controller {
  id: string;
  cid: string;
  callsign: string;
  status: 'online' | 'busy';
  connectionId: string;
  /** ZLC center sectors this position is signed on to. Empty for positions that aren't center sectors. */
  sectors?: string[];
}

/** Longest position name a controller can sign on with. The desk phone and the server both enforce it. */
export const MAX_CALLSIGN_LENGTH = 40;

export interface ControllerRegistration {
  callsign: string;
  /** Sectors chosen by the controller. Left out, the server works them out from the position name. */
  sectors?: string[];
  /** @deprecated Sent by older clients and ignored. */
  frequency?: string;
}
