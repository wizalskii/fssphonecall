import { DurableObject } from 'cloudflare:workers';
import type { VatsimUser, Controller, ControllerRegistration, CallInitiation, Welcome } from '@fssphone/shared';
import type { ServerMessage, WebRTCSignal, ICECandidateData, VoiceDescription, VoicePublish } from '@fssphone/shared';
import type { AdminSnapshot, AllowedController, AuditEntry, AuditEvent, Ban, Call } from '@fssphone/shared';
import { CLOSE_BY_ADMIN, MAX_LINES, canControl } from '@fssphone/shared';
import { ControllerRegistry } from './services/ControllerRegistry';
import { CallManager } from './services/CallManager';
import { RealtimeSfu } from './services/RealtimeSfu';
import { VoiceRooms, roleOf } from './services/VoiceRooms';
import type { VoiceRoom } from './services/VoiceRooms';
import {
  CALL_COOLDOWN_MS, DECLINE_COOLDOWN_MS, checkCallRequest, checkRegistration, cleanCallsign, cooldownLeft,
  parseClientMessage,
} from './utils/requests';
import { hasValidIdentity } from './utils/user';
import { ALLOW_PREFIX, BAN_PREFIX, LOG_PREFIX, checkBan, involves, logKey, oldestLogKey, parseAdminCids } from './utils/admin';
import { checkPilot, loadFeed, positionOf } from './services/vatsimFeed';
import { isCid } from './utils/requests';
import { canSendCloseCode, isSamePage, isStale, needsAlarm, readClientId, reconcile, sameRecord, supportsSfu } from './utils/connections';
import type { Env } from './index';

const CLEANUP_INTERVAL_MS = 120_000;
/** Storage keys whose value is the time they can be deleted. */
const EXPIRING_PREFIXES = ['ticket:', 'cool:'];
const LOG_PRUNE_INTERVAL_MS = 60 * 60 * 1000;
const LOG_PAGE = 200;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface ConnectionMeta {
  connectionId: string;
  /** Stays the same when a page reconnects. Missing for older clients. */
  clientId?: string;
  // No name: the lobby never needs it, and everything here could reach other users
  user: Omit<VatsimUser, 'name'>;
  controllerId?: string;
  /** This page can send call audio through the media server. Older pages can't. */
  sfu?: boolean;
  /** The pilot's phone is open on this page, so a controller can call it. */
  reachable?: boolean;
  /** Test setting only: the caller ID this tester chose. */
  testCid?: string;
}

/** Connections opened by older versions still have a name attached. Don't save it again. */
function withoutName({ connectionId, clientId, user, sfu, reachable, testCid, controllerId }: ConnectionMeta): ConnectionMeta {
  const { cid, rating, ratingShort, ratingLong } = user;
  return { connectionId, clientId, user: { cid, rating, ratingShort, ratingLong }, sfu, reachable, testCid, controllerId };
}

const isTalking = (call: Call | undefined): call is Call => call?.status === 'active' || call?.status === 'held';

