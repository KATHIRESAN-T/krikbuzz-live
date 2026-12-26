/**
 * Pure cricket scoring engine — zero DB or network side effects.
 * Every scoreboard number, prediction bucket, and AI MatchFacts payload is derived
 * deterministically from stored ball records using these functions.
 */

export const BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Format legal balls into cricket over notation:
 * 0 -> "0.0", 1 -> "0.1", 5 -> "0.5", 6 -> "1.0", 10 -> "1.4"
 */
export function formatOvers(legalBalls) {
  const safe = Math.max(0, Number(legalBalls) || 0);
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

/**
 * Calculate run rate (runs per over) rounded to 2 decimal places.
 */
export function calcRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

/**
 * Determine runs bucket for over predictions: "0-5", "6-10", or "11+".
 */
export function getRunsBucket(overRuns) {
  const r = Number(overRuns) || 0;
  if (r <= 5) return '0-5';
  if (r <= 10) return '6-10';
  return '11+';
}

/**
 * Score a prediction against the actual bucket:
 * - Exact bucket: 10 points
 * - Adjacent bucket (off by 1): 3 points
 * - Otherwise: 0 points
 */
export function scorePredictionBucket(predictedBucket, actualBucket) {
  const pIdx = BUCKETS.indexOf(predictedBucket);
  const aIdx = BUCKETS.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function getTeamsForInnings(teamA, teamB, innings) {
  if (innings === 1) {
    return { battingTeam: teamA, bowlingTeam: teamB };
  }
  return { battingTeam: teamB, bowlingTeam: teamA };
}

/**
 * Normalize a ball row from DB into the canonical API / WebSocket payload shape.
 */
export function mapBallRow(row) {
  let scoreboard = null;
  if (row.scoreboard_json) {
    try {
      scoreboard = typeof row.scoreboard_json === 'string' ? JSON.parse(row.scoreboard_json) : row.scoreboard_json;
    } catch {
      scoreboard = null;
    }
  }
  return {
    type: 'ball',
    id: row.id,
    matchId: row.match_id,
    seq: Number(row.seq),
    cycle: Number(row.cycle),
    innings: Number(row.innings),
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    overLabel: row.over_label,
    runs: Number(row.runs),
    batterRuns: Number(row.batter_runs),
    extraRuns: Number(row.extra_runs || 0),
    extraType: row.extra_type || null,
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type || null,
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    dismissedBatter: row.dismissed_batter || null,
    commentary: row.commentary,
    aiGenerated: Boolean(row.ai_generated),
    scoreboard,
    timestamp: row.created_at,
  };
}

/**
 * Short display badge for a ball (e.g., "0", "4", "6", "W", "1wd", "5nb", "1lb").
 */
export function getBallBadge(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.runs > 1 ? `${ball.runs}wd` : 'wd';
  if (ball.extraType === 'noball') return ball.runs > 1 ? `${ball.runs}nb` : 'nb';
  if (ball.extraType === 'legbye') return `${ball.runs}lb`;
  if (ball.extraType === 'bye') return `${ball.runs}b`;
  return String(ball.runs);
}

/**
 * Replay all balls of a single innings to compute exact scoreboard, striker/non-striker,
 * bowler rotation, batter/bowler scorecards, extras, fall of wickets, and over summaries.
 */
export function computeInningsState(balls, battingTeam, bowlingTeam, totalOvers) {
  const battersMap = new Map();
  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  };

  const bowlersMap = new Map();
  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        dots: 0,
        economy: 0,
      });
    }
    return bowlersMap.get(name);
  };

  let striker = battingTeam.batters[0];
  let nonStriker = battingTeam.batters[1];
  let nextBatterIdx = 2;
  ensureBatter(striker);
  ensureBatter(nonStriker);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const fallOfWickets = [];
  const oversMap = new Map(); // overNum -> { over, runs, wickets, legalBalls, balls: [], bowler }

  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let currentBowlerIdx = 0;
  let lastBowler = bowlingTeam.bowlers[0];

  for (const ball of balls) {
    const bRuns = Number(ball.batterRuns ?? ball.batter_runs ?? 0);
    const eRuns = Number(ball.extraRuns ?? ball.extra_runs ?? 0);
    const totalBallRuns = Number(ball.runs ?? bRuns + eRuns);
    const extraType = ball.extraType ?? ball.extra_type ?? null;
    const isLegal = Boolean(ball.isLegal ?? ball.is_legal);
    const isWicket = Boolean(ball.isWicket ?? ball.is_wicket);
    const wicketType = ball.wicketType ?? ball.wicket_type ?? null;
    const bowlerName = ball.bowler;
    const batterName = ball.batter;
    const overNum = Number(ball.over ?? ball.over_num ?? Math.floor(legalBalls / 6) + 1);

    // Sync batter references in case caller supplied exact names
    const batter = ensureBatter(batterName);
    const bowler = ensureBowler(bowlerName);
    lastBowler = bowlerName;

    runs += totalBallRuns;
    partnershipRuns += totalBallRuns;

    if (extraType === 'wide') {
      extras.total += eRuns;
      extras.wides += eRuns;
      bowler.wides += eRuns;
      bowler.runsConceded += totalBallRuns;
    } else if (extraType === 'noball') {
      extras.total += eRuns;
      extras.noBalls += eRuns;
      bowler.noBalls += eRuns;
      batter.runs += bRuns;
      batter.balls += 1;
      partnershipBalls += 1;
      if (bRuns === 4) batter.fours += 1;
      if (bRuns === 6) batter.sixes += 1;
      bowler.runsConceded += totalBallRuns;
    } else if (extraType === 'bye') {
      extras.total += eRuns;
      extras.byes += eRuns;
      batter.balls += 1;
      partnershipBalls += 1;
    } else if (extraType === 'legbye') {
      extras.total += eRuns;
      extras.legByes += eRuns;
      batter.balls += 1;
      partnershipBalls += 1;
    } else {
      batter.runs += bRuns;
      batter.balls += 1;
      partnershipBalls += 1;
      if (bRuns === 4) batter.fours += 1;
      if (bRuns === 6) batter.sixes += 1;
      bowler.runsConceded += totalBallRuns;
      if (totalBallRuns === 0 && !isWicket) bowler.dots += 1;
    }

    if (isLegal) {
      legalBalls += 1;
      bowler.legalBalls += 1;
    }

    if (!oversMap.has(overNum)) {
      oversMap.set(overNum, {
        over: overNum,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: bowlerName,
        balls: [],
      });
    }
    const overEntry = oversMap.get(overNum);
    overEntry.runs += totalBallRuns;
    if (isLegal) overEntry.legalBalls += 1;
    if (isWicket) overEntry.wickets += 1;
    overEntry.balls.push({
      seq: Number(ball.seq),
      badge: getBallBadge({
        runs: totalBallRuns,
        extraType,
        isWicket,
      }),
      runs: totalBallRuns,
      isWicket,
      isLegal,
      extraType,
      overLabel: ball.overLabel ?? ball.over_label ?? formatOvers(legalBalls),
    });

    if (isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter ?? ball.dismissed_batter ?? batterName;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      outBatter.dismissal = wicketType === 'run out'
        ? 'run out'
        : `${wicketType || 'caught'} b ${bowlerName}`;
      if (wicketType !== 'run out') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicket: wickets,
        runs,
        overs: formatOvers(legalBalls),
        batter: outName,
        bowler: bowlerName,
        dismissal: outBatter.dismissal,
      });
      partnershipRuns = 0;
      partnershipBalls = 0;

      if (wickets < 10 && nextBatterIdx < battingTeam.batters.length) {
        const incoming = battingTeam.batters[nextBatterIdx++];
        ensureBatter(incoming);
        if (outName === striker) {
          striker = incoming;
        } else {
          nonStriker = incoming;
        }
      }
    }

    // Rotate strike for odd runs completed between the wickets
    const runningRuns =
      extraType === 'wide'
        ? Math.max(0, eRuns - 1)
        : extraType === 'bye' || extraType === 'legbye'
          ? eRuns
          : bRuns;
    if (runningRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // End of over: swap strike and advance bowler index
    if (isLegal && legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
      currentBowlerIdx = (Math.floor(legalBalls / 6)) % bowlingTeam.bowlers.length;
    }
  }

  // Finalize computed rates
  const batters = Array.from(battersMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
    onStrike: b.name === striker && !b.isOut,
    isBatting: (b.name === striker || b.name === nonStriker) && !b.isOut,
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0,
  }));

  const completedOvers = Math.floor(legalBalls / 6);
  const currentOverNum = completedOvers + 1;
  const maxLegalBalls = totalOvers * 6;
  const inningsComplete = legalBalls >= maxLegalBalls || wickets >= 10;
  const activeBowlerName =
    inningsComplete
      ? lastBowler
      : bowlingTeam.bowlers[currentBowlerIdx % bowlingTeam.bowlers.length];

  const activeOverObj = oversMap.get(currentOverNum);
  const lastCompletedOverObj = completedOvers > 0 ? oversMap.get(completedOvers) : null;
  const displayThisOver =
    activeOverObj && activeOverObj.balls.length > 0
      ? activeOverObj.balls
      : lastCompletedOverObj
        ? lastCompletedOverObj.balls
        : [];

  // Identify previous / secondary bowler so the bowling card shows 2 clean rows matching the batting card
  const previousBowlerObj = [...bowlers].reverse().find((bw) => bw.name !== activeBowlerName) || null;
  const fallbackSecondBowlerName =
    bowlingTeam.bowlers.find((name) => name !== activeBowlerName) || bowlingTeam.bowlers[0];
  const secondaryBowler = previousBowlerObj || {
    name: fallbackSecondBowlerName,
    legalBalls: 0,
    overs: '0.0',
    runsConceded: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
    dots: 0,
    economy: 0,
    isPlaceholder: true,
  };

  // Squad players who have not batted yet
  const battedSet = new Set(batters.map((b) => b.name));
  const yetToBat = battingTeam.batters.filter((name) => !battedSet.has(name));

  // Cumulative progression points (per over end + current partial over) for Worm Comparison chart
  const progression = [{ over: 0, overFloat: 0, overLabel: '0.0', runs: 0, wickets: 0, cumWickets: 0 }];
  let cumRuns = 0;
  let cumWkts = 0;
  for (const ov of Array.from(oversMap.values()).sort((a, b) => a.over - b.over)) {
    cumRuns += ov.runs;
    cumWkts += ov.wickets;
    const prevOvers = ov.over - 1;
    const overFloat = Number((prevOvers + ov.legalBalls / 6).toFixed(2));
    progression.push({
      over: ov.over,
      overFloat,
      overLabel: formatOvers(prevOvers * 6 + ov.legalBalls),
      runs: cumRuns,
      wickets: ov.wickets,
      cumWickets: cumWkts,
    });
  }

  return {
    battingTeam: battingTeam.name,
    battingShort: battingTeam.shortName,
    battingColor: battingTeam.color,
    bowlingTeam: bowlingTeam.name,
    bowlingShort: bowlingTeam.shortName,
    runs,
    wickets,
    legalBalls,
    totalOvers,
    maxLegalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(runs, legalBalls),
    currentOver: Math.min(currentOverNum, totalOvers),
    completedOvers,
    inningsComplete,
    striker: ensureBatter(striker),
    nonStriker: ensureBatter(nonStriker),
    strikerName: striker,
    nonStrikerName: nonStriker,
    bowlerName: activeBowlerName,
    bowler: bowlers.find((bw) => bw.name === activeBowlerName) || {
      name: activeBowlerName,
      legalBalls: 0,
      overs: '0.0',
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      dots: 0,
      economy: 0,
    },
    previousBowler: secondaryBowler,
    partnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
    },
    extras,
    batters,
    yetToBat,
    bowlers,
    fallOfWickets,
    overSummaries: Array.from(oversMap.values()).sort((a, b) => a.over - b.over),
    progression,
    thisOver: displayThisOver,
    totalBallsBowled: balls.length,
    fours: batters.reduce((acc, b) => acc + b.fours, 0),
    sixes: batters.reduce((acc, b) => acc + b.sixes, 0),
  };
}

