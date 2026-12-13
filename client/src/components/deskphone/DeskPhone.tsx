import { keyClick } from '../../utils/phoneSounds';
import { useSyncExternalStore } from 'react';
import { MAX_LINES, ZLC_SECTOR_IDS, coverage, parseSectors, sectorOfPosition } from '@fssphone/shared';
import type { useControllerPhone } from '../../hooks/useControllerPhone';
import { useClock } from '../../hooks/useClock';
import { getControllers, subscribeToControllers } from '../../services/controllerDirectory';
import socketService from '../../services/socketService';
import { isLineTalking, selectedLine, type DeskLine } from '../../utils/callState';
import Handset from './Handset';
import Keypad from './Keypad';
import PhoneScreen, { lineStatus } from './PhoneScreen';
import Softkeys, { type Softkey } from './Softkeys';

interface DeskPhoneProps {
  phone: ReturnType<typeof useControllerPhone>;
  position: string;
  onPositionChange: (position: string) => void;
  /** Sectors typed by the controller. Blank means the one in the position name. */
  sectors: string;
  onSectorsChange: (sectors: string) => void;
  alert: string | null;
}

type Lamp = 'off' | 'green' | 'red';

function lineLamp(line: DeskLine | undefined): { lamp: Lamp; flash: boolean } {
  if (line?.phase === 'incoming') return { lamp: 'red', flash: true };
  if (line?.held) return { lamp: 'green', flash: true };
  return { lamp: line?.phase === 'connected' ? 'green' : 'off', flash: false };
}

/** What the idle screen says this position is working, counting sectors it covers for others. */
function coverageText(mine: string[], staffed: string[]): string {
  if (mine.length === 0) return '';
  const covered = coverage(mine, staffed);
  const others = covered.filter(sector => !ZLC_SECTOR_IDS.includes(sector));
  if (covered.length - others.length === ZLC_SECTOR_IDS.length) {
    return ['Working all ZLC sectors', ...others].join(' ');
  }
  return `Working ${covered.length === 1 ? 'sector' : 'sectors'} ${covered.join(' ')}`;
}

