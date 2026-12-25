import { useState } from 'react';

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
        <h2 className="section-title">Full Scorecard</h2>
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
        <div className="empty-state">Innings {viewInnings} hasn&apos;t started yet.</div>
      ) : (
        <>
          <h3 style={{ margin: '10px 0 4px', fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-dim)' }}>
            {inn.battingTeam} Batting ·{' '}
            <span className="mono tabular" style={{ color: 'var(--ink)' }}>
              {inn.runs}/{inn.wickets} ({inn.overs} ov · RR {Number(inn.runRate || 0).toFixed(2)})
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
                      {b.onStrike ? <span style={{ color: 'var(--team-bright)' }}> *</span> : ''}
                    </td>
                    <td className="muted" style={{ fontSize: '0.74rem' }}>{b.dismissal}</td>
                    <td className="num" style={{ fontWeight: 700, color: 'var(--ink)' }}>{b.runs}</td>
                    <td className="num">{b.balls}</td>
                    <td className="num">{b.fours}</td>
                    <td className="num">{b.sixes}</td>
                    <td className="num">{Number(b.strikeRate || 0).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mono muted tabular" style={{ marginTop: 9, fontSize: '0.72rem' }}>
            EXTRAS: <strong style={{ color: 'var(--ink)' }}>{inn.extras?.total ?? 0}</strong> (wd {inn.extras?.wides ?? 0}, nb {inn.extras?.noBalls ?? 0}, b {inn.extras?.byes ?? 0}, lb {inn.extras?.legByes ?? 0})
          </div>

          <h3 style={{ margin: '20px 0 4px', fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-dim)' }}>
            {inn.bowlingTeam} Bowling
          </h3>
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
                    <td className="num" style={{ fontWeight: 700, color: bw.wickets > 0 ? 'var(--seam-red-bright)' : undefined }}>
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
              <strong style={{ color: 'var(--ink)' }}>Fall of wickets: </strong>
              <span className="muted mono tabular" style={{ fontSize: '0.72rem' }}>
                {inn.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs})`).join(' · ')}
              </span>
            </div>
          )}

          {(inn.overSummaries || []).length > 0 && (
            <div style={{ marginTop: 22 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                <h3 style={{ margin: 0, fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-dim)' }}>
                  Over-by-Over Manhattan
                </h3>
                <div style={{ display: 'flex', gap: 10, fontSize: '0.68rem', color: 'var(--ink-muted)' }} className="mono">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: '#2563EB', display: 'inline-block' }} /> Regular
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: '#F59E0B', display: 'inline-block' }} /> 11+
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: '#D93025', display: 'inline-block' }} /> Wicket
                  </span>
                </div>
              </div>
              <svg
                viewBox={`0 0 ${Math.max(inn.overSummaries.length * 64, 240)} 124`}
                width="100%"
                style={{ maxWidth: 480, display: 'block' }}
                role="img"
                aria-label="Bar chart showing runs scored per over"
              >
                {[0.25, 0.5, 0.75, 1].map((g) => (
                  <line
                    key={g}
                    x1="8"
                    x2={Math.max(inn.overSummaries.length * 64, 240) - 8}
                    y1={92 - Math.round(g * 74)}
                    y2={92 - Math.round(g * 74)}
                    stroke="rgba(245,242,235,0.07)"
                    strokeDasharray="3 4"
                  />
                ))}
                {inn.overSummaries.map((o, idx) => {
                  const barH = Math.max(6, Math.round((o.runs / maxOverRuns) * 74));
                  const x = idx * 62 + 16;
                  const y = 92 - barH;
                  const fill = o.wickets > 0 ? '#D93025' : o.runs >= 11 ? '#F59E0B' : '#2563EB';
                  return (
                    <g key={o.over}>
                      <rect x={x} y={y} width="34" height={barH} rx="4" fill={fill} />
                      <text x={x + 17} y={y - 6} textAnchor="middle" fill="#F5F2EB" fontSize="11" fontWeight="700" fontFamily="Barlow Condensed, sans-serif">
                        {o.runs}
                      </text>
                      <text x={x + 17} y="110" textAnchor="middle" fill="#9AA3B2" fontSize="10" fontFamily="JetBrains Mono, monospace">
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