/**
 * Projected final innings total (used in 1st innings).
 */
export function computeProjectedScore(runs, wickets, legalBalls, totalOvers) {
  const safeOvers = Math.max(1, Number(totalOvers) || 5);
  const parTotal = Math.round(safeOvers * 9.8);
  if (!legalBalls || legalBalls <= 0) {
    return { projected: parTotal, atCurrentRate: 0, par: parTotal };
  }
  const crr = (runs * 6) / legalBalls;
  const atCurrentRate = Math.max(runs, Math.round(crr * safeOvers));
  const remOvers = Math.max(0, safeOvers - legalBalls / 6);
  // Wickets lost gently temper remaining run projection (0-1 wickets ~full pace)
  const wicketFactor = Math.pow(0.93, Math.max(0, wickets - 1));
  const projected = Math.max(runs, Math.round(runs + crr * remOvers * wicketFactor));
  return { projected, atCurrentRate, par: parTotal };
}

/**
 * Live win probability split strictly derived from current match state (no guessing).
 */
export function computeWinProbability({
  innings,
  status,
  winnerText,
  teamA,
  teamB,
  inn1,
  inn2,
  totalOvers,
  target,
  runsNeeded,
  ballsRemaining,
}) {
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  if (status === 'completed' && winnerText) {
    if (/tied/i.test(winnerText)) {
      return { teamA: { short: teamA.shortName, pct: 50 }, teamB: { short: teamB.shortName, pct: 50 } };
    }
    if (winnerText.startsWith(teamA.name) || winnerText.startsWith(teamA.shortName)) {
      return { teamA: { short: teamA.shortName, pct: 100 }, teamB: { short: teamB.shortName, pct: 0 } };
    }
    return { teamA: { short: teamA.shortName, pct: 0 }, teamB: { short: teamB.shortName, pct: 100 } };
  }

  const par = totalOvers * 9.8;

  if (innings === 1 || status === 'break') {
    const proj =
      status === 'break' || inn1.inningsComplete
        ? inn1.runs
        : computeProjectedScore(inn1.runs, inn1.wickets, inn1.legalBalls, totalOvers).projected;
    const diff = proj - par + (3 - inn1.wickets) * 1.4;
    const teamAPct = clamp(Math.round(100 / (1 + Math.exp(-(diff * 0.13)))), 15, 85);
    return {
      teamA: { short: teamA.shortName, pct: teamAPct },
      teamB: { short: teamB.shortName, pct: 100 - teamAPct },
    };
  }

  // Innings 2 chase
  if (target !== null && runsNeeded <= 0) {
    return { teamA: { short: teamA.shortName, pct: 0 }, teamB: { short: teamB.shortName, pct: 100 } };
  }
  if (ballsRemaining <= 0 || inn2.wickets >= 10) {
    if (runsNeeded === 1) {
      return { teamA: { short: teamA.shortName, pct: 50 }, teamB: { short: teamB.shortName, pct: 50 } };
    }
    return { teamA: { short: teamA.shortName, pct: 100 }, teamB: { short: teamB.shortName, pct: 0 } };
  }

  const wktsLeft = Math.max(0, 10 - inn2.wickets);
  const resourceFactor = Math.min(1.15, 0.42 + wktsLeft * 0.08);
  const crrFactor = inn2.legalBalls >= 3 ? Math.min(1.3, Math.max(0.7, inn2.runRate / 9.8)) : 1.0;
  const expectedRemaining = (ballsRemaining / 6) * 9.8 * resourceFactor * (0.6 + 0.4 * crrFactor);
  const margin = expectedRemaining - runsNeeded;
  const scale = Math.max(4, Math.sqrt(Math.max(1, ballsRemaining)) * 1.45);
  const teamBPct = clamp(Math.round(100 / (1 + Math.exp(-margin / scale))), 2, 98);
  return {
    teamA: { short: teamA.shortName, pct: 100 - teamBPct },
    teamB: { short: teamB.shortName, pct: teamBPct },
  };
}

