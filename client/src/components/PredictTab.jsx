import { useState } from 'react';
import { Lock, Trophy } from 'lucide-react';

const BUCKETS = [
  { id: '0-5', label: '0–5', desc: 'Tight over', cls: 'b-low' },
  { id: '6-10', label: '6–10', desc: 'Steady flow', cls: 'b-mid' },
  { id: '11+', label: '11+', desc: 'Big over', cls: 'b-high' },
];

export function PredictTab({
  scoreboard,
  user,
  leaderboard,
  myPredictions,
  onSubmitPrediction,
  onOpenAuth,
}) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const targetOver = scoreboard?.nextOverToPredict || null;
  const currentCycle = scoreboard?.cycle;

  const alreadyPredicted = targetOver
    ? myPredictions.find(
        (p) =>
          p.cycle === currentCycle &&
          p.innings === targetOver.innings &&
          p.over === targetOver.over,
      )
    : null;

  const handlePredict = async (bucketId) => {
    setSelectedBucket(bucketId);
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!targetOver || alreadyPredicted) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      await onSubmitPrediction({
        innings: targetOver.innings,
        over: targetOver.over,
        bucket: bucketId,
      });
      setFeedback({
        type: 'success',
        text: `Call locked: ${bucketId} runs in Innings ${targetOver.innings}, Over ${targetOver.over}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Could not submit prediction.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="split-grid">
      <div className="card card-pad">
        <div className="section-header">
          <h2 className="section-title">Over Predictions</h2>
          <span className="meta-chip gold">10 exact · 3 adjacent</span>
        </div>

        {targetOver ? (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              Now open:{' '}
              <strong style={{ color: 'var(--ink)' }}>
                Innings {targetOver.innings}, Over {targetOver.over}
              </strong>
              . Picks lock the moment ball 1 of Over {targetOver.over} is bowled.
            </p>

            <div className="bucket-grid" role="group" aria-label="Choose predicted runs bucket">
              {BUCKETS.map((b) => {
                const isMine = alreadyPredicted?.bucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`bucket-btn ${b.cls} ${isMine || selectedBucket === b.id ? 'selected' : ''}`}
                    disabled={submitting || Boolean(alreadyPredicted)}
                    onClick={() => handlePredict(b.id)}
                  >
                    <span className="bucket-val tabular">{b.label}</span>
                    <span className="bucket-sub">{isMine ? 'Locked in ✓' : b.desc}</span>
                  </button>
                );
              })}
            </div>

            {!user && (
              <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
                Sign in to lock your pick
              </button>
            )}

            {alreadyPredicted && (
              <div className="banner replay" role="status">
                <span>
                  <Lock size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                  Locked <strong>{alreadyPredicted.bucket}</strong> for Inn {targetOver.innings}, Over {targetOver.over}. Scores update right after the over.
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="banner offline" role="status">
            <span>
              <Lock size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} />
              Final over underway — predictions reopen when the next match starts.
            </span>
          </div>
        )}

        {feedback && (
          <div className={`banner ${feedback.type === 'error' ? 'error' : 'replay'}`} role="alert">
            <span>{feedback.text}</span>
          </div>
        )}

        <h3 style={{ margin: '20px 0 8px', fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-dim)' }}>
          Your Picks
        </h3>
        {!user ? (
          <div className="muted">Sign in to track your picks and climb the standings.</div>
        ) : myPredictions.length === 0 ? (
          <div className="muted">No picks yet. Select a runs range above before the next over starts.</div>
        ) : (
          <div className="pred-history">
            {myPredictions.slice(0, 10).map((p) => (
              <div key={p.id} className="pred-row">
                <div>
                  <strong>
                    Inn {p.innings} · Ov {p.over}
                  </strong>{' '}
                  <span className="muted">
                    (M{p.cycle}) · Picked <strong>{p.bucket}</strong>
                    {p.actualRuns !== null && (
                      <>
                        {' '}
                        → <strong>{p.actualRuns}</strong> ({p.actualBucket})
                      </>
                    )}
                  </span>
                </div>
                <span className={`pts-pill ${p.status === 'pending' ? 'pending' : `p${p.points}`}`}>
                  {p.status === 'pending' ? 'Live' : `+${p.points}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <section className="card card-pad" aria-label="Full prediction leaderboard">
        <div className="section-header">
          <h2 className="section-title">
            <Trophy size={16} color="#fbbf24" aria-hidden="true" />
            Leaderboard
          </h2>
          <span className="mono muted tabular" style={{ fontSize: '0.72rem' }}>
            {leaderboard.length} fans
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="empty-state">
            Standings light up as soon as predicted overs finish.
          </div>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Fan</th>
                <th style={{ textAlign: 'right' }}>Exact</th>
                <th style={{ textAlign: 'right' }}>Close</th>
                <th style={{ textAlign: 'right' }}>Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.map((row) => (
                <tr key={row.userId} className={user?.id === row.userId ? 'is-me' : ''}>
                  <td className="mono tabular">{row.rank}</td>
                  <td>
                    {row.name}
                    {user?.id === row.userId && <span className="muted"> (you)</span>}
                  </td>
                  <td className="tabular" style={{ textAlign: 'right' }}>{row.exactHits}</td>
                  <td className="tabular" style={{ textAlign: 'right' }}>{row.closeHits}</td>
                  <td className="lb-pts tabular" style={{ textAlign: 'right' }}>
                    {row.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
