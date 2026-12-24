import { Sparkles, Trophy } from 'lucide-react';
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
          <h2 className="section-title">
            <Sparkles size={16} color="#38bdf8" aria-hidden="true" />
            Ball-by-Ball Commentary
          </h2>
          <span className="muted tabular">{ordered.length} balls</span>
        </div>

        {summaries.map((sum) => (
          <article key={`${sum.innings}-${sum.createdAt}`} className="summary-card" aria-label={`Innings ${sum.innings} AI summary`}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="ai-chip">
                <Sparkles size={10} /> Innings {sum.innings} Summary · 3 Highlights
              </span>
              <span className="tabular muted" style={{ fontSize: '0.75rem' }}>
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
            No deliveries recorded yet for this cycle. The live ball feed will update here in real time.
          </div>
        ) : (
          <div className="ball-list" role="feed" aria-label="Ball by ball updates">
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
                      <span className="seq-tag">#{ball.seq}</span>
                      <span className="muted" style={{ fontSize: '0.72rem' }}>
                        Inn {ball.innings}
                      </span>
                      {ball.aiGenerated ? (
                        <span className="ai-chip">
                          <Sparkles size={9} /> AI commentary
                        </span>
                      ) : (
                        <span className="muted" style={{ fontSize: '0.7rem' }}>Live data</span>
                      )}
                      {ball.replayed && (
                        <span className="ai-chip" style={{ background: 'rgba(245,158,11,0.16)', color: '#fbbf24', borderColor: 'rgba(245,158,11,0.35)' }}>
                          Replayed
                        </span>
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
            Live Leaders
          </h2>
          <span className="muted" style={{ fontSize: '0.74rem' }}>10 exact · 3 next</span>
        </div>
        {leaderboard.length === 0 ? (
          <div className="empty-state" style={{ padding: '18px 8px' }}>
            Be the first fan on the board — open the <strong>Predict</strong> tab before the next over starts!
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
                  <td className="tabular">{row.rank}</td>
                  <td>{row.name}</td>
                  <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--emerald-bright)' }}>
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
