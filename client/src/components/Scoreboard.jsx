import { MapPin, RefreshCw } from 'lucide-react';
import { getThemeVars } from '../teamThemes.js';

export function getBadgeClass(badge) {
  if (badge === 'W') return 'b-wicket';
  if (badge === '6') return 'b-six';
  if (badge === '4') return 'b-four';
  if (badge === '0') return 'b-dot';
  if (badge.includes('wd') || badge.includes('nb') || badge.includes('lb') || badge.includes('b')) return 'b-extra';
  return '';
}

const SPARKS = [
  { dx: '-150px', dy: '-75px', d: '0s' },
  { dx: '155px', dy: '-68px', d: '0.03s' },
  { dx: '-120px', dy: '-105px', d: '0.05s' },
  { dx: '122px', dy: '-110px', d: '0.02s' },
  { dx: '-175px', dy: '18px', d: '0.04s' },
  { dx: '180px', dy: '24px', d: '0.01s' },
  { dx: '-115px', dy: '88px', d: '0.06s' },
  { dx: '118px', dy: '92px', d: '0.03s' },
  { dx: '-45px', dy: '-118px', d: '0.04s' },
  { dx: '48px', dy: '-122px', d: '0.01s' },
  { dx: '-60px', dy: '108px', d: '0.05s' },
  { dx: '64px', dy: '104px', d: '0.02s' },
];

