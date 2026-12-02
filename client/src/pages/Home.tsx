import { useNavigate, Link } from 'react-router-dom';
import { canControl } from '@fssphone/shared';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { formatDate, formatTime, useClock } from '../hooks/useClock';
import './home.css';

export default function Home() {
  const navigate = useNavigate();
  const { user, isLoading, isAdmin, isSigningIn, loginError, login, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const now = useClock();

  return (
    <main className="home-page">
      <div className="home-unit">
        <header className="home-brand">
          <div>
            <b>vFSS</b>
            <small>Flight Service</small>
          </div>
          <nav aria-label="Options">
            {user && <button type="button" className="home-key" onClick={() => navigate('/settings')}>Settings</button>}
            {isAdmin && <button type="button" className="home-key" onClick={() => navigate('/admin')}>Admin</button>}
            <button type="button" className="home-key" onClick={toggleTheme}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
          </nav>
        </header>

        <div className="home-screen">
          <div className="home-screen-top">
            <span>Salt Lake City ARTCC</span>
            <time>{formatDate(now, { month: 'short', day: 'numeric' })} {formatTime(now)}</time>
          </div>

          {isLoading ? (
            <div className="home-screen-body">
              <p className="home-status" role="status">Loading…</p>
            </div>
          ) : user ? (
            <>
              <div className="home-screen-body">
                <p className="home-status">Signed in</p>
                <p className="home-who">
                  {user.name}
                  <span>CID {user.cid} · {user.ratingShort}</span>
                </p>
                <ul className="home-lines">
                  <li>
                    <button type="button" onClick={() => navigate('/pilot')}>
                      <b>Pilot phone</b>
                      <span>Call Flight Service for a clearance</span>
                    </button>
                  </li>
                  {canControl(user.rating) && (
                    <li>
                      <button type="button" className="home-line-desk" onClick={() => navigate('/controller')}>
                        <b>Controller desk</b>
                        <span>Sign on to a position and answer calls</span>
                      </button>
                    </li>
                  )}
                </ul>
              </div>
              <div className="home-softkeys">
                <button type="button" onClick={logout}>Sign out</button>
              </div>
            </>
          ) : (
            <>
              <div className="home-screen-body">
                <p className="home-status" role="status">
                  {isSigningIn ? 'Finish signing in in your browser…' : loginError ?? 'Not signed in'}
                </p>
                <p className="home-who">Phone calls to Flight Service on VATSIM</p>
                <p className="home-note">Sign in with your VATSIM account to call for a clearance, or to answer calls as a controller. Nothing to install.</p>
              </div>
              <div className="home-softkeys">
                <button type="button" className="home-softkey-go" onClick={login} disabled={isSigningIn}>
                  {isSigningIn ? 'Waiting for browser' : 'Sign in with VATSIM'}
                </button>
              </div>
            </>
          )}
        </div>

        <footer className="home-foot">
          <span>Designed and improved by @miguellini37 and the ZLC (Salt Lake ARTCC) team</span>
          <Link to="/privacy">Privacy Policy</Link>
        </footer>
      </div>
    </main>
  );
}
