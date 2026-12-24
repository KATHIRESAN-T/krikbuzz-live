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
      setMsg({ type: 'ok', text: `Action "${label}" succeeded on ${matchId}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err.message || 'Simulation action failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card card-pad" aria-label="Admin simulation console">
      <div className="section-header">
        <h2 className="section-title">
          <Shield size={16} color="#fbbf24" aria-hidden="true" />
          Admin Match Console
        </h2>
        <span className="seq-tag">Instance: {instanceId || 'local'}</span>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        Server-enforced admin controls (<code>POST /api/matches/{matchId}/simulate</code>). Trigger specific deliveries to test legal-ball math, wicket push alerts, predictions, and innings summaries live.
      </p>

      <div className="admin-grid">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run('Bowl 1 ball', {})}>
          <Zap size={14} /> Bowl Ball
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Finish over', { action: 'finish_over' })}>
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
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Force 4', { runs: 4 })}>
          Force FOUR (4)
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Force 6', { runs: 6 })}>
          Force SIX (6)
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run('Force Wicket', { isWicket: true })}>
          Force WICKET (W)
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Force Wide', { extraType: 'wide', runs: 1 })}>
          Force Wide (illegal)
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run('Force No-ball', { extraType: 'noball', runs: 1 })}>
          Force No-ball (illegal)
        </button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run('New Cycle', { action: 'reset' })}>
          <RotateCcw size={14} /> Start New Cycle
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
