import { checkDeterministicAbuse } from './guardrails.js';
import { callLlm, hasLlmConfigured } from './providers.js';

/**
 * Hybrid AI content moderation for fan chat (M5).
 * 1. Instant deterministic check catches slurs, threats, profanity, and Hindi/Tamil transliterated abuse.
 * 2. When an LLM API key is configured, runs a concise second-pass contextual abuse check.
 * Returns { allowed: boolean, reason: string | null, source: string }.
 */
export async function moderateChatMessage(text) {
  const det = checkDeterministicAbuse(text);
  if (!det.allowed) {
    return { allowed: false, reason: det.reason, source: 'rule-filter' };
  }

  if (!hasLlmConfigured()) {
    return { allowed: true, reason: null, source: 'rule-filter' };
  }

  const systemPrompt =
    'You are a strict live cricket fan-chat moderator. Classify if the user message contains abuse, hate speech, harassment, slurs, profanity, threats, or toxic personal attacks (in English, Hindi, or Tamil transliteration). Normal sports banter like "great six", "bad shot", "come on India", "unlucky bowler" is ALLOWED. Reply with ONLY valid JSON: {"allowed":true,"reason":""} or {"allowed":false,"reason":"short reason"}.';

  const llmRes = await callLlm({
    systemPrompt,
    userPrompt: `Message: ${JSON.stringify(text)}`,
    maxTokens: 60,
    temperature: 0,
  });

  if (!llmRes) {
    return { allowed: true, reason: null, source: 'rule-filter-fallback' };
  }

  try {
    const jsonMatch = llmRes.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { allowed: true, reason: null, source: 'rule-filter-fallback' };
    const parsed = JSON.parse(jsonMatch[0]);
    if (parsed.allowed === false) {
      return {
        allowed: false,
        reason: String(parsed.reason || 'Message flagged as abusive by AI moderation'),
        source: llmRes.provider,
      };
    }
    return { allowed: true, reason: null, source: llmRes.provider };
  } catch {
    return { allowed: true, reason: null, source: 'rule-filter-fallback' };
  }
}
