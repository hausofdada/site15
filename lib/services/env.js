let warned = false;

/**
 * Logs configuration problems once. Never throws: a missing chatbot key must not
 * take down the contact form, consent log or the whole server.
 */
function validateEnv() {
  if (warned) return;
  warned = true;

  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) {
    console.error(JSON.stringify({
      event: 'CONFIG_ERROR',
      message: 'No chatbot key set (GROQ_API_KEY, GEMINI_API_KEY or OPENROUTER_API_KEY). The chatbot will reply with an error; everything else keeps working.',
      timestamp: new Date().toISOString()
    }));
  }

  // Check optional configuration variables and print warnings if missing
  const optional = [
    'GOOGLE_SERVICE_ACCOUNT_JSON',
    'GMAIL_USER',
    'GMAIL_PASS',
    'GOOGLE_SHEET_ID'
  ];
  const missingOptional = [];
  for (const key of optional) {
    if (!process.env[key]) {
      missingOptional.push(key);
    }
  }

  if (missingOptional.length > 0) {
    console.warn(JSON.stringify({
      event: 'CONFIG_WARN',
      message: `WARNING: Missing optional environment variables: ${missingOptional.join(', ')}. Graceful fallbacks will be used.`,
      timestamp: new Date().toISOString()
    }));
  }

  // Check JSON parsing if account key is configured
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    try {
      JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    } catch (e) {
      console.warn(JSON.stringify({
        event: 'CONFIG_WARN',
        message: 'WARNING: GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Google Sheets integration will be disabled.',
        timestamp: new Date().toISOString()
      }));
    }
  }
}

module.exports = { validateEnv };
