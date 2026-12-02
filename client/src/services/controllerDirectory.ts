import type { Controller } from '@fssphone/shared';
import socketService from './socketService';

// The server only sends the full list on connect and when it changes. Keeping it here
// means Contacts isn't empty after visiting another page, such as Settings.
let controllers: Controller[] = [];
const listeners = new Set<() => void>();

function update(next: Controller[]) {
  controllers = next;
  listeners.forEach(listener => listener());
}

socketService.on('controllers:list', payload => update(payload as Controller[]));
socketService.on('controller:updated', payload => {
  const changed = payload as Controller;
  update(controllers.some(c => c.id === changed.id)
    ? controllers.map(c => (c.id === changed.id ? changed : c))
    : [...controllers, changed]);
});
socketService.on('controller:removed', payload => {
  const { controllerId } = payload as { controllerId: string };
  update(controllers.filter(c => c.id !== controllerId));
});

// Nobody can be called while disconnected, and the server sends a fresh list on reconnect
socketService.onConnectionChange(connected => {
  if (!connected && controllers.length > 0) update([]);
});

export function getControllers(): Controller[] {
  return controllers;
}

export function subscribeToControllers(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
