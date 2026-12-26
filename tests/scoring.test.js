import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMatchFacts,
  calcRunRate,
  computeInningsState,
  computeMatchScoreboard,
  computeProjectedScore,
  computeWinProbability,
  formatOvers,
  getRunsBucket,
  scorePredictionBucket,
} from '../server/cricket/scoring.js';
import { SEEDED_MATCHES } from '../server/cricket/squads.js';

describe('Cricket scoring engine', () => {
  it('formats legal overs accurately', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(10), '1.4');
    assert.equal(formatOvers(30), '5.0');
  });

  it('computes run rate correctly', () => {
    assert.equal(calcRunRate(0, 0), 0);
    assert.equal(calcRunRate(12, 6), 12);
    assert.equal(calcRunRate(10, 4), 15);
    assert.equal(calcRunRate(25, 18), 8.33);
  });

  it('maps over runs to prediction buckets and scores exact/adjacent/opposite accurately', () => {
    assert.equal(getRunsBucket(0), '0-5');
    assert.equal(getRunsBucket(5), '0-5');
    assert.equal(getRunsBucket(6), '6-10');
    assert.equal(getRunsBucket(10), '6-10');
    assert.equal(getRunsBucket(11), '11+');
    assert.equal(getRunsBucket(24), '11+');

    assert.equal(scorePredictionBucket('0-5', '0-5'), 10);
    assert.equal(scorePredictionBucket('6-10', '6-10'), 10);
    assert.equal(scorePredictionBucket('11+', '11+'), 10);

    assert.equal(scorePredictionBucket('0-5', '6-10'), 3);
    assert.equal(scorePredictionBucket('6-10', '11+'), 3);
    assert.equal(scorePredictionBucket('11+', '6-10'), 3);

    assert.equal(scorePredictionBucket('0-5', '11+'), 0);
    assert.equal(scorePredictionBucket('11+', '0-5'), 0);
  });

  it('excludes wides and no-balls from legal ball count while adding runs and rotating strike', () => {
    const teamA = SEEDED_MATCHES[0].teamA;
    const teamB = SEEDED_MATCHES[0].teamB;

    const balls = [
      // Legal ball 1: Rohit hits 4
      { seq: 1, innings: 1, over: 1, overLabel: '0.1', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 4, extraRuns: 0, runs: 4, extraType: null, isLegal: true, isWicket: false },
      // Illegal wide: does NOT increment legalBalls or batter balls
      { seq: 2, innings: 1, over: 1, overLabel: '0.1', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 0, extraRuns: 1, runs: 1, extraType: 'wide', isLegal: false, isWicket: false },
      // Illegal no-ball + 6!
      { seq: 3, innings: 1, over: 1, overLabel: '0.1', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 6, extraRuns: 1, runs: 7, extraType: 'noball', isLegal: false, isWicket: false },
      // Legal ball 2: single -> rotates strike to Kohli
      { seq: 4, innings: 1, over: 1, overLabel: '0.2', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 1, extraRuns: 0, runs: 1, extraType: null, isLegal: true, isWicket: false },
      // Legal ball 3: wicket on Kohli
      { seq: 5, innings: 1, over: 1, overLabel: '0.3', batter: teamA.batters[1], bowler: teamB.bowlers[0], batterRuns: 0, extraRuns: 0, runs: 0, extraType: null, isLegal: true, isWicket: true, wicketType: 'bowled', dismissedBatter: teamA.batters[1] },
    ];

    const state = computeInningsState(balls, teamA, teamB, 5);
    assert.equal(state.runs, 13);
    assert.equal(state.wickets, 1);
    assert.equal(state.legalBalls, 3);
    assert.equal(state.overs, '0.3');
    assert.equal(state.runRate, 26);
    assert.equal(state.extras.wides, 1);
    assert.equal(state.extras.noBalls, 1);
    assert.equal(state.extras.total, 2);

    const rohit = state.batters.find((b) => b.name === 'Rohit Sharma');
    assert.equal(rohit.runs, 11);
    assert.equal(rohit.fours, 1);
    assert.equal(rohit.sixes, 1);
    assert.equal(rohit.isOut, false);

    const kohli = state.batters.find((b) => b.name === 'Virat Kohli');
    assert.equal(kohli.isOut, true);
    assert.equal(state.strikerName, 'Suryakumar Yadav');
    assert.equal(state.bowler.wickets, 1);
    assert.equal(state.bowler.runsConceded, 13);
    assert.equal(state.fallOfWickets.length, 1);
  });

  it('computes tie-aware top scorers in MatchFacts', () => {
    const teamA = SEEDED_MATCHES[0].teamA;
    const teamB = SEEDED_MATCHES[0].teamB;
    const matchRow = {
      id: 'demo',
      title: 'Test Match',
      short_title: 'IND vs AUS',
      format: 'T5',
      venue: 'Wankhede',
      team_a_json: JSON.stringify(teamA),
      team_b_json: JSON.stringify(teamB),
      total_overs: 5,
      status: 'live',
      current_cycle: 1,
      last_seq: 2,
      innings: 1,
      target: null,
      winner_text: null,
    };
    const balls = [
      { seq: 1, innings: 1, over: 1, overLabel: '0.1', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 4, extraRuns: 0, runs: 4, extraType: null, isLegal: true, isWicket: false },
      { seq: 2, innings: 1, over: 1, overLabel: '0.2', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 1, extraRuns: 0, runs: 1, extraType: null, isLegal: true, isWicket: false },
      { seq: 3, innings: 1, over: 1, overLabel: '0.3', batter: teamA.batters[1], bowler: teamB.bowlers[0], batterRuns: 5, extraRuns: 0, runs: 5, extraType: null, isLegal: true, isWicket: false },
    ];
    const sb = computeMatchScoreboard(matchRow, balls);
    const facts = buildMatchFacts(sb, balls, []);
    assert.equal(facts.topScorers.length, 2);
    assert.equal(facts.topScorers[0].runs, 5);
  });

  it('computes yetToBat squad, progression points, projected score, and win probability', () => {
    const teamA = SEEDED_MATCHES[0].teamA;
    const teamB = SEEDED_MATCHES[0].teamB;
    const balls = [
      { seq: 1, innings: 1, over: 1, overLabel: '0.1', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 6, extraRuns: 0, runs: 6, extraType: null, isLegal: true, isWicket: false },
      { seq: 2, innings: 1, over: 1, overLabel: '0.2', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 4, extraRuns: 0, runs: 4, extraType: null, isLegal: true, isWicket: false },
      { seq: 3, innings: 1, over: 1, overLabel: '0.3', batter: teamA.batters[0], bowler: teamB.bowlers[0], batterRuns: 0, extraRuns: 0, runs: 0, extraType: null, isLegal: true, isWicket: true, wicketType: 'bowled', dismissedBatter: teamA.batters[0] },
    ];
    const inn1 = computeInningsState(balls, teamA, teamB, 5);
    assert.equal(inn1.yetToBat.length, teamA.batters.length - 3); // Rohit, Kohli, SKY have batted/entered
    assert.equal(inn1.yetToBat.includes('Hardik Pandya'), true);
    assert.equal(inn1.yetToBat.includes('Rohit Sharma'), false);
    assert.equal(inn1.progression.length, 2);
    assert.equal(inn1.progression[1].runs, 10);
    assert.equal(inn1.progression[1].wickets, 1);

    const proj = computeProjectedScore(24, 1, 12, 5);
    assert.equal(proj.projected, 60);

    const inn2 = computeInningsState([], teamB, teamA, 5);
    const wp = computeWinProbability({
      innings: 2,
      status: 'live',
      winnerText: null,
      teamA,
      teamB,
      inn1,
      inn2,
      totalOvers: 5,
      target: 11,
      runsNeeded: 11,
      ballsRemaining: 30,
    });
    assert.equal(wp.teamA.pct + wp.teamB.pct, 100);
    assert.ok(wp.teamB.pct > wp.teamA.pct); // Easy chase: 11 off 30
  });
});