export class LobbyDO extends DurableObject<Env> {
  private controllers: ControllerRegistry;
  private calls: CallManager;
  /** Null when the media server isn't configured. Calls then connect browser to browser. */
  private voice: VoiceRooms | null = null;
  private initialized = false;
  private lastLogPrune = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.controllers = new ControllerRegistry();
    this.calls = new CallManager();
    if (env.REALTIME_APP_ID && env.REALTIME_APP_SECRET) {
      this.voice = new VoiceRooms({
        media: new RealtimeSfu(env.REALTIME_APP_ID, env.REALTIME_APP_SECRET),
        store: {
          get: callId => this.ctx.storage.get<VoiceRoom>(`voice:${callId}`),
          put: (callId, room) => this.ctx.storage.put(`voice:${callId}`, room),
          delete: async callId => { await this.ctx.storage.delete(`voice:${callId}`); },
        },
        send: (connectionId, msg) => this.sendTo(connectionId, msg),
        // Audio stays connected while a call is on hold
        isActive: callId => isTalking(this.calls.findById(callId)),
      });
    }

    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('ping', 'pong')
    );

    this.ctx.blockConcurrencyWhile(async () => {
      await this.restoreState();
    });
  }

  private async restoreState(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    // Get all live connection IDs so we can prune stale entries
    const liveConnectionIds = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as ConnectionMeta | null;
      // Connections can stay open through an update, so check them against the current rules.
      // Anyone removed here reconnects and goes through the login and rating checks again.
      if (!meta || !hasValidIdentity(meta.user) || (meta.controllerId && !canControl(meta.user.rating))) {
        this.closeSocket(ws, 4003, 'Not allowed');
        continue;
      }
      liveConnectionIds.add(meta.connectionId);
    }

    const savedControllers = await this.ctx.storage.list<Controller>({ prefix: 'ctrl:' });
    const savedCalls = await this.ctx.storage.list<Call>({ prefix: 'call:' });
    const state = reconcile([...savedControllers.values()], [...savedCalls.values()], liveConnectionIds);

    // Save the cleaned copies so older records lose their names and typed callsigns too.
    // This runs on every wake, so records that are already clean aren't written again.
    for (const controller of state.controllers) {
      const key = `ctrl:${controller.id}`;
      const saved = savedControllers.get(key);
      savedControllers.delete(key);
      const cleaned = this.controllers.restore(controller);
      if (!sameRecord(saved, cleaned)) await this.ctx.storage.put(key, cleaned);
    }
    for (const key of savedControllers.keys()) await this.ctx.storage.delete(key);

    for (const call of state.calls) {
      this.calls.restore(call);
      const key = `call:${call.id}`;
      const cleaned = this.calls.findById(call.id)!;
      if (!sameRecord(savedCalls.get(key), cleaned)) await this.ctx.storage.put(key, cleaned);
    }
    // Audio setup records are only useful while their call exists
    const liveCalls = new Set(state.calls.map(call => `voice:${call.id}`));
    const savedVoice = await this.ctx.storage.list({ prefix: 'voice:' });
    for (const key of savedVoice.keys()) {
      if (!liveCalls.has(key)) await this.ctx.storage.delete(key);
    }
    for (const call of state.brokenCalls) {
      await this.ctx.storage.delete(`call:${call.id}`);
      // Whoever is still connected needs to know the call is over
      const ended: ServerMessage = { type: 'call:ended', payload: { callId: call.id, reason: 'Disconnected' } };
      this.sendTo(call.pilotConnectionId, ended);
      this.sendTo(call.controllerConnectionId, ended);
    }
    if (savedControllers.size > 0 || state.brokenCalls.length > 0) {
      this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
    }
    await this.scheduleCleanup();
  }

  async fetch(request: Request): Promise<Response> {
    // Only the Worker can reach these paths, and it checks the admin's login first
    const url = new URL(request.url);
    if (url.pathname.startsWith('/admin/')) return this.handleAdmin(request, url);
    if (url.pathname === '/internal/banned') {
      const banned = await this.ctx.storage.get<Ban>(BAN_PREFIX + (url.searchParams.get('cid') ?? ''));
      return new Response(null, { status: banned ? 204 : 404 });
    }

    if (url.pathname === '/internal/allowed') {
      const listed = await this.ctx.storage.get(ALLOW_PREFIX + (url.searchParams.get('cid') ?? ''));
      return new Response(null, { status: listed ? 204 : 404 });
    }
    if (url.pathname === '/internal/use-once') {
      // Marks a one-time code as used. The alarm deletes the record after the code has expired.
      const key = `ticket:${url.searchParams.get('id') ?? ''}`;
      if (await this.ctx.storage.get<number>(key)) return new Response(null, { status: 409 });
      await this.ctx.storage.put(key, Date.now() + 120_000);
      await this.scheduleCleanup();
      return new Response(null, { status: 204 });
    }

    const user: ConnectionMeta['user'] = {
      cid: request.headers.get('X-User-CID') || '',
      // Number() instead of parseInt(), which would read "5abc" as 5. A missing rating becomes NaN and is refused.
      rating: Number(request.headers.get('X-User-Rating') || NaN),
      ratingShort: request.headers.get('X-User-Rating-Short') || '',
      ratingLong: request.headers.get('X-User-Rating-Long') || '',
    };
    if (!hasValidIdentity(user)) return new Response('Invalid user', { status: 401 });
    if (await this.ctx.storage.get<Ban>(BAN_PREFIX + user.cid)) return new Response('Not allowed', { status: 403 });

    // Enforce single-use WS ticket
    const jti = request.headers.get('X-Ticket-JTI');
    if (jti) {
      const ticketExpiry = await this.ctx.storage.get<number>(`ticket:${jti}`);
      if (ticketExpiry) {
        return new Response('Ticket already used', { status: 401 });
      }
      // Mark as used with expiry timestamp, cleaned up by alarm
      await this.ctx.storage.put(`ticket:${jti}`, Date.now() + 120_000);
      await this.scheduleCleanup();
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const connectionId = crypto.randomUUID();
    const meta: ConnectionMeta = {
      connectionId, clientId: readClientId(request.url), user, sfu: supportsSfu(request.url),
    };

    // The client has given up on its old connection, even if it still looks open here.
    // Removing it now prevents a ghost controller in Contacts that nobody can answer.
    for (const old of this.ctx.getWebSockets()) {
      const oldMeta = old.deserializeAttachment() as ConnectionMeta | null;
      if (oldMeta && isSamePage(oldMeta, meta)) this.dropConnection(old, 4000, 'Replaced');
    }

    this.ctx.acceptWebSocket(server, [connectionId]);
    server.serializeAttachment(meta);

    const welcome: Welcome = { connectionId, testCallerId: this.allowsTestCallerId };
    server.send(JSON.stringify({ type: 'welcome', payload: welcome }));
    server.send(JSON.stringify({ type: 'controllers:list', payload: this.controllers.getAll() }));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;

    const meta = ws.deserializeAttachment() as ConnectionMeta | null;
    if (!meta) return;

    const msg = parseClientMessage(message);
    if (!msg) return;

    switch (msg.type) {
      case 'controller:register':
        await this.handleControllerRegister(ws, meta, msg.payload!);
        break;
      case 'controller:unregister':
        this.handleControllerUnregister(ws, meta);
        break;
      case 'call:initiate':
        await this.handleCallInitiate(meta, msg.payload!);
        break;
      case 'call:dial':
        this.handleCallDial(meta, msg.payload!.cid);
        break;
      case 'call:hold':
        this.handleCallHold(meta, msg.payload!.callId);
        break;
      case 'call:resume':
        this.handleCallResume(meta, msg.payload!.callId);
        break;
      case 'phone:ready':
        ws.serializeAttachment({ ...withoutName(meta), reachable: msg.payload!.ready });
        break;
      case 'test:caller-id':
        if (this.allowsTestCallerId) {
          ws.serializeAttachment({ ...withoutName(meta), testCid: msg.payload!.cid ?? undefined });
        }
        break;
      case 'call:answer':
        this.handleCallAnswer(ws, meta, msg.payload!);
        break;
      case 'call:reject':
        this.handleCallReject(meta, msg.payload!);
        break;
      case 'call:hangup':
        this.handleCallHangup(meta, msg.payload!);
        break;
      case 'webrtc:offer':
      case 'webrtc:answer':
        this.relayWebRTC(msg.type, msg.payload as WebRTCSignal, meta);
        break;
      case 'webrtc:ice-candidate':
        this.relayICE(msg.payload as ICECandidateData, meta);
        break;
      case 'voice:publish':
      case 'voice:ready':
      case 'voice:answer':
        await this.handleVoice(msg.type, msg.payload!, meta);
        break;
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.dropConnection(ws, code, reason);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.dropConnection(ws, 1011, 'Unexpected error');
  }

  /** The only alarm. It handles both used tickets and dead connections. */
  async alarm(): Promise<void> {
    const now = Date.now();
    for (const prefix of EXPIRING_PREFIXES) {
      const entries = await this.ctx.storage.list<number>({ prefix });
      for (const [key, expiry] of entries) {
        if (expiry <= now) await this.ctx.storage.delete(key);
      }
    }

    for (const ws of this.ctx.getWebSockets()) {
      if (isStale(this.ctx.getWebSocketAutoResponseTimestamp(ws), now)) {
        this.dropConnection(ws, 4001, 'No response');
      }
    }
    await this.scheduleCleanup();
  }

  /** Runs only when needed, so an empty lobby can stay asleep. Doesn't delay an alarm that's already set. */
  private async scheduleCleanup(): Promise<void> {
    if (!needsAlarm(await this.ctx.storage.getAlarm(), Date.now())) return;
    let hasExpiring = false;
    for (const prefix of EXPIRING_PREFIXES) {
      hasExpiring ||= (await this.ctx.storage.list({ prefix, limit: 1 })).size > 0;
    }
    if (hasExpiring || this.controllers.getAll().length > 0 || this.calls.getActive().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_INTERVAL_MS);
    }
  }

  // --- Event handlers ---

  private async handleControllerRegister(ws: WebSocket, meta: ConnectionMeta, data: ControllerRegistration): Promise<void> {
    const refuse = (message: string) =>
      this.sendTo(meta.connectionId, { type: 'error', payload: { code: 'registration_failed', message } });
    const problem = checkRegistration(data, meta.user.rating);
    if (problem) {
      this.sendTo(meta.connectionId, { type: 'error', payload: problem });
      return;
    }
    if (!(await this.mayControl(meta.user.cid))) return refuse('You aren\'t on the controller list. Ask ZLC staff to add you.');
    if (this.requiresVatsim) {
      const feed = await loadFeed();
      // If VATSIM's feed can't be reached, nobody is turned away for it
      if (feed && !positionOf(feed, this.callerIdOf(meta).cid)) {
        return refuse('Connect to VATSIM as a ZLC, Nassau Approach or Miami Oceanic position first');
      }
    }
    // The page may have gone away while those checks ran
    if (!this.metaOf(meta.connectionId)) return;

    // If this connection already has a controller, unregister the old one first
    const existing = this.controllers.findByConnectionId(meta.connectionId);
    if (existing) {
      this.endControllerCalls(existing.id, 'Controller signed off');
      this.controllers.unregister(existing.id);
      this.ctx.storage.delete(`ctrl:${existing.id}`);
    }

    const callsign = cleanCallsign(data.callsign) ?? '';
    const controller = this.controllers.register(meta.connectionId, { ...data, callsign }, meta.user.cid);

    // Persist to DO storage for hibernation survival
    this.ctx.storage.put(`ctrl:${controller.id}`, controller);
    void this.scheduleCleanup();
    this.audit('sign-on', meta.user.cid, {
      position: controller.callsign,
      note: controller.sectors?.length ? `Sectors ${controller.sectors.join(' ')}` : undefined,
    });

    // Update attachment with controllerId
    const updatedMeta: ConnectionMeta = { ...withoutName(meta), controllerId: controller.id };
    ws.serializeAttachment(updatedMeta);

    this.sendTo(meta.connectionId, { type: 'controller:updated', payload: controller });
    this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
  }

  private handleControllerUnregister(ws: WebSocket, meta: ConnectionMeta): void {
    const controller = this.controllers.findByConnectionId(meta.connectionId);
    if (controller) {
      this.endControllerCalls(controller.id, 'Controller signed off');
      this.controllers.unregister(controller.id);
      this.ctx.storage.delete(`ctrl:${controller.id}`);
      this.audit('sign-off', meta.user.cid, { position: controller.callsign });

      const updatedMeta: ConnectionMeta = { ...withoutName(meta), controllerId: undefined };
      ws.serializeAttachment(updatedMeta);

      this.broadcast({ type: 'controller:removed', payload: { controllerId: controller.id } });
      this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
    }
  }

  private async handleCallInitiate(meta: ConnectionMeta, data: CallInitiation): Promise<void> {
    // Keyed by the login's CID, so a chosen test caller ID can't get around it
    const coolKey = `cool:${meta.user.cid}`;
    const now = Date.now();
    const wait = cooldownLeft(await this.ctx.storage.get<number>(coolKey), now);

    if (this.requiresVatsim) {
      const feed = await loadFeed();
      const check = feed ? checkPilot(feed, this.callerIdOf(meta).cid) : 'ok';
      if (check !== 'ok') {
        this.sendTo(meta.connectionId, {
          type: 'error',
          payload: {
            code: 'not_eligible',
            message: check === 'offline' ? 'Connect to VATSIM as a pilot first' : 'You need to be in ZLC, Nassau or Miami Oceanic airspace to call',
          },
        });
        return;
      }
    }

    // Everything below runs without waiting, so the checks can't go stale
    const controller = this.controllers.findById(data.controllerId);
    const lines = controller ? this.calls.findAllByController(controller.id).length : 0;
    const problem = controller?.connectionId === meta.connectionId
      ? { code: 'call_failed' as const, message: 'You can\'t call yourself' }
      : checkCallRequest(controller, this.calls.findByPilot(meta.connectionId), lines);
    if (problem || !controller) {
      if (problem) this.sendTo(meta.connectionId, { type: 'error', payload: problem });
      return;
    }
    if (wait > 0) {
      this.sendTo(meta.connectionId, {
        type: 'error',
        payload: { code: 'cooldown', message: `Wait ${wait} seconds before calling again`, retryAfter: wait },
      });
      return;
    }
    this.ctx.storage.put(coolKey, now + CALL_COOLDOWN_MS);

    const { cid, testCid } = this.callerIdOf(meta);
    const call = this.calls.create({ connectionId: meta.connectionId, cid, testCid }, controller);
    this.ctx.storage.put(`call:${call.id}`, call);
    void this.scheduleCleanup();

    this.logCall('call', call, 'pilot');

    this.sendTo(meta.connectionId, { type: 'call:ringing', payload: call });
    this.sendTo(controller.connectionId, { type: 'call:incoming', payload: call });
    this.syncController(controller.id);
  }

  /** A signed-on controller calls a pilot whose phone is open, such as to pass on a changed clearance. */
  private handleCallDial(meta: ConnectionMeta, cid: string): void {
    const fail = (code: 'busy' | 'unavailable' | 'call_failed', message: string) =>
      this.sendTo(meta.connectionId, { type: 'error', payload: { code, message } });

    const controller = this.controllers.findByConnectionId(meta.connectionId);
    if (!controller) return fail('call_failed', 'Sign on before calling');
    if (this.calls.findAllByController(controller.id).length >= MAX_LINES) return fail('call_failed', 'All lines are in use');

    // Prefer a phone signed in with this CID over one that only chose it as a test caller ID
    let target: ConnectionMeta | null = null;
    let inCall = false;
    for (const ws of this.ctx.getWebSockets()) {
      const other = ws.deserializeAttachment() as ConnectionMeta | null;
      if (!other?.reachable || other.controllerId || other.connectionId === meta.connectionId) continue;
      const caller = this.callerIdOf(other);
      if (caller.cid !== cid) continue;
      if (this.calls.findByPilot(other.connectionId)) {
        inCall = true;
        continue;
      }
      if (!target || (!caller.testCid && this.callerIdOf(target).testCid)) target = other;
    }
    if (!target) return inCall ? fail('busy', 'That phone is on another call') : fail('unavailable', 'That phone isn\'t available');

    this.holdActiveCall(controller.id);
    const pilot = { connectionId: target.connectionId, ...this.callerIdOf(target) };
    const call = this.calls.create(pilot, controller, 'outbound');
    this.ctx.storage.put(`call:${call.id}`, call);
    void this.scheduleCleanup();

    this.logCall('callback', call, 'controller');

    this.sendTo(meta.connectionId, { type: 'call:ringing', payload: call });
    this.sendTo(target.connectionId, { type: 'call:incoming', payload: call });
    this.syncController(controller.id);
  }

  /** Whoever is being called answers: the controller for a pilot's call, the pilot for a callback. */
  private handleCallAnswer(ws: WebSocket, meta: ConnectionMeta, data: { callId: string }): void {
    const call = this.calls.findById(data.callId);
    if (!call || call.status !== 'ringing') {
      this.sendTo(meta.connectionId, { type: 'error', payload: { code: 'call_failed', message: 'Call not found' } });
      return;
    }
    if (this.calleeOf(call) !== meta.connectionId) {
      this.sendTo(meta.connectionId, { type: 'error', payload: { code: 'call_failed', message: 'Not authorized' } });
      return;
    }

    // A controller talks to one caller at a time
    this.holdActiveCall(call.controllerId);
    this.calls.updateStatus(data.callId, 'active');
    this.logCall('answered', call, call.direction === 'outbound' ? 'pilot' : 'controller');
    // Both pages must support the media server. A page left open since before an update doesn't.
    const usesSfu = this.metaOf(call.pilotConnectionId)?.sfu && this.metaOf(call.controllerConnectionId)?.sfu;
    call.voice = this.voice && usesSfu ? 'sfu' : 'p2p';

    this.sendTo(call.pilotConnectionId, { type: 'call:established', payload: call });
    this.sendTo(call.controllerConnectionId, { type: 'call:established', payload: call });

    this.ctx.storage.put(`call:${call.id}`, call);
  }

  private handleCallReject(meta: ConnectionMeta, data: { callId: string }): void {
    const call = this.calls.findById(data.callId);
    if (!call || call.status !== 'ringing') return;
    if (this.calleeOf(call) !== meta.connectionId) return;

    this.logCall('declined', call, call.direction === 'outbound' ? 'pilot' : 'controller');
    this.forgetCall(data.callId);

    if (call.direction !== 'outbound') {
      // A declined pilot waits longer before trying again
      const pilot = this.metaOf(call.pilotConnectionId);
      if (pilot) {
        this.ctx.storage.put(`cool:${pilot.user.cid}`, Date.now() + DECLINE_COOLDOWN_MS);
        void this.scheduleCleanup();
      }
    }
    const caller = call.direction === 'outbound' ? call.controllerConnectionId : call.pilotConnectionId;
    this.sendTo(caller, { type: 'call:ended', payload: { callId: data.callId, reason: 'Call rejected' } });
    this.syncController(call.controllerId);
  }

  private handleCallHangup(meta: ConnectionMeta, data: { callId: string }): void {
    const call = this.calls.findById(data.callId);
    if (!call) return;
    // Only the pilot or controller in this call can hang up
    if (call.pilotConnectionId !== meta.connectionId && call.controllerConnectionId !== meta.connectionId) return;

    this.logCall('ended', call, call.pilotConnectionId === meta.connectionId ? 'pilot' : 'controller', {
      note: call.status === 'ringing' ? 'Not answered' : undefined,
    });
    this.forgetCall(data.callId);

    this.sendTo(call.pilotConnectionId, { type: 'call:ended', payload: { callId: data.callId } });
    this.sendTo(call.controllerConnectionId, { type: 'call:ended', payload: { callId: data.callId } });
    this.syncController(call.controllerId);
  }

  /** Only the controller can put a call on hold or take it off. */
  private handleCallHold(meta: ConnectionMeta, callId: string): void {
    const call = this.calls.findById(callId);
    if (call?.status === 'active' && call.controllerConnectionId === meta.connectionId) this.holdCall(call);
  }

  private handleCallResume(meta: ConnectionMeta, callId: string): void {
    const call = this.calls.findById(callId);
    if (call?.status !== 'held' || call.controllerConnectionId !== meta.connectionId) return;

    this.holdActiveCall(call.controllerId);
    this.calls.updateStatus(call.id, 'active');
    this.ctx.storage.put(`call:${call.id}`, call);
    this.sendTo(call.pilotConnectionId, { type: 'call:resumed', payload: call });
    this.sendTo(call.controllerConnectionId, { type: 'call:resumed', payload: call });
  }

  private holdCall(call: Call): void {
    this.calls.updateStatus(call.id, 'held');
    this.ctx.storage.put(`call:${call.id}`, call);
    this.sendTo(call.pilotConnectionId, { type: 'call:held', payload: call });
    this.sendTo(call.controllerConnectionId, { type: 'call:held', payload: call });
  }

  /** Puts the call a controller is talking on, if any, on hold. */
  private holdActiveCall(controllerId: string): void {
    for (const call of this.calls.findAllByController(controllerId)) {
      if (call.status === 'active') this.holdCall(call);
    }
  }

  /** The connection being rung. */
  private calleeOf(call: Call): string {
    return call.direction === 'outbound' ? call.pilotConnectionId : call.controllerConnectionId;
  }

  /**
   * Audio setup through the media server. Only the two people in an answered call can
   * use it, and each is only ever given the other's audio.
   */
  private async handleVoice(
    type: 'voice:publish' | 'voice:ready' | 'voice:answer',
    data: VoicePublish | VoiceDescription | { callId: string },
    meta: ConnectionMeta,
  ): Promise<void> {
    const call = this.calls.findById(data.callId);
    if (!this.voice || !isTalking(call) || call.voice !== 'sfu') return;
    const role = roleOf(call, meta.connectionId);
    if (!role) return;

    if (type === 'voice:publish') {
      const { sdp, mid } = data as VoicePublish;
      await this.voice.publish(call, role, sdp, mid);
    } else if (type === 'voice:ready') {
      await this.voice.ready(call, role);
    } else {
      await this.voice.answer(call, role, (data as VoiceDescription).sdp);
    }
  }

  /** Removes a finished call and its audio setup record. */
  private forgetCall(callId: string): void {
    this.calls.end(callId);
    this.ctx.storage.delete(`call:${callId}`);
    void this.voice?.end(callId);
  }

  private relayWebRTC(type: 'webrtc:offer' | 'webrtc:answer', data: WebRTCSignal, meta: ConnectionMeta): void {
    if (this.otherParty(data.callId, meta) !== data.to) return;
    this.sendTo(data.to, { type, payload: data });
  }

  private relayICE(data: ICECandidateData, meta: ConnectionMeta): void {
    if (this.otherParty(data.callId, meta) !== data.to) return;
    this.sendTo(data.to, { type: 'webrtc:ice-candidate', payload: data });
  }

  /** The other person in an answered call, or null if this connection isn't in that call. */
  private otherParty(callId: string, meta: ConnectionMeta): string | null {
    const call = this.calls.findById(callId);
    if (!isTalking(call)) return null;
    if (call.pilotConnectionId === meta.connectionId) return call.controllerConnectionId;
    if (call.controllerConnectionId === meta.connectionId) return call.pilotConnectionId;
    return null;
  }

  private handleDisconnect(meta: ConnectionMeta): void {
    const controller = this.controllers.findByConnectionId(meta.connectionId);
    if (controller) {
      this.endControllerCalls(controller.id, 'Controller disconnected');
      this.controllers.unregister(controller.id);
      this.ctx.storage.delete(`ctrl:${controller.id}`);
      this.audit('sign-off', meta.user.cid, { position: controller.callsign, note: 'Disconnected' });
      this.broadcast({ type: 'controller:removed', payload: { controllerId: controller.id } });
      this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
    }

    const call = this.calls.findByPilot(meta.connectionId);
    if (call) {
      this.logCall('ended', call, 'pilot', { note: 'Disconnected', pilotCid: meta.user.cid });
      this.forgetCall(call.id);
      this.sendTo(call.controllerConnectionId, { type: 'call:ended', payload: { callId: call.id, reason: 'Pilot disconnected' } });
      this.syncController(call.controllerId);
    }
  }

  // --- Helpers ---

  /** Ends every call a controller has when they leave, so nobody is left ringing, talking or on hold. */
  private endControllerCalls(controllerId: string, reason: string): void {
    for (const call of this.calls.findAllByController(controllerId)) {
      this.logCall('ended', call, 'controller', { note: reason });
      this.forgetCall(call.id);
      const ended: ServerMessage = { type: 'call:ended', payload: { callId: call.id, reason } };
      this.sendTo(call.pilotConnectionId, ended);
      this.sendTo(call.controllerConnectionId, ended);
    }
  }

  /** Marks a controller busy only while every line is in use, and tells everyone if that changed. */
  private syncController(controllerId: string): void {
    const controller = this.controllers.findById(controllerId);
    if (!controller) return;
    const status = this.calls.findAllByController(controllerId).length >= MAX_LINES ? 'busy' : 'online';
    if (controller.status === status) return;
    this.controllers.updateStatus(controllerId, status);
    this.ctx.storage.put(`ctrl:${controllerId}`, controller);
    this.broadcast({ type: 'controller:updated', payload: controller });
    this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
  }

  // --- Activity log and bans ---

  /** Records who did what. CIDs only: never names, tokens or anything said on a call. */
  private audit(event: AuditEvent, cid: string, extra: Partial<Omit<AuditEntry, 'id' | 'at' | 'event' | 'cid'>> = {}): void {
    const at = Date.now();
    const id = logKey(at, crypto.randomUUID().slice(0, 8));
    const entry: AuditEntry = { id, at, event, cid };
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined && value !== '') Object.assign(entry, { [key]: value });
    }
    this.ctx.storage.put(id, entry);
    void this.pruneLog(at);
  }

  private logCall(
    event: AuditEvent, call: Call, by: 'pilot' | 'controller', extra: { note?: string; pilotCid?: string } = {},
  ): void {
    const controller = this.controllers.findById(call.controllerId);
    // The CID the pilot signed in with, which a test caller ID doesn't change
    const pilot = extra.pilotCid ?? this.metaOf(call.pilotConnectionId)?.user.cid ?? call.pilotCid;
    const controllerCid = controller?.cid ?? '';
    this.audit(event, by === 'pilot' ? pilot : controllerCid, {
      other: by === 'pilot' ? controllerCid : pilot,
      position: controller?.callsign,
      shownAs: call.testCid && call.pilotCid !== pilot ? call.pilotCid : undefined,
      seconds: event === 'ended' ? Math.max(0, Math.round((Date.now() - call.createdAt) / 1000)) : undefined,
      note: extra.note,
    });
  }

  /** Deletes entries past the retention period. Runs when something is logged, at most once an hour. */
  private async pruneLog(now: number): Promise<void> {
    if (now - this.lastLogPrune < LOG_PRUNE_INTERVAL_MS) return;
    this.lastLogPrune = now;
    for (;;) {
      const old = await this.ctx.storage.list({ prefix: LOG_PREFIX, end: oldestLogKey(now), limit: 128 });
      if (old.size === 0) return;
      await this.ctx.storage.delete([...old.keys()]);
    }
  }

  private async handleAdmin(request: Request, url: URL): Promise<Response> {
    const admin = request.headers.get('X-Admin-CID') ?? '';
    const admins = parseAdminCids(this.env.ADMIN_CIDS);
    // The Worker has already checked this. Checking again costs nothing.
    if (!admins.has(admin)) return json({ error: 'Not allowed' }, 403);
    const route = `${request.method} ${url.pathname}`;

    if (route === 'GET /admin/log') {
      const now = Date.now();
      const cid = url.searchParams.get('cid') ?? '';
      const before = url.searchParams.get('before') ?? '';
      const found = await this.ctx.storage.list<AuditEntry>({
        prefix: LOG_PREFIX,
        // Entries past the retention period are never shown, even before they're deleted
        start: oldestLogKey(now),
        end: before.startsWith(LOG_PREFIX) ? before : undefined,
        reverse: true,
        limit: cid ? 5000 : LOG_PAGE + 1,
      });
      const matching = [...found.values()].filter(entry => !cid || involves(entry, cid));
      return json({ entries: matching.slice(0, LOG_PAGE), more: matching.length > LOG_PAGE });
    }

    if (route === 'GET /admin/now') {
      const snapshot: AdminSnapshot = { connections: [], calls: [] };
      for (const ws of this.ctx.getWebSockets()) {
        const meta = ws.deserializeAttachment() as ConnectionMeta | null;
        if (!meta) continue;
        snapshot.connections.push({
          cid: meta.user.cid,
          rating: meta.user.ratingShort,
          position: meta.controllerId ? this.controllers.findById(meta.controllerId)?.callsign : undefined,
          phone: Boolean(meta.reachable),
          shownAs: this.callerIdOf(meta).testCid ? meta.testCid : undefined,
        });
      }
      for (const call of this.calls.getActive()) {
        const controller = this.controllers.findById(call.controllerId);
        snapshot.calls.push({
          id: call.id,
          pilot: this.metaOf(call.pilotConnectionId)?.user.cid ?? call.pilotCid,
          controller: controller?.cid ?? '',
          position: controller?.callsign ?? '',
          status: call.status,
          outbound: call.direction === 'outbound',
          since: call.createdAt,
        });
      }
      return json(snapshot);
    }

    if (route === 'GET /admin/bans') {
      const bans = await this.ctx.storage.list<Ban>({ prefix: BAN_PREFIX });
      return json({ bans: [...bans.values()].sort((a, b) => b.at - a.at) });
    }

    if (route === 'POST /admin/bans') {
      const checked = checkBan(await request.json().catch(() => null), admin, admins);
      if (typeof checked === 'string') return json({ error: checked }, 400);
      const ban: Ban = { cid: checked.cid, by: admin, at: Date.now(), reason: checked.reason };
      await this.ctx.storage.put(BAN_PREFIX + ban.cid, ban);
      this.audit('banned', admin, { other: ban.cid, note: ban.reason });
      // Ends their calls and sign-on now. Reconnecting is refused.
      for (const ws of this.ctx.getWebSockets()) {
        const meta = ws.deserializeAttachment() as ConnectionMeta | null;
        if (meta?.user.cid === ban.cid) this.dropConnection(ws, 4003, 'Not allowed');
      }
      return json({ ban });
    }

    if (route === 'GET /admin/controllers') {
      const allowed = await this.ctx.storage.list<AllowedController>({ prefix: ALLOW_PREFIX });
      return json({ controllers: [...allowed.values()].sort((a, b) => b.at - a.at), admins: [...admins].sort() });
    }

    if (route === 'POST /admin/controllers') {
      const { cid } = (await request.json().catch(() => null) ?? {}) as { cid?: unknown };
      if (!isCid(cid)) return json({ error: 'Enter a valid CID' }, 400);
      if (admins.has(cid)) return json({ error: 'Admins can already sign on as controllers' }, 400);
      if (!(await this.ctx.storage.get(ALLOW_PREFIX + cid))) {
        const entry: AllowedController = { cid, by: admin, at: Date.now() };
        await this.ctx.storage.put(ALLOW_PREFIX + cid, entry);
        this.audit('allowed', admin, { other: cid });
      }
      return json({ ok: true });
    }

    if (route === 'DELETE /admin/controllers') {
      const cid = url.searchParams.get('cid') ?? '';
      if (await this.ctx.storage.delete(ALLOW_PREFIX + cid)) {
        this.audit('disallowed', admin, { other: cid });
        // Signs them off if they're on a position now. Their page reconnects, and signing on again is refused.
        for (const ws of this.ctx.getWebSockets()) {
          const meta = ws.deserializeAttachment() as ConnectionMeta | null;
          if (meta?.user.cid === cid && meta.controllerId) this.dropConnection(ws, 4000, 'Removed');
        }
      }
      return json({ ok: true });
    }

    if (route === 'POST /admin/disconnect') {
      const { cid } = (await request.json().catch(() => null) ?? {}) as { cid?: unknown };
      let closed = 0;
      // Ends their calls and sign-on, and signs the page out. They can sign in again.
      for (const ws of this.ctx.getWebSockets()) {
        const meta = ws.deserializeAttachment() as ConnectionMeta | null;
        if (typeof cid !== 'string' || meta?.user.cid !== cid) continue;
        this.dropConnection(ws, CLOSE_BY_ADMIN, 'Disconnected');
        closed++;
      }
      if (closed === 0) return json({ error: 'That CID isn\'t connected' }, 404);
      this.audit('kicked', admin, { other: cid as string });
      return json({ closed });
    }

    if (route === 'DELETE /admin/bans') {
      const cid = url.searchParams.get('cid') ?? '';
      if (await this.ctx.storage.delete(BAN_PREFIX + cid)) this.audit('unbanned', admin, { other: cid });
      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);
  }

  private get requiresVatsim(): boolean {
    return this.env.REQUIRE_VATSIM_CONNECTION === 'true';
  }

  /** Admins can always sign on as a controller. Everyone else must be on the list. */
  private async mayControl(cid: string): Promise<boolean> {
    if (parseAdminCids(this.env.ADMIN_CIDS).has(cid)) return true;
    return Boolean(await this.ctx.storage.get(ALLOW_PREFIX + cid));
  }

  private get allowsTestCallerId(): boolean {
    return this.env.ALLOW_TEST_CALLER_ID === 'true';
  }

  private metaOf(connectionId: string): ConnectionMeta | null {
    const [socket] = this.ctx.getWebSockets(connectionId);
    return (socket?.deserializeAttachment() as ConnectionMeta | null | undefined) ?? null;
  }

  /** The CID shown for this connection: the login's, unless the test setting is on and the tester chose one. */
  private callerIdOf(meta: ConnectionMeta): { cid: string; testCid: boolean } {
    return this.allowsTestCallerId && meta.testCid
      ? { cid: meta.testCid, testCid: true }
      : { cid: meta.user.cid, testCid: false };
  }

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      this.trySend(ws, data);
    }
  }

  private sendTo(connectionId: string, msg: ServerMessage): void {
    const sockets = this.ctx.getWebSockets(connectionId);
    const data = JSON.stringify(msg);
    for (const ws of sockets) {
      this.trySend(ws, data);
    }
  }

  /** Sending to a closing connection throws. That mustn't stop other users' updates or cleanup. */
  private trySend(ws: WebSocket, data: string): void {
    try {
      ws.send(data);
    } catch {
      // Its close event will clean it up
    }
  }

  /** Closes a connection and ends its calls and sign-on. Safe to run more than once. */
  private dropConnection(ws: WebSocket, code: number, reason: string): void {
    const meta = ws.deserializeAttachment() as ConnectionMeta | null;
    // Close codes help find the cause of drops. Never log tickets, names or call audio details.
    console.log(JSON.stringify({ event: 'connection_closed', code, signedOnAsController: Boolean(meta?.controllerId) }));
    this.closeSocket(ws, code, reason);
    if (meta) this.handleDisconnect(meta);
  }

  private closeSocket(ws: WebSocket, code: number, reason: string): void {
    try {
      if (canSendCloseCode(code)) ws.close(code, reason);
      else ws.close();
    } catch {
      // Already closed
    }
  }
}
