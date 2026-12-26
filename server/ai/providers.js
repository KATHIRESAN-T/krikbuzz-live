import { config } from '../config.js';

let activeGeminiModel = config.ai.geminiModel;
let geminiModelDiscoveryPromise = null;
let geminiBgCooldownUntil = 0; // Background commentary cooldown (preserves quota for user Q&A!)
let geminiHighCooldownUntil = 0; // Only triggered if a high-priority Ask/Moderation call itself hits 429
let lastBgCallAt = 0;
let disableThinkingConfig = false;

/**
 * Dynamically discovers a live, generateContent-capable Flash/Flash-Lite model
 * when the configured model returns HTTP 404 (handles deprecated model names automatically).
 */
async function discoverLiveGeminiModel() {
  if (geminiModelDiscoveryPromise) return geminiModelDiscoveryPromise;
  geminiModelDiscoveryPromise = (async () => {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(config.ai.geminiApiKey)}`;
      const res = await fetch(url);
      if (!res.ok) {
        console.warn(`[ai:gemini] models.list returned HTTP ${res.status}`);
        return null;
      }
      const data = await res.json();
      const candidates = (data.models || [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((name) => name && !/embedding|imagen|veo|tts|audio|live|computer-use|robotics|deep-research|2\.5-flash/i.test(name));

      const preferredOrder = [
        /^gemini-3\.\d+-flash-lite$/i,
        /^gemini-3\.\d+-flash$/i,
        /^gemini-2\.\d+-flash-lite$/i,
        /^gemini-.*flash-lite/i,
        /^gemini-.*flash/i,
      ];

      let picked = null;
      for (const rx of preferredOrder) {
        const matches = candidates.filter((c) => rx.test(c)).sort().reverse();
        if (matches.length > 0) {
          picked = matches[0];
          break;
        }
      }
      if (!picked && candidates.length > 0) picked = candidates[0];

      if (picked && picked !== activeGeminiModel) {
        console.log(`[ai:gemini] Auto-switched from unavailable "${activeGeminiModel}" to live model "${picked}"`);
        activeGeminiModel = picked;
      }
      return picked;
    } catch (err) {
      console.warn(`[ai:gemini] models.list error: ${err?.message || 'unknown'}`);
      return null;
    } finally {
      geminiModelDiscoveryPromise = null;
    }
  })();
  return geminiModelDiscoveryPromise;
}

async function callGeminiOnce(model, { systemPrompt, userPrompt, maxTokens, temperature, signal }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.ai.geminiApiKey)}`;
  const generationConfig = {
    temperature,
    maxOutputTokens: maxTokens,
  };
  if (!disableThinkingConfig && /gemini-2\.5-flash/i.test(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    }),
  });
  return res;
}

/**
 * Unified lightweight LLM caller using native fetch().
 * Supports Gemini (with auto-discovery fallback on 404 + 429 cooldown), Groq, and OpenRouter.
 * Returns { text, provider } or null if no provider is configured or the call fails.
 */
export async function callLlm({ systemPrompt, userPrompt, maxTokens = 160, temperature = 0.2, priority = 'normal', timeoutMs = null }) {
  const controller = new AbortController();
  const effectiveTimeout = timeoutMs || (priority === 'high' ? Math.max(6000, config.ai.timeoutMs) : config.ai.timeoutMs);
  const timeout = setTimeout(() => controller.abort(), effectiveTimeout);

  try {
    const now = Date.now();
    const isHigh = priority === 'high';
    const isBg = priority === 'low';
    const blocked = isHigh ? now < geminiHighCooldownUntil : now < geminiBgCooldownUntil;
    // Pace low-priority ball commentary gently so Ask the Match keeps ample Gemini RPM quota
    const bgThrottled = isBg && now - lastBgCallAt < 5000;

    if (config.ai.geminiApiKey && !blocked && !bgThrottled) {
      if (isBg) lastBgCallAt = now;
      let res = await callGeminiOnce(activeGeminiModel, {
        systemPrompt,
        userPrompt,
        maxTokens,
        temperature,
        signal: controller.signal,
      });

      // Auto-heal deprecated/retired model names via models.list once
      if (res.status === 404) {
        console.warn(`[ai:gemini] HTTP 404 for model ${activeGeminiModel} — discovering live model...`);
        const discovered = await discoverLiveGeminiModel();
        if (discovered) {
          res = await callGeminiOnce(discovered, {
            systemPrompt,
            userPrompt,
            maxTokens,
            temperature,
            signal: controller.signal,
          });
        }
      } else if (res.status === 400 && !disableThinkingConfig && /gemini-2\.5-flash/i.test(activeGeminiModel)) {
        disableThinkingConfig = true;
        res = await callGeminiOnce(activeGeminiModel, {
          systemPrompt,
          userPrompt,
          maxTokens,
          temperature,
          signal: controller.signal,
        });
      }

      if (res.status === 429) {
        if (isHigh) {
          geminiHighCooldownUntil = Date.now() + 8_000;
          geminiBgCooldownUntil = Date.now() + 45_000;
        } else {
          geminiBgCooldownUntil = Date.now() + 40_000;
        }
        console.warn(`[ai:gemini] HTTP 429 (${priority}) on ${activeGeminiModel}; cooling down gracefully`);
        return null;
      }

      if (!res.ok) {
        console.warn(`[ai:gemini] HTTP ${res.status} for model ${activeGeminiModel}`);
        if (isHigh) geminiHighCooldownUntil = Date.now() + 5_000;
        else geminiBgCooldownUntil = Date.now() + (res.status === 404 ? 60_000 : 12_000);
        return null;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim();
      if (!text) {
        console.warn(`[ai:gemini] Empty response (finishReason=${data?.candidates?.[0]?.finishReason || 'unknown'})`);
        return null;
      }
      return { text, provider: `gemini:${activeGeminiModel}` };
    }

    if (config.ai.groqApiKey) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.ai.groqApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: config.ai.groqModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature,
          max_tokens: maxTokens,
        }),
      });
      if (!res.ok) {
        console.warn(`[ai:groq] HTTP ${res.status}`);
        return null;
      }
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      return text ? { text, provider: `groq:${config.ai.groqModel}` } : null;
    }

    if (config.ai.openRouterApiKey) {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.ai.openRouterApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: config.ai.openRouterModel,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature,
          max_tokens: maxTokens,
        }),
      });
      if (!res.ok) {
        console.warn(`[ai:openrouter] HTTP ${res.status}`);
        return null;
      }
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      return text ? { text, provider: `openrouter:${config.ai.openRouterModel}` } : null;
    }

    return null;
  } catch (err) {
    if (err?.name === 'AbortError') {
      console.warn(`[ai] Request timed out after ${config.ai.timeoutMs}ms`);
    } else if (err?.message) {
      console.warn(`[ai] Request error: ${err.message}`);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function getActiveRuntimeGeminiModel() {
  return activeGeminiModel;
}

export function hasLlmConfigured() {
  return Boolean(config.ai.geminiApiKey || config.ai.groqApiKey || config.ai.openRouterApiKey);
}
