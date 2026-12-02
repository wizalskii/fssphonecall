import { CLOSE_BY_ADMIN, type ClientMessage, type ServerMessage, type Welcome } from '@fssphone/shared';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';

/** Covers the whole attempt: getting a ticket, opening the socket and the server's welcome. */
const CONNECT_TIMEOUT_MS = 10_000;
/** Browsers can slow this to about once a minute in background tabs. The server allows for that. */
const PING_INTERVAL_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
/** A connection must last this long before retries go back to being fast. */
const STABLE_MS = 10_000;
/** After sending, check the connection if nothing has arrived for this long. */
const QUIET_MS = 5_000;
const MIN_RETRY_MS = 500;
const MAX_RETRY_MS = 30_000;
const MIN_WAKE_GAP_MS = 2_000;

const TEST_CALLER_ID_KEY = 'fssphone_test_cid';

/** A caller ID saved for testing. Only used when the server allows it. */
export function getTestCallerId(): string {
  try {
    return localStorage.getItem(TEST_CALLER_ID_KEY) || '';
  } catch {
    return '';
  }
}

type MessageHandler = (payload: unknown) => void;
type Timer = ReturnType<typeof setTimeout>;

/** Doubles each time up to 30 seconds. The randomness stops everyone reconnecting at once after an outage. */
export function retryDelay(failures: number, random: () => number = Math.random): number {
  const longest = Math.min(MAX_RETRY_MS, MIN_RETRY_MS * 2 ** failures);
  return Math.round(longest * (0.5 + random() / 2));
}

