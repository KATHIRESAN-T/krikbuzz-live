import { useState } from 'react';
import { getTeamTheme } from '../teamThemes.js';

function DetailedManhattanChart({ inn, teamColor }) {
  const summaries = inn?.overSummaries || [];
  if (summaries.length === 0) return null;

  const maxRunsRaw = Math.max(10, ...summaries.map((o) => o.runs));
  const yMax = Math.ceil(maxRunsRaw / 5) * 5;
  const yTicks = [0, Math.round(yMax / 2), yMax];

  const svgW = Math.max(380, summaries.length * 68 + 86);
  const svgH = 210;
  const padL = 48;
  const padR = 20;
  const padT = 34;
  const padB = 46;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const stepX = plotW / summaries.length;
  const barW = Math.min(38, stepX * 0.56);

  const isGoldTeam = inn.battingShort === 'AUS' || inn.battingShort === 'CSK';
  const bigOverColor = isGoldTeam ? '#38BDF8' : '#F59E0B';

  return (
    <div className="chart-panel">
      <div className="chart-head">
        <h3>Over-by-Over Manhattan · {inn.battingShort}</h3>
        <div className="chart-legend mono">
          <span><i style={{ background: teamColor }} /> Runs</span>
          <span><i style={{ background: bigOverColor }} /> 11+ over</span>
          <span><i style={{ background: '#D93025', borderRadius: '50%' }} /> Wicket</span>
        </div>
      </div>

      <div className="chart-scroll">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          width="100%"
          style={{ maxWidth: 560, display: 'block' }}
          role="img"
          aria-label={`Manhattan bar chart of runs and wickets per over for ${inn.battingTeam}`}
        >
          {/* Y-axis label */}
          <text
            x="13"
            y={padT + plotH / 2}
            textAnchor="middle"
            fill="#9AA3B2"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            transform={`rotate(-90 13 ${padT + plotH / 2})`}
          >
            RUNS
          </text>

          {/* Horizontal grid lines + Y-axis ticks */}
          {yTicks.map((tick) => {
            const y = padT + plotH - (tick / yMax) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={svgW - padR}
                  y1={y}
                  y2={y}
                  stroke="rgba(245,242,235,0.1)"
                  strokeDasharray={tick === 0 ? undefined : '3 4'}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#9AA3B2"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Axes */}
          <line x1={padL} x2={padL} y1={padT} y2={padT + plotH} stroke="rgba(245,242,235,0.22)" />
          <line x1={padL} x2={svgW - padR} y1={padT + plotH} y2={padT + plotH} stroke="rgba(245,242,235,0.22)" />

          {/* Bars + wicket marker circles */}
          {summaries.map((o, idx) => {
            const cx = padL + idx * stepX + stepX / 2;
            const barH = Math.max(o.runs > 0 ? 5 : 2, (o.runs / yMax) * plotH);
            const x = cx - barW / 2;
            const y = padT + plotH - barH;
            const fill = o.runs >= 11 ? bigOverColor : teamColor;

            return (
              <g key={o.over}>
                <title>{`Over ${o.over} (${o.bowler}): ${o.runs} run${o.runs === 1 ? '' : 's'}, ${o.wickets} wicket${o.wickets === 1 ? '' : 's'}`}</title>
                <rect x={x} y={y} width={barW} height={barH} rx="4" fill={fill} opacity="0.94" />
                <text
                  x={cx}
                  y={y - 6}
                  textAnchor="middle"
                  fill="#F5F2EB"
                  fontSize="12"
                  fontWeight="700"
                  fontFamily="Barlow Condensed, sans-serif"
                >
                  {o.runs}
                </text>

                {/* Explicit wicket dots stacked clearly above run value */}
                {o.wickets > 0 && (
                  <g>
                    <circle cx={cx} cy={Math.max(11, y - 23)} r="8.5" fill="#D93025" stroke="#FCA5A5" strokeWidth="1" />
                    <text
                      x={cx}
                      y={Math.max(14.5, y - 19.5)}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="8.5"
                      fontWeight="800"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {o.wickets > 1 ? `${o.wickets}W` : 'W'}
                    </text>
                  </g>
                )}

                <text
                  x={cx}
                  y={padT + plotH + 17}
                  textAnchor="middle"
                  fill="#9AA3B2"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  Ov {o.over}
                </text>
              </g>
            );
          })}

          {/* X-axis label */}
          <text
            x={padL + plotW / 2}
            y={svgH - 8}
            textAnchor="middle"
            fill="#9AA3B2"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            OVERS
          </text>
        </svg>
      </div>
    </div>
  );
}

function InningsComparisonWorm({ scoreboard }) {
  const inn1 = scoreboard.innings1;
  const inn2 = scoreboard.innings2;
  const totalOvers = Math.max(1, Number(scoreboard.totalOvers) || 5);

  const p1 = inn1?.progression || [];
  const p2 = inn2?.progression || [];
  const hasAny = p1.length > 1 || p2.length > 1;
  if (!hasAny) return null;

  const theme1 = getTeamTheme(inn1?.battingShort);
  const theme2 = getTeamTheme(inn2?.battingShort);

  const maxRunsRaw = Math.max(
    15,
    ...p1.map((d) => d.runs),
    ...p2.map((d) => d.runs),
    scoreboard.target || 0,
  );
  const yMax = Math.ceil(maxRunsRaw / 10) * 10;
  const yTicks = [0, Math.round(yMax / 2), yMax];

  const svgW = 540;
  const svgH = 225;
  const padL = 48;
  const padR = 54;
  const padT = 26;
  const padB = 46;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const toX = (ovFloat) => padL + (Math.min(totalOvers, Math.max(0, ovFloat)) / totalOvers) * plotW;
  const toY = (runs) => padT + plotH - (Math.max(0, runs) / yMax) * plotH;

  const toPolyline = (pts) => pts.map((d) => `${toX(d.overFloat).toFixed(1)},${toY(d.runs).toFixed(1)}`).join(' ');
  const last1 = p1[p1.length - 1];
  const last2 = p2[p2.length - 1];

  return (
    <div className="chart-panel">
      <div className="chart-head">
        <h3>Innings Comparison (Worm)</h3>
        <div className="chart-legend mono">
          <span>
            <i style={{ background: theme1.primary }} /> {inn1.battingShort} ({inn1.runs}/{inn1.wickets})
          </span>
          <span>
            <i style={{ background: theme2.primary }} /> {inn2.battingShort} ({inn2.runs}/{inn2.wickets})
          </span>
          <span>
            <i style={{ background: '#D93025', borderRadius: '50%' }} /> Wicket
          </span>
        </div>
      </div>

      <div className="chart-scroll">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          width="100%"
          style={{ maxWidth: 560, display: 'block' }}
          role="img"
          aria-label={`Cumulative runs comparison chart between ${inn1.battingTeam} and ${inn2.battingTeam}`}
        >
          {/* Y-axis label */}
          <text
            x="13"
            y={padT + plotH / 2}
            textAnchor="middle"
            fill="#9AA3B2"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
            transform={`rotate(-90 13 ${padT + plotH / 2})`}
          >
            TOTAL RUNS
          </text>

          {/* Horizontal grid + Y ticks */}
          {yTicks.map((tick) => {
            const y = toY(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={svgW - padR}
                  y1={y}
                  y2={y}
                  stroke="rgba(245,242,235,0.1)"
                  strokeDasharray={tick === 0 ? undefined : '3 4'}
                />
                <text x={padL - 8} y={y + 3.5} textAnchor="end" fill="#9AA3B2" fontSize="10" fontFamily="JetBrains Mono, monospace">
                  {tick}
                </text>
              </g>
            );
          })}

          {/* X ticks (0 to totalOvers) */}
          {Array.from({ length: totalOvers + 1 }).map((_, ov) => {
            const x = toX(ov);
            return (
              <g key={ov}>
                <line x1={x} x2={x} y1={padT + plotH} y2={padT + plotH + 4} stroke="rgba(245,242,235,0.22)" />
                <text x={x} y={padT + plotH + 17} textAnchor="middle" fill="#9AA3B2" fontSize="10" fontFamily="JetBrains Mono, monospace">
                  {ov}
                </text>
              </g>
            );
          })}

          {/* Axes */}
          <line x1={padL} x2={padL} y1={padT} y2={padT + plotH} stroke="rgba(245,242,235,0.22)" />
          <line x1={padL} x2={svgW - padR} y1={padT + plotH} y2={padT + plotH} stroke="rgba(245,242,235,0.22)" />

          {/* Innings 1 line */}
          {p1.length > 1 && (
            <>
              <polyline
                fill="none"
                stroke={theme1.primary}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={toPolyline(p1)}
              />
              {p1.slice(1).map((d) => (
                <g key={`i1-${d.over}`}>
                  <title>{`${inn1.battingShort} · ${d.overLabel} ov: ${d.runs}/${d.cumWickets}`}</title>
                  <circle
                    cx={toX(d.overFloat)}
                    cy={toY(d.runs)}
                    r={d.wickets > 0 ? 5.5 : 3}
                    fill={d.wickets > 0 ? '#D93025' : theme1.bright}
                    stroke="#090C11"
                    strokeWidth="1.5"
                  />
                </g>
              ))}
              <text
                x={toX(last1.overFloat) + 8}
                y={toY(last1.runs) + 3.5}
                fill={theme1.bright}
                fontSize="10"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {inn1.battingShort} {last1.runs}
              </text>
            </>
          )}

          {/* Innings 2 line */}
          {p2.length > 1 && (
            <>
              <polyline
                fill="none"
                stroke={theme2.primary}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={toPolyline(p2)}
              />
              {p2.slice(1).map((d) => (
                <g key={`i2-${d.over}`}>
                  <title>{`${inn2.battingShort} · ${d.overLabel} ov: ${d.runs}/${d.cumWickets}`}</title>
                  <circle
                    cx={toX(d.overFloat)}
                    cy={toY(d.runs)}
                    r={d.wickets > 0 ? 5.5 : 3}
                    fill={d.wickets > 0 ? '#D93025' : theme2.bright}
                    stroke="#090C11"
                    strokeWidth="1.5"
                  />
                </g>
              ))}
              <text
                x={toX(last2.overFloat) + 8}
                y={toY(last2.runs) + 3.5}
                fill={theme2.bright}
                fontSize="10"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {inn2.battingShort} {last2.runs}
              </text>
            </>
          )}

          {/* X-axis label */}
          <text
            x={padL + plotW / 2}
            y={svgH - 8}
            textAnchor="middle"
            fill="#9AA3B2"
            fontSize="10"
            fontFamily="JetBrains Mono, monospace"
          >
            OVERS
          </text>
        </svg>
      </div>
    </div>
  );
}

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
  const innTheme = getTeamTheme(inn?.battingShort);
  const yetToBat = inn?.yetToBat || [];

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
          <h3 style={{ margin: '10px 0 4px', fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: innTheme.bright }}>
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
                      {b.onStrike ? <span style={{ color: innTheme.bright }}> *</span> : ''}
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

          {/* Yet to Bat Squad List */}
          <div className="yet-to-bat-box">
            <div className="yet-to-bat-label">
              Yet to Bat ({yetToBat.length})
            </div>
            {yetToBat.length === 0 ? (
              <span className="muted" style={{ fontSize: '0.78rem' }}>All batters in the XI have batted.</span>
            ) : (
              <div className="squad-chips">
                {yetToBat.map((player) => (
                  <span key={player} className="squad-chip">
                    {player}
                  </span>
                ))}
              </div>
            )}
          </div>

          <h3 style={{ margin: '20px 0 4px', fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: getTeamTheme(inn?.bowlingShort).bright }}>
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

          {/* Side-by-side charts on desktop, stacked on mobile */}
          <div className="charts-grid">
            <DetailedManhattanChart inn={inn} teamColor={innTheme.primary} />
            <InningsComparisonWorm scoreboard={scoreboard} />
          </div>
        </>
      )}
    </section>
  );
}
