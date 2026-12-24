import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export function AuthModal({ open, onClose, onLogin, onSignup }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'login') {
        await onLogin({ email, password });
      } else {
        await onSignup({ email, password, name });
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const quickFill = (role) => {
    setMode('login');
    setError('');
    if (role === 'admin') {
      setEmail('admin@krikbuzz.live');
      setPassword('Admin@12345');
    } else {
      setEmail('fan@krikbuzz.live');
      setPassword('Fan@12345');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="section-header" style={{ marginBottom: 4 }}>
          <h2 id="auth-modal-title" className="section-title">
            {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create Fan Account'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close sign in dialog">
            <X size={16} />
          </button>
        </div>

        <div className="innings-toggle" style={{ width: '100%', marginTop: 10 }}>
          <button type="button" style={{ flex: 1 }} className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>
            Log in
          </button>
          <button type="button" style={{ flex: 1 }} className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); setError(''); }}>
            Sign up
          </button>
        </div>

        <form className="form-stack" onSubmit={submit}>
          {mode === 'signup' && (
            <label className="field-label">
              Name
              <input className="text-input" type="text" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your display name" />
            </label>
          )}
          <label className="field-label">
            Email
            <input className="text-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
          </label>
          <label className="field-label">
            Password
            <input className="text-input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 6 characters" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </label>

          {error && (
            <div className="banner error" role="alert" style={{ margin: 0 }}>
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: '100%', padding: 11 }}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>

        <div className="demo-fills">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFill('fan')}>
            Fill Demo Fan
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => quickFill('admin')}>
            Fill Demo Admin
          </button>
        </div>
      </div>
    </div>
  );
}