/**
 * Determine which (innings, over) is currently next open for fan predictions.
 */
export function computeNextOverToPredict(matchState) {
  const { status, innings, totalOvers, currentInnings } = matchState;
  if (status === 'completed') return null;

  const ballsInCurrentOver = currentInnings.legalBalls % 6;
  const completed = currentInnings.completedOvers;
  const activeOverStarted = (currentInnings.overSummaries || []).some(
    (o) => o.over === completed + 1 && o.balls.length > 0,
  );

  if (status === 'break' || (innings === 1 && currentInnings.inningsComplete)) {
    return { innings: 2, over: 1 };
  }

  if (completed === 0 && !activeOverStarted && ballsInCurrentOver === 0) {
    return { innings, over: 1 };
  }

  const nextOver = completed + (activeOverStarted ? 2 : 1);
  if (nextOver <= totalOvers) {
    return { innings, over: nextOver };
  }
  if (innings === 1) {
    return { innings: 2, over: 1 };
  }
  return null;
}

/**
 * Compute full match scoreboard across both innings of the current cycle.
 */
export function computeMatchScoreboard(matchRow, cycleBalls) {
  const teamA = typeof matchRow.team_a_json === 'string' ? JSON.parse(matchRow.team_a_json) : matchRow.team_a_json;
  const teamB = typeof matchRow.team_b_json === 'string' ? JSON.parse(matchRow.team_b_json) : matchRow.team_b_json;
  const totalOvers = Number(matchRow.total_overs);
  const inningsNum = Number(matchRow.innings);

  const inn1Balls = cycleBalls.filter((b) => Number(b.innings) === 1);
  const inn2Balls = cycleBalls.filter((b) => Number(b.innings) === 2);

  const inn1 = computeInningsState(inn1Balls, teamA, teamB, totalOvers);
  const inn2 = computeInningsState(inn2Balls, teamB, teamA, totalOvers);

  const currentInnings = inningsNum === 2 ? inn2 : inn1;
  const target = inningsNum === 2 ? Number(matchRow.target ?? inn1.runs + 1) : null;
  const runsNeeded = target !== null ? Math.max(0, target - inn2.runs) : null;
  const ballsRemaining = target !== null ? Math.max(0, totalOvers * 6 - inn2.legalBalls) : totalOvers * 6 - inn1.legalBalls;
  const requiredRunRate =
    target !== null && ballsRemaining > 0
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : target !== null && runsNeeded === 0
        ? 0
        : null;

  let statusLine = '';
  if (matchRow.winner_text) {
    statusLine = matchRow.winner_text;
  } else if (matchRow.status === 'break') {
    statusLine = `Innings break · ${teamB.shortName} need ${inn1.runs + 1} in ${totalOvers}.0 overs`;
  } else if (inningsNum === 2 && target !== null) {
    statusLine = `${teamB.shortName} need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} from ${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'}`;
  } else {
    statusLine = `${teamA.shortName} batting first · ${totalOvers}-over match`;
  }

  const nextOverToPredict = computeNextOverToPredict({
    status: matchRow.status,
    innings: inningsNum,
    totalOvers,
    currentInnings,
  });

  const recentBalls = cycleBalls.slice(-12).map((b) => ({
    seq: Number(b.seq),
    overLabel: b.overLabel ?? b.over_label,
    badge: getBallBadge(b),
    runs: Number(b.runs),
    isWicket: Boolean(b.isWicket ?? b.is_wicket),
    isLegal: Boolean(b.isLegal ?? b.is_legal),
    innings: Number(b.innings),
  }));

  const strikerStats = currentInnings.batters.find((b) => b.name === currentInnings.strikerName) || currentInnings.striker;
  const nonStrikerStats = currentInnings.batters.find((b) => b.name === currentInnings.nonStrikerName) || currentInnings.nonStriker;
  const projInfo =
    inningsNum === 1
      ? computeProjectedScore(inn1.runs, inn1.wickets, inn1.legalBalls, totalOvers)
      : { projected: inn1.runs, atCurrentRate: inn1.runs, par: Math.round(totalOvers * 9.8) };
  const winProbability = computeWinProbability({
    innings: inningsNum,
    status: matchRow.status,
    winnerText: matchRow.winner_text,
    teamA,
    teamB,
    inn1,
    inn2,
    totalOvers,
    target,
    runsNeeded,
    ballsRemaining,
  });

  return {
    matchId: matchRow.id,
    title: matchRow.title,
    shortTitle: matchRow.short_title,
    venue: matchRow.venue,
    format: matchRow.format,
    status: matchRow.status,
    cycle: Number(matchRow.current_cycle),
    lastSeq: Number(matchRow.last_seq),
    innings: inningsNum,
    totalOvers,
    battingTeam: currentInnings.battingTeam,
    battingShort: currentInnings.battingShort,
    bowlingTeam: currentInnings.bowlingTeam,
    bowlingShort: currentInnings.bowlingShort,
    runs: currentInnings.runs,
    wickets: currentInnings.wickets,
    legalBalls: currentInnings.legalBalls,
    overs: currentInnings.overs,
    runRate: currentInnings.runRate,
    projectedScore: projInfo.projected,
    atCurrentRate: projInfo.atCurrentRate,
    winProbability,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    statusLine,
    winnerText: matchRow.winner_text || null,
    currentOver: currentInnings.currentOver,
    nextOverToPredict,
    striker: { ...strikerStats, onStrike: true },
    nonStriker: { ...nonStrikerStats, onStrike: false },
    bowler: currentInnings.bowler,
    previousBowler: currentInnings.previousBowler,
    partnership: currentInnings.partnership,
    extras: currentInnings.extras,
    thisOver: currentInnings.thisOver,
    recentBalls,
    innings1: {
      battingTeam: inn1.battingTeam,
      battingShort: inn1.battingShort,
      bowlingTeam: inn1.bowlingTeam,
      bowlingShort: inn1.bowlingShort,
      runs: inn1.runs,
      wickets: inn1.wickets,
      overs: inn1.overs,
      legalBalls: inn1.legalBalls,
      runRate: inn1.runRate,
      fours: inn1.fours,
      sixes: inn1.sixes,
      extras: inn1.extras,
      batters: inn1.batters,
      yetToBat: inn1.yetToBat,
      bowlers: inn1.bowlers,
      fallOfWickets: inn1.fallOfWickets,
      overSummaries: inn1.overSummaries,
      progression: inn1.progression,
    },
    innings2: {
      battingTeam: inn2.battingTeam,
      battingShort: inn2.battingShort,
      bowlingTeam: inn2.bowlingTeam,
      bowlingShort: inn2.bowlingShort,
      runs: inn2.runs,
      wickets: inn2.wickets,
      overs: inn2.overs,
      legalBalls: inn2.legalBalls,
      runRate: inn2.runRate,
      fours: inn2.fours,
      sixes: inn2.sixes,
      extras: inn2.extras,
      batters: inn2.batters,
      yetToBat: inn2.yetToBat,
      bowlers: inn2.bowlers,
      fallOfWickets: inn2.fallOfWickets,
      overSummaries: inn2.overSummaries,
      progression: inn2.progression,
    },
  };
}

