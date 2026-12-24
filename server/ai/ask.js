import { callLlm, hasLlmConfigured } from './providers.js';
import { buildAllowedNumberSet, isOutOfScopeQuestion, verifyNumbersInText } from './guardrails.js';

const REFUSAL_MSG =
  "I can only answer questions from this match's stored ball-by-ball data, and I don't have verified data to answer that.";

function findMentionedPlayer(qLower, players) {
  let best = null;
  for (const p of players) {
    const full = p.name.toLowerCase();
    const parts = full.split(' ');
    const last = parts[parts.length - 1];
    if (qLower.includes(full) || (last.length >= 4 && new RegExp(`\\b${last}\\b`, 'i').test(qLower))) {
      best = p;
      break;
    }
  }
  return best;
}

/**
 * Deterministic, 100%-verified answer builder directly from MatchFacts.
 * Never invents a number; returns { answer, refused } or null if question is unknown.
 */
function answerDeterministically(question, facts) {
  const q = question.toLowerCase().trim();

  if (facts.totalBallsRecorded === 0) {
    if (/score|top|scorer|wicket|bowler|over|run|six|four|extra|last/.test(q)) {
      return {
        answer: `No balls have been bowled yet in ${facts.title}. The match is ready at 0/0 (0.0 overs).`,
        refused: false,
      };
    }
  }

  // Specific player lookup (batting or bowling)
  const matchedBatter = findMentionedPlayer(q, facts.allBatters);
  const matchedBowler = findMentionedPlayer(q, facts.allBowlers);
  if (matchedBatter && !/top scorer|highest scorer|most runs|leading scorer/.test(q)) {
    const b = matchedBatter;
    const parts = [
      `${b.name} (${b.team}, innings ${b.innings}) has scored ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'} (${b.fours} four${b.fours === 1 ? '' : 's'}, ${b.sixes} six${b.sixes === 1 ? '' : 'es'}, SR ${b.strikeRate.toFixed(1)}, ${b.isOut ? b.dismissal : 'not out'}).`,
    ];
    if (matchedBowler && matchedBowler.name === matchedBatter.name) {
      const bw = matchedBowler;
      parts.push(`With the ball: ${bw.wickets}/${bw.runsConceded} in ${bw.overs} overs (econ ${bw.economy.toFixed(2)}).`);
    }
    return { answer: parts.join(' '), refused: false };
  }
  if (matchedBowler && !/top wicket|most wicket|leading wicket/.test(q)) {
    const bw = matchedBowler;
    return {
      answer: `${bw.name} (${bw.team}, innings ${bw.innings}) has bowled ${bw.overs} overs, conceding ${bw.runsConceded} run${bw.runsConceded === 1 ? '' : 's'} for ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} (economy ${bw.economy.toFixed(2)}, ${bw.wides} wd, ${bw.noBalls} nb).`,
      refused: false,
    };
  }

  // Top scorer / most runs
  if (/(top|highest|best|leading)\s+(run[- ]?)?scorer|most runs|who scored the most|leading run/.test(q)) {
    if (facts.topScorers.length === 0) {
      return { answer: 'No batter has scored a run yet in this cycle.', refused: false };
    }
    if (facts.topScorers.length === 1) {
      const b = facts.topScorers[0];
      return {
        answer: `${b.name} (${b.team}) is the top scorer with ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'} (${b.fours} four${b.fours === 1 ? '' : 's'}, ${b.sixes} six${b.sixes === 1 ? '' : 'es'}, SR ${b.strikeRate.toFixed(1)}).`,
        refused: false,
      };
    }
    const tied = facts.topScorers.map((b) => `${b.name} (${b.runs} off ${b.balls})`).join(' and ');
    return {
      answer: `It is a tie at the top with ${facts.topScorers[0].runs} runs each: ${tied}.`,
      refused: false,
    };
  }

  // Top wicket taker
  if (/(top|highest|best|leading)\s+wicket|most wickets|purple cap|leading bowler|who took the most wickets/.test(q)) {
    if (facts.topWicketTakers.length === 0) {
      return { answer: 'No wickets have fallen yet in this match cycle.', refused: false };
    }
    if (facts.topWicketTakers.length === 1) {
      const bw = facts.topWicketTakers[0];
      return {
        answer: `${bw.name} (${bw.team}) is the leading wicket-taker with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runsConceded} run${bw.runsConceded === 1 ? '' : 's'} in ${bw.overs} overs (econ ${bw.economy.toFixed(2)}).`,
        refused: false,
      };
    }
    const tied = facts.topWicketTakers.map((bw) => `${bw.name} (${bw.wickets}/${bw.runsConceded})`).join(' and ');
    return {
      answer: `Tied for most wickets with ${facts.topWicketTakers[0].wickets} each: ${tied}.`,
      refused: false,
    };
  }

  // Boundaries: sixes / fours
  if (/six|sixes|6s/.test(q)) {
    const mostSixes = [...facts.allBatters].sort((a, b) => b.sixes - a.sixes)[0];
    return {
      answer: `There have been ${facts.totalSixes} six${facts.totalSixes === 1 ? '' : 'es'} in the match (${facts.innings1.sixes} in innings 1, ${facts.innings2.sixes} in innings 2).${mostSixes && mostSixes.sixes > 0 ? ` Most sixes: ${mostSixes.name} (${mostSixes.sixes}).` : ''}`,
      refused: false,
    };
  }
  if (/four|fours|4s|boundar/.test(q)) {
    return {
      answer: `So far there are ${facts.totalFours} four${facts.totalFours === 1 ? '' : 's'} and ${facts.totalSixes} six${facts.totalSixes === 1 ? '' : 'es'} (${facts.totalFours + facts.totalSixes} total boundaries).`,
      refused: false,
    };
  }

  // Strike rate
  if (/strike rate|fastest|quickest/.test(q) && facts.bestStrikeRate) {
    const b = facts.bestStrikeRate;
    return {
      answer: `${b.name} (${b.team}) has the highest strike rate at ${b.strikeRate.toFixed(1)} (${b.runs} runs off ${b.balls} balls).`,
      refused: false,
    };
  }

  // Economy
  if (/economy|economical|tightest|cheapest/.test(q)) {
    if (!facts.bestEconomy) {
      return { answer: 'No bowler has completed a full over (6 legal balls) yet to rank economy rates.', refused: false };
    }
    const bw = facts.bestEconomy;
    return {
      answer: `${bw.name} (${bw.team}) has the best economy rate at ${bw.economy.toFixed(2)} (${bw.runsConceded} runs in ${bw.overs} overs, ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'}).`,
      refused: false,
    };
  }

  // Extras
  if (/extra|wide|no[- ]?ball|bye/.test(q)) {
    const e1 = facts.innings1.extras;
    const e2 = facts.innings2.extras;
    return {
      answer: `Total extras: ${facts.totalExtras}. Innings 1: ${e1.total} (${e1.wides} wd, ${e1.noBalls} nb, ${e1.byes} b, ${e1.legByes} lb). Innings 2: ${e2.total} (${e2.wides} wd, ${e2.noBalls} nb, ${e2.byes} b, ${e2.legByes} lb).`,
      refused: false,
    };
  }

  // Target / chase / required run rate
  if (/target|chase|need|required run rate|rrr|equation|how many runs to win/.test(q)) {
    if (facts.target === null) {
      return {
        answer: `No target is set yet — ${facts.battingTeam} are batting first on ${facts.currentScore} (${facts.overs}/${facts.totalOvers} overs, CRR ${facts.runRate.toFixed(2)}).`,
        refused: false,
      };
    }
    return {
      answer: `${facts.battingTeam} are chasing a target of ${facts.target}. They are ${facts.currentScore} (${facts.overs} ov) and need ${facts.runsNeeded} run${facts.runsNeeded === 1 ? '' : 's'} from ${facts.ballsRemaining} ball${facts.ballsRemaining === 1 ? '' : 's'}${facts.requiredRunRate !== null ? ` (RRR ${facts.requiredRunRate.toFixed(2)})` : ''}.`,
      refused: false,
    };
  }

  // Highest over / biggest over / over summary
  if (/(highest|biggest|best|most expensive)\s+over/.test(q)) {
    if (!facts.highestOver) {
      return { answer: 'No over data is recorded yet.', refused: false };
    }
    const ho = facts.highestOver;
    return {
      answer: `The highest-scoring over is Innings ${ho.innings} Over ${ho.over} (${ho.team}): ${ho.runs} run${ho.runs === 1 ? '' : 's'} and ${ho.wickets} wicket${ho.wickets === 1 ? '' : 's'} off ${ho.bowler}.`,
      refused: false,
    };
  }

  // Last ball
  if (/last ball|previous ball|latest ball|recent ball|what just happened/.test(q) && facts.lastBall) {
    const lb = facts.lastBall;
    const outcome = lb.isWicket
      ? `WICKET (${lb.wicketType || 'out'})`
      : lb.extraType
        ? `${lb.runs} (${lb.extraType})`
        : `${lb.runs} run${lb.runs === 1 ? '' : 's'}`;
    return {
      answer: `Last ball (seq ${lb.seq}, ${lb.overLabel}): ${lb.bowler} to ${lb.batter} — ${outcome}. Score is now ${facts.battingShort} ${facts.currentScore}.`,
      refused: false,
    };
  }

  // Partnership & current batters
  if (/partnership|who is batting|on strike|current batter|at the crease|striker/.test(q)) {
    return {
      answer: `At the crease for ${facts.battingTeam}: ${facts.striker.name}* (${facts.striker.runs} off ${facts.striker.balls}) and ${facts.nonStriker.name} (${facts.nonStriker.runs} off ${facts.nonStriker.balls}). Current partnership: ${facts.partnership.runs} runs off ${facts.partnership.balls} balls. Bowler: ${facts.bowler.name}.`,
      refused: false,
    };
  }

  // Fall of wickets
  if (/fall of wicket|fow|who got out|dismissed|wickets fallen/.test(q)) {
    const fow1 = facts.innings1.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs})`).join(', ');
    const fow2 = facts.innings2.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${f.batter}, ${f.overs})`).join(', ');
    return {
      answer: `Innings 1 wickets: ${fow1 || 'none'}. Innings 2 wickets: ${fow2 || 'none'}.`,
      refused: false,
    };
  }

  // Prediction leaderboard
  if (/leaderboard|prediction|top fan|rank|points/.test(q)) {
    if (!facts.leaderboardLeader) {
      return { answer: 'No scored predictions exist on the leaderboard yet.', refused: false };
    }
    const l = facts.leaderboardLeader;
    return {
      answer: `${l.name} leads the prediction leaderboard with ${l.points} point${l.points === 1 ? '' : 's'} (${l.exactHits} exact, ${l.closeHits} close).`,
      refused: false,
    };
  }

  // General score / run rate / status / summary
  if (/score|run rate|crr|over|status|summary|who is winning|result|match|venue|where/.test(q)) {
    const parts = [
      `${facts.title} at ${facts.venue}.`,
      `Current score: ${facts.battingShort} ${facts.currentScore} in ${facts.overs}/${facts.totalOvers} overs (CRR ${facts.runRate.toFixed(2)}).`,
    ];
    if (facts.innings === 2) {
      parts.push(`${facts.innings1.short} scored ${facts.innings1.score} (${facts.innings1.overs} ov).`);
    }
    parts.push(facts.statusLine);
    return { answer: parts.join(' '), refused: false };
  }

  return null;
}

