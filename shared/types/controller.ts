/** A signed-on position. Sent to every connected user, so it must never include a real name. */
export interface Controller {
  id: string;
  cid: string;
  callsign: string;
  status: 'online' | 'busy';
  connectionId: string;
}

export interface ControllerRegistration {
  callsign: string;
  /** @deprecated Sent by older clients and ignored. */
  frequency?: string;
}
