/**
 * Server-side consent helpers.
 *
 * The consent cookie is set by /api/consent and looks like:
 *   dada_consent=<version>.<a0|a1>.<consentId>
 * a1 = analytics allowed, a0 = analytics refused. It is HttpOnly, so only the
 * server reads it; the browser keeps its own copy in localStorage for the UI.
 */
const COOKIE_NAME = 'dada_consent';
const CONSENT_VERSION = 3; // keep in sync with VERSION in assets/js/cookies.js
const MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // 12 months, then we ask again
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx < 0) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try { out[key] = decodeURIComponent(val); } catch (e) { out[key] = val; }
    }
  });
  return out;
}

function readConsentCookie(req) {
  const raw = parseCookies(req)[COOKIE_NAME];
  if (!raw) return null;
  const m = /^(\d+)\.a([01])\.([0-9a-f-]{36})$/i.exec(raw);
  if (!m) return null;
  const version = Number(m[1]);
  if (version < CONSENT_VERSION) return null;
  return { version, analytics: m[2] === '1', consentId: m[3] };
}

function hasAnalyticsConsent(req) {
  const c = readConsentCookie(req);
  return !!(c && c.analytics);
}

function buildConsentCookie({ version, analytics, consentId }, req) {
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0];
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const parts = [
    `${COOKIE_NAME}=${version}.a${analytics ? 1 : 0}.${consentId}`,
    'Path=/',
    `Max-Age=${MAX_AGE_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (!isLocal) parts.push('Secure');
  return parts.join('; ');
}

function validateConsentInput(body) {
  const { consentId, version, analytics, action, language, path } = body || {};
  if (typeof consentId !== 'string' || !UUID_RE.test(consentId)) return 'Invalid consentId.';
  if (!Number.isInteger(version) || version !== CONSENT_VERSION) return 'Unsupported consent version.';
  if (typeof analytics !== 'boolean') return 'analytics must be true or false.';
  if (!['accept_all', 'reject_all', 'save_selection'].includes(action)) return 'Invalid action.';
  if (language !== undefined && language !== '' && !['de', 'en', 'fr'].includes(language)) return 'Invalid language.';
  if (path !== undefined && (typeof path !== 'string' || path.length > 200 || !path.startsWith('/'))) return 'Invalid path.';
  return null;
}

module.exports = {
  COOKIE_NAME,
  CONSENT_VERSION,
  parseCookies,
  readConsentCookie,
  hasAnalyticsConsent,
  buildConsentCookie,
  validateConsentInput
};
