import { useEffect, useState } from 'react';
import { startCellRing, stopTones } from '../../utils/phoneSounds';
import { isDesktop } from '../../services/desktop';

const options = [
  ['aircraft','Cockpit','C172','SR22','737','A320'],
  ['lighting','Lighting','Night','Day','Auto','Simulator'],
  ['finish','Phone finish','Silver','Titanium','Midnight'],
  ['wall','Wallpaper','Dawn','Blue','Night'],
  ['desk','Desk','Walnut','Slate','Leather'],
  ['lamp','Office light','Natural','Dim','Warm'],
  ['lcd','LCD','Color','Mono','Low'],
  ['clicks','Key clicks','On','Off'],
  ['ringtone','Ringtone','Original','Chime','Trill','Beacon'],
  ['stats','Call statistics','Off','On'],
  ['shortcuts','Keyboard controls','Off','On'],
  ['notifications','Call alerts','Off','On'],
  ['bridge','MSFS link (experimental)','Off','On'],
];

export default function Preferences({ outputs }: { outputs: MediaDeviceInfo[] }) {
  const [volume, setVolume] = useState(localStorage.getItem('ringVolume') ?? '80');
  const [preview, play] = useState(false);
  const [warning, warn] = useState('');
  useEffect(() => {
    if (!preview) return;
    startCellRing();
    const timer = setTimeout(() => play(false), 2200);
    return () => { clearTimeout(timer); stopTones(); };
  }, [preview, volume]);
  return <details className="mb-5">
    <summary className="panel-label cursor-pointer py-2">Phones and alerts</summary>
    {options.filter(([key]) => isDesktop || key !== 'bridge').map(([key,label,...values]) =>
      <label className="flex justify-between items-center my-2 text-sm" key={key}>{label}
        <select className="panel-input p-2" defaultValue={localStorage.getItem(key) ?? values[0]}
          onChange={async e => {
            const select = e.currentTarget;
            const value = select.value;
            if (key === 'notifications' && value === 'On' && !(isDesktop && navigator.userAgent.includes('Windows'))) {
              if (!window.Notification || await Notification.requestPermission() !== 'granted') {
                select.value = 'Off';
                warn('Allow notifications to receive call alerts.');
                return;
              }
              warn('');
            }
            localStorage.setItem(key,value);
            play(false);
          }}>
          {values.filter(v => isDesktop || v !== 'Simulator').map(v => <option key={v}>{v}</option>)}
        </select>
      </label>)}
    <p className="text-xs mb-3">Auto uses local daylight hours (07–19).
      {isDesktop && ' Simulator lighting requires the MSFS link and an SDK-enabled desktop build.'}
      {' '}Hold Ctrl + Shift and press F7 to answer, F8 to mute or unmute, or F9 to end.
      Map these combinations to Stream Deck keys. {isDesktop ? 'Global controls require the updated Windows app.' : 'Keep the browser focused for shortcuts.'}</p>
    <p role="status">{warning}</p>
    <label className="text-sm">Ring output
      <select className="panel-input w-full p-2" defaultValue={localStorage.getItem('ringDevice') ?? 'same'}
        onChange={e => {
          if (e.target.value === 'same') localStorage.removeItem('ringDevice');
          else localStorage.setItem('ringDevice',e.target.value);
          play(false);
        }}>
        <option value="same">Follow call audio</option><option value="">System default</option>
        {outputs.filter(d => d.deviceId).map((d,i) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Speaker ' + (i+1)}</option>)}
      </select>
    </label>
    <label className="flex justify-between my-3 text-sm">Ring volume {volume}%
      <input type="range" value={volume} onChange={e => {
        setVolume(e.target.value);
        localStorage.setItem('ringVolume', e.target.value);
      }} />
    </label>
    <button className="hw-btn w-full py-2" onClick={() => play(!preview)}>{preview ? 'Stop' : 'Test ringtone'}</button>
  </details>;
}
