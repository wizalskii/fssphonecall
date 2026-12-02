import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketService, newClientId, retryDelay } from '../socketService';

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  sent: string[] = [];
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = 3; }
  receive(data: string) { this.onmessage?.({ data }); }
  welcome(id = 'conn') { this.receive(JSON.stringify({ type: 'welcome', payload: { connectionId: id } })); }
  drop() { this.readyState = 3; this.onclose?.({ code: 1006 }); }
}

const ticket = () => ({ ok: true, status: 200, json: async () => ({ ticket: 't' }) });
const latest = () => FakeSocket.all[FakeSocket.all.length - 1];
const hangup = { type: 'call:hangup', payload: { callId: 'a' } } as const;

describe('retryDelay', () => {
  it('doubles up to 30 seconds and never goes below half of that', () => {
    expect([0, 1, 2, 3].map(n => retryDelay(n, () => 1))).toEqual([500, 1000, 2000, 4000]);
    expect(retryDelay(50, () => 1)).toBe(30_000);
    expect(retryDelay(50, () => 0)).toBe(15_000);
  });
});

describe('WebSocketService', () => {
  let service: WebSocketService;
  let fetchMock: ReturnType<typeof vi.fn>;
  let changes: boolean[];

  const connect = async () => {
    service.connect('login');
    await vi.advanceTimersByTimeAsync(0);
    latest().welcome();
    latest().receive('pong');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    FakeSocket.all = [];
    fetchMock = vi.fn(async () => ticket());
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('fetch', fetchMock);
    service = new WebSocketService();
    changes = [];
    service.onConnectionChange(connected => changes.push(connected));
  });

  afterEach(() => {
    service.disconnect();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is connected only after the welcome', async () => {
    service.connect('login');
    await vi.advanceTimersByTimeAsync(0);
    expect(service.isConnected).toBe(false);
    expect(service.send(hangup)).toBe(false);
    latest().welcome('me');
    expect(service.connectionId).toBe('me');
    expect(service.send(hangup)).toBe(true);
    expect(changes).toEqual([true]);
  });

  it('keeps an idle connection open with pings', async () => {
    await connect();
    const socket = latest();
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(25_000);
      socket.receive('pong');
    }
    expect(socket.sent.filter(m => m === 'ping')).toHaveLength(5);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('replaces a connection that stops responding, using the same page ID', async () => {
    await connect();
    await vi.advanceTimersByTimeAsync(35_000);
    expect(changes).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.all).toHaveLength(2);
    const ids = FakeSocket.all.map(s => new URL(s.url).searchParams.get('client'));
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
  });

  it('finds a dead connection within 10 seconds of sending', async () => {
    await connect();
    await vi.advanceTimersByTimeAsync(6_000);
    service.send(hangup);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(changes).toEqual([true, false]);
  });

  it('slows down while the server is unavailable', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503 }));
    service.connect('login');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock.mock.calls.length).toBeLessThan(12);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(5);
  });

  it('also slows down if connections open and then drop right away', async () => {
    service.connect('login');
    for (let i = 0; i < 600; i++) {
      await vi.advanceTimersByTimeAsync(100);
      if (latest().readyState === 1) { latest().welcome(); latest().drop(); }
    }
    expect(FakeSocket.all.length).toBeLessThan(12);
  });

  it('retries quickly again after a stable connection', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 503 }));
    service.connect('login');
    await vi.advanceTimersByTimeAsync(20_000);
    fetchMock.mockImplementation(async () => ticket());
    // Welcome it as soon as it opens, because the client gives up after 10 seconds
    while (FakeSocket.all.length === 0) await vi.advanceTimersByTimeAsync(100);
    latest().welcome();
    latest().receive('pong');
    await vi.advanceTimersByTimeAsync(10_000);
    const count = FakeSocket.all.length;
    latest().drop();
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeSocket.all).toHaveLength(count + 1);
  });

  it('stops and asks for sign-in when the login has expired', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 401 }));
    const expired = vi.fn();
    service.onSessionExpired(expired);
    service.connect('old-login');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(expired).toHaveBeenCalledOnce();
  });

  it('does not connect if the user signs out while waiting for a ticket', async () => {
    service.connect('login');
    service.disconnect();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.all).toHaveLength(0);
  });

  it('uses the new login if it changes while connecting', async () => {
    service.connect('first');
    service.connect('second');
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.all).toHaveLength(1);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer second');
  });

  it('gives up on a connection that never gets a welcome, then retries', async () => {
    service.connect('login');
    await vi.advanceTimersByTimeAsync(11_000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.all[0].readyState).toBe(3);
  });

  it('gives up on a ticket request that never finishes', async () => {
    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    service.connect('login');
    await vi.advanceTimersByTimeAsync(11_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe('newClientId', () => {
  const getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
    if (array instanceof Uint8Array) array.fill(0xab);
    return array;
  };

  it('uses randomUUID when the browser has it', () => {
    expect(newClientId({ randomUUID: () => 'uuid', getRandomValues })).toBe('uuid');
  });

  it('falls back to random bytes on pages without randomUUID', () => {
    expect(newClientId({ getRandomValues })).toBe('ab'.repeat(16));
  });
});