/**
 * Grounded "Ask the match" engine (M6b).
 * Pipeline:
 *   1. Refuse clearly out-of-scope questions immediately.
 *   2. Compute deterministic answer from verified MatchFacts.
 *   3. If an LLM is configured, ask the LLM strictly using MatchFacts JSON and
 *      verify EVERY number in the response against MatchFacts. If ANY number is
 *      unverified (hallucinated), reject it and fall back to the deterministic answer!
 */
export async function answerMatchQuestion(question, facts) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) {
    return { answer: 'Please ask a question about this match.', grounded: true, refused: true, source: 'validation' };
  }

  // Step 1: Hard refusal for out-of-scope questions (weather, salaries, career stats, trivia, etc.)
  if (isOutOfScopeQuestion(cleanQ)) {
    return {
      answer: REFUSAL_MSG,
      grounded: true,
      refused: true,
      source: 'scope-guardrail',
      factsSummary: {
        score: facts.currentScore,
        overs: facts.overs,
        totalBallsRecorded: facts.totalBallsRecorded,
      },
    };
  }

  const deterministic = answerDeterministically(cleanQ, facts);

  // Step 2: If an LLM provider is configured, synthesize natural language strictly from MatchFacts
  if (hasLlmConfigured()) {
    const compactFacts = {
      title: facts.title,
      venue: facts.venue,
      status: facts.status,
      statusLine: facts.statusLine,
      innings: facts.innings,
      totalOvers: facts.totalOvers,
      currentScore: facts.currentScore,
      overs: facts.overs,
      runRate: facts.runRate,
      battingTeam: facts.battingTeam,
      bowlingTeam: facts.bowlingTeam,
      target: facts.target,
      runsNeeded: facts.runsNeeded,
      ballsRemaining: facts.ballsRemaining,
      requiredRunRate: facts.requiredRunRate,
      striker: facts.striker,
      nonStriker: facts.nonStriker,
      bowler: facts.bowler,
      partnership: facts.partnership,
      topScorers: facts.topScorers,
      topWicketTakers: facts.topWicketTakers,
      totalFours: facts.totalFours,
      totalSixes: facts.totalSixes,
      totalExtras: facts.totalExtras,
      bestStrikeRate: facts.bestStrikeRate,
      bestEconomy: facts.bestEconomy,
      highestOver: facts.highestOver,
      lastBall: facts.lastBall,
      innings1: facts.innings1,
      innings2: facts.innings2,
      batters: facts.allBatters,
      bowlers: facts.allBowlers,
      leaderboardLeader: facts.leaderboardLeader,
    };

    const systemPrompt = [
      'You are Krikbuzz Live Match Analyst. Answer the user question using ONLY the JSON match data provided.',
      'STRICT RULES:',
      '1. NEVER invent, estimate, or recall any number, player stat, career record, weather, salary, or external fact not in the JSON.',
      '2. If the JSON does not contain enough information to answer the question, reply with EXACTLY: CANNOT_ANSWER',
      '3. Keep answers concise (1 to 3 sentences), plain text, no markdown.',
    ].join('\n');

    const llmRes = await callLlm({
      systemPrompt,
      userPrompt: `Match data JSON:\n${JSON.stringify(compactFacts)}\n\nQuestion: ${cleanQ}`,
      maxTokens: 140,
      temperature: 0,
    });

    if (llmRes) {
      const reply = llmRes.text.replace(/\s+/g, ' ').trim();
      if (/^CANNOT_ANSWER\b/i.test(reply)) {
        // Double-check if our deterministic engine had a clear verified answer for match questions
        if (deterministic && !deterministic.refused) {
          return {
            answer: deterministic.answer,
            grounded: true,
            refused: false,
            source: 'facts-engine',
            factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
          };
        }
        return {
          answer: REFUSAL_MSG,
          grounded: true,
          refused: true,
          source: `${llmRes.provider}+refusal`,
          factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
        };
      }

      const allowed = buildAllowedNumberSet(compactFacts, { allowCricketBasics: true });
      const check = verifyNumbersInText(reply, allowed);
      if (check.ok) {
        return {
          answer: reply,
          grounded: true,
          refused: false,
          source: `${llmRes.provider}+verified`,
          factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
        };
      }
      // Hallucinated number caught! Reject LLM answer and fall back to verified deterministic answer.
      console.warn(`[ai:ask] Blocked unverified LLM numbers: ${check.unverifiedNumbers.join(', ')}`);
      if (deterministic) {
        return {
          answer: deterministic.answer,
          grounded: true,
          refused: deterministic.refused,
          source: 'guardrail-fallback',
          factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
        };
      }
      return {
        answer: REFUSAL_MSG,
        grounded: true,
        refused: true,
        source: 'guardrail-blocked',
        factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
      };
    }
  }

  // Step 3: Deterministic answer (no LLM configured or LLM timed out)
  if (deterministic) {
    return {
      answer: deterministic.answer,
      grounded: true,
      refused: deterministic.refused,
      source: 'facts-engine',
      factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
    };
  }

  // Step 4: Honest refusal for anything our stored facts cannot verify
  return {
    answer: REFUSAL_MSG,
    grounded: true,
    refused: true,
    source: 'facts-refusal',
    factsSummary: { score: facts.currentScore, overs: facts.overs, totalBallsRecorded: facts.totalBallsRecorded },
  };
}
