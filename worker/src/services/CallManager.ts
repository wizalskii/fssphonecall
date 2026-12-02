import type { Call, CallDirection } from '@fssphone/shared';

/** Older controller screens display this field, so it carries the CID and nothing else. */
function callerLabel(pilotCid: string): string {
  return `CID ${pilotCid}`;
}

export class CallManager {
  private calls: Map<string, Call> = new Map();

  create(
    pilot: { connectionId: string; cid: string; testCid?: boolean },
    controller: { id: string; connectionId: string },
    direction: CallDirection = 'inbound',
  ): Call {
    const call: Call = {
      id: crypto.randomUUID(),
      pilotConnectionId: pilot.connectionId,
      pilotCid: pilot.cid,
      pilotCallsign: callerLabel(pilot.cid),
      controllerId: controller.id,
      controllerConnectionId: controller.connectionId,
      direction,
      status: 'ringing',
      createdAt: Date.now(),
    };
    if (pilot.testCid) call.testCid = true;
    this.calls.set(call.id, call);
    return call;
  }

  restore(call: Call): void {
    // Calls saved by older versions hold a callsign typed by the pilot
    this.calls.set(call.id, { ...call, pilotCallsign: callerLabel(call.pilotCid) });
  }

  findById(callId: string): Call | undefined {
    return this.calls.get(callId);
  }

  findByPilot(connectionId: string): Call | undefined {
    for (const c of this.calls.values()) {
      if (c.pilotConnectionId === connectionId && c.status !== 'ended') return c;
    }
    return undefined;
  }

  /** Every line a controller has in use, oldest first. */
  findAllByController(controllerId: string): Call[] {
    return [...this.calls.values()]
      .filter(c => c.controllerId === controllerId && c.status !== 'ended')
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  updateStatus(callId: string, status: Call['status']): Call | undefined {
    const c = this.calls.get(callId);
    if (c) c.status = status;
    return c;
  }

  end(callId: string): Call | undefined {
    const c = this.calls.get(callId);
    if (c) {
      c.status = 'ended';
      this.calls.delete(callId);
    }
    return c;
  }

  getActive(): Call[] {
    return Array.from(this.calls.values()).filter(c => c.status !== 'ended');
  }
}