export default function DeskPhone({ phone, position, onPositionChange, sectors, onSectorsChange, alert }: DeskPhoneProps) {
  const { state, voice, isConnected } = phone;
  const { phase, lines, view, recents, recentIndex, dial, dialing } = state;
  const now = useClock();

  const line = selectedLine(state);
  const ringing = lines.some(each => each.phase === 'incoming');
  const lifted = lines.some(each => each.phase !== 'incoming' && !each.held);
  const online = phase === 'ready';
  const typed = parseSectors(sectors);
  const autoSector = sectorOfPosition(position);
  const canGoOnline = isConnected && position.trim() !== '' && typed.unknown.length === 0;
  const controllers = useSyncExternalStore(subscribeToControllers, getControllers);
  const me = online ? controllers.find(c => c.connectionId === socketService.connectionId) : undefined;
  const working = coverageText(me?.sectors ?? [], controllers.flatMap(c => c.sectors ?? []));
  const lastCaller = recents.find(recent => !recent.outbound) ?? recents[0];
  const chosenRecent = recents[recentIndex];

  const goOnline = () => { if (canGoOnline) phone.goOnline(position, sectors.trim() ? typed.sectors : null); };
  const end: Softkey = { label: 'End', onPress: phone.hangUp };
  const recentsKey: Softkey = { label: 'Recents', onPress: phone.showRecents };

  let softkeys: Softkey[];
  if (phase === 'offline') softkeys = [{ label: 'Go Online', onPress: goOnline, disabled: !canGoOnline }];
  else if (phase === 'registering') softkeys = [{ label: 'Cancel', onPress: phone.goOffline }];
  else if (view === 'recents') {
    softkeys = [
      { label: 'Call', onPress: () => chosenRecent && phone.dial(chosenRecent.cid), disabled: !chosenRecent },
      { label: 'Exit', onPress: phone.showLines },
    ];
  } else if (dial || dialing) {
    softkeys = [
      { label: 'Call', onPress: () => phone.dial(dial), disabled: !dial || Boolean(dialing) },
      { label: 'Delete', onPress: phone.backspace, disabled: !dial },
    ];
  } else if (!line) softkeys = [recentsKey];
  else if (line.phase === 'incoming') {
    softkeys = [{ label: 'Answer', onPress: () => void phone.answer(line.id) }, { label: 'Decline', onPress: phone.decline }];
  } else if (line.held) softkeys = [{ label: 'Resume', onPress: () => phone.resume(line.id) }, end, recentsKey];
  else if (isLineTalking(line)) softkeys = [{ label: 'Hold', onPress: phone.hold }, end, recentsKey];
  else softkeys = [end];

  const features: Array<{ label: string; onPress: () => void; disabled: boolean }> = [
    { label: 'Recents', onPress: phone.showRecents, disabled: !online },
    { label: 'Call back', onPress: () => lastCaller && phone.dial(lastCaller.cid), disabled: !online || !lastCaller },
    { label: phone.quiet ? 'DND on' : 'DND', onPress: phone.toggleQuiet, disabled: !online },
    { label: online ? 'Sign off' : '', onPress: phone.goOffline, disabled: !online },
  ];

  /** Up and down move through recent calls, or through the calls on the phone. */
  const move = (step: number) => {
    if (view === 'recents') {
      phone.moveRecent(step);
      return;
    }
    if (lines.length === 0) return;
    const index = lines.findIndex(each => each.id === state.selectedId);
    const next = lines[(index + step + lines.length) % lines.length];
    // Selecting never answers or resumes a call; the Select key does that
    if (next && next.id !== state.selectedId) phone.select(next.id);
  };
  const select = () => {
    if (view === 'recents') {
      if (chosenRecent) phone.dial(chosenRecent.cid);
    } else if (dial) phone.dial(dial);
    else if (line) phone.pressLine(line.id);
  };
  const back = () => {
    if (view === 'recents') phone.showLines();
    else phone.backspace();
  };

  return (
    <div className="desk-phone" onClickCapture={event => {
      if ((event.target as HTMLElement).closest('button:not(:disabled)')) keyClick();
    }}>
      <Handset ringing={ringing} lifted={lifted} onAnswer={() => void phone.answer()} onHangUp={phone.hangUp} />

      <div className="desk-body">
        <div className="desk-brand">
          <svg aria-hidden="true" viewBox="0 0 38 20" width="38" fill="currentColor">
            <path d="M0 3h14l5 11 5-11h14l-2 3h-9l-1 2h8l-2 3h-8l-4 8h-2l-4-8H6L4 8h8l-1-2H2Z" />
          </svg>
          <span>vFSS</span>
          <small>Flight Service</small>
        </div>

        <div className="desk-display">
          <div className="desk-side desk-side-left">
            {features.map((feature, i) => (
              <button key={i} type="button" className="desk-side-key" disabled={feature.disabled}
                aria-label={feature.label || `Unused key ${i + 1}`} aria-hidden={feature.label ? undefined : true}
                tabIndex={feature.label ? undefined : -1} onClick={feature.onPress}>
                <span className={i === 2 && phone.quiet ? 'desk-led desk-led-red' : 'desk-led'} />
              </button>
            ))}
          </div>

          <div className="desk-glass">
            <PhoneScreen
              state={state}
              now={now}
              isConnected={isConnected}
              isMuted={voice.isMuted}
              audioBlocked={voice.audioBlocked}
              alert={alert}
              position={position}
              featureLabels={features.map(feature => feature.label)}
              onPositionChange={onPositionChange}
              sectors={sectors}
              sectorsHint={typed.unknown.length > 0 ? `Unknown sector: ${typed.unknown.join(' ')}` : autoSector ? `Auto: ${autoSector}` : 'Auto: none'}
              sectorsInvalid={typed.unknown.length > 0}
              working={working}
              onSectorsChange={onSectorsChange}
              onSubmit={goOnline}
              onEnableAudio={voice.playRemoteAudio}
            />
            <Softkeys keys={softkeys} />
          </div>

          <div className="desk-side desk-side-right">
            {Array.from({ length: MAX_LINES }, (_, i) => {
              const each = lines[i];
              const { lamp, flash } = lineLamp(each);
              return (
                <button key={i} type="button" className="desk-side-key" disabled={!each}
                  aria-label={each ? `Call ${i + 1}, CID ${each.cid}, ${lineStatus(each)}` : `Call ${i + 1}, empty`}
                  onClick={() => each && phone.pressLine(each.id)}>
                  <span className={`desk-led desk-led-${lamp} ${flash ? 'desk-flash' : ''}`} />
                </button>
              );
            })}
          </div>
        </div>

        <div className="desk-controls">
          <div className="desk-nav-row">
            <button type="button" className="desk-key desk-oval" onClick={back} disabled={!online}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 5 3 11l6 6M4 11h11q6 0 6 7"/></svg>
              Back
            </button>
            <div className="desk-nav" role="group" aria-label="Navigation">
              <button type="button" className="desk-nav-up" aria-label="Up" disabled={!online} onClick={() => move(-1)} />
              <button type="button" className="desk-nav-select" aria-label="Select" disabled={!online} onClick={select} />
              <button type="button" className="desk-nav-down" aria-label="Down" disabled={!online} onClick={() => move(1)} />
            </div>
            <button type="button" className="desk-key desk-oval desk-release" onClick={phone.hangUp}
              disabled={!line || line.phase === 'incoming'}>
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path fill="currentColor" stroke="none" d="M1 12Q12 2 23 12v4l-5 1-2-5q-4-1-8 0l-2 5-5-1Z"/>
              </svg>
              End
            </button>
          </div>

          <div className="desk-lower">
            <div className="desk-volume" role="group" aria-label={`Volume ${Math.round(voice.volume * 100)}%`}>
              <button type="button" className="desk-key" aria-label="Volume down" onClick={() => phone.changeVolume(-0.1)}>−</button>
              <span aria-hidden="true">
                {Array.from({ length: 10 }, (_, i) => (
                  <i key={i} className={i < Math.round(voice.volume * 10) ? 'lit' : ''} />
                ))}
              </span>
              <button type="button" className="desk-key" aria-label="Volume up" onClick={() => phone.changeVolume(0.1)}>+</button>
            </div>

            <Keypad onKey={phone.pressKey} />

            <div className="desk-function-keys">
              <button type="button" className="desk-key desk-oval" aria-pressed={Boolean(line?.held)}
                disabled={!line || (!line.held && !isLineTalking(line))}
                onClick={() => (line?.held ? phone.resume(line.id) : phone.hold())}>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path strokeWidth="4" d="M8 5v14m8-14v14"/></svg>
                Hold
              </button>
              <button type="button" className="desk-key desk-oval desk-mute" aria-label="Mute" aria-pressed={voice.isMuted}
                disabled={!lifted} onClick={voice.toggleMute}>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M9 5a3 3 0 0 1 6 0v6M9 9v2a3 3 0 0 0 4 3M5 10a7 7 0 0 0 11 6m2-3 1-3m-7 7v5m-4 0h8M2 2l20 20"/>
                </svg>
                Mute
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
