import { Bell, BellOff, LogIn, LogOut, Radio, Shield } from 'lucide-react';

export function Header({
  status,
  lastSeq,
  user,
  pushEnabled,
  pushSupported,
  onTogglePush,
  onOpenAuth,
  onLogout,
}) {
  const statusLabel =
    status === 'live'
      ? 'Live'
      : status === 'reconnecting'
        ? 'Syncing…'
        : status === 'offline'
          ? 'Offline'
          : 'Connecting…';

  return (
    <header className="site-header">
      <div className="container header-inner">
        <a href="#main-content" className="brand" aria-label="Krikbuzz Live home">
          <img src="/icon.svg" alt="" className="brand-mark" width="32" height="32" />
          <span className="brand-text">
            Krikbuzz
            <span className="brand-live-tag">LIVE</span>
          </span>
        </a>

        <div className="header-controls">
          <div
            className={`status-pill ${status}`}
            role="status"
            aria-live="polite"
            title={`WebSocket status: ${statusLabel} (seq #${lastSeq})`}
          >
            {status === 'live' ? <span className="pulse-dot" aria-hidden="true" /> : <Radio size={12} aria-hidden="true" />}
            <span>{statusLabel}</span>
          </div>

          {pushSupported && (
            <button
              type="button"
              className={`icon-btn ${pushEnabled ? 'active' : ''}`}
              onClick={onTogglePush}
              aria-label={pushEnabled ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
              aria-pressed={pushEnabled}
              title={pushEnabled ? 'Wicket alerts ON' : 'Enable wicket push alerts'}
            >
              {pushEnabled ? <Bell size={16} /> : <BellOff size={16} />}
            </button>
          )}

          {user ? (
            <>
              <div className="user-chip" title={`${user.name} (${user.role})`}>
                <span className="user-avatar" aria-hidden="true">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="user-name-trunc">{user.name}</span>
                {user.role === 'admin' && (
                  <span className="role-badge admin" aria-label="Admin role">
                    <Shield size={9} style={{ verticalAlign: '-1px', marginRight: 2 }} />
                    Admin
                  </span>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={onLogout}
                aria-label="Log out"
                title="Log out"
              >
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAuth}>
              <LogIn size={14} aria-hidden="true" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
