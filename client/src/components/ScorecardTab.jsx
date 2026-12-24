import { useState } from 'react';
import { BarChart3 } from 'lucide-react';

export function ScorecardTab({ scoreboard }) {
  const [viewInnings, setViewInnings] = useState(scoreboard?.innings || 1);

  if (!scoreboard) {
    return (
      <div className="card card-pad">
        <div className="skeleton" style={{ height: 180, width: '100%' }} />
      </div>
    );
  }

  const inn = viewInnings === 2 ? scoreboard.innings2 : scoreboard.innings1;
  const maxOverRuns = Math.max(12, ...(inn?.overSummaries || []).map((o) => o.runs));

  return (
    <section className="card card-pad" aria-label="Full match scorecard">
      <div className="section-header" style={{ flexWrap: 'wrap' }}>
        <h2 className="section-title">
          <BarChart3 size={16} color="#34d399" aria-hidden="true" />
          Full Scorecard (Offline-ready)
        </h2>
        <div className="innings-toggle" role="group" aria-label="Select innings">
          <button
            type="button"
            className={viewInnings === 1 ? 'active' : ''}
            onClick={() => setViewInnings(1)}
          >
            {scoreboard.innings1?.battingShort} ({scoreboard.innings1?.runs}/{scoreboard.innings1?.wickets})
          </button>
          <button
            type="button"
            className={viewInnings === 2 ? 'active' : ''}
            onClick={() => setViewInnings(2)}
          >
            {scoreboard.innings2?.battingShort} ({scoreboard.innings2?.runs}/{scoreboard.innings2?.wickets})
          </button>
        </div>
      </div>

      {!inn || (inn.batters.length === 0 && inn.bowlers.length === 0) ? (
        <div className="empty-state">Innings {viewInnings} has not started yet.</div>
      ) : (
        <>
          <h3 style={{ margin: '10px 0 4px', fontSize: '0.86rem' }}>
            {inn.battingTeam} Batting ·{' '}
            <span className="tabular" style={{ color: 'var(--emerald-bright)' }}>
              {inn.runs}/{inn.wickets} ({inn.overs} ov, RR {Number(inn.runRate || 0).toFixed(2)})
            </span>
          </h3>
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th>Status</th>
                  <th className="num">R</th>
                  <th className="num">B</th>
                  <th className="num">4s</th>
                  <th className="num">6s</th>
                  <th className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batters.map((b) => (
                  <tr key={b.name}>
                    <td style={{ fontWeight: 600 }}>
                      {b.name}
                      {b.onStrike ? <span className="strike-dot"> *</span> : ''}
                    </td>
                    <td className="muted" style={{ fontSize: '0.74rem' }}>{b.dismissal}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{b.runs}</td>
                    <td className="num">{b.balls}</td>
                    <td className="num">{b.fours}</td>
                    <td className="num">{b.sixes}</td>
                    <td className="num">{Number(b.strikeRate || 0).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="muted tabular" style={{ marginTop: 8, fontSize: '0.78rem' }}>
            Extras: <strong>{inn.extras?.total ?? 0}</strong> (wd {inn.extras?.wides ?? 0}, nb {inn.extras?.noBalls ?? 0}, b {inn.extras?.byes ?? 0}, lb {inn.extras?.legByes ?? 0})
          </div>

          <h3 style={{ margin: '18px 0 4px', fontSize: '0.86rem' }}>{inn.bowlingTeam} Bowling</h3>
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th className="num">O</th>
                  <th className="num">R</th>
                  <th className="num">W</th>
                  <th className="num">Econ</th>
                  <th className="num">Wd/Nb</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowlers.map((bw) => (
                  <tr key={bw.name}>
                    <td style={{ fontWeight: 600 }}>{bw.name}</td>
                    <td className="num">{bw.overs}</td>
                    <td className="num">{bw.runsConceded}</td>
                    <td className="num" style={{ fontWeight: 700, color: bw.wickets > 0 ? 'var(--crimson-bright)' : undefined }}>
                      {bw.wickets}
                    </td>
                    <td className="num">{Number(bw.economy || 0).toFixed(2)}</td>
                    <td className="num">{bw.wides}/{bw.noBalls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(inn.fallOfWickets || []).length > 0 && (
            <div style={{ marginTop: 14, fontSize: '0.78rem' }}>
              <strong>Fall of wickets: </strong>
              <span className="muted tabular">
                {inn.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs})`).join(' · ')}
              </span>
            </div>
          )}

          {(inn.overSummaries || []).length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.86rem' }}>Runs per Over (Manhattan)</h3>
              <svg
                viewBox={`0 0 ${Math.max(inn.overSummaries.length * 64, 240)} 115`}
                width="100%"
                style={{ maxWidth: 480, display: 'block' }}
                role="img"
                aria-label="Bar chart showing runs scored per over"
              >
                {inn.overSummaries.map((o, idx) => {
                  const barH = Math.max(6, Math.round((o.runs / maxOverRuns) * 72));
                  const x = idx * 62 + 16;
                  const y = 86 - barH;
                  return (
                    <g key={o.over}>
                      <rect
                        x={x}
                        y={y}
                        width="34"
                        height={barH}
                        rx="6"
                        fill={o.wickets > 0 ? '#ef4444' : o.runs >= 11 ? '#f59e0b' : '#10b981'}
                      />
                      <text x={x + 17} y={y - 5} textAnchor="middle" fill="#f1f5f9" fontSize="11" fontWeight="700">
                        {o.runs}
                      </text>
                      <text x={x + 17} y="104" textAnchor="middle" fill="#94a3b8" fontSize="10">
                        Ov {o.over}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </>
      )}
    </section>
  );
}
