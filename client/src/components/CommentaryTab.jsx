import { Trophy } from 'lucide-react';
import { getBadgeClass } from './Scoreboard.jsx';

function formatBallBadge(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.runs > 1 ? `${ball.runs}wd` : 'wd';
  if (ball.extraType === 'noball') return ball.runs > 1 ? `${ball.runs}nb` : 'nb';
  if (ball.extraType === 'legbye') return `${ball.runs}lb`;
  if (ball.extraType === 'bye') return `${ball.runs}b`;
  return String(ball.runs);
}

export function CommentaryTab({ balls, summaries, leaderboard }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="split-grid">
      <div className="card card-pad">
        <div className="section-header">
          <h2 className="section-title">Ball-by-Ball</h2>
          <span className="muted mono tabular" style={{ fontSize: '0.72rem' }}>
            {ordered.length} deliveries
          </span>
        </div>

        {summaries.map((sum) => (
          <article key={`${sum.innings}-${sum.createdAt}`} className="summary-card" aria-label={`Innings ${sum.innings} summary`}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span className="meta-chip gold">Innings {sum.innings} Recap · 3 Highlights</span>
              <span className="mono muted tabular" style={{ fontSize: '0.72rem' }}>
                {sum.teamShort} {sum.score} ({sum.overs})
              </span>
            </div>
            <h3>{sum.headline}</h3>
            <ul>
              {(sum.highlights || []).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </article>
        ))}

        {ordered.length === 0 ? (
          <div className="empty-state">
            First ball coming right up — commentary updates live as deliveries come in.
          </div>
        ) : (
          <div className="ball-list ball-list-scroll" role="feed" aria-label="Ball by ball updates">
            {ordered.map((ball) => {
              const badge = formatBallBadge(ball);
              const itemClass = ball.isWicket
                ? 'is-wicket'
                : ball.batterRuns === 6
                  ? 'is-six'
                  : ball.batterRuns === 4
                    ? 'is-four'
                    : '';
              return (
                <article key={ball.seq} className={`ball-item ${itemClass}`}>
                  <div className="ball-left">
                    <span className={`ball-badge ${getBadgeClass(badge)}`}>{badge}</span>
                    <span className="ball-over-lbl">{ball.overLabel}</span>
                  </div>
                  <div>
                    <div className="ball-meta-row">
                      <span className="meta-chip">Inn {ball.innings}</span>
                      <span className="mono muted" style={{ fontSize: '0.66rem' }}>#{ball.seq}</span>
                      {ball.aiGenerated && (
                        <span className="meta-chip ai">AI</span>
                      )}
                      {ball.replayed && (
                        <span className="meta-chip gold">Caught up</span>
                      )}
                    </div>
                    <p className="ball-text">{ball.commentary}</p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <aside className="card card-pad" aria-label="Top predictors snapshot">
        <div className="section-header">
          <h2 className="section-title">
            <Trophy size={16} color="#fbbf24" aria-hidden="true" />
            Top Predictors
          </h2>
          <span className="mono muted" style={{ fontSize: '0.66rem' }}>10 / 3 PTS</span>
        </div>
        {leaderboard.length === 0 ? (
          <div className="empty-state" style={{ padding: '18px 8px' }}>
            No scores yet — call the next over in <strong>Predict</strong> to claim #1.
          </div>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Fan</th>
                <th style={{ textAlign: 'right' }}>Pts</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.slice(0, 6).map((row) => (
                <tr key={row.userId}>
                  <td className="mono tabular">{row.rank}</td>
                  <td>{row.name}</td>
                  <td className="lb-pts tabular" style={{ textAlign: 'right' }}>
                    {row.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </aside>
    </div>
  );
}
