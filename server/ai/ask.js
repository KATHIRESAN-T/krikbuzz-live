import { callLlm, hasLlmConfigured } from './providers.js';
import { buildAllowedNumberSet, isOutOfScopeQuestion, verifyNumbersInText } from './guardrails.js';

const REFUSAL_MSG =
  "I can only answer questions from this match's stored ball-by-ball data, and I don't have verified data to answer that.";

function findMentionedPlayers(qLower, players) {
  const matched = [];
  const seen = new Set();
  for (const p of players) {
    if (seen.has(p.name)) continue;
    const full = p.name.toLowerCase();
    const parts = full.split(' ');
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (
      qLower.includes(full) ||
      (last.length >= 4 && new RegExp(`\\b${last}\\b`, 'i').test(qLower)) ||
      (first.length >= 5 && new RegExp(`\\b${first}\\b`, 'i').test(qLower))
    ) {
      seen.add(p.name);
      matched.push(p);
    }
  }
  return matched;
}

/**
 * Deterministic, 100%-verified answer builder directly from MatchFacts.
 * Supports English + common Tanglish / Tamil / Hindi cricket keywords so
 * fans get accurate, instant answers even when the LLM hits quota limits.
 */
function answerDeterministically(question, facts) {
  const q = question.toLowerCase().trim();

  if (facts.totalBallsRecorded === 0) {
    if (/score|top|scorer|wicket|bowler|over|run|six|four|extra|last|win|proj/.test(q)) {
      return {
        answer: `No balls have been bowled yet in ${facts.title}. The match is ready at 0/0 (0.0 overs).`,
        refused: false,
      };
    }
  }

  // Projected / predicted score
  if (/project|predict.*score|par score|finish|expected total|evlo varum|final score|kitna banega/.test(q)) {
    if (facts.innings === 1) {
      return {
        answer: `At ${facts.currentScore} (${facts.overs}/${facts.totalOvers} ov, CRR ${facts.runRate.toFixed(2)}), ${facts.battingTeam} are projected to finish around ${facts.projectedScore} runs.`,
        refused: false,
      };
    }
    return {
      answer: `${facts.innings1.team} finished on ${facts.innings1.score} (${facts.innings1.overs} ov). ${facts.battingTeam} are chasing ${facts.target} and currently on ${facts.currentScore} (${facts.overs} ov).`,
      refused: false,
    };
  }

  // Win probability / who is winning / who will win
  if (/win prob|winning chance|who will win|who is winning|yaar win|yaar jeippa|kaun jeetega|win %|chances/.test(q) && facts.winProbability) {
    const { teamA, teamB } = facts.winProbability;
    const leader = teamA.pct >= teamB.pct ? teamA : teamB;
    const trailer = leader === teamA ? teamB : teamA;
    if (facts.winnerText) {
      return { answer: `${facts.winnerText} (${teamA.short} ${teamA.pct}% · ${teamB.short} ${teamB.pct}%).`, refused: false };
    }
    return {
      answer: `Live win probability: ${teamA.short} ${teamA.pct}% vs ${teamB.short} ${teamB.pct}%. ${leader.short} are ahead of ${trailer.short} based on ${facts.battingShort} ${facts.currentScore} (${facts.overs} ov, CRR ${facts.runRate.toFixed(2)}${facts.target ? `, RRR ${facts.requiredRunRate?.toFixed(2)}` : ''}).`,
      refused: false,
    };
  }

  // Yet to bat / squad remaining
  if (/yet to bat|next batter|remaining bat|who is left|squad|baki bat|aduthu yaaru/.test(q)) {
    const activeInn = facts.innings === 2 ? facts.innings2 : facts.innings1;
    const list = activeInn.yetToBat || [];
    if (list.length === 0) {
      return { answer: `All batters in ${facts.battingTeam}'s lineup have already batted.`, refused: false };
    }
    return {
      answer: `Yet to bat for ${facts.battingTeam} (${list.length} left): ${list.join(', ')}.`,
      refused: false,
    };
  }

  // Compare two players mentioned in the same question
  const matchedBatters = findMentionedPlayers(q, facts.allBatters);
  const matchedBowlers = findMentionedPlayers(q, facts.allBowlers);
  if (matchedBatters.length >= 2) {
    const [a, b] = matchedBatters;
    return {
      answer: `${a.name} (${a.team}): ${a.runs} off ${a.balls} (${a.fours}x4, ${a.sixes}x6, SR ${a.strikeRate.toFixed(1)}, ${a.isOut ? a.dismissal : 'not out'}) vs ${b.name} (${b.team}): ${b.runs} off ${b.balls} (${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate.toFixed(1)}, ${b.isOut ? b.dismissal : 'not out'}).`,
      refused: false,
    };
  }

  // Specific single player lookup (batting and/or bowling)
  const isTopQuery = /(top|highest|best|leading|most)\s+(run|scorer|wicket|bowler)/.test(q);
  if (!isTopQuery && (matchedBatters.length === 1 || matchedBowlers.length === 1)) {
    const parts = [];
    if (matchedBatters.length === 1) {
      const b = matchedBatters[0];
      parts.push(
        `${b.name} (${b.team}, Inn ${b.innings}): ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.balls} ball${b.balls === 1 ? '' : 's'} (${b.fours} four${b.fours === 1 ? '' : 's'}, ${b.sixes} six${b.sixes === 1 ? '' : 'es'}, SR ${b.strikeRate.toFixed(1)}, ${b.isOut ? b.dismissal : 'not out'}).`,
      );
    }
    if (matchedBowlers.length === 1) {
      const bw = matchedBowlers[0];
      if (!matchedBatters.length || bw.name === matchedBatters[0].name) {
        parts.push(
          `Bowling: ${bw.wickets}/${bw.runsConceded} in ${bw.overs} overs (econ ${bw.economy.toFixed(2)}, ${bw.wides} wd, ${bw.noBalls} nb).`,
        );
      }
    }
    if (parts.length > 0) return { answer: parts.join(' '), refused: false };
  }

  // Top scorer / most runs (English + Tanglish + Hindi)
  if (/(top|highest|best|leading)\s+(run[- ]?)?scorer|most runs|who scored the most|leading run|orange cap|athigam run|yaaru top|sabse zyada run/.test(q)) {
    if (facts.topScorers.length === 0) {
      return { answer: 'No batter has scored a run yet in this match.', refused: false };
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
  if (/(top|highest|best|leading)\s+wicket|most wickets|purple cap|leading bowler|who took the most wickets|athigam wicket|sabse zyada wicket/.test(q)) {
    if (facts.topWicketTakers.length === 0) {
      return { answer: 'No wickets have fallen yet in this match.', refused: false };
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

  // Team comparison
  if (/compare|comparison|both innings|innings summary|team stats/.test(q)) {
    const i1 = facts.innings1;
    const i2 = facts.innings2;
    return {
      answer: `${i1.short}: ${i1.score} (${i1.overs} ov, RR ${i1.runRate.toFixed(2)}, ${i1.fours}x4, ${i1.sixes}x6, ${i1.extras.total} ext) vs ${i2.short}: ${i2.score} (${i2.overs} ov, RR ${i2.runRate.toFixed(2)}, ${i2.fours}x4, ${i2.sixes}x6, ${i2.extras.total} ext).`,
      refused: false,
    };
  }

  // Boundaries: sixes / fours
  if (/six|sixes|6s|ஆறு/.test(q)) {
    const mostSixes = [...facts.allBatters].sort((a, b) => b.sixes - a.sixes)[0];
    return {
      answer: `There have been ${facts.totalSixes} six${facts.totalSixes === 1 ? '' : 'es'} in the match (${facts.innings1.sixes} in innings 1, ${facts.innings2.sixes} in innings 2).${mostSixes && mostSixes.sixes > 0 ? ` Most sixes: ${mostSixes.name} (${mostSixes.sixes}).` : ''}`,
      refused: false,
    };
  }
  if (/four|fours|4s|boundar|நான்கு/.test(q)) {
    return {
      answer: `So far there are ${facts.totalFours} four${facts.totalFours === 1 ? '' : 's'} and ${facts.totalSixes} six${facts.totalSixes === 1 ? '' : 'es'} (${facts.totalFours + facts.totalSixes} total boundaries).`,
      refused: false,
    };
  }

  // Strike rate
  if (/strike rate|fastest|quickest|sr\b/.test(q) && facts.bestStrikeRate) {
    const b = facts.bestStrikeRate;
    return {
      answer: `${b.name} (${b.team}) has the highest strike rate at ${b.strikeRate.toFixed(1)} (${b.runs} runs off ${b.balls} balls).`,
      refused: false,
    };
  }

  // Economy
  if (/economy|economical|tightest|cheapest|econ/.test(q)) {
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
  if (/target|chase|need|required run rate|rrr|equation|how many runs to win|evlo venum|kitna chahiye/.test(q)) {
    if (facts.target === null) {
      return {
        answer: `No target is set yet — ${facts.battingTeam} are batting first on ${facts.currentScore} (${facts.overs}/${facts.totalOvers} overs, CRR ${facts.runRate.toFixed(2)}, projected ${facts.projectedScore}).`,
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
  if (/last ball|previous ball|latest ball|recent ball|what just happened|kadasia|pichli ball/.test(q) && facts.lastBall) {
    const lb = facts.lastBall;
    const outcome = lb.isWicket
      ? `WICKET (${lb.wicketType || 'out'})`
      : lb.extraType
        ? `${lb.runs} (${lb.extraType})`
        : `${lb.runs} run${lb.runs === 1 ? '' : 's'}`;
    return {
      answer: `Last ball (#${lb.seq}, ${lb.overLabel}): ${lb.bowler} to ${lb.batter} — ${outcome}. Score is now ${facts.battingShort} ${facts.currentScore}.`,
      refused: false,
    };
  }

  // Partnership & current batters
  if (/partnership|who is batting|on strike|current batter|at the crease|striker|yaaru bat|kaun khel/.test(q)) {
    return {
      answer: `At the crease for ${facts.battingTeam}: ${facts.striker.name}* (${facts.striker.runs} off ${facts.striker.balls}) and ${facts.nonStriker.name} (${facts.nonStriker.runs} off ${facts.nonStriker.balls}). Current partnership: ${facts.partnership.runs} runs off ${facts.partnership.balls} balls. Bowler: ${facts.bowler.name}.`,
      refused: false,
    };
  }

  // Fall of wickets
  if (/fall of wicket|fow|who got out|dismissed|wickets fallen|yaaru out/.test(q)) {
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

  // General score / run rate / status / summary (English + Tanglish + Tamil + Hindi)
  if (/score|run rate|crr|over|status|summary|result|match|venue|where|enna score|ஸ்கோர்|स्कोर|कितना/.test(q)) {
    const parts = [
      `${facts.title} at ${facts.venue}.`,
      `Current score: ${facts.battingShort} ${facts.currentScore} in ${facts.overs}/${facts.totalOvers} overs (CRR ${facts.runRate.toFixed(2)}${facts.innings === 1 && facts.projectedScore ? `, projected ${facts.projectedScore}` : ''}).`,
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
 * Grounded multilingual "Ask the match" engine (M6b).
 * - Uses priority='high' so background ball commentary quota never blocks fan Q&A.
 * - Replies in the EXACT language/script the user asks in (English, Tanglish, Tamil, Hindi, etc.).
 * - Verifies EVERY number in the response against MatchFacts JSON (zero hallucinated stats).
 * - Refuses out-of-scope questions honestly.
 */
export async function answerMatchQuestion(question, facts) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) {
    return { answer: 'Please ask a question about this match.', grounded: true, refused: true, source: 'validation' };
  }

  // Step 1: Hard refusal for clearly out-of-scope questions (weather, salaries, career stats, betting odds, etc.)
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

  // Step 2: High-priority LLM call for natural, customized, multilingual match Q&A
  if (hasLlmConfigured()) {
    const compactFacts = {
      title: facts.title,
      venue: facts.venue,
      status: facts.status,
      statusLine: facts.statusLine,
      winnerText: facts.winnerText,
      innings: facts.innings,
      totalOvers: facts.totalOvers,
      currentScore: facts.currentScore,
      overs: facts.overs,
      runRate: facts.runRate,
      projectedScore: facts.projectedScore,
      winProbability: facts.winProbability,
      battingTeam: facts.battingTeam,
      bowlingTeam: facts.bowlingTeam,
      target: facts.target,
      runsNeeded: facts.runsNeeded,
      ballsRemaining: facts.ballsRemaining,
      requiredRunRate: facts.requiredRunRate,
      striker: facts.striker,
      nonStriker: facts.nonStriker,
      bowler: facts.bowler,
      previousBowler: facts.previousBowler,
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
      'You are Krikbuzz Live Match Analyst. Answer ANY match, player, comparison, over, projection, win probability, or stats question using ONLY the JSON match data provided.',
      'STRICT RULES:',
      '1. LANGUAGE: Reply in the EXACT same language and style as the user question (e.g., if asked in Tanglish, reply in natural Tanglish; if Tamil script, reply in Tamil; if Hindi/Hinglish, reply in Hindi/Hinglish; if English, reply in crisp English). Always use standard digits 0-9 for numbers.',
      '2. ACCURACY: NEVER invent, estimate, or recall any number, career stat, weather, salary, or external fact not inside the JSON. Every single number you mention MUST appear in the JSON.',
      '3. REFUSAL: If the JSON genuinely cannot answer the question (unrelated trivia, outside facts, career history), reply with EXACTLY: CANNOT_ANSWER',
      '4. FORMAT: Keep replies concise (1 to 3 clear sentences), plain text, no markdown.',
    ].join('\n');

    const llmRes = await callLlm({
      systemPrompt,
      userPrompt: `Match data JSON:\n${JSON.stringify(compactFacts)}\n\nUser Question: ${cleanQ}`,
      maxTokens: 220,
      temperature: 0.1,
      priority: 'high',
      timeoutMs: 7000,
    });

    if (llmRes) {
      const reply = llmRes.text.replace(/\s+/g, ' ').trim();
      if (/^CANNOT_ANSWER\b/i.test(reply)) {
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

  // Step 3: Deterministic multilingual-keyword fallback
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
