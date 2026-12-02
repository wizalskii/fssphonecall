import { cleanSectors, sectorOfPosition, type Controller, type ControllerRegistration } from '@fssphone/shared';

/** The sectors a sign-on is for: the controller's own choice, or else the one in the position name. */
export function sectorsFor(data: ControllerRegistration): string[] {
  const chosen = data.sectors === undefined ? null : cleanSectors(data.sectors);
  if (chosen) return chosen;
  const sector = sectorOfPosition(data.callsign);
  return sector ? [sector] : [];
}

export class ControllerRegistry {
  private controllers: Map<string, Controller> = new Map();

  register(connectionId: string, data: ControllerRegistration, cid: string): Controller {
    const controller: Controller = {
      id: crypto.randomUUID(),
      cid,
      connectionId,
      callsign: data.callsign,
      status: 'online',
      sectors: sectorsFor(data),
    };
    this.controllers.set(controller.id, controller);
    return controller;
  }

  /** Copies only known fields, so names saved by older versions are dropped. */
  restore(saved: Controller): Controller {
    const { id, cid, connectionId, callsign, status } = saved;
    const sectors = cleanSectors(saved.sectors) ?? sectorsFor({ callsign });
    const controller: Controller = { id, cid, connectionId, callsign, status, sectors };
    this.controllers.set(id, controller);
    return controller;
  }

  unregister(controllerId: string): void {
    this.controllers.delete(controllerId);
  }

  findById(controllerId: string): Controller | undefined {
    return this.controllers.get(controllerId);
  }

  findByConnectionId(connectionId: string): Controller | undefined {
    for (const c of this.controllers.values()) {
      if (c.connectionId === connectionId) return c;
    }
    return undefined;
  }

  updateStatus(controllerId: string, status: 'online' | 'busy'): Controller | undefined {
    const c = this.controllers.get(controllerId);
    if (c) c.status = status;
    return c;
  }

  getAll(): Controller[] {
    return Array.from(this.controllers.values());
  }
}
