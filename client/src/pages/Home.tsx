import { useNavigate, Link } from 'react-router-dom';
import { canControl } from '@fssphone/shared';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function Home() {
  const navigate = useNavigate();
  const { user, isLoading, isAdmin, login, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'var(--console-bg)' }}>
      <div className="w-full max-w-lg">
        <div className="panel" style={{ border: '3px solid var(--panel-edge)', borderRadius: '4px', padding: '20px' }}>
          <div className="flex justify-between items-center mb-4">
            <div className="screw" />
            <div className="flex items-center gap-2">
              <span className="panel-label">vFSS Phone Simulator</span>
              <button onClick={() => navigate('/settings')} className="hw-btn px-2 py-1 text-xs text-gray-400" title="Settings">
                {'\u2699'}
              </button>
              {isAdmin && (
                <button onClick={() => navigate('/admin')} className="hw-btn px-2 py-1 text-xs text-gray-400">Admin</button>
              )}
              <button onClick={toggleTheme} className="hw-btn px-2 py-1 text-xs text-gray-400" title="Toggle theme">
                {theme === 'dark' ? '\u2600' : '\u263E'}
              </button>
            </div>
            <div className="screw" />
          </div>

          <div className="lcd-display p-4 mb-4 text-center">
            <div className="lcd-text lcd-green text-2xl tracking-widest mb-1">vFSS PHONE</div>
            <div className="lcd-text lcd-dim text-xs tracking-wider">IFR CLEARANCE DELIVERY — WEBRTC VOICE</div>
            <div className="lcd-text lcd-dim text-xs mt-2">VATSIM • ZLC ARTCC SALT LAKE CITY</div>
          </div>

          {isLoading ? (
            <div className="lcd-display p-4 text-center">
              <span className="lcd-text lcd-dim text-sm">LOADING...</span>
            </div>
          ) : user ? (
            <>
              <div className="lcd-display p-3 mb-4 flex justify-between items-center">
                <div>
                  <span className="lcd-text lcd-green text-sm">{user.name.toUpperCase()}</span>
                  <span className="lcd-text lcd-dim text-xs ml-3">CID {user.cid} • {user.ratingShort}</span>
                </div>
                <button onClick={logout} className="hw-btn px-3 py-1 text-xs text-gray-400">
                  SIGN OUT
                </button>
              </div>

              <div className={`grid ${canControl(user.rating) ? 'grid-cols-2' : 'grid-cols-1'} gap-3 mb-4`}>
                <button onClick={() => navigate('/pilot')} className="hw-btn p-4 text-center">
                  <div className="lcd-text lcd-green text-lg mb-1">PILOT</div>
                  <div className="panel-label" style={{ fontSize: '8px' }}>CALL vFSS CONTROLLERS</div>
                </button>
                {canControl(user.rating) && (
                  <button onClick={() => navigate('/controller')} className="hw-btn-green hw-btn p-4 text-center">
                    <div className="lcd-text lcd-amber text-lg mb-1">CONTROLLER</div>
                    <div className="panel-label" style={{ fontSize: '8px' }}>ANSWER PILOT CALLS</div>
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="text-center mb-4">
              <div className="lcd-display p-4 mb-3">
                <span className="lcd-text lcd-dim text-xs">SIGN IN WITH VATSIM TO BEGIN</span>
              </div>
              <button onClick={login} className="hw-btn-green hw-btn w-full p-3 text-sm text-green-200 tracking-wider">
                SIGN IN WITH VATSIM
              </button>
            </div>
          )}

          <div className="text-center mt-4 pt-3" style={{ borderTop: '1px solid var(--panel-edge)' }}>
            <span className="panel-label">ZLC ARTCC — SALT LAKE CITY</span>
            <div className="mt-2" style={{ fontSize: '8px', color: '#555', letterSpacing: '0.05em' }}>
              DESIGNED AND IMPROVED BY @MIGUELLINI37 AND THE ZLC (SALT LAKE ARTCC) TEAM
            </div>
            <div className="mt-2">
              <Link to="/privacy" className="panel-label" style={{ color: 'var(--lcd-dim)', fontSize: '8px' }}>PRIVACY POLICY</Link>
            </div>
          </div>

          <div className="flex justify-between mt-4">
            <div className="screw" />
            <div className="screw" />
          </div>
        </div>
      </div>
    </div>
  );
}
