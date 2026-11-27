/**
 * Cookie / storage consent (DSGVO + TDDDG). Single source of truth for the whole site.
 *
 * - Necessary storage (language, consent choice, chat session) is always allowed.
 * - Analytics only after opt-in. The choice is
 *     1. stored locally (localStorage "dada_cookie_consent") so the UI remembers it,
 *     2. sent to /api/consent, which logs it (proof of consent, Art. 7(1) DSGVO) and
 *        sets the first-party "dada_consent" cookie that the server checks before
 *        accepting any analytics event.
 * - Consent expires after 12 months and the banner is shown again.
 * - Withdrawing is as easy as giving: floating button + footer link on every page.
 *
 * Other scripts can use:
 *   window.DADA_HAS_ANALYTICS_CONSENT()  -> boolean
 *   window.DADA_ON_ANALYTICS_CONSENT(fn) -> runs fn now (if consented) or once consent is given
 *   document 'dada:consent' event         -> detail = consent record
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'dada_cookie_consent';
  var LEGACY_KEYS = ['cookieConsent'];
  var VERSION = 3; // 3: analytics now includes Google Analytics 4, so everyone is asked again
  var MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
  var API_URL = '/api/consent';
  var analyticsCallbacks = [];

  function getLang() {
    var l = (document.documentElement.lang || 'de').slice(0, 2).toLowerCase();
    return l === 'en' || l === 'fr' ? l : 'de';
  }

  // Legal pages exist per URL language: /privacy (German) and /en/privacy (English).
  // French is shown in place on top of whichever page the visitor is on.
  function legalHref(p) {
    var base = (document.documentElement.getAttribute('data-page-lang') || getLang()).slice(0, 2);
    return base === 'en' ? '/en' + p : p;
  }

  function t(key) {
    if (typeof window.DADA_TRANSLATE === 'function') {
      var val = window.DADA_TRANSLATE(key);
      if (val && val !== key) return val;
    }
    var pack = (window.DADA_TRANSLATIONS || {})[getLang()] || {};
    return pack[key] !== undefined ? pack[key] : key;
  }

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var b = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function readConsent() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || data.v !== VERSION || !data.id) return null;
      if (!data.ts || Date.now() - new Date(data.ts).getTime() > MAX_AGE_MS) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function store(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function syncToServer(data) {
    if (!window.fetch) return;
    fetch(API_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        consentId: data.id,
        version: data.v,
        analytics: data.analytics,
        action: data.action,
        language: getLang(),
        path: window.location.pathname.slice(0, 200)
      })
    })
      .then(function (r) {
        if (!r.ok) return;
        var current = readConsent();
        if (current && current.id === data.id && current.ts === data.ts) {
          current.synced = true;
          store(current);
        }
      })
      .catch(function () { /* retried on next page load */ });
  }

  function applyToTools(data) {
    // Google Consent Mode v2 (only has an effect once gtag is installed)
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        analytics_storage: data.analytics ? 'granted' : 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied'
      });
    }
    if (data.analytics) {
      var queue = analyticsCallbacks.splice(0);
      queue.forEach(function (fn) { try { fn(); } catch (e) {} });
    }
  }

  function writeConsent(analytics, action) {
    var previous = readConsent();
    var data = {
      v: VERSION,
      id: (previous && previous.id) || uuid(),
      necessary: true,
      analytics: !!analytics,
      action: action,
      ts: new Date().toISOString(),
      synced: false
    };
    store(data);
    window.DADA_COOKIE_CONSENT = data;
    applyToTools(data);
    document.dispatchEvent(new CustomEvent('dada:consent', { detail: data }));
    syncToServer(data);
  }

  function hasAnalyticsConsent() {
    var c = readConsent();
    return !!(c && c.analytics === true);
  }

  function onAnalyticsConsent(fn) {
    if (typeof fn !== 'function') return;
    if (hasAnalyticsConsent()) {
      try { fn(); } catch (e) {}
    } else {
      analyticsCallbacks.push(fn);
    }
  }

  function applyI18n(root) {
    if (!root) return;
    var pack = (window.DADA_TRANSLATIONS || {})[getLang()] || {};
    root.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      if (pack[key] === undefined) return;
      if (el.hasAttribute('data-i18n-html')) el.innerHTML = pack[key];
      else el.textContent = pack[key];
    });
    root.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      var key = el.getAttribute('data-i18n-aria');
      if (pack[key] !== undefined) el.setAttribute('aria-label', pack[key]);
    });
  }

  function hideBanner() {
    var el = document.getElementById('dada-cookie-banner');
    if (el) el.remove();
    document.body.classList.remove('cookie-banner-open');
  }

  function setPanelOpen(open) {
    var panel = document.getElementById('cookie-panel');
    var toggle = document.getElementById('cookie-settings');
    if (!panel) return;
    panel.hidden = !open;
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function buildBanner(forceSettings) {
    hideBanner();

    var wrap = document.createElement('div');
    wrap.id = 'dada-cookie-banner';
    wrap.className = 'cookie-banner';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'false');
    wrap.setAttribute('aria-labelledby', 'cookie-banner-title');
    wrap.setAttribute('aria-describedby', 'cookie-banner-text');
    wrap.innerHTML =
      '<div class="cookie-banner__inner">' +
        '<div class="cookie-banner__copy">' +
          '<p class="cookie-banner__kicker" data-i18n="cookie_kicker">Cookies &amp; Datenschutz</p>' +
          '<h2 id="cookie-banner-title" data-i18n="cookie_title">Ihre Einwilligung</h2>' +
          '<p id="cookie-banner-text" data-i18n="cookie_text">Wir speichern nur das Nötigste, bis Sie zustimmen. Analyse-Daten setzen wir ausschließlich nach Ihrer Einwilligung ein.</p>' +
          '<p class="cookie-banner__links">' +
            '<a href="' + legalHref('/privacy') + '" data-i18n="legal_privacy_link">' + t('legal_privacy_link') + '</a>' +
            '<a href="' + legalHref('/terms') + '" data-i18n="legal_terms_link">' + t('legal_terms_link') + '</a>' +
            '<a href="' + legalHref('/impressum') + '" data-i18n="legal_impressum_link">' + t('legal_impressum_link') + '</a>' +
          '</p>' +
        '</div>' +
        '<div class="cookie-banner__actions">' +
          '<button type="button" class="btn btn--outline cookie-banner__btn" id="cookie-decline" data-i18n="cookie_decline">Ablehnen</button>' +
          '<button type="button" class="btn btn--outline cookie-banner__btn" id="cookie-settings" aria-expanded="false" aria-controls="cookie-panel" data-i18n="cookie_settings">Einstellungen</button>' +
          '<button type="button" class="btn btn--primary cookie-banner__btn" id="cookie-accept" data-i18n="cookie_accept">Akzeptieren</button>' +
        '</div>' +
        '<div class="cookie-banner__panel" id="cookie-panel" hidden>' +
          '<label class="cookie-banner__option cookie-banner__option--locked">' +
            '<input type="checkbox" checked disabled>' +
            '<span>' +
              '<strong data-i18n="cookie_necessary_title">Notwendig</strong>' +
              '<em data-i18n="cookie_necessary_desc">Sprache, Cookie-Auswahl, Chat-Sitzung. Immer aktiv.</em>' +
            '</span>' +
          '</label>' +
          '<label class="cookie-banner__option">' +
            '<input type="checkbox" id="cookie-analytics">' +
            '<span>' +
              '<strong data-i18n="cookie_analytics_title">Analyse</strong>' +
              '<em data-i18n="cookie_analytics_desc">Anonymisierte Chat-Ereignisse zur Verbesserung des Assistenten.</em>' +
            '</span>' +
          '</label>' +
          '<button type="button" class="btn btn--primary cookie-banner__btn" id="cookie-save" data-i18n="cookie_save">Auswahl speichern</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(wrap);
    document.body.classList.add('cookie-banner-open');
    applyI18n(wrap);

    var consent = readConsent();
    var analyticsBox = document.getElementById('cookie-analytics');
    if (analyticsBox) analyticsBox.checked = !!(consent && consent.analytics);

    document.getElementById('cookie-accept').addEventListener('click', function () {
      writeConsent(true, 'accept_all');
      hideBanner();
    });

    document.getElementById('cookie-decline').addEventListener('click', function () {
      writeConsent(false, 'reject_all');
      hideBanner();
    });

    document.getElementById('cookie-settings').addEventListener('click', function () {
      var panel = document.getElementById('cookie-panel');
      setPanelOpen(panel && panel.hidden);
    });

    document.getElementById('cookie-save').addEventListener('click', function () {
      writeConsent(!!(analyticsBox && analyticsBox.checked), 'save_selection');
      hideBanner();
    });

    if (forceSettings) setPanelOpen(true);
  }

  function enhanceFooter() {
    document.querySelectorAll('.footer__legal').forEach(function (el) {
      el.innerHTML =
        '<a href="' + legalHref('/impressum') + '" data-i18n="legal_impressum_link">Impressum</a>' +
        '<a href="' + legalHref('/privacy') + '" data-i18n="legal_privacy_link">Datenschutz</a>' +
        '<a href="' + legalHref('/terms') + '" data-i18n="legal_terms_link">AGB</a>' +
        '<button type="button" class="footer__cookie-btn" data-i18n="cookie_settings" data-i18n-aria="cookie_settings_aria">Cookie-Einstellungen</button>';
      applyI18n(el);
      var btn = el.querySelector('.footer__cookie-btn');
      if (btn) {
        btn.addEventListener('click', function () {
          buildBanner(true);
        });
      }
    });
  }

  function addFloatingButton() {
    if (document.getElementById('cookie-trigger')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'cookie-trigger';
    btn.className = 'cookie-trigger';
    btn.setAttribute('aria-label', t('cookie_settings_aria') !== 'cookie_settings_aria' ? t('cookie_settings_aria') : 'Cookie-Einstellungen');
    btn.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"></path>' +
        '<path d="M8.5 8.5v.01"></path><path d="M16 12.5v.01"></path><path d="M12 16v.01"></path><path d="M11 12.5v.01"></path>' +
      '</svg>';
    btn.addEventListener('click', function () { buildBanner(true); });
    document.body.appendChild(btn);
  }

  function boot() {
    window.DADA_HAS_ANALYTICS_CONSENT = hasAnalyticsConsent;
    window.DADA_ON_ANALYTICS_CONSENT = onAnalyticsConsent;
    window.DADA_OPEN_COOKIE_SETTINGS = function () { buildBanner(true); };

    try {
      LEGACY_KEYS.forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) {}

    var existing = readConsent();
    window.DADA_COOKIE_CONSENT = existing;

    enhanceFooter();
    addFloatingButton();

    if (!existing) {
      buildBanner(false);
    } else {
      applyToTools(existing);
      if (!existing.synced) syncToServer(existing);
      if (window.location.hash === '#cookies') buildBanner(true);
    }

    // French is applied in place (assets/js/i18n.js): re-translate banner, footer and button
    document.addEventListener('dada:langchange', function () {
      var banner = document.getElementById('dada-cookie-banner');
      if (banner) applyI18n(banner);
      enhanceFooter();
      var trigger = document.getElementById('cookie-trigger');
      if (trigger) trigger.setAttribute('aria-label', t('cookie_settings_aria'));
    });
  }

  var tries = 0;
  function start() {
    // translations.js is loaded before this file on every page; don't wait forever if it fails
    if (window.DADA_TRANSLATIONS || tries++ > 60) boot();
    else setTimeout(start, 30);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
