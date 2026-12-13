import { MAX_CALLSIGN_LENGTH, MAX_LINES } from '@fssphone/shared';
import { formatDate, formatTime } from '../../hooks/useClock';
import { useCallerInfo, type CallerInfo } from '../../hooks/useCallerInfo';
import { selectedLine, type DeskLine, type DeskState } from '../../utils/callState';

interface PhoneScreenProps {
  state: DeskState;
  now: Date;
  isConnected: boolean;
  isMuted: boolean;
  audioBlocked: boolean;
  alert: string | null;
  position: string;
  /** Labels for the keys beside the screen, top to bottom. */
  featureLabels: string[];
  sectors: string;
  /** Shown under the sectors field: what will be used if it's left blank, or what's wrong with it. */
  sectorsHint: string;
  sectorsInvalid: boolean;
  /** The sectors this position works while signed on. */
  working: string;
  onPositionChange: (position: string) => void;
  onSectorsChange: (sectors: string) => void;
  onSubmit: () => void;
  onEnableAudio: () => void;
}

export function lineStatus(line: DeskLine): string {
  if (line.held) return 'On hold';
  return {
    incoming: 'Incoming call', answering: 'Answering…', calling: 'Calling…',
    connecting: 'Connecting…', connected: 'Connected',
  }[line.phase];
}

