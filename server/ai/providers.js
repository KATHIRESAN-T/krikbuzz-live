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
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
          },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return text ? { text, provider: `gemini:${config.ai.geminiModel}` } : null;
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
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function hasLlmConfigured() {
  return Boolean(config.ai.geminiApiKey || config.ai.groqApiKey || config.ai.openRouterApiKey);
}