/**
 * Compact scoreboard snapshot embedded inside each ball event (keeps WS payloads small & fast).
 */
export function compactScoreboard(sb) {
  return {
    cycle: sb.cycle,
    innings: sb.innings,
    status: sb.status,
    battingTeam: sb.battingTeam,
    battingShort: sb.battingShort,
    bowlingTeam: sb.bowlingTeam,
    bowlingShort: sb.bowlingShort,
    runs: sb.runs,
    wickets: sb.wickets,
    legalBalls: sb.legalBalls,
    overs: sb.overs,
    totalOvers: sb.totalOvers,
    runRate: sb.runRate,
    projectedScore: sb.projectedScore,
    atCurrentRate: sb.atCurrentRate,
    winProbability: sb.winProbability,
    target: sb.target,
    runsNeeded: sb.runsNeeded,
    ballsRemaining: sb.ballsRemaining,
    requiredRunRate: sb.requiredRunRate,
    statusLine: sb.statusLine,
    winnerText: sb.winnerText,
    currentOver: sb.currentOver,
    nextOverToPredict: sb.nextOverToPredict,
    striker: sb.striker,
    nonStriker: sb.nonStriker,
    bowler: sb.bowler,
    previousBowler: sb.previousBowler,
    partnership: sb.partnership,
    thisOver: sb.thisOver,
    recentBalls: sb.recentBalls,
    innings1Score: {
      team: sb.innings1.battingShort,
      runs: sb.innings1.runs,
      wickets: sb.innings1.wickets,
      overs: sb.innings1.overs,
      runRate: sb.innings1.runRate,
    },
    innings2Score: {
      team: sb.innings2.battingShort,
      runs: sb.innings2.runs,
      wickets: sb.innings2.wickets,
      overs: sb.innings2.overs,
      runRate: sb.innings2.runRate,
    },
  };
}

