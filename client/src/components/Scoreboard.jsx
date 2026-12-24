import { MapPin, RefreshCw } from 'lucide-react';

export function getBadgeClass(badge) {
  if (badge === 'W') return 'b-wicket';
  if (badge === '6') return 'b-six';
  if (badge === '4') return 'b-four';
  if (badge === '0') return 'b-dot';
  if (badge.includes('wd') || badge.includes('nb') || badge.includes('lb') || badge.includes('b')) return 'b-extra';
  return '';
}

export function Scoreboard({ scoreboard, lastSeq, wicketFlash, isPaused }) {
  if (!scoreboard) {
    return (
      <section className="card card-pad scoreboard" aria-label="Loading live scoreboard">
        <div className="skeleton" style={{ height: 22, width: '48%', marginBottom: 14 }} />
        <div className="skeleton" style={{ height: 54, width: '38%', marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 38, width: '100%' }} />
      </section>
    );
  }

  const otherInnings = scoreboard.innings === 2 ? scoreboard.innings1 : null;
  const inn1Compact = scoreboard.innings1Score;

  return (
    <section
      className={`card card-pad scoreboard ${wicketFlash ? 'wicket-flash' : ''}`}
      aria-label="Live scoreboard"
      aria-live="polite"
    >
      <div className="sb-top">
        <div className="sb-meta">
          <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{scoreboard.shortTitle || scoreboard.battingShort}</span>
          <span>·</span>
          <span>{scoreboard.format} · Cycle {scoreboard.cycle}</span>
          {scoreboard.venue && (
            <>
              <span>·</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <MapPin size={11} aria-hidden="true" />
                {scoreboard.venue}
              </span>
            </>
          )}
          {isPaused && (
            <span className="role-badge admin" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <RefreshCw size={9} /> Paused
            </span>
          )}
        </div>
        <span className="seq-tag tabular" title="Strictly increasing event sequence number">
          seq #{lastSeq || scoreboard.lastSeq || 0}
        </span>
      </div>

      <div className="sb-main">
        <div>
          <div className="sb-team-line">
            {scoreboard.battingTeam} · Innings {scoreboard.innings}
          </div>
          <div className="sb-score tabular">
            <span>
              {scoreboard.runs}/{scoreboard.wickets}
            </span>
            <span className="sb-overs">
              ({scoreboard.overs} / {scoreboard.totalOvers}.0 ov)
            </span>
          </div>
        </div>

        <div className="sb-rates">
          <div className="rate-box">
            <span className="rate-label">CRR</span>
            <span className="rate-value">{Number(scoreboard.runRate || 0).toFixed(2)}</span>
          </div>
          {scoreboard.target !== null && scoreboard.target !== undefined && (
            <>
              <div className="rate-box">
                <span className="rate-label">Target</span>
                <span className="rate-value" style={{ color: 'var(--amber-bright)' }}>
                  {scoreboard.target}
                </span>
              </div>
              <div className="rate-box">
                <span className="rate-label">RRR</span>
                <span className="rate-value" style={{ color: 'var(--sky)' }}>
                  {scoreboard.requiredRunRate !== null ? Number(scoreboard.requiredRunRate).toFixed(2) : '—'}
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="sb-status-line">
        <span>{scoreboard.statusLine}</span>
        {(inn1Compact || otherInnings) && scoreboard.innings === 2 && (
          <span className="sb-other-inn tabular">
            ({inn1Compact ? `${inn1Compact.team} ${inn1Compact.runs}/${inn1Compact.wickets} in ${inn1Compact.overs}` : `${otherInnings.battingShort} ${otherInnings.runs}/${otherInnings.wickets} in ${otherInnings.overs}`})
          </span>
        )}
      </div>

      <div className="sb-players">
        <div className="player-mini">
          <span className="player-mini-name">
            <span className="strike-dot" aria-label="On strike">*</span>
            {scoreboard.striker?.name || 'Batter 1'}
          </span>
          <span className="player-mini-stat">
            {scoreboard.striker?.runs ?? 0}
            <span className="player-mini-sub">({scoreboard.striker?.balls ?? 0})</span>
          </span>
        </div>

        <div className="player-mini">
          <span className="player-mini-name">{scoreboard.nonStriker?.name || 'Batter 2'}</span>
          <span className="player-mini-stat">
            {scoreboard.nonStriker?.runs ?? 0}
            <span className="player-mini-sub">({scoreboard.nonStriker?.balls ?? 0})</span>
          </span>
        </div>

        <div className="player-mini">
          <span className="player-mini-name" style={{ color: 'var(--sky)' }}>
            {scoreboard.bowler?.name || 'Bowler'}
          </span>
          <span className="player-mini-stat">
            {scoreboard.bowler?.wickets ?? 0}/{scoreboard.bowler?.runsConceded ?? 0}
            <span className="player-mini-sub">({scoreboard.bowler?.overs ?? '0.0'})</span>
          </span>
        </div>
      </div>

      <div className="this-over-row">
        <span className="this-over-label">This over</span>
        <div className="ball-badges" aria-label="Current over deliveries">
          {(scoreboard.thisOver || []).length === 0 ? (
            <span className="muted" style={{ fontSize: '0.78rem' }}>Waiting for first delivery…</span>
          ) : (
            scoreboard.thisOver.map((b, i) => (
              <span key={`${b.seq}-${i}`} className={`ball-badge ${getBadgeClass(b.badge)}`} title={`Seq #${b.seq} · ${b.overLabel}`}>
                {b.badge}
              </span>
            ))
          )}
        </div>
        {scoreboard.partnership && (
          <span className="muted tabular" style={{ marginLeft: 'auto', fontSize: '0.74rem' }}>
            P&apos;ship {scoreboard.partnership.runs} ({scoreboard.partnership.balls})
          </span>
        )}
      </div>
    </section>
  );
}
