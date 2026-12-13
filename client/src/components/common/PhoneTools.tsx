import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { diagnostics } from '../../services/voiceSession';
import { isDesktop } from '../../services/desktop';

interface Controls {
  ringing?: string;
  answer: () => void;
  mute: () => void;
  end: () => void;
}

export default function PhoneTools(props: Controls) {
  const actions = useRef(props);
  actions.current = props;
  const [stats, show] = useState<string[]>([]);
  const [pinned, pin] = useState(false);
  const [message, report] = useState('');
  useEffect(() => {
    if (!props.ringing || localStorage.getItem('notifications') !== 'On') return;
    if (isDesktop && navigator.userAgent.includes('Windows')) {
      void invoke('incoming_alert', { show: true }).catch(() => report('Windows alerts unavailable'));
      return () => { void invoke('incoming_alert', { show: false }).catch(() => {}); };
    }
    if (!window.Notification || Notification.permission !== 'granted') return;
    try {
      const alert = new Notification('vFSS Phone', { body: 'Incoming call', tag: 'vfss', silent: true });
      alert.onclick = () => window.focus();
      return () => alert.close();
    } catch { report('System alerts unavailable'); }
  }, [props.ringing]);

  useEffect(() => {
    if (localStorage.getItem('stats') !== 'On') return;
    let cancelled = false;
    const timer = setInterval(() => {
      void diagnostics().then(results => { if (!cancelled) show(results); }).catch(() => show([]));
    }, 1500);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (localStorage.getItem('shortcuts') !== 'On') return;
    const fire = (key: number) => {
      if (key === 7 && actions.current.ringing) actions.current.answer();
      if (key === 8) actions.current.mute();
      if (key === 9) actions.current.end();
    };
    let global = false;
    let disposed = false;
    const keyboard = (e: KeyboardEvent) => {
      if (global || e.repeat || !e.ctrlKey || !e.shiftKey || e.altKey || !/^F[789]$/.test(e.code)) return;
      e.preventDefault();
      fire(Number(e.code.slice(1)));
    };
    window.addEventListener('keydown', keyboard);
    const listener = isDesktop ? listen<number>('phone-key', e => {
      if (!disposed && global) fire(e.payload);
    }).catch(() => null) : null;
    const renew = async () => {
      if (!listener || disposed) return;
      if (!await listener) {
        if (!disposed) report('Shortcuts available in the phone window only');
        return;
      }
      if (disposed) return;
      global = await invoke<boolean>('phone_keys', { enabled: true }).catch(() => false);
      if (!global) report('Shortcuts available in the phone window only');
    };
    void renew();
    const timer = setInterval(renew, 3000);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('keydown', keyboard);
      void listener?.then(stop => stop?.());
      if (isDesktop) void invoke('phone_keys', { enabled: false }).catch(() => {});
    };
  }, []);

  useEffect(() => () => {
    if (isDesktop) void invoke('compact_phone', { enabled: false }).catch(() => {});
  }, []);
  if (!isDesktop && !stats.length && !message) return null;
  return <aside className="phone-tools">
    {isDesktop && <button aria-pressed={pinned} onClick={async () => {
      try {
        await invoke('compact_phone', { enabled: !pinned });
        pin(!pinned);
      } catch { report('Mini window requires the updated desktop app'); }
    }}>{pinned ? 'Restore window' : 'Pin mini phone'}</button>}
    {stats.map((line,i) => <div key={i}>{line}</div>)}
    {message}
  </aside>;
}