export function Scoreboard({ scoreboard, lastSeq, eventFx, isPaused }) {
  if (!scoreboard) {
    return (
      <section className="card card-pad scoreboard" aria-label="Loading live scoreboard">
        <div className="skeleton" style={{ height: 22, width: '48%', marginBottom: 14 }} />
        <div className="skeleton" style={{ height: 64, width: '42%', marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 42, width: '100%' }} />
      </section>
    );
  }

  const otherInnings = scoreboard.innings === 2 ? scoreboard.innings1 : null;
  const inn1Compact = scoreboard.innings1Score;

  const isChasing = scoreboard.innings === 2 && scoreboard.target !== null && scoreboard.target > 0;
  const chasePct = isChasing
    ? Math.min(100, Math.max(0, Math.round((scoreboard.runs / scoreboard.target) * 100)))
    : 0;

  const thisOverBalls = scoreboard.thisOver || [];
  const legalInThisOver = thisOverBalls.filter((b) => b.isLegal !== false).length;
  const emptySlots = Math.max(0, 6 - legalInThisOver);

  const fxType = eventFx?.kind || '';
  const fxLabel =
    fxType === 'six'
      ? 'MAXIMUM · SIX'
      : fxType === 'four'
        ? 'BOUNDARY · FOUR'
        : fxType === 'wicket'
          ? 'OUT · WICKET'
          : '';

  const batVars = getThemeVars(scoreboard.battingShort);
  const bowlVars = getThemeVars(scoreboard.bowlingShort);

  const winProb = scoreboard.winProbability || null;
  const wpA = winProb?.teamA;
  const wpB = winProb?.teamB;
  const wpAVars = wpA ? getThemeVars(wpA.short) : batVars;
  const wpBVars = wpB ? getThemeVars(wpB.short) : bowlVars;

  const secondBowler = scoreboard.previousBowler;

  return (
    <section
      className={`card card-pad scoreboard ${fxType ? `fx-${fxType}` : ''}`}
      aria-label="Live scoreboard"
      aria-live="polite"
    >
      {fxType && (
        <div key={eventFx.id} className={`event-banner ${fxType}`} aria-hidden="true">
          {fxType === 'six' && (
            <div className="spark-field">
              {SPARKS.map((s, i) => (
                <span
                  key={i}
                  className="spark"
                  style={{ '--dx': s.dx, '--dy': s.dy, animationDelay: s.d }}
                />
              ))}
            </div>
          )}
          <span className="event-stamp">{fxLabel}</span>
        </div>
      )}

      <div className="sb-top">
        <div className="sb-meta">
          <span className="sb-fixture">{scoreboard.shortTitle || scoreboard.battingShort}</span>
          <span>·</span>
          <span>{scoreboard.format} · Match #{scoreboard.cycle}</span>
          {scoreboard.venue && (
            <>
              <span>·</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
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
        <span className="sync-chip tabular" title="Strictly increasing delivery sequence number">
          SYNC #{lastSeq || scoreboard.lastSeq || 0}
        </span>
      </div>

      <div className="sb-main">
        <div>
          <div className="sb-team-row">
            <span className="team-monogram">{scoreboard.battingShort}</span>
            <span className="sb-team-line">
              {scoreboard.battingTeam} · Innings {scoreboard.innings}
            </span>
          </div>
          <div className="sb-score tabular">
            <span key={`${scoreboard.runs}-${scoreboard.wickets}`} className="score-pop">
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
          {!isChasing && scoreboard.projectedScore !== undefined && scoreboard.projectedScore !== null && (
            <div className="rate-box">
              <span className="rate-label">Projected</span>
              <span className="rate-value" style={{ color: 'var(--gold-bright)' }}>
                {scoreboard.projectedScore}
              </span>
            </div>
          )}
          {isChasing && (
            <>
              <div className="rate-box">
                <span className="rate-label">Target</span>
                <span className="rate-value" style={{ color: 'var(--gold-bright)' }}>
                  {scoreboard.target}
                </span>
              </div>
              <div className="rate-box">
                <span className="rate-label">RRR</span>
                <span className="rate-value" style={{ color: 'var(--team-bright)' }}>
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
            (1st Inn: {inn1Compact ? `${inn1Compact.team} ${inn1Compact.runs}/${inn1Compact.wickets} in ${inn1Compact.overs}` : `${otherInnings.battingShort} ${otherInnings.runs}/${otherInnings.wickets} in ${otherInnings.overs}`})
          </span>
        )}
      </div>

      {isChasing && (
        <div className="chase-meter" aria-label={`Chase progress ${chasePct} percent`}>
          <div className="chase-track">
            <div className="chase-fill" style={{ width: `${chasePct}%` }} />
          </div>
          <div className="chase-meta">
            <span>{scoreboard.runs} scored ({chasePct}%)</span>
            <span>{scoreboard.ballsRemaining} balls left</span>
          </div>
        </div>
      )}

      {/* Live Win Probability Bar (both teams' colors) */}
      {wpA && wpB && (
        <div className="win-prob-box" aria-label={`Win probability ${wpA.short} ${wpA.pct} percent, ${wpB.short} ${wpB.pct} percent`}>
          <div className="win-prob-head">
            <span className="wp-team" style={{ color: wpAVars['--team-bright'] }}>
              {wpA.short} <strong>{wpA.pct}%</strong>
            </span>
            <span className="wp-title">Win Probability</span>
            <span className="wp-team" style={{ color: wpBVars['--team-bright'] }}>
              <strong>{wpB.pct}%</strong> {wpB.short}
            </span>
          </div>
          <div className="win-prob-track">
            <div
              className="win-prob-seg"
              style={{ width: `${wpA.pct}%`, background: wpAVars['--team'] }}
            />
            <div
              className="win-prob-seg"
              style={{ width: `${wpB.pct}%`, background: wpBVars['--team'] }}
            />
          </div>
        </div>
      )}

      {/* Clear 2-column Matchup Panel: Batting (stacked) vs Bowling (stacked), each in team colors */}
      <div className="sb-matchup">
        <div className="matchup-col" style={batVars}>
          <div className="matchup-head">
            <span className="matchup-dot" />
            <span>Batting · {scoreboard.battingShort}</span>
          </div>
          <div className="matchup-row is-active">
            <span className="player-mini-name">
              <span className="player-role-dot" aria-label="On strike" />
              {scoreboard.striker?.name || 'Batter 1'}*
            </span>
            <span className="player-mini-stat">
              {scoreboard.striker?.runs ?? 0}
              <span className="player-mini-sub">({scoreboard.striker?.balls ?? 0})</span>
            </span>
          </div>
          <div className="matchup-row">
            <span className="player-mini-name">{scoreboard.nonStriker?.name || 'Batter 2'}</span>
            <span className="player-mini-stat">
              {scoreboard.nonStriker?.runs ?? 0}
              <span className="player-mini-sub">({scoreboard.nonStriker?.balls ?? 0})</span>
            </span>
          </div>
        </div>

        <div className="matchup-col" style={bowlVars}>
          <div className="matchup-head">
            <span className="matchup-dot" />
            <span>Bowling · {scoreboard.bowlingShort}</span>
          </div>
          <div className="matchup-row is-active">
            <span className="player-mini-name">
              <span className="player-role-dot" aria-label="Current bowler" />
              {scoreboard.bowler?.name || 'Bowler 1'}
            </span>
            <span className="player-mini-stat">
              {scoreboard.bowler?.wickets ?? 0}/{scoreboard.bowler?.runsConceded ?? 0}
              <span className="player-mini-sub">({scoreboard.bowler?.overs ?? '0.0'})</span>
            </span>
          </div>
          {secondBowler && (
            <div className="matchup-row">
              <span className="player-mini-name muted-name">
                {secondBowler.name}
                {secondBowler.isPlaceholder && <span className="role-hint">next</span>}
              </span>
              <span className="player-mini-stat">
                {secondBowler.wickets ?? 0}/{secondBowler.runsConceded ?? 0}
                <span className="player-mini-sub">({secondBowler.overs ?? '0.0'})</span>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="this-over-row">
        <span className="this-over-label">This Over</span>
        <div className="over-rail" aria-label="Current over deliveries">
          {thisOverBalls.map((b, i) => (
            <span key={`${b.seq}-${i}`} className={`ball-badge ${getBadgeClass(b.badge)}`} title={`#${b.seq} · ${b.overLabel}`}>
              {b.badge}
            </span>
          ))}
          {Array.from({ length: emptySlots }).map((_, i) => (
            <span key={`empty-${i}`} className="ball-slot-empty" aria-hidden="true" />
          ))}
        </div>
        {scoreboard.partnership && (
          <span className="muted mono tabular" style={{ marginLeft: 'auto', fontSize: '0.7rem' }}>
            P&apos;ship {scoreboard.partnership.runs} ({scoreboard.partnership.balls})
          </span>
        )}
      </div>
    </section>
  );
}
