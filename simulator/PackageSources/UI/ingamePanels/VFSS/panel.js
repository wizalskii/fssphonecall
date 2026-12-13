const labels = ['Offline','Ready','Opening microphone','Dialing','Ringing','Incoming call',
  'Answering','Connecting','Connected','Call ended'];
let expiry;
function render(frame) {
  if (typeof frame === 'string' && frame.endsWith('\0')) frame = frame.slice(0,-1);
  if (typeof frame !== 'string' || !/^(?:[0-79]00|8[01][01])$/.test(frame) || frame.length !== 3) return;
  document.querySelector('strong').textContent = labels[Number(frame[0])];
  document.querySelector('p').textContent = frame === '000' ? 'Waiting for desktop' :
    [frame[1] === '1' && 'Muted', frame[2] === '1' && 'On hold'].filter(Boolean).join(' · ');
  clearTimeout(expiry);
  if (frame !== '000') expiry = setTimeout(() => render('000'), 3500);
}
const bus = RegisterCommBusListener();
bus.on('VFSS_PANEL_V1', render);
