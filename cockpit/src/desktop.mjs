export const phases = ['offline','idle','requesting-mic','dialing','ringing','incoming','answering','connecting','connected','ended'];
export const inputEvent = 'VFSS_DESKTOP_V1';
export const outputEvent = 'VFSS_PANEL_V1';

// Accept the result of usePilotCall(). Only these three digits cross the boundary.
export function encode({isConnected, state, voice}) {
  const code = isConnected === true ? phases.indexOf(state?.phase) : 0;
  if (code <= 0) return '000';
  return String(code) + (code === 8 && voice?.isMuted === true ? '1' : '0')
    + (code === 8 && state.held === true ? '1' : '0');
}
export function decode(frame) {
  if (typeof frame !== 'string' || frame.length !== 3 || !/^(?:[0-79]00|8[01][01])$/.test(frame)) return null;
  return {phase:phases[Number(frame[0])], muted:frame[1]==='1', held:frame[2]==='1'};
}

// Inject a local transport. No connection to a second vFSS account or audio device.
export function publisher(send) {
  let frame = '000', stopped = false;
  const push = () => {
    if (!stopped) send(inputEvent, frame);
  };
  const timer = setInterval(push, 1000);
  return {
    update(phone) { if (!stopped) { frame = encode(phone); push(); } },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      send(inputEvent, '000');
    }
  };
}
