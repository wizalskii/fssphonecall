import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkForDesktopUpdate, getDesktopRelease, getDesktopVersion, installDesktopUpdate, isDesktop,
} from '../../services/desktop';
import { installerFor, updateStep, type DesktopRelease } from '../../utils/desktopUpdate';
import './desktopUpdate.css';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
const TRIED_KEY = 'fssphone_update_tried';
const RECHECK_MS = 30 * 60 * 1000;

type View =
  | { kind: 'hidden' }
  | { kind: 'installing'; version: string | null }
  | { kind: 'offer'; version: string }
  /** `blocking` covers the app. It is only set as the app opens, never during a call. */
  | { kind: 'require'; blocking: boolean; canInstall: boolean };

/**
 * Keeps the desktop app current. Updates install by themselves as the app opens.
 * While it is in use, the user picks the moment. Copies older than the server's
 * minimum version can't be used until they update. Shows nothing in a browser.
 */
export default function DesktopUpdate() {
  const [view, setView] = useState<View>({ kind: 'hidden' });
  const [release, setRelease] = useState<DesktopRelease | null>(null);
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const installing = useRef(false);

  const install = useCallback(async (version: string | null, required: boolean, blocking: boolean) => {
    if (installing.current) return;
    installing.current = true;
    setFailed(false);
    setView({ kind: 'installing', version });
    try {
      if (version) localStorage.setItem(TRIED_KEY, version);
      // On success the app restarts, so anything after this line means it didn't update
      await installDesktopUpdate();
    } catch {
      setFailed(true);
    }
    installing.current = false;
    setView(required || !version ? { kind: 'require', blocking, canInstall: true } : { kind: 'offer', version });
  }, []);

  const check = useCallback(async (atLaunch: boolean) => {
    if (installing.current) return;
    const current = await getDesktopVersion().catch(() => null);
    if (!current) return;
    const [found, available] = await Promise.all([
      getDesktopRelease(SERVER_URL, current),
      checkForDesktopUpdate().catch(() => null),
    ]);
    setRelease(found);
    const required = Boolean(found?.required);
    const step = updateStep({
      required,
      available: Boolean(available),
      atLaunch,
      alreadyTried: Boolean(available) && localStorage.getItem(TRIED_KEY) === available,
    });
    if (step === 'install') void install(available, required, atLaunch);
    else if (step === 'offer' && available) setView({ kind: 'offer', version: available });
    else if (step === 'require') {
      setView(now => ({
        kind: 'require',
        // Once the app is in use it is never covered, so a call in progress keeps its controls
        blocking: atLaunch || (now.kind === 'require' && now.blocking),
        canInstall: Boolean(available),
      }));
    } else setView({ kind: 'hidden' });
  }, [install]);

  useEffect(() => {
    if (!isDesktop) return;
    void check(true);
    const timer = window.setInterval(() => void check(false), RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [check]);

  if (!isDesktop || view.kind === 'hidden') return null;

  const installer = installerFor(release, navigator.userAgent);
  const download = installer && (
    <a className="hw-btn px-4 py-2 text-xs" href={installer} target="_blank" rel="noreferrer">Download installer</a>
  );

  if (view.kind === 'installing') {
    return (
      <div className="desktop-update-cover" role="alertdialog" aria-labelledby="desktop-update-title" aria-busy="true">
        <div className="desktop-update-card">
          <span className="panel-label">Software update</span>
          <h1 id="desktop-update-title">Updating{view.version ? ` to ${view.version}` : ''}</h1>
          <p>vFSS Phone will restart when it's done.</p>
          <div className="desktop-update-meter" aria-hidden="true"><span /></div>
        </div>
      </div>
    );
  }

  if (view.kind === 'require') {
    const body = (
      <>
        <p>
          {failed ? "The update didn't install. Try again, or download the installer."
            : view.canInstall ? 'This version of vFSS Phone is no longer supported.'
            : "This version of vFSS Phone is no longer supported and can't update itself. Download the new installer."}
        </p>
        <div className="desktop-update-actions">
          {view.canInstall && (
            <button type="button" className="hw-btn hw-btn-green px-4 py-2 text-xs"
              onClick={() => void install(release?.latest ?? null, true, view.blocking)}>
              Update now
            </button>
          )}
          {(!view.canInstall || failed) && download}
        </div>
      </>
    );
    if (!view.blocking) {
      return (
        <div className="desktop-update-bar desktop-update-bar-required" role="alert">
          <strong>Update required</strong>
          {body}
        </div>
      );
    }
    return (
      <div className="desktop-update-cover" role="alertdialog" aria-labelledby="desktop-update-title">
        <div className="desktop-update-card">
          <span className="panel-label">Software update</span>
          <h1 id="desktop-update-title">Update required</h1>
          {body}
        </div>
      </div>
    );
  }

  if (dismissed === view.version) return null;
  return (
    <div className="desktop-update-bar" role="status">
      <strong>Version {view.version} is ready</strong>
      <p>{failed ? "The update didn't install. Try again when you're not on a call." : 'Updating restarts the app and ends any call.'}</p>
      <div className="desktop-update-actions">
        <button type="button" className="hw-btn hw-btn-green px-3 py-1 text-xs" onClick={() => void install(view.version, false, false)}>
          Restart and update
        </button>
        <button type="button" className="hw-btn px-3 py-1 text-xs" onClick={() => setDismissed(view.version)}>Later</button>
      </div>
    </div>
  );
}
