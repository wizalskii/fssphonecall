import type { Call, CallInitiation } from '@fssphone/shared';

/** Older controller screens display this field, so it carries the CID and nothing else. */
function callerLabel(pilotCid: string): string {
  return `CID ${pilotCid}`;
}

export class CallManager {
  private calls: Map<string, Call> = new Map();

  create(pilotConnectionId: string, pilotCid: string, controllerConnectionId: string, data: CallInitiation): Call {
    const call: Call = {
      id: crypto.randomUUID(),
      pilotConnectionId,
      pilotCid,
      pilotCallsign: callerLabel(pilotCid),
      controllerId: data.controllerId,
      controllerConnectionId,
      status: 'ringing',
      createdAt: Date.now(),
    };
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

  findByConnectionId(connectionId: string): Call | undefined {
    for (const c of this.calls.values()) {
      if ((c.pilotConnectionId === connectionId || c.controllerConnectionId === connectionId) && c.status !== 'ended') return c;
    }
    return undefined;
  }

  findByPilot(connectionId: string): Call | undefined {
    for (const c of this.calls.values()) {
      if (c.pilotConnectionId === connectionId && c.status !== 'ended') return c;
    }
    return undefined;
  }

  findByController(controllerId: string): Call | undefined {
    for (const c of this.calls.values()) {
      if (c.controllerId === controllerId && c.status !== 'ended') return c;
    }
    return undefined;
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
