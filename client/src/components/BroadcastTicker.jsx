export function BroadcastTicker({ scoreboard, lastBall }) {
  if (!scoreboard) return null;

  const items = [
    { label: 'MATCH', value: scoreboard.shortTitle || `${scoreboard.battingShort} vs ${scoreboard.bowlingShort}` },
    { label: 'SCORE', value: `${scoreboard.battingShort} ${scoreboard.runs}/${scoreboard.wickets} (${scoreboard.overs} ov)` },
    { label: 'CRR', value: Number(scoreboard.runRate || 0).toFixed(2) },
  ];

  if (scoreboard.target !== null && scoreboard.target !== undefined) {
    items.push({ label: 'TARGET', value: `${scoreboard.target} · RRR ${scoreboard.requiredRunRate !== null ? Number(scoreboard.requiredRunRate).toFixed(2) : '—'}` });
  }
  if (scoreboard.statusLine) {
    items.push({ label: 'STATUS', value: scoreboard.statusLine });
  }
  if (scoreboard.venue) {
    items.push({ label: 'GROUND', value: scoreboard.venue });
  }
  if (lastBall?.batter && lastBall?.bowler) {
    const outText = lastBall.isWicket ? 'WICKET' : `${lastBall.runs} run${lastBall.runs === 1 ? '' : 's'}`;
    items.push({ label: 'LAST', value: `${lastBall.overLabel} ${lastBall.bowler} to ${lastBall.batter} — ${outText}` });
  }

  // Duplicate sequence for seamless infinite horizontal ticker loop
  const looped = [...items, ...items];

  return (
    <div className="broadcast-ticker" aria-hidden="true">
      <div className="ticker-label">Match Desk</div>
      <div className="ticker-track-wrap">
        <div className="ticker-track">
          {looped.map((it, idx) => (
            <span key={`${it.label}-${idx}`} className="ticker-item">
              <span>{it.label}: </span>
              <strong>{it.value}</strong>
              <span className="ticker-sep" style={{ marginLeft: 28 }}>•</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
