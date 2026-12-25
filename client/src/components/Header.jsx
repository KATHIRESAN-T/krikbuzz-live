import { Bell, BellOff, LogIn, LogOut, Radio, Shield, Volume2, VolumeX } from 'lucide-react';

export function Header({
  status,
  lastSeq,
  user,
  pushEnabled,
  pushSupported,
  sfxEnabled,
  onToggleSfx,
  onTogglePush,
  onOpenAuth,
  onLogout,
}) {
  const statusLabel =
    status === 'live'
      ? 'On Air'
      : status === 'reconnecting'
        ? 'Syncing'
        : status === 'offline'
          ? 'Offline'
          : 'Connecting';

  return (
    <header className="site-header">
      <div className="container header-inner">
        <a href="#main-content" className="brand" aria-label="Krikbuzz Live home">
          <img src="/icon.svg" alt="" className="brand-mark" width="32" height="32" />
          <span className="brand-wordmark">
            <span className="brand-text">
              Krik<span className="brand-accent">buzz</span>
            </span>
            <span className="brand-live-tag">LIVE</span>
          </span>
        </a>

        <div className="header-controls">
          <div
            className={`status-pill ${status}`}
            role="status"
            aria-live="polite"
            title={`Connection: ${statusLabel} (sync #${lastSeq})`}
          >
            {status === 'live' ? (
              <span className="pulse-dot" aria-hidden="true" />
            ) : (
              <Radio size={12} aria-hidden="true" />
            )}
            <span>{statusLabel}</span>
          </div>

          <button
            type="button"
            className={`icon-btn ${sfxEnabled ? 'active' : ''}`}
            onClick={onToggleSfx}
            aria-label={sfxEnabled ? 'Mute match sound effects' : 'Enable match sound effects'}
            aria-pressed={sfxEnabled}
            title={sfxEnabled ? 'Stadium SFX ON' : 'Enable sound effects for 4 / 6 / W'}
          >
            {sfxEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          {pushSupported && (
            <button
              type="button"
              className={`icon-btn ${pushEnabled ? 'active' : ''}`}
              onClick={onTogglePush}
              aria-label={pushEnabled ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
              aria-pressed={pushEnabled}
              title={pushEnabled ? 'Wicket alerts ON' : 'Enable wicket alerts'}
            >
              {pushEnabled ? <Bell size={15} /> : <BellOff size={15} />}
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
                    <Shield size={9} />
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
