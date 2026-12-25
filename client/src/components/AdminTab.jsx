import { useState } from 'react';
import { FastForward, Pause, Play, RotateCcw, Shield, Zap } from 'lucide-react';

export function AdminTab({ matchId, isPaused, instanceId, onSimulate }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const run = async (label, payload) => {
    setBusy(true);
    setMsg(null);
    try {
      await onSimulate(payload);
      setMsg({ type: 'ok', text: `Triggered "${label}" on ${matchId}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err.message || 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card card-pad" aria-label="Match control console">
      <div className="section-header">
        <h2 className="section-title">
          <Shield size={16} color="#fbbf24" aria-hidden="true" />
          Umpire Controls
        </h2>
        <span className="sync-chip">{instanceId || 'local'}</span>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Admin-only live simulator (<code>POST /api/matches/{matchId}/simulate</code>). Trigger a four, six, wicket, wide, or full over to watch effects and scoring live.
      </p>

      <div className="admin-grid">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run('Bowl Ball', {})}>
          <Zap size={14} /> Bowl Ball
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Finish Over', { action: 'finish_over' })}>
          <FastForward size={14} /> Finish Over
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => run(isPaused ? 'Resume' : 'Pause', { action: isPaused ? 'resume' : 'pause' })}
        >
          {isPaused ? <Play size={14} /> : <Pause size={14} />}
          {isPaused ? 'Resume Auto' : 'Pause Auto'}
        </button>
        <button type="button" className="btn btn-team" disabled={busy} onClick={() => run('Force FOUR', { runs: 4 })}>
          Force FOUR (4)
        </button>
        <button type="button" className="btn btn-secondary" style={{ borderColor: 'rgba(251,191,36,0.5)', color: 'var(--gold-bright)' }} disabled={busy} onClick={() => run('Force SIX', { runs: 6 })}>
          Force SIX (6)
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run('Force Wicket', { isWicket: true })}>
          Force WICKET (W)
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Force Wide', { extraType: 'wide', runs: 1 })}>
          Force Wide
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Force No-ball', { extraType: 'noball', runs: 1 })}>
          Force No-ball
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run('New Match Cycle', { action: 'reset' })}>
          <RotateCcw size={14} /> Reset Match
        </button>
      </div>

      {msg && (
        <div className={`banner ${msg.type === 'err' ? 'error' : 'replay'}`} role="status" style={{ marginTop: 12 }}>
          <span>{msg.text}</span>
        </div>
      )}
    </section>
  );
}