/** crypto.randomUUID only exists on HTTPS and localhost, so fall back to random bytes elsewhere. */
export function newClientId(source: Pick<Crypto, 'getRandomValues'> & { randomUUID?: () => string } = crypto): string {
  if (typeof source.randomUUID === 'function') return source.randomUUID();
  const bytes = source.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export class WebSocketService {
  private ws: WebSocket | null = null;
  private listeners: Map<string, Set<MessageHandler>> = new Map();
  private token: string | null = null;
  private _connectionId: string | null = null;
  private _allowsTestCallerId = false;
  private connectListeners = new Set<(connected: boolean) => void>();
  private expiredListeners = new Set<() => void>();
  private blockedListeners = new Set<() => void>();

  /**
   * Identifies this page, so the server can replace its old connection right away
   * when it reconnects. It isn't a secret; the server also checks that the user matches.
   */
  private readonly clientId = newClientId();

  /** Changes whenever an attempt starts or ends. Work from an older attempt is ignored. */
  private attempt = 0;
  private failures = 0;
  private lastAttemptAt = 0;
  private lastMessageAt = 0;
  private abort: AbortController | null = null;
  private retryTimer: Timer | null = null;
  private connectTimer: Timer | null = null;
  private pingTimer: Timer | null = null;
  private pongTimer: Timer | null = null;
  private stableTimer: Timer | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('online', () => this.wake());
    window.addEventListener('offline', () => this.wake());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.wake();
    });
  }

  /** The server lets testers choose the caller ID that controllers see. */
  get allowsTestCallerId(): boolean {
    return this._allowsTestCallerId;
  }

  /** Saves a caller ID for testing, or clears it with an empty value, and tells the server. */
  setTestCallerId(cid: string): void {
    if (cid) localStorage.setItem(TEST_CALLER_ID_KEY, cid);
    else localStorage.removeItem(TEST_CALLER_ID_KEY);
    if (this._allowsTestCallerId) this.send({ type: 'test:caller-id', payload: { cid: cid || null } });
  }

  get connectionId(): string | null {
    return this._connectionId;
  }

  /** True once the server has welcomed this connection, not just when the socket opens. */
  get isConnected(): boolean {
    return this._connectionId !== null;
  }

  connect(token: string): void {
    if (this.token === token) return;
    this.reset();
    this.token = token;
    this.failures = 0;
    void this.open();
  }

  disconnect(): void {
    this.token = null;
    this.failures = 0;
    this.reset();
  }

  /**
   * Returns false if the message couldn't be sent. True doesn't guarantee delivery, so
   * if the connection has been quiet, this also checks that it still works.
   */
  send(msg: ClientMessage): boolean {
    if (!this.isConnected || this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    if (Date.now() - this.lastMessageAt > QUIET_MS) this.ping();
    return true;
  }

  on(type: string, handler: MessageHandler): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(handler);
  }

  off(type: string, handler?: MessageHandler): void {
    if (handler) {
      this.listeners.get(type)?.delete(handler);
    } else {
      this.listeners.delete(type);
    }
  }

  onConnectionChange(handler: (connected: boolean) => void): () => void {
    this.connectListeners.add(handler);
    return () => { this.connectListeners.delete(handler); };
  }

  /** Called when the server refuses this account. Retrying can't fix that either. */
  onBlocked(handler: () => void): () => void {
    this.blockedListeners.add(handler);
    return () => { this.blockedListeners.delete(handler); };
  }

  /** Called when the login is no longer valid. Retrying can't fix that, so the user must sign in again. */
  onSessionExpired(handler: () => void): () => void {
    this.expiredListeners.add(handler);
    return () => { this.expiredListeners.delete(handler); };
  }

  private async open(): Promise<void> {
    if (!this.token) return;
    this.reset();
    const attempt = this.attempt;
    const isOld = () => attempt !== this.attempt;
    const abort = new AbortController();
    this.abort = abort;
    this.lastAttemptAt = Date.now();
    this.connectTimer = setTimeout(() => this.lost(attempt), CONNECT_TIMEOUT_MS);

    let ticket: string;
    try {
      // Swap the login token for a short-lived, single-use ticket
      const res = await fetch(`${SERVER_URL}/ws-ticket`, {
        headers: { Authorization: `Bearer ${this.token}` },
        signal: abort.signal,
      });
      if (isOld()) return;
      if (res.status === 401) {
        this.disconnect();
        this.expiredListeners.forEach(listener => listener());
        return;
      }
      if (res.status === 403) {
        this.disconnect();
        this.blockedListeners.forEach(listener => listener());
        return;
      }
      if (!res.ok) throw new Error(`Ticket request failed (${res.status})`);
      ({ ticket } = await res.json() as { ticket: string });
    } catch {
      this.lost(attempt);
      return;
    }
    // The user may have signed out while waiting
    if (isOld()) return;

    // 'voice' tells the server this page can send call audio through the media server
    const query = new URLSearchParams({ ticket, client: this.clientId, voice: 'sfu' });
    const ws = new WebSocket(`${SERVER_URL.replace(/^http/, 'ws')}/ws?${query}`);
    this.ws = ws;
    ws.onmessage = (event) => { if (!isOld()) this.receive(event.data, attempt); };
    ws.onclose = (event) => {
      if (isOld()) return;
      // The code helps find the cause. Never log the URL, because it contains the ticket.
      console.info(`Phone connection closed (code ${event.code})`);
      if (event.code === CLOSE_BY_ADMIN) {
        // An admin ended this session. Reconnecting would undo that, so sign out instead.
        this.disconnect();
        this.expiredListeners.forEach(listener => listener());
        return;
      }
      this.lost(attempt);
    };
  }

  private receive(data: unknown, attempt: number): void {
    this.lastMessageAt = Date.now();
    this.pongTimer = clear(this.pongTimer);
    if (data === 'pong') return;

    let msg: ServerMessage;
    try {
      msg = JSON.parse(data as string);
    } catch {
      return;
    }

    if (msg.type === 'welcome') {
      const welcome = msg.payload as Welcome;
      this._connectionId = welcome.connectionId;
      this._allowsTestCallerId = Boolean(welcome.testCallerId);
      // The server forgets a chosen caller ID when the connection is replaced
      const testCid = getTestCallerId();
      if (this._allowsTestCallerId && testCid) {
        this.ws?.send(JSON.stringify({ type: 'test:caller-id', payload: { cid: testCid } }));
      }
      this.connectTimer = clear(this.connectTimer);
      this.stableTimer = setTimeout(() => { this.failures = 0; }, STABLE_MS);
      this.pingTimer = setInterval(() => this.ping(), PING_INTERVAL_MS);
      // Ping right away so the server knows this client sends pings
      this.ping();
      this.notifyConnect(true);
    }

    for (const handler of [...(this.listeners.get(msg.type) ?? [])]) {
      if (attempt !== this.attempt) return;
      handler(msg.payload);
    }
  }

  /** Any message counts as a reply. With no reply, the connection is dead even if it looks open. */
  private ping(): void {
    if (this.pongTimer || !this.ws) return;
    const attempt = this.attempt;
    if (this.ws.readyState !== WebSocket.OPEN) {
      this.lost(attempt);
      return;
    }
    this.ws.send('ping');
    this.pongTimer = setTimeout(() => {
      console.info('Phone connection stopped responding');
      this.lost(attempt);
    }, PONG_TIMEOUT_MS);
  }

  private lost(attempt: number): void {
    if (attempt !== this.attempt) return;
    this.reset();
    // A listener may have signed out or reconnected
    if (!this.token || this.retryTimer || this.abort) return;
    this.retryTimer = setTimeout(() => void this.open(), retryDelay(this.failures++));
  }

  /** The network or page just came back, so check the connection or retry now. */
  private wake(): void {
    if (this.isConnected) {
      this.ping();
    } else if (this.retryTimer && Date.now() - this.lastAttemptAt > MIN_WAKE_GAP_MS) {
      void this.open();
    }
  }

  /** Stops the current attempt and all its timers, and closes its socket. */
  private reset(): void {
    this.attempt++;
    this.abort?.abort();
    this.abort = null;
    this.retryTimer = clear(this.retryTimer);
    this.connectTimer = clear(this.connectTimer);
    this.pingTimer = clear(this.pingTimer);
    this.pongTimer = clear(this.pongTimer);
    this.stableTimer = clear(this.stableTimer);

    const { ws } = this;
    this.ws = null;
    if (ws) {
      ws.onmessage = null;
      ws.onclose = null;
      ws.close();
    }

    const wasConnected = this.isConnected;
    this._connectionId = null;
    if (wasConnected) this.notifyConnect(false);
  }

  private notifyConnect(connected: boolean): void {
    for (const handler of [...this.connectListeners]) {
      handler(connected);
    }
  }
}

function clear(timer: Timer | null): null {
  if (timer) clearTimeout(timer);
  return null;
}

export default new WebSocketService();
