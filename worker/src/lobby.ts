import { DurableObject } from 'cloudflare:workers';
import type { VatsimUser, Controller, ControllerRegistration, CallInitiation } from '@fssphone/shared';
import type { ServerMessage, WebRTCSignal, ICECandidateData, VoiceDescription, VoicePublish } from '@fssphone/shared';
import type { Call } from '@fssphone/shared';
import { canControl } from '@fssphone/shared';
import { ControllerRegistry } from './services/ControllerRegistry';
import { CallManager } from './services/CallManager';
import { RealtimeSfu } from './services/RealtimeSfu';
import { VoiceRooms, roleOf } from './services/VoiceRooms';
import type { VoiceRoom } from './services/VoiceRooms';
import { checkCallRequest, checkRegistration, cleanCallsign, parseClientMessage } from './utils/requests';
import { hasValidIdentity } from './utils/user';
import { canSendCloseCode, isSamePage, isStale, needsAlarm, readClientId, reconcile, sameRecord, supportsSfu } from './utils/connections';
import type { Env } from './index';

const CLEANUP_INTERVAL_MS = 120_000;

interface ConnectionMeta {
  connectionId: string;
  /** Stays the same when a page reconnects. Missing for older clients. */
  clientId?: string;
  // No name: the lobby never needs it, and everything here could reach other users
  user: Omit<VatsimUser, 'name'>;
  controllerId?: string;
  /** This page can send call audio through the media server. Older pages can't. */
  sfu?: boolean;
}

/** Connections opened by older versions still have a name attached. Don't save it again. */
function withoutName({ connectionId, clientId, user, sfu }: ConnectionMeta): ConnectionMeta {
  const { cid, rating, ratingShort, ratingLong } = user;
  return { connectionId, clientId, user: { cid, rating, ratingShort, ratingLong }, sfu };
}

export class LobbyDO extends DurableObject<Env> {
  private controllers: ControllerRegistry;
  private calls: CallManager;
  /** Null when the media server isn't configured. Calls then connect browser to browser. */
  private voice: VoiceRooms | null = null;
  private initialized = false;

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
        isActive: callId => this.calls.findById(callId)?.status === 'active',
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
    const user: ConnectionMeta['user'] = {
      cid: request.headers.get('X-User-CID') || '',
      // Number() instead of parseInt(), which would read "5abc" as 5. A missing rating becomes NaN and is refused.
      rating: Number(request.headers.get('X-User-Rating') || NaN),
      ratingShort: request.headers.get('X-User-Rating-Short') || '',
      ratingLong: request.headers.get('X-User-Rating-Long') || '',
    };
    if (!hasValidIdentity(user)) return new Response('Invalid user', { status: 401 });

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

