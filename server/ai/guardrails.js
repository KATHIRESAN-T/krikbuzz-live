/**
 * Guardrails for:
 * 1. Anti-hallucination numeric verification (stops LLM from inventing ANY stat!)
 * 2. Out-of-scope refusal detection for "Ask the match"
 * 3. Fast deterministic abuse/profanity moderation (English + Hindi/Tamil transliterated slurs)
 */

function addNum(set, value) {
  if (value === null || value === undefined || value === '') return;
  const num = Number(value);
  if (!Number.isFinite(num)) return;
  set.add(String(num));
  set.add(String(Math.round(num)));
  if (!Number.isInteger(num)) {
    set.add(num.toFixed(1));
    set.add(num.toFixed(2));
  }
  // If string like "3.4" overs notation, also add integer part & ball-in-over part
  if (typeof value === 'string' && value.includes('/')) {
    value.split('/').forEach((part) => addNum(set, part));
  }
  if (typeof value === 'string' && /^\d+\.\d+$/.test(value)) {
    const [whole, frac] = value.split('.');
    set.add(whole);
    set.add(frac);
    set.add(value);
  }
}

function collectNumbersDeep(node, set) {
  if (node === null || node === undefined) return;
  if (typeof node === 'number') {
    addNum(set, node);
    return;
  }
  if (typeof node === 'string') {
    const matches = node.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        addNum(set, m);
      }
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectNumbersDeep(item, set);
    return;
  }
  if (typeof node === 'object') {
    for (const val of Object.values(node)) {
      collectNumbersDeep(val, set);
    }
  }
}

/**
 * Build the strict whitelist of numbers allowed in an LLM response from verified facts.
 */
export function buildAllowedNumberSet(facts, { allowCricketBasics = true } = {}) {
  const allowed = new Set();
  collectNumbersDeep(facts, allowed);
  if (allowCricketBasics) {
    // Only standard invariant cricket rule constants (innings 1/2, boundary 4/6, dot 0, single 1, pair 2, triple 3)
    ['0', '1', '2', '3', '4', '6'].forEach((n) => allowed.add(n));
  }
  return allowed;
}

/**
 * Extract every numeric token from generated text and confirm each exists in allowedSet.
 */
export function verifyNumbersInText(text, allowedSet) {
  if (!text || typeof text !== 'string') return { ok: false, unverifiedNumbers: ['empty'] };
  const tokens = text.match(/\b\d+(?:\.\d+)?\b/g) || [];
  const unverified = [];
  for (const tok of tokens) {
    const normalized = String(Number(tok));
    if (!allowedSet.has(tok) && !allowedSet.has(normalized)) {
      unverified.push(tok);
    }
  }
  return {
    ok: unverified.length === 0,
    unverifiedNumbers: unverified,
  };
}

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|forecast|climate|wind speed)\b/i,
  /\b(salary|net worth|income|paid|price|ticket|auction|contract|crore|million|dollar|rupee|fee)\b/i,
  /\b(wife|husband|girlfriend|boyfriend|family|married|kids|children|age|birthday|born|height|weight|religion)\b/i,
  /\b(career|lifetime|all[- ]time|world cup|ipl \d{4}|last year|next year|history|ranking|icc|test match|odi)\b/i,
  /\b(pitch report|toss winner|umpire|referee|commentator|attendance|crowd size|capacity|broadcast|tv channel|sponsor)\b/i,
  /\b(who will win|predict who|bet|odds|stock|crypto|bitcoin|election|president|prime minister|movie|recipe|write code|python|javascript)\b/i,
  /\b(injury history|fitness test|coach|captaincy record|head to head|win probability)\b/i,
];

export function isOutOfScopeQuestion(question) {
  if (!question || typeof question !== 'string') return false;
  return OUT_OF_SCOPE_PATTERNS.some((rx) => rx.test(question));
}

// High-confidence abuse/slur/threat patterns (English + common Hindi & Tamil transliterations).
// Carefully scoped to avoid false positives on harmless cricket excitement ("what a monster six!", "smash it!").
const ABUSE_PATTERNS = [
  { rx: /\b(f+[\W_]*u+[\W_]*c+[\W_]*k+|motherf|mf\b|s+h+[\W_]*i+[\W_]*t+|b+[\W_]*i+[\W_]*t+[\W_]*c+[\W_]*h+|a+s+s+h+o+l+e+|b+a+s+t+a+r+d+|d+i+c+k+h+e+a+d+|c+u+n+t+|w+h+o+r+e+|s+l+u+t+|r+a+p+e+|p+r+i+c+k+)\b/i, reason: 'Profanity or abusive language detected' },
  { rx: /\b(kill yourself|kys|go die|i will kill you|murder you|burn you|shoot you|hang yourself)\b/i, reason: 'Violent threat or self-harm harassment detected' },
  { rx: /\b(nigger|nigga|faggot|retard|retarded|chink|paki|kike)\b/i, reason: 'Hate speech or slur detected' },
  { rx: /\b(idiot|moron|stupid fool|dumbass|scumbag|trash human|loser die|piece of trash|you are garbage|shut up fool)\b/i, reason: 'Personal insult or harassment detected' },
  { rx: /\b(madarchod|bhenchod|bc\b|mc\b|chutiya|bhosdike|harami|kamina|kutta|kutte|randi|gandu|lawde|lodu)\b/i, reason: 'Abusive language detected' },
  { rx: /\b(thevidiya|otha|punda|pundamavane|mayiru|poolu|soothu|koodhi|baadu|sunni)\b/i, reason: 'Abusive language detected' },
  { rx: /\b(f\*ck|b\*tch|sh\*t|a\*\*hole|stfu|gtfo)\b/i, reason: 'Obfuscated profanity detected' },
];

export function checkDeterministicAbuse(text) {
  if (!text || typeof text !== 'string') {
    return { allowed: true, reason: null };
  }
  const normalized = text
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[0]/g, 'o')
    .replace(/[1!]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[$5]/g, 's');

  for (const rule of ABUSE_PATTERNS) {
    if (rule.rx.test(text) || rule.rx.test(normalized)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true, reason: null };
}