/** Time on the call, such as "02:15". Empty until the call connects. */
export function callTime(line: DeskLine, now: Date): string {
  if (line.connectedAt === null) return '';
  const seconds = Math.max(0, Math.floor((now.getTime() - line.connectedAt) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const rest = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${rest}` : rest;
}

/** The filed rules and cruising altitude, such as "IFR FL350". */
export function filedText(flight: CallerInfo): string | null {
  return [flight.rules, flight.cruise].filter(Boolean).join(' ') || null;
}

/** Where the aircraft is now, such as "Sector 44, 12,300 ft". */
export function positionText(flight: CallerInfo): string | null {
  const parts = [
    flight.sector ? `Sector ${flight.sector}` : null,
    flight.altitude !== null ? `${flight.altitude.toLocaleString('en-US')} ft` : null,
  ];
  return parts.filter(Boolean).join(', ') || null;
}

function CallDetail({ line, now, isMuted }: { line: DeskLine; now: Date; isMuted: boolean }) {
  const flight = useCallerInfo(line.cid);
  const route = flight && (flight.departure || flight.arrival)
    ? `${flight.departure ?? '----'} to ${flight.arrival ?? '----'}`
    : null;
  const filed = flight && filedText(flight);
  const position = flight && positionText(flight);
  return (
    <div className="desk-detail">
      <div className="desk-detail-status" role="status">
        {lineStatus(line)}{line.outbound && line.phase !== 'calling' ? ' (you called)' : ''}
      </div>
      <div className="desk-caller">
        CID {line.cid}
        {line.testCid && <span className="desk-tag" title="This caller ID was typed in by a tester">Test ID</span>}
      </div>
      {flight ? (
        <dl className="desk-flight">
          <div><dt>Callsign</dt><dd>{flight.callsign}</dd></div>
          {flight.aircraft && <div><dt>Type</dt><dd>{flight.aircraft}</dd></div>}
          {route && <div className="desk-flight-wide"><dt>Route</dt><dd>{route}</dd></div>}
          {filed && <div><dt>Filed</dt><dd>{filed}</dd></div>}
          {flight.squawk && <div><dt>Squawk</dt><dd>{flight.squawk}</dd></div>}
          {position && <div className="desk-flight-wide"><dt>Now</dt><dd>{position}</dd></div>}
        </dl>
      ) : (
        <div className="desk-flight-none">Not found on the network</div>
      )}
      <div className="desk-detail-foot">
        {line.connectedAt !== null && <span role="timer">{callTime(line, now)}</span>}
        {isMuted && !line.held && <span className="desk-muted">Muted</span>}
      </div>
    </div>
  );
}

export default function PhoneScreen({
  state, now, isConnected, isMuted, audioBlocked, alert, position, featureLabels,
  sectors, sectorsHint, sectorsInvalid, working,
  onPositionChange, onSectorsChange, onSubmit, onEnableAudio,
}: PhoneScreenProps) {
  const { phase, lines, notice, reconnecting, view, recents, recentIndex, dial, dialing } = state;
  const line = selectedLine(state);

  const idle = phase === 'ready' && view !== 'recents' && !dial && !dialing && !line;
  const idleStatus = {
    offline: isConnected ? 'Signed off' : 'Connecting to network…',
    registering: reconnecting ? 'Reconnecting…' : 'Signing on…',
    ready: 'Ready',
  }[phase];

  return (
    <div className="desk-screen">
      <div className="desk-screen-top">
        <span>{phase === 'offline' ? 'vFSS' : state.position}</span>
        {idle ? <span>{MAX_LINES - lines.length} of {MAX_LINES} lines free</span> : (
          <time>
            {formatDate(now, { month: 'short', day: 'numeric' })} {formatTime(now)}
          </time>
        )}
      </div>
      {alert && <div className="desk-screen-alert" role="alert">{alert}</div>}

      <div className={`desk-screen-body ${phase === 'ready' ? '' : 'desk-screen-wide'}`}>
        <ul className="desk-rail desk-rail-left" aria-hidden="true">
          {featureLabels.map((label, i) => <li key={i} className={label ? '' : 'desk-rail-empty'}>{label}</li>)}
        </ul>

        <div className="desk-screen-main">
          {phase === 'offline' ? (
            <form onSubmit={e => { e.preventDefault(); onSubmit(); }}>
              <div className="desk-detail-status" role="status">{idleStatus}</div>
              <label htmlFor="desk-position">Position</label>
              <input id="desk-position" value={position} maxLength={MAX_CALLSIGN_LENGTH} placeholder="e.g. Seattle Radio"
                autoComplete="off" onChange={e => onPositionChange(e.target.value)} />
              <label htmlFor="desk-sectors">Sectors</label>
              <input id="desk-sectors" value={sectors} maxLength={120} placeholder={sectorsHint.startsWith('Auto') ? sectorsHint : 'e.g. 44 45'}
                autoComplete="off" inputMode="numeric" aria-invalid={sectorsInvalid} aria-describedby="desk-sectors-hint"
                onChange={e => onSectorsChange(e.target.value)} />
              <small id="desk-sectors-hint" className={sectorsInvalid ? 'desk-field-error' : ''}>
                {sectorsInvalid ? sectorsHint : 'Leave blank to use the position name'}
              </small>
              <button type="submit" hidden />
            </form>
          ) : view === 'recents' ? (
            <div className="desk-recents">
              <div className="desk-detail-status">Recent calls</div>
              {recents.length === 0 ? <p>No calls yet</p> : (
                <ol>
                  {recents.map((recent, i) => (
                    <li key={recent.cid} aria-current={i === recentIndex}>
                      <span>{recent.outbound ? 'Out' : recent.missed ? 'Missed' : 'In'}</span>
                      <b>CID {recent.cid}</b>
                      <time>{formatTime(new Date(recent.at))}</time>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : dial || dialing ? (
            <div className="desk-dial">
              <div className="desk-detail-status" role="status">{dialing ? 'Calling…' : 'Call a pilot by CID'}</div>
              <div className="desk-dial-number">{dialing ?? dial}</div>
            </div>
          ) : line ? (
            <CallDetail line={line} now={now} isMuted={isMuted} />
          ) : (
            <div className="desk-idle">
              <div className="desk-detail-status" role="status">{idleStatus}</div>
              {phase === 'ready' && (
                <time className="desk-idle-time">{formatTime(now)}</time>
              )}
              {phase === 'ready' && (
                <div className="desk-idle-date">
                  {formatDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}
                </div>
              )}
              {phase === 'ready' && working && (
                <div className="desk-idle-sectors">{working}</div>
              )}
            </div>
          )}
          {audioBlocked && (
            <button type="button" className="desk-enable-audio" onClick={onEnableAudio}>Tap to enable audio</button>
          )}
          {notice && <div className="desk-notice" role="alert">{notice}</div>}
        </div>

        {phase === 'ready' && <ul className="desk-rail desk-rail-right" aria-label="Calls">
          {Array.from({ length: MAX_LINES }, (_, i) => {
            const each = lines[i];
            return each ? (
              <li key={each.id} aria-current={each.id === state.selectedId}
                className={each.phase === 'incoming' ? 'desk-rail-ringing' : each.held ? 'desk-rail-held' : ''}>
                <b>{each.cid}</b>
                <span>{each.connectedAt !== null && !each.held ? callTime(each, now) : lineStatus(each).replace('…', '')}</span>
              </li>
            ) : <li key={i} className="desk-rail-empty">Line {i + 1}</li>;
          })}
        </ul>}
      </div>
    </div>
  );
}
