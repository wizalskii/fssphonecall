import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MAX_BAN_REASON_LENGTH, type AdminSnapshot, type AllowedController, type AuditEntry, type Ban,
} from '@fssphone/shared';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatTime } from '../hooks/useClock';
import { adminApi } from '../services/adminApi';
import { describeEntry, entryDetails } from '../utils/audit';
import './admin.css';

const REFRESH_MS = 15_000;
const isCid = (value: string) => /^[1-9][0-9]{0,9}$/.test(value);
const digits = (value: string) => value.replace(/[^0-9]/g, '').slice(0, 10);
const when = (at: number) => {
  const date = new Date(at);
  return `${formatDate(date, { month: 'short', day: 'numeric' })} ${formatTime(date, true)}`;
};

export default function Admin() {
  const navigate = useNavigate();
  const { token, isAdmin } = useAuth();

  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [more, setMore] = useState(false);
  const [bans, setBans] = useState<Ban[]>([]);
  const [allowed, setAllowed] = useState<AllowedController[]>([]);
  const [admins, setAdmins] = useState<string[]>([]);
  const [allowCid, setAllowCid] = useState('');
  const [filter, setFilter] = useState('');
  const [banCid, setBanCid] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Older pages stay on screen until the filter changes, so refreshing mustn't drop them
  const olderLoaded = useRef(false);
  const reasonInput = useRef<HTMLInputElement>(null);

  const appliedFilter = isCid(filter) ? filter : '';

  const refresh = useCallback(async () => {
    if (!token || !isAdmin) return;
    try {
      const [now, banList, controllerList, log] = await Promise.all([
        adminApi.now(token),
        adminApi.bans(token),
        adminApi.controllers(token),
        olderLoaded.current ? null : adminApi.log(token, { cid: appliedFilter }),
      ]);
      setSnapshot(now);
      setBans(banList.bans);
      setAllowed(controllerList.controllers);
      setAdmins(controllerList.admins);
      if (log) {
        setEntries(log.entries);
        setMore(log.more);
      }
      setError(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not load');
    }
  }, [token, isAdmin, appliedFilter]);

  useEffect(() => {
    olderLoaded.current = false;
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const loadOlder = async () => {
    const last = entries[entries.length - 1];
    if (!token || !last) return;
    try {
      const log = await adminApi.log(token, { cid: appliedFilter, before: last.id });
      olderLoaded.current = true;
      setEntries(current => [...current, ...log.entries]);
      setMore(log.more);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not load');
    }
  };

  const change = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      olderLoaded.current = false;
      await refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That didn\'t work');
    } finally {
      setBusy(false);
    }
  };

  const submitBan = (event: FormEvent) => {
    event.preventDefault();
    if (!token || !isCid(banCid)) return;
    void change(async () => {
      await adminApi.ban(token, banCid, reason);
      setBanCid('');
      setReason('');
    });
  };

  const submitAllow = (event: FormEvent) => {
    event.preventDefault();
    if (!token || !isCid(allowCid)) return;
    void change(async () => {
      await adminApi.allow(token, allowCid);
      setAllowCid('');
    });
  };

  /** Fills in the ban form. Nothing happens until the admin presses Ban. */
  const startBan = (cid: string) => {
    setBanCid(cid);
    reasonInput.current?.focus();
  };

  const banned = new Set(bans.map(ban => ban.cid));
  const cidCell = (cid: string | undefined) => cid ? (
    <button type="button" className="admin-cid" title="Show this CID's activity" onClick={() => setFilter(cid)}>
      {cid}{banned.has(cid) && <span className="admin-flag">Banned</span>}
    </button>
  ) : null;

  if (!isAdmin) {
    return (
      <main className="admin-page">
        <div className="panel admin-panel">
          <h1 className="lcd-text lcd-amber text-base">Admins only</h1>
          <p className="admin-note">This page is for the people who run vFSS Phone.</p>
          <button type="button" className="hw-btn px-3 py-1 text-xs text-gray-400" onClick={() => navigate('/')}>Back</button>
        </div>
      </main>
    );
  }

  return (
    <main className="admin-page">
      <div className="panel admin-panel">
        <header className="admin-head">
          <h1 className="lcd-text lcd-green text-xl">Admin</h1>
          <div className="admin-head-actions">
            <button type="button" className="hw-btn px-3 py-1 text-xs text-gray-400" onClick={() => void change(async () => {})} disabled={busy}>
              Refresh
            </button>
            <button type="button" className="hw-btn px-3 py-1 text-xs text-gray-400" onClick={() => navigate('/')}>Back</button>
          </div>
        </header>
        {error && <p className="admin-error" role="alert">{error}</p>}

        <section aria-labelledby="admin-now">
          <h2 id="admin-now" className="panel-label">Connected now</h2>
          <div className="lcd-display admin-table-wrap">
            {!snapshot ? <p className="admin-empty">Loading…</p> : snapshot.connections.length === 0 ? (
              <p className="admin-empty">Nobody is connected</p>
            ) : (
              <table className="admin-table">
                <thead><tr><th>CID</th><th>Rating</th><th>Doing</th><th>On a call with</th><th /></tr></thead>
                <tbody>
                  {snapshot.connections.map((who, i) => {
                    const calls = snapshot.calls.filter(call => call.pilot === who.cid || call.controller === who.cid);
                    return (
                      <tr key={`${who.cid}-${i}`}>
                        <td>{cidCell(who.cid)}</td>
                        <td>{who.rating}</td>
                        <td>
                          {who.position ? `Controller: ${who.position}` : who.phone ? 'Pilot phone open' : 'Connected'}
                          {who.shownAs && ` (shown as CID ${who.shownAs})`}
                        </td>
                        <td>
                          {calls.map(call => (
                            <span key={call.id} className="admin-call">
                              {call.pilot === who.cid ? call.controller : call.pilot} ({call.status})
                            </span>
                          ))}
                        </td>
                        <td className="admin-actions">
                          <button type="button" className="hw-btn px-2 py-1 text-xs text-gray-400" disabled={busy}
                            title="Ends their calls and signs this person out. They can sign in again."
                            onClick={() => token && void change(() => adminApi.disconnect(token, who.cid))}>
                            Disconnect
                          </button>
                          {!banned.has(who.cid) && (
                            <button type="button" className="hw-btn hw-btn-red px-2 py-1 text-xs" onClick={() => startBan(who.cid)}>Ban…</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section aria-labelledby="admin-controllers">
          <h2 id="admin-controllers" className="panel-label">Controller list</h2>
          <p className="admin-note">
            Only these CIDs and admins can sign on as a controller. They also need an S1 rating or higher. Pilots don't need to be listed.
          </p>
          <form className="admin-ban-form" onSubmit={submitAllow}>
            <label>
              <span className="panel-label">CID</span>
              <input className="panel-input px-3 py-2 text-sm" value={allowCid} inputMode="numeric" autoComplete="off"
                onChange={e => setAllowCid(digits(e.target.value))} />
            </label>
            <button type="submit" className="hw-btn hw-btn-green px-4 py-2 text-xs" disabled={busy || !isCid(allowCid)}>Add controller</button>
          </form>
          <div className="lcd-display admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>CID</th><th>Added</th><th>By</th><th /></tr></thead>
              <tbody>
                {admins.map(cid => (
                  <tr key={`admin-${cid}`}>
                    <td>{cidCell(cid)}</td>
                    <td>Admin</td>
                    <td />
                    <td />
                  </tr>
                ))}
                {allowed.map(each => (
                  <tr key={each.cid}>
                    <td>{cidCell(each.cid)}</td>
                    <td>{when(each.at)}</td>
                    <td>{each.by}</td>
                    <td className="admin-actions">
                      <button type="button" className="hw-btn px-2 py-1 text-xs text-gray-400" disabled={busy}
                        onClick={() => token && void change(() => adminApi.disallow(token, each.cid))}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="admin-bans">
          <h2 id="admin-bans" className="panel-label">Bans</h2>
          <form className="admin-ban-form" onSubmit={submitBan}>
            <label>
              <span className="panel-label">CID</span>
              <input className="panel-input px-3 py-2 text-sm" value={banCid} inputMode="numeric" autoComplete="off"
                onChange={e => setBanCid(digits(e.target.value))} />
            </label>
            <label className="admin-grow">
              <span className="panel-label">Reason (only admins see it)</span>
              <input ref={reasonInput} className="panel-input px-3 py-2 text-sm" value={reason} maxLength={MAX_BAN_REASON_LENGTH}
                autoComplete="off" onChange={e => setReason(e.target.value)} />
            </label>
            <button type="submit" className="hw-btn hw-btn-red px-4 py-2 text-xs" disabled={busy || !isCid(banCid)}>Ban</button>
          </form>
          <div className="lcd-display admin-table-wrap">
            {bans.length === 0 ? <p className="admin-empty">Nobody is banned</p> : (
              <table className="admin-table">
                <thead><tr><th>CID</th><th>Since</th><th>By</th><th>Reason</th><th /></tr></thead>
                <tbody>
                  {bans.map(ban => (
                    <tr key={ban.cid}>
                      <td>{cidCell(ban.cid)}</td>
                      <td>{when(ban.at)}</td>
                      <td>{ban.by}</td>
                      <td className="admin-wrap">{ban.reason}</td>
                      <td className="admin-actions">
                        <button type="button" className="hw-btn px-2 py-1 text-xs text-gray-400" disabled={busy}
                          onClick={() => token && void change(() => adminApi.unban(token, ban.cid))}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        <section aria-labelledby="admin-log">
          <div className="admin-log-head">
            <h2 id="admin-log" className="panel-label">Activity, last 14 days</h2>
            <label>
              <span className="panel-label">Only CID</span>
              <input className="panel-input px-2 py-1 text-sm" value={filter} inputMode="numeric" autoComplete="off"
                placeholder="Everyone" onChange={e => setFilter(digits(e.target.value))} />
            </label>
            {filter && (
              <button type="button" className="hw-btn px-2 py-1 text-xs text-gray-400" onClick={() => setFilter('')}>Show everyone</button>
            )}
          </div>
          <div className="lcd-display admin-table-wrap">
            {entries.length === 0 ? <p className="admin-empty">Nothing recorded</p> : (
              <table className="admin-table">
                <thead><tr><th>When</th><th>CID</th><th>What</th><th>With</th><th>Details</th></tr></thead>
                <tbody>
                  {entries.map(entry => (
                    <tr key={entry.id}>
                      <td>{when(entry.at)}</td>
                      <td>{cidCell(entry.cid)}</td>
                      <td>{describeEntry(entry)}</td>
                      <td>{cidCell(entry.other)}</td>
                      <td className="admin-wrap">{entryDetails(entry)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {more && (
            <button type="button" className="hw-btn px-3 py-1 text-xs text-gray-400 mt-2" onClick={() => void loadOlder()}>Load older</button>
          )}
        </section>
      </div>
    </main>
  );
}