    server.send(JSON.stringify({ type: 'welcome', payload: { connectionId } }));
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
        this.handleControllerRegister(ws, meta, msg.payload!);
        break;
      case 'controller:unregister':
        this.handleControllerUnregister(ws, meta);
        break;
      case 'call:initiate':
        this.handleCallInitiate(ws, meta, msg.payload!);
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
    const tickets = await this.ctx.storage.list<number>({ prefix: 'ticket:' });
    for (const [key, expiry] of tickets) {
      if (expiry <= now) await this.ctx.storage.delete(key);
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
    const hasTickets = (await this.ctx.storage.list({ prefix: 'ticket:', limit: 1 })).size > 0;
    if (hasTickets || this.controllers.getAll().length > 0 || this.calls.getActive().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_INTERVAL_MS);
    }
  }

  // --- Event handlers ---

  private handleControllerRegister(ws: WebSocket, meta: ConnectionMeta, data: ControllerRegistration): void {
    const problem = checkRegistration(data, meta.user.rating);
    if (problem) {
      this.sendTo(meta.connectionId, { type: 'error', payload: problem });
      return;
    }

    // If this connection already has a controller, unregister the old one first
    const existing = this.controllers.findByConnectionId(meta.connectionId);
    if (existing) {
      this.endControllerCall(existing.id, 'Controller signed off');
      this.controllers.unregister(existing.id);
      this.ctx.storage.delete(`ctrl:${existing.id}`);
    }

    const callsign = cleanCallsign(data.callsign) ?? '';
    const controller = this.controllers.register(meta.connectionId, { ...data, callsign }, meta.user.cid);

    // Persist to DO storage for hibernation survival
    this.ctx.storage.put(`ctrl:${controller.id}`, controller);
    void this.scheduleCleanup();

    // Update attachment with controllerId
    const updatedMeta: ConnectionMeta = { ...withoutName(meta), controllerId: controller.id };
    ws.serializeAttachment(updatedMeta);

    this.sendTo(meta.connectionId, { type: 'controller:updated', payload: controller });
    this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
  }

  private handleControllerUnregister(ws: WebSocket, meta: ConnectionMeta): void {
    const controller = this.controllers.findByConnectionId(meta.connectionId);
    if (controller) {
      this.endControllerCall(controller.id, 'Controller signed off');
      this.controllers.unregister(controller.id);
      this.ctx.storage.delete(`ctrl:${controller.id}`);

      const updatedMeta: ConnectionMeta = withoutName(meta);
      ws.serializeAttachment(updatedMeta);

      this.broadcast({ type: 'controller:removed', payload: { controllerId: controller.id } });
      this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
    }
  }

  private handleCallInitiate(ws: WebSocket, meta: ConnectionMeta, data: CallInitiation): void {
    const controller = this.controllers.findById(data.controllerId);
    const problem = checkCallRequest(controller, this.calls.findByPilot(meta.connectionId));
    if (problem || !controller) {
      if (problem) this.sendTo(meta.connectionId, { type: 'error', payload: problem });
      return;
    }

    const call = this.calls.create(meta.connectionId, meta.user.cid, controller.connectionId, data);
    this.controllers.updateStatus(controller.id, 'busy');

    // Persist both
    this.ctx.storage.put(`call:${call.id}`, call);
    this.ctx.storage.put(`ctrl:${controller.id}`, controller);

    this.broadcast({ type: 'controller:updated', payload: controller });
    this.sendTo(meta.connectionId, { type: 'call:ringing', payload: call });
    this.sendTo(controller.connectionId, { type: 'call:incoming', payload: call });
  }

  private handleCallAnswer(ws: WebSocket, meta: ConnectionMeta, data: { callId: string }): void {
    const call = this.calls.findById(data.callId);
    if (!call) {
      this.sendTo(meta.connectionId, { type: 'error', payload: { code: 'call_failed', message: 'Call not found' } });
      return;
    }

    if (call.controllerConnectionId !== meta.connectionId) {
      this.sendTo(meta.connectionId, { type: 'error', payload: { code: 'call_failed', message: 'Not authorized' } });
      return;
    }
    this.calls.updateStatus(data.callId, 'active');
    // Both pages must support the media server. A page left open since before an update doesn't.
    const [pilotSocket] = this.ctx.getWebSockets(call.pilotConnectionId);
    const pilotMeta = pilotSocket?.deserializeAttachment() as ConnectionMeta | null | undefined;
    call.voice = this.voice && meta.sfu && pilotMeta?.sfu ? 'sfu' : 'p2p';

    this.sendTo(call.pilotConnectionId, { type: 'call:established', payload: call });
    this.sendTo(meta.connectionId, { type: 'call:established', payload: call });

    this.ctx.storage.put(`call:${call.id}`, call);
  }

  private handleCallReject(meta: ConnectionMeta, data: { callId: string }): void {
    const call = this.calls.findById(data.callId);
    if (!call) return;
    if (call.controllerConnectionId !== meta.connectionId) return;

    this.forgetCall(data.callId);

    const controller = this.controllers.findById(call.controllerId);
    if (controller) {
      this.controllers.updateStatus(controller.id, 'online');
      this.ctx.storage.put(`ctrl:${controller.id}`, controller);
      this.broadcast({ type: 'controller:updated', payload: controller });
    }
    this.sendTo(call.pilotConnectionId, { type: 'call:ended', payload: { callId: data.callId, reason: 'Call rejected' } });
    this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
  }

  private handleCallHangup(meta: ConnectionMeta, data: { callId: string }): void {
    const call = this.calls.findById(data.callId);
    if (!call) return;
    // Only the pilot or controller in this call can hang up
    if (call.pilotConnectionId !== meta.connectionId && call.controllerConnectionId !== meta.connectionId) return;

    this.forgetCall(data.callId);

    const controller = this.controllers.findById(call.controllerId);
    if (controller) {
      this.controllers.updateStatus(controller.id, 'online');
      this.ctx.storage.put(`ctrl:${controller.id}`, controller);
    }

    this.sendTo(call.pilotConnectionId, { type: 'call:ended', payload: { callId: data.callId } });
    this.sendTo(call.controllerConnectionId, { type: 'call:ended', payload: { callId: data.callId } });
    // Broadcast fresh controller list so all clients have accurate state
    this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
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
    if (!this.voice || !call || call.status !== 'active' || call.voice !== 'sfu') return;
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
    const call = this.calls.findByConnectionId(meta.connectionId);
    if (!call) return;
    const otherParty = call.pilotConnectionId === meta.connectionId ? call.controllerConnectionId : call.pilotConnectionId;
    if (data.to !== otherParty) return;
    this.sendTo(data.to, { type, payload: data });
  }

  private relayICE(data: ICECandidateData, meta: ConnectionMeta): void {
    const call = this.calls.findByConnectionId(meta.connectionId);
    if (!call) return;
    const otherParty = call.pilotConnectionId === meta.connectionId ? call.controllerConnectionId : call.pilotConnectionId;
    if (data.to !== otherParty) return;
    this.sendTo(data.to, { type: 'webrtc:ice-candidate', payload: data });
  }

  private handleDisconnect(meta: ConnectionMeta): void {
    const controller = this.controllers.findByConnectionId(meta.connectionId);
    if (controller) {
      this.endControllerCall(controller.id, 'Controller disconnected');
      this.controllers.unregister(controller.id);
      this.ctx.storage.delete(`ctrl:${controller.id}`);
      this.broadcast({ type: 'controller:removed', payload: { controllerId: controller.id } });
      this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
    }

    const call = this.calls.findByPilot(meta.connectionId);
    if (call) {
      const ctrl = this.controllers.findById(call.controllerId);
      if (ctrl) {
        this.controllers.updateStatus(ctrl.id, 'online');
        this.ctx.storage.put(`ctrl:${ctrl.id}`, ctrl);
        this.broadcast({ type: 'controller:updated', payload: ctrl });
        this.sendTo(ctrl.connectionId, { type: 'call:ended', payload: { callId: call.id, reason: 'Pilot disconnected' } });
      }
      this.forgetCall(call.id);
      this.broadcast({ type: 'controllers:list', payload: this.controllers.getAll() });
    }
  }

  // --- Helpers ---

  /** Ends a controller's call when they leave, so neither side is left ringing or talking. */
  private endControllerCall(controllerId: string, reason: string): void {
    const call = this.calls.findByController(controllerId);
    if (!call) return;
    this.forgetCall(call.id);
    const ended: ServerMessage = { type: 'call:ended', payload: { callId: call.id, reason } };
    this.sendTo(call.pilotConnectionId, ended);
    this.sendTo(call.controllerConnectionId, ended);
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
