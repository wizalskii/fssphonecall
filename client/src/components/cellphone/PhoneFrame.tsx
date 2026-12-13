import type { ReactNode } from 'react';
import { formatTime, useClock } from '../../hooks/useClock';
import { BatteryIcon, SignalIcon } from './Icons';

interface PhoneFrameProps {
  island?: ReactNode;
  connected: boolean;
  /** Screens with a dark background need light status bar text. */
  darkScreen: boolean;
  /** Leave out to hide the home bar, such as during a call. */
  onHome?: () => void;
  alert?: string | null;
  children: ReactNode;
}

export default function PhoneFrame({ island, connected, darkScreen, onHome, alert, children }: PhoneFrameProps) {
  const now = useClock();
  return (
    <div className="cell-frame">
      <div className={`cell-screen ${darkScreen ? 'cell-screen-dark' : ''}`}>
        <div className="cell-status">
          <span>{formatTime(now)}</span>
          {island || <span className="cell-camera" aria-hidden="true" />}
          <span className="cell-status-icons" role="img" aria-label={connected ? 'Phone has service' : 'No service'}>
            {connected ? <SignalIcon connected /> : <><small>No Service</small><SignalIcon connected={false} /></>}
            <BatteryIcon />
          </span>
        </div>
        {alert && <div className="cell-alert" role="alert">{alert}</div>}
        <div className="cell-content">{children}</div>
        {onHome && (
          <button type="button" className="cell-home-bar" onClick={onHome} aria-label="Home screen"><span /></button>
        )}
      </div>
    </div>
  );
}