/**
 * Build canonical verified facts dictionary from stored DB state for grounded AI Q&A and summaries.
 */
export function buildMatchFacts(scoreboard, cycleBalls, leaderboard = []) {
  const allBatters = [
    ...scoreboard.innings1.batters.map((b) => ({ ...b, innings: 1, team: scoreboard.innings1.battingShort })),
    ...scoreboard.innings2.batters.map((b) => ({ ...b, innings: 2, team: scoreboard.innings2.battingShort })),
  ];
  const allBowlers = [
    ...scoreboard.innings1.bowlers.map((bw) => ({ ...bw, innings: 1, team: scoreboard.innings1.bowlingShort })),
    ...scoreboard.innings2.bowlers.map((bw) => ({ ...bw, innings: 2, team: scoreboard.innings2.bowlingShort })),
  ];

  const sortedBatters = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const topScoreVal = sortedBatters[0]?.runs ?? 0;
  const topScorers = sortedBatters.filter((b) => b.runs === topScoreVal && topScoreVal > 0);

  const sortedBowlers = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
  const topWicketsVal = sortedBowlers[0]?.wickets ?? 0;
  const topWicketTakers = sortedBowlers.filter((bw) => bw.wickets === topWicketsVal && topWicketsVal > 0);

  const totalFours = allBatters.reduce((sum, b) => sum + b.fours, 0);
  const totalSixes = allBatters.reduce((sum, b) => sum + b.sixes, 0);
  const totalExtras = scoreboard.innings1.extras.total + scoreboard.innings2.extras.total;

  const eligibleSrBatters = allBatters.filter((b) => b.balls >= 3);
  const bestSr = eligibleSrBatters.sort((a, b) => b.strikeRate - a.strikeRate)[0] || sortedBatters[0] || null;

  const eligibleBowlers = allBowlers.filter((bw) => bw.legalBalls >= 6);
  const bestEconomy = eligibleBowlers.sort((a, b) => a.economy - b.economy)[0] || null;

  const highestOver = [...scoreboard.innings1.overSummaries, ...scoreboard.innings2.overSummaries]
    .map((o, idx) => ({
      ...o,
      innings: idx < scoreboard.innings1.overSummaries.length ? 1 : 2,
      team: idx < scoreboard.innings1.overSummaries.length ? scoreboard.innings1.battingShort : scoreboard.innings2.battingShort,
    }))
    .sort((a, b) => b.runs - a.runs)[0] || null;

  const lastBall = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null;
  const leader = leaderboard[0] || null;

  return {
    matchId: scoreboard.matchId,
    title: scoreboard.title,
    venue: scoreboard.venue,
    format: scoreboard.format,
    status: scoreboard.status,
    statusLine: scoreboard.statusLine,
    winnerText: scoreboard.winnerText,
    cycle: scoreboard.cycle,
    innings: scoreboard.innings,
    totalOvers: scoreboard.totalOvers,
    currentScore: `${scoreboard.runs}/${scoreboard.wickets}`,
    runs: scoreboard.runs,
    wickets: scoreboard.wickets,
    overs: scoreboard.overs,
    legalBalls: scoreboard.legalBalls,
    runRate: scoreboard.runRate,
    projectedScore: scoreboard.projectedScore,
    winProbability: scoreboard.winProbability,
    battingTeam: scoreboard.battingTeam,
    battingShort: scoreboard.battingShort,
    bowlingTeam: scoreboard.bowlingTeam,
    bowlingShort: scoreboard.bowlingShort,
    target: scoreboard.target,
    runsNeeded: scoreboard.runsNeeded,
    ballsRemaining: scoreboard.ballsRemaining,
    requiredRunRate: scoreboard.requiredRunRate,
    striker: scoreboard.striker,
    nonStriker: scoreboard.nonStriker,
    bowler: scoreboard.bowler,
    previousBowler: scoreboard.previousBowler,
    partnership: scoreboard.partnership,
    innings1: {
      team: scoreboard.innings1.battingTeam,
      short: scoreboard.innings1.battingShort,
      score: `${scoreboard.innings1.runs}/${scoreboard.innings1.wickets}`,
      runs: scoreboard.innings1.runs,
      wickets: scoreboard.innings1.wickets,
      overs: scoreboard.innings1.overs,
      runRate: scoreboard.innings1.runRate,
      fours: scoreboard.innings1.fours,
      sixes: scoreboard.innings1.sixes,
      extras: scoreboard.innings1.extras,
      yetToBat: scoreboard.innings1.yetToBat,
      fallOfWickets: scoreboard.innings1.fallOfWickets,
      oversList: scoreboard.innings1.overSummaries.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wickets, bowler: o.bowler })),
    },
    innings2: {
      team: scoreboard.innings2.battingTeam,
      short: scoreboard.innings2.battingShort,
      score: `${scoreboard.innings2.runs}/${scoreboard.innings2.wickets}`,
      runs: scoreboard.innings2.runs,
      wickets: scoreboard.innings2.wickets,
      overs: scoreboard.innings2.overs,
      runRate: scoreboard.innings2.runRate,
      fours: scoreboard.innings2.fours,
      sixes: scoreboard.innings2.sixes,
      extras: scoreboard.innings2.extras,
      yetToBat: scoreboard.innings2.yetToBat,
      fallOfWickets: scoreboard.innings2.fallOfWickets,
      oversList: scoreboard.innings2.overSummaries.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wickets, bowler: o.bowler })),
    },
    allBatters,
    allBowlers,
    topScorers,
    topWicketTakers,
    totalFours,
    totalSixes,
    totalExtras,
    totalBallsRecorded: cycleBalls.length,
    bestStrikeRate: bestSr,
    bestEconomy,
    highestOver,
    lastBall: lastBall
      ? {
          seq: Number(lastBall.seq),
          overLabel: lastBall.overLabel ?? lastBall.over_label,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          runs: Number(lastBall.runs),
          isWicket: Boolean(lastBall.isWicket ?? lastBall.is_wicket),
          wicketType: lastBall.wicketType ?? lastBall.wicket_type ?? null,
          extraType: lastBall.extraType ?? lastBall.extra_type ?? null,
        }
      : null,
    leaderboardLeader: leader,
  };
}
