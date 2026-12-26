import { callLlm } from './providers.js';
import { buildAllowedNumberSet, verifyNumbersInText } from './guardrails.js';

/**
 * Instant, zero-latency deterministic commentary strictly derived from the ball fields.
 * Used immediately when broadcasting the ball so AI latency NEVER blocks the live feed.
 */
export function buildBallCommentaryDeterministic(ball, sb) {
  const prefix = `${ball.overLabel} · ${ball.bowler} to ${ball.batter}:`;
  const scoreTail = `Score ${sb.battingShort} ${sb.runs}/${sb.wickets}.`;

  if (ball.isWicket) {
    const type = ball.wicketType || 'caught';
    return `${prefix} OUT! ${ball.dismissedBatter || ball.batter} is ${type}. Big breakthrough for ${sb.bowlingShort}! ${scoreTail}`;
  }
  if (ball.extraType === 'wide') {
    const extraText = ball.runs > 1 ? `${ball.runs} wides` : 'wide ball';
    return `${prefix} ${extraText} — extra run gifted and the ball must be re-bowled. ${scoreTail}`;
  }
  if (ball.extraType === 'noball') {
    return `${prefix} NO BALL! ${ball.runs} total run${ball.runs === 1 ? '' : 's'} off the delivery, free hit pressure builds. ${scoreTail}`;
  }
  if (ball.extraType === 'legbye' || ball.extraType === 'bye') {
    return `${prefix} ${ball.runs} ${ball.extraType}${ball.runs === 1 ? '' : 's'} taken safely. ${scoreTail}`;
  }
  if (ball.batterRuns === 6) {
    return `${prefix} SIX! Clean strike over the ropes for 6 runs! ${scoreTail}`;
  }
  if (ball.batterRuns === 4) {
    return `${prefix} FOUR! Timed crisply to the boundary for 4 runs. ${scoreTail}`;
  }
  if (ball.batterRuns === 0) {
    return `${prefix} Dot ball, tidy bowling keeps the pressure on. ${scoreTail}`;
  }
  return `${prefix} ${ball.batterRuns} run${ball.batterRuns === 1 ? '' : 's'} taken, rotating strike smartly. ${scoreTail}`;
}

/**
 * Async AI commentary generator (M6a).
 * Prompt contains ONLY the structured ball data + score after ball, and output is
 * verified by the numeric guardrail so the LLM can NEVER invent a stat.
 */
export async function generateAiBallCommentary(ball, sb) {
  const ballFacts = {
    overLabel: ball.overLabel,
    bowler: ball.bowler,
    batter: ball.batter,
    runs: ball.runs,
    batterRuns: ball.batterRuns,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    battingTeam: sb.battingShort,
    score: `${sb.runs}/${sb.wickets}`,
  };

  const systemPrompt =
    'You are a crisp T20 cricket commentator. Write EXACTLY ONE lively sentence (max 22 words) describing ONLY the ball JSON provided. Do NOT mention career stats, weather, crowd size, ball speed, shot distances, or any number not present in the JSON. No markdown, no quotes.';
  const userPrompt = `Ball data JSON: ${JSON.stringify(ballFacts)}`;

  const llmRes = await callLlm({ systemPrompt, userPrompt, maxTokens: 90, temperature: 0.4, priority: 'low' });
  if (!llmRes) return null;

  const cleaned = llmRes.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned.length > 220) return null;

  // Strict guardrail: allow ONLY numbers present in this exact ball snapshot
  const allowed = buildAllowedNumberSet(ballFacts, { allowCricketBasics: false });
  // Ensure the runs on this delivery are explicitly allowed
  allowed.add(String(ball.runs));
  allowed.add(String(ball.batterRuns));
  const check = verifyNumbersInText(cleaned, allowed);
  if (!check.ok) {
    return null;
  }

  return { text: `${ball.overLabel} · ${cleaned.replace(/^\d+\.\d+\s*[·:-]\s*/, '')}`, provider: llmRes.provider };
}

/**
 * G2: Generate an innings summary with exactly 3 grounded highlights when an innings finishes.
 */
export async function generateInningsSummary(scoreboard, inningsNum) {
  const inn = inningsNum === 2 ? scoreboard.innings2 : scoreboard.innings1;
  const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topBowler = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] || null;
  const bigOver = [...inn.overSummaries].sort((a, b) => b.runs - a.runs)[0] || null;

  const highlights = [
    `${inn.battingShort} finished on ${inn.runs}/${inn.wickets} in ${inn.overs} overs (run rate ${inn.runRate.toFixed(2)}), hitting ${inn.fours} four${inn.fours === 1 ? '' : 's'} and ${inn.sixes} six${inn.sixes === 1 ? '' : 'es'}.`,
    topBatter
      ? `Top batting effort: ${topBatter.name} scored ${topBatter.runs} off ${topBatter.balls} ball${topBatter.balls === 1 ? '' : 's'} (SR ${topBatter.strikeRate.toFixed(1)}).`
      : `No batter recorded runs in innings ${inningsNum}.`,
    topBowler && topBowler.wickets > 0
      ? `Pick of the bowlers: ${topBowler.name} took ${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} overs (econ ${topBowler.economy.toFixed(2)}).`
      : bigOver
        ? `Biggest over: Over ${bigOver.over} yielded ${bigOver.runs} run${bigOver.runs === 1 ? '' : 's'} off ${bigOver.bowler}.`
        : `Extras contributed ${inn.extras.total} run${inn.extras.total === 1 ? '' : 's'} in the innings.`,
  ];

  const facts = {
    innings: inningsNum,
    team: inn.battingTeam,
    short: inn.battingShort,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: inn.overs,
    runRate: inn.runRate,
    fours: inn.fours,
    sixes: inn.sixes,
    extras: inn.extras.total,
    topBatter: topBatter ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls, strikeRate: topBatter.strikeRate } : null,
    topBowler: topBowler ? { name: topBowler.name, wickets: topBowler.wickets, runsConceded: topBowler.runsConceded, overs: topBowler.overs } : null,
    biggestOver: bigOver ? { over: bigOver.over, runs: bigOver.runs, bowler: bigOver.bowler } : null,
  };

  // Optional LLM headline polish with numeric verification
  let headline = `${inn.battingShort} post ${inn.runs}/${inn.wickets} (${inn.overs} ov)`;
  let aiGenerated = false;
  const llmRes = await callLlm({
    systemPrompt:
      'Write a single short cricket innings summary headline (max 12 words) using ONLY the facts provided. Do not add any number not in the JSON.',
    userPrompt: JSON.stringify(facts),
    maxTokens: 40,
    temperature: 0.3,
  });

  if (llmRes) {
    const candidate = llmRes.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    const allowed = buildAllowedNumberSet(facts, { allowCricketBasics: false });
    if (candidate && candidate.length <= 120 && verifyNumbersInText(candidate, allowed).ok) {
      headline = candidate;
      aiGenerated = true;
    }
  }

  return {
    innings: inningsNum,
    team: inn.battingTeam,
    teamShort: inn.battingShort,
    score: `${inn.runs}/${inn.wickets}`,
    overs: inn.overs,
    runRate: inn.runRate,
    headline,
    highlights,
    aiGenerated,
    createdAt: new Date().toISOString(),
  };
}
