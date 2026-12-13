import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isDesktop } from '../services/desktop';
import type { PilotPhase } from '../utils/callState';

const phases: PilotPhase[] = ['idle','requesting-mic','dialing','ringing','incoming','answering','connecting','connected','ended'];
export function statusFrame(online: boolean, phase: PilotPhase, mute: boolean, hold: boolean) {
  const code = online ? phases.indexOf(phase) + 1 : 0;
  return String(code) + Number(code === 8 && mute) + Number(code === 8 && hold);
}

export function useCockpit(frame: string) {
  const [sun, setSun] = useState<number | null>(null);
  const enabled = isDesktop && localStorage.getItem('bridge') === 'On';
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const publish = () => {
      void invoke<number>('publish_pilot_status', { frame }).then(value => {
        if (active) setSun(value);
      }).catch(() => { if (active) setSun(-1); });
    };
    publish();
    const timer = setInterval(publish, 1000);
    return () => { active = false; clearInterval(timer); };
  }, [enabled, frame]);
  useEffect(() => () => {
    if (enabled) void invoke('publish_pilot_status', { frame: '000' }).catch(() => {});
  }, [enabled]);
  return sun;
}
