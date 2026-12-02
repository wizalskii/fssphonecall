/** How long activity records are kept. */
export const LOG_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

export const MAX_BAN_REASON_LENGTH = 200;

/** WebSocket close code for a connection an admin ended. The page signs out instead of reconnecting. */
export const CLOSE_BY_ADMIN = 4004;

export type AuditEvent =
  | 'sign-on'
  | 'sign-off'
  | 'call'
  | 'callback'
  | 'answered'
  | 'declined'
  | 'ended'
  | 'kicked'
  | 'banned'
  | 'allowed'
  | 'disallowed'
  | 'unbanned';

/** One thing somebody did. Users are identified by CID only; names are never recorded. */
export interface AuditEntry {
  /** Storage key. Also the cursor for loading older entries. */
  id: string;
  at: number;
  event: AuditEvent;
  /** Who did it, by the CID they signed in with. */
  cid: string;
  /** The other person involved, by the CID they signed in with. */
  other?: string;
  /** The controller position involved. */
  position?: string;
  /** The caller ID a tester chose, when it differs from their login. */
  shownAs?: string;
  /** How long the call lasted, from when it started ringing. */
  seconds?: number;
  note?: string;
}

export interface Ban {
  cid: string;
  /** The admin who added it. */
  by: string;
  at: number;
  reason: string;
}

/** Someone an admin has allowed to sign on as a controller. */
export interface AllowedController {
  cid: string;
  /** The admin who added them. */
  by: string;
  at: number;
}

/** Who is connected right now. */
export interface AdminSnapshot {
  connections: {
    cid: string;
    rating: string;
    /** The position a controller is signed on as. */
    position?: string;
    /** The pilot phone is open. */
    phone: boolean;
    /** The caller ID a tester chose. */
    shownAs?: string;
  }[];
  calls: {
    id: string;
    pilot: string;
    controller: string;
    position: string;
    status: string;
    outbound: boolean;
    since: number;
  }[];
}
