const { SYSTEM_PROMPT } = require('../knowledge/system-prompt');
const { logError, logEvent } = require('./logger');

// ── Provider Configuration ──────────────────────────────────────────────────
const PROVIDERS = {
  groq: {
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    primaryModel: 'llama-3.3-70b-versatile',
    fallbackModel: 'llama-3.1-8b-instant',
    getApiKey: () => process.env.GROQ_API_KEY,
    headers: (apiKey) => ({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    })
  },
  gemini: {
    name: 'Gemini',
    // Google's OpenAI-compatible endpoint
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    primaryModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    fallbackModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    getApiKey: () => process.env.GEMINI_API_KEY,
    headers: (apiKey) => ({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    })
  },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    primaryModel: 'meta-llama/llama-3.3-70b-instruct:free',
    fallbackModel: 'meta-llama/llama-3.3-70b-instruct:free',
    getApiKey: () => process.env.OPENROUTER_API_KEY,
    headers: (apiKey) => ({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://www.hausofdada.com',
      'X-Title': 'Haus of DADA AI Assistant'
    })
  }
};

// ── Language map ─────────────────────────────────────────────────────────────
const LANGUAGE_NAMES = {
  de: 'German',
  en: 'English',
  fr: 'French'
};

// ── Build OpenAI-format messages array ───────────────────────────────────────
function buildMessages(message, history, language) {
  const activeLangName = LANGUAGE_NAMES[language] || 'German';
  const systemContent = SYSTEM_PROMPT +
    `\n\nCRITICAL CONVERSATION RULE:\nThe active language for this conversation is ${activeLangName}. You MUST respond ONLY in ${activeLangName}. Do not switch languages.`;

  const messages = [
    { role: 'system', content: systemContent }
  ];

  // Append conversation history (already in {role, content} format)
  for (const msg of history) {
    const content = (msg.content || '').trim();
    if (!content) continue;

    const role = msg.role === 'assistant' ? 'assistant' : 'user';
    messages.push({ role, content });
  }

  // Append the current user message
  messages.push({ role: 'user', content: message.trim() });

  return messages;
}

// ── Call a single provider + model ───────────────────────────────────────────
async function callProvider(provider, modelName, messages) {
  const apiKey = provider.getApiKey();
  if (!apiKey) {
    throw new Error(`${provider.name} API key is not configured`);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000); // 12s timeout

  try {
    const response = await fetch(provider.baseUrl, {
      method: 'POST',
      headers: provider.headers(apiKey),
      body: JSON.stringify({
        model: modelName,
        messages: messages,
        max_tokens: 500,
        temperature: 0.7
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const err = new Error(`${provider.name} API error: ${response.status}`);
      err.status = response.status;
      err.body = errorBody;
      throw err;
    }

    const data = await response.json();

    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      throw new Error(`${provider.name} returned unexpected response format`);
    }

    return data.choices[0].message.content;
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      const timeoutErr = new Error(`${provider.name} request timed out after 12s`);
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    throw err;
  }
}

// ── Check if error is retryable on fallback provider ─────────────────────────
function isRetryableOnFallback(err) {
  const status = err.status || 0;
  // 429 = rate limit, 5xx = server errors, timeout
  return status === 429 || status >= 500 || status === 408;
}

// ── Main entry point — fallback chain ────────────────────────────────────────
// Tries every provider that has a key, in order: Groq -> Gemini -> OpenRouter.
// Within a provider, a non-rate-limit error retries once on its fallback model.
async function getLLMReply(message, history = [], language = 'de') {
  const messages = buildMessages(message, history, language);
  const chain = [PROVIDERS.groq, PROVIDERS.gemini, PROVIDERS.openrouter].filter((p) => p.getApiKey());
  if (!chain.length) {
    throw new Error('No chatbot provider configured (set GROQ_API_KEY, GEMINI_API_KEY or OPENROUTER_API_KEY)');
  }

  let lastErr;
  for (const provider of chain) {
    try {
      const reply = await callProvider(provider, provider.primaryModel, messages);
      logEvent('LLM_SUCCESS', `${provider.name}/${provider.primaryModel} replied successfully`);
      return reply;
    } catch (err) {
      lastErr = err;
      logError('LLM_ERROR', `${provider.name}/${provider.primaryModel} failed`, err);
      if (!isRetryableOnFallback(err) && provider.fallbackModel !== provider.primaryModel) {
        try {
          const reply = await callProvider(provider, provider.fallbackModel, messages);
          logEvent('LLM_SUCCESS', `${provider.name}/${provider.fallbackModel} fallback succeeded`);
          return reply;
        } catch (fallbackErr) {
          lastErr = fallbackErr;
          logError('LLM_ERROR', `${provider.name}/${provider.fallbackModel} fallback also failed`, fallbackErr);
        }
      }
    }
  }
  throw lastErr;
}

module.exports = { getLLMReply };
