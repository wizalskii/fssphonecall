// Use in a future desktop build after registering a restricted native command.
// Only pass the encoded frame across IPC. Never forward the full React state.
import {publisher, decode} from '../src/desktop.mjs';
export function connectPilot(invoke, reportUnavailable) {
  return publisher((_,frame) => {
    if (!decode(frame)) return;
    void invoke('publish_pilot_status',{frame}).catch(reportUnavailable);
  });
}

// Feed accepted cockpit events into this watchdog. Missing heartbeats clear the display.
export function watchPanel(render) {
  let timeout;
  function clear() { render(decode('000')); }
  clear();
  return {
    receive(data) {
      if (typeof data !== 'string') return;
      const state=decode(data.replace(/\0$/, ''));
      if (!state) return;
      clearTimeout(timeout);
      timeout=setTimeout(clear,3500);
      render(state);
    },
    stop() { clearTimeout(timeout); clear(); }
  };
}
