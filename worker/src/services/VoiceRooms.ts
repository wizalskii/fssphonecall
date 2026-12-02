import type { Call, ServerMessage, SessionDescription } from '@fssphone/shared';
import type { MediaServer } from './RealtimeSfu';
import { SfuError } from './RealtimeSfu';

export type VoiceRole = 'pilot' | 'controller';

const ROLES: VoiceRole[] = ['pilot', 'controller'];
const SUBSCRIBE_TRIES = 5;
const SUBSCRIBE_RETRY_MS = 500;

interface Side {
  sessionId: string;
  trackName: string;
  /** Their browser is connected to the media server and sending audio. */
  ready: boolean;
  /** They've been sent the other side's audio. */
  subscribed: boolean;
}

/** Saved under `voice:<callId>` so a call survives the lobby going to sleep mid-setup. */
export type VoiceRoom = Partial<Record<VoiceRole, Side>>;

export interface VoiceStore {
  get(callId: string): Promise<VoiceRoom | undefined>;
  put(callId: string, room: VoiceRoom): Promise<void>;
  delete(callId: string): Promise<void>;
}

export interface VoiceRoomsOptions {
  media: MediaServer;
  store: VoiceStore;
  send: (connectionId: string, msg: ServerMessage) => void;
  /** The call can end while a media-server request is in flight. */
  isActive: (callId: string) => boolean;
  wait?: (ms: number) => Promise<void>;
}

const other = (role: VoiceRole): VoiceRole => (role === 'pilot' ? 'controller' : 'pilot');
const connectionOf = (call: Call, role: VoiceRole) =>
  role === 'pilot' ? call.pilotConnectionId : call.controllerConnectionId;

/** Which side of the call this connection is, or null if it isn't in the call. */
export function roleOf(call: Call, connectionId: string): VoiceRole | null {
  if (call.pilotConnectionId === connectionId) return 'pilot';
  if (call.controllerConnectionId === connectionId) return 'controller';
  return null;
}

/**
 * Connects the two sides of a call through the media server.
 *
 * Each side publishes its microphone, reports when it is connected, and is then
 * given the other side's audio. Browsers never choose a session or track: the
 * lobby decides who hears whom from the call record.
 */
export class VoiceRooms {
  /** One chain per call, because the media server needs changes to a session made one at a time. */
  private queues = new Map<string, Promise<void>>();
  private readonly wait: (ms: number) => Promise<void>;

  constructor(private readonly options: VoiceRoomsOptions) {
    this.wait = options.wait ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  publish(call: Call, role: VoiceRole, offer: SessionDescription, mid: string): Promise<void> {
    return this.run(call, async room => {
      if (room[role]) return; // one microphone per side
      const { media } = this.options;
      const sessionId = await media.createSession();
      const trackName = `${role}-mic`;
      const answer = await media.publish(sessionId, offer, mid, trackName);
      if (!this.options.isActive(call.id)) return;
      room[role] = { sessionId, trackName, ready: false, subscribed: false };
      await this.options.store.put(call.id, room);
      this.options.send(connectionOf(call, role), { type: 'voice:published', payload: { callId: call.id, sdp: answer } });
    });
  }

  ready(call: Call, role: VoiceRole): Promise<void> {
    return this.run(call, async room => {
      const side = room[role];
      if (!side || side.ready) return;
      side.ready = true;
      await this.options.store.put(call.id, room);
      if (!ROLES.every(each => room[each]?.ready)) return;
      for (const listener of ROLES) await this.subscribe(call, room, listener);
    });
  }

  answer(call: Call, role: VoiceRole, answer: SessionDescription): Promise<void> {
    return this.run(call, async room => {
      const side = room[role];
      if (!side?.subscribed) return;
      await this.options.media.complete(side.sessionId, answer);
    });
  }

  /** Forgets a call. The media server frees its sessions once the browsers disconnect. */
  async end(callId: string): Promise<void> {
    this.queues.delete(callId);
    await this.options.store.delete(callId);
  }

  private async subscribe(call: Call, room: VoiceRoom, listener: VoiceRole): Promise<void> {
    const mine = room[listener];
    const theirs = room[other(listener)];
    if (!mine || !theirs || mine.subscribed) return;

    for (let attempt = 1; ; attempt++) {
      try {
        const offer = await this.options.media.subscribe(mine.sessionId, theirs.sessionId, theirs.trackName);
        if (!this.options.isActive(call.id)) return;
        mine.subscribed = true;
        await this.options.store.put(call.id, room);
        this.options.send(connectionOf(call, listener), { type: 'voice:subscribe', payload: { callId: call.id, sdp: offer } });
        return;
      } catch (err) {
        // The other side's first audio packets may not have arrived yet
        const canRetry = err instanceof SfuError && err.retryable && attempt < SUBSCRIBE_TRIES;
        if (!canRetry) throw err;
        await this.wait(SUBSCRIBE_RETRY_MS);
        if (!this.options.isActive(call.id)) return;
      }
    }
  }

  /** Runs one step for a call after its earlier steps, and tells both sides if it fails. */
  private run(call: Call, step: (room: VoiceRoom) => Promise<void>): Promise<void> {
    const previous = this.queues.get(call.id) ?? Promise.resolve();
    const next = previous.then(async () => {
      if (!this.options.isActive(call.id)) return;
      try {
        await step((await this.options.store.get(call.id)) ?? {});
      } catch (err) {
        // Log the code only. Session descriptions hold network addresses.
        const code = err instanceof SfuError ? err.code : 'unexpected';
        console.log(JSON.stringify({ event: 'voice_failed', code }));
        if (!this.options.isActive(call.id)) return;
        const failed: ServerMessage = { type: 'voice:failed', payload: { callId: call.id } };
        for (const role of ROLES) this.options.send(connectionOf(call, role), failed);
      }
    });
    this.queues.set(call.id, next);
    void next.finally(() => {
      if (this.queues.get(call.id) === next) this.queues.delete(call.id);
    });
    return next;
  }
}
