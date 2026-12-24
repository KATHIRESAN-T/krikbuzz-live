import { config } from '../config.js';

/**
 * Unified lightweight LLM caller using native fetch().
 * Supports Gemini, Groq, and OpenRouter with strict timeouts.
 * Returns { text, provider } or null if no provider is configured or the call fails.
 */
export async function callLlm({ systemPrompt, userPrompt, maxTokens = 160, temperature = 0.2 }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);

  try {
    if (config.ai.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.ai.geminiModel)}:generateContent?key=${encodeURIComponent(config.ai.geminiApiKey)}`;
      const generationConfig = {
        temperature,
        maxOutputTokens: maxTokens,
      };
      // Disable thinking tokens on Gemini 2.5 Flash so short maxOutputTokens aren't consumed
      // and live commentary / Ask AI stay fast (< 1s).
      if (/^gemini-2\.5-flash/i.test(config.ai.geminiModel)) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
      });
      if (!res.ok) {
        console.warn(`[ai:gemini] HTTP ${res.status} for model ${config.ai.geminiModel}`);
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
      return { text, provider: `gemini:${config.ai.geminiModel}` };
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
      if (!res.ok) return null;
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
      if (!res.ok) return null;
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

export function hasLlmConfigured() {
  return Boolean(config.ai.geminiApiKey || config.ai.groqApiKey || config.ai.openRouterApiKey);
}
