/**
 * POST /api/consent
 * Records a visitor's cookie choice (proof of consent, Art. 7(1) DSGVO) and sets the
 * HttpOnly "dada_consent" cookie that other endpoints check before processing
 * analytics data.
 *
 * Logged per choice (Google Sheet, tab "Consent"):
 *   Timestamp | Consent ID | Version | Action | Necessary | Analytics | Language | Page
 * No IP address, user agent or other personal data is stored. The consent ID is a
 * random UUID generated in the browser, so a visitor can quote it when asking about
 * or withdrawing their consent.
 */
const { handleCors } = require('../lib/middleware/cors');
const { getClientIp, checkRateLimit } = require('../lib/middleware/ratelimit');
const { buildConsentCookie, validateConsentInput } = require('../lib/middleware/consent');
const sheetsService = require('../lib/services/sheets');
const { logError, logWarn, logEvent } = require('../lib/services/logger');

module.exports = async function handler(req, res) {
  try {
    const corsOk = handleCors(req, res);
    if (!corsOk) {
      logWarn('VALIDATION_ERROR', 'CORS Blocked: Origin not allowed on consent endpoint');
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (req.method === 'OPTIONS') return;
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const ip = getClientIp(req);
    if (!checkRateLimit('consent:' + ip, 20)) {
      logWarn('RATE_LIMIT', 'Rate limit hit on consent endpoint');
      return res.status(429).json({ error: 'Too many requests' });
    }

    const body = req.body || {};
    const valError = validateConsentInput(body);
    if (valError) {
      logWarn('INVALID_CONSENT', `Consent validation failed: ${valError}`);
      return res.status(400).json({ error: valError });
    }

    const { consentId, version, analytics, action, language = '', path = '' } = body;

    // The visitor's choice applies immediately, even if logging fails below.
    res.setHeader('Set-Cookie', buildConsentCookie({ version, analytics, consentId }, req));
    res.setHeader('Cache-Control', 'no-store');

    const row = [
      new Date().toISOString(),
      consentId,
      version,
      action,
      'TRUE',
      analytics ? 'TRUE' : 'FALSE',
      language,
      path
    ];
    const logged = await sheetsService.appendToSheet(row, 'Consent', { createTab: true });
    if (!logged) {
      logError('CONSENT_LOG_FAILED', `Consent ${consentId} applied but not logged`, new Error('Sheets append returned false'));
    } else {
      logEvent('CONSENT_RECORDED', `Consent recorded: ${action}`, { action, analytics });
    }

    return res.status(200).json({ success: true, logged });
  } catch (err) {
    logError('UNEXPECTED_ERROR', 'Unexpected error in consent handler', err);
    return res.status(500).json({ error: 'Internal error' });
  }
};
