import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAllowedNumberSet,
  checkDeterministicAbuse,
  isOutOfScopeQuestion,
  verifyNumbersInText,
} from '../server/ai/guardrails.js';
import { answerMatchQuestion } from '../server/ai/ask.js';

describe('AI anti-hallucination & moderation guardrails', () => {
  it('catches fabricated numbers not present in MatchFacts', () => {
    const facts = {
      currentScore: '24/1',
      overs: '2.0',
      runRate: 12,
      topScorers: [{ name: 'Virat Kohli', runs: 14, balls: 6 }],
    };
    const allowed = buildAllowedNumberSet(facts, { allowCricketBasics: true });

    assert.equal(verifyNumbersInText('Virat Kohli scored 14 runs off 6 balls.', allowed).ok, true);
    assert.equal(verifyNumbersInText('Current score is 24/1 in 2.0 overs.', allowed).ok, true);

    const hallucinated = verifyNumbersInText('Virat Kohli smashed 88 runs off 32 balls.', allowed);
    assert.equal(hallucinated.ok, false);
    assert.ok(hallucinated.unverifiedNumbers.includes('88'));
    assert.ok(hallucinated.unverifiedNumbers.includes('32'));
  });

  it('refuses out-of-scope questions honestly', () => {
    assert.equal(isOutOfScopeQuestion('What is the weather at the stadium today?'), true);
    assert.equal(isOutOfScopeQuestion('How much is Virat Kohli salary in IPL?'), true);
    assert.equal(isOutOfScopeQuestion('Who won the 2011 World Cup?'), true);
    assert.equal(isOutOfScopeQuestion('Who is the top scorer?'), false);
    assert.equal(isOutOfScopeQuestion('What is the current run rate?'), false);
    assert.equal(isOutOfScopeQuestion('What is the win probability?'), false);
  });

  it('blocks abuse/slurs/threats while allowing normal cricket excitement', () => {
    assert.equal(checkDeterministicAbuse('What a monster six by Kohli!!').allowed, true);
    assert.equal(checkDeterministicAbuse('Come on India, smash this over!').allowed, true);
    assert.equal(checkDeterministicAbuse('Unlucky bowler, tough pitch').allowed, true);

    assert.equal(checkDeterministicAbuse('you are a fucking idiot').allowed, false);
    assert.equal(checkDeterministicAbuse('kill yourself loser').allowed, false);
    assert.equal(checkDeterministicAbuse('madarchod').allowed, false);
    assert.equal(checkDeterministicAbuse('otha punda').allowed, false);
    assert.equal(checkDeterministicAbuse('f*ck off').allowed, false);
  });

  it('answers grounded questions accurately and refuses unanswerable ones', async () => {
    const facts = {
      title: 'India vs Australia',
      venue: 'Wankhede Stadium',
      status: 'live',
      statusLine: 'IND batting first',
      innings: 1,
      totalOvers: 5,
      currentScore: '22/1',
      runs: 22,
      wickets: 1,
      overs: '2.0',
      runRate: 11,
      battingTeam: 'India',
      battingShort: 'IND',
      bowlingTeam: 'Australia',
      bowlingShort: 'AUS',
      target: null,
      runsNeeded: null,
      ballsRemaining: 18,
      requiredRunRate: null,
      striker: { name: 'Virat Kohli', runs: 14, balls: 6 },
      nonStriker: { name: 'Suryakumar Yadav', runs: 4, balls: 2 },
      bowler: { name: 'Pat Cummins', overs: '1.0', runsConceded: 10, wickets: 1 },
      partnership: { runs: 18, balls: 8 },
      totalFours: 2,
      totalSixes: 1,
      totalExtras: 0,
      totalBallsRecorded: 12,
      innings1: { short: 'IND', score: '22/1', overs: '2.0', extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 }, fours: 2, sixes: 1, fallOfWickets: [] },
      innings2: { short: 'AUS', score: '0/0', overs: '0.0', extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 }, fours: 0, sixes: 0, fallOfWickets: [] },
      allBatters: [{ name: 'Virat Kohli', team: 'IND', innings: 1, runs: 14, balls: 6, fours: 2, sixes: 1, strikeRate: 233.3, isOut: false, dismissal: 'not out' }],
      allBowlers: [{ name: 'Pat Cummins', team: 'AUS', innings: 1, overs: '1.0', legalBalls: 6, runsConceded: 10, wickets: 1, wides: 0, noBalls: 0, economy: 10 }],
      topScorers: [{ name: 'Virat Kohli', team: 'IND', runs: 14, balls: 6, fours: 2, sixes: 1, strikeRate: 233.3 }],
      topWicketTakers: [{ name: 'Pat Cummins', team: 'AUS', wickets: 1, runsConceded: 10, overs: '1.0', economy: 10 }],
      bestStrikeRate: { name: 'Virat Kohli', team: 'IND', runs: 14, balls: 6, strikeRate: 233.3 },
      bestEconomy: { name: 'Pat Cummins', team: 'AUS', runsConceded: 10, overs: '1.0', wickets: 1, economy: 10 },
      highestOver: { innings: 1, over: 2, team: 'IND', runs: 12, wickets: 1, bowler: 'Pat Cummins' },
      lastBall: { seq: 12, overLabel: '2.0', batter: 'Virat Kohli', bowler: 'Pat Cummins', runs: 4, isWicket: false, wicketType: null, extraType: null },
      leaderboardLeader: null,
    };

    const topRes = await answerMatchQuestion('Who is the top scorer?', facts);
    assert.equal(topRes.refused, false);
    assert.match(topRes.answer, /Virat Kohli/);
    assert.match(topRes.answer, /14/);

    const refuseRes = await answerMatchQuestion('What is the weather in Mumbai?', facts);
    assert.equal(refuseRes.refused, true);
    assert.match(refuseRes.answer, /don't have verified data/i);
  });
});
