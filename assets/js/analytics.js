/**
 * Google Analytics 4 - loaded ONLY after the visitor opts in to analytics.
 *
 * - The Measurement ID comes from <meta name="dada-ga4"> (set by scripts/build.js
 *   from site.config.json "ga4MeasurementId"). No ID -> this file does nothing.
 * - Before consent nothing is loaded and no request goes to Google
 *   (Consent Mode v2 defaults are all "denied").
 * - Withdrawing consent stops tracking and deletes the _ga cookies.
 * - Google Signals and ad personalisation are off; cookies expire after 13 months.
 *
 * Conversions (sent only while consent is given):
 *   generate_lead   contact form or chatbot lead form submitted successfully
 *   sign_up         newsletter sign-up
 *   contact_click   click on an email (mailto:) or phone (tel:) link
 *   cta_click       click on any link to the contact page
 * Forms announce success with: document.dispatchEvent(new CustomEvent('dada:lead', { detail: { source, type } }))
 */
(function () {
  'use strict';

  var meta = document.querySelector('meta[name="dada-ga4"]');
  var ID = meta && meta.getAttribute('content');
  if (!ID || !/^G-[A-Z0-9]+$/i.test(ID)) return;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;

  gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    wait_for_update: 500
  });

  var loaded = false;
  var active = false;

  function load() {
    active = true;
    gtag('consent', 'update', { analytics_storage: 'granted' });
    if (loaded) return;
    loaded = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ID);
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', ID, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: 34128000, // 13 months
      cookie_flags: 'SameSite=Lax;Secure',
      page_language: (document.documentElement.lang || 'de').slice(0, 2)
    });
  }

  function deleteGaCookies() {
    var host = location.hostname;
    var domains = ['', host, '.' + host, '.' + host.split('.').slice(-2).join('.')];
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (name === '_ga' || name.indexOf('_ga_') === 0 || name === '_gid') {
        domains.forEach(function (d) {
          document.cookie = name + '=; Max-Age=0; path=/' + (d ? '; domain=' + d : '');
        });
      }
    });
  }

  function stop() {
    active = false;
    gtag('consent', 'update', { analytics_storage: 'denied' });
    window['ga-disable-' + ID] = true;
    deleteGaCookies();
  }

  function event(name, params) {
    if (!active) return;
    gtag('event', name, params || {});
  }

  // Consent wiring (cookies.js exposes these)
  document.addEventListener('dada:consent', function (e) {
    var d = e.detail || {};
    if (d.analytics) { window['ga-disable-' + ID] = false; load(); }
    else stop();
  });
  function hookConsent() {
    if (typeof window.DADA_ON_ANALYTICS_CONSENT === 'function') {
      window.DADA_ON_ANALYTICS_CONSENT(load);
    } else {
      setTimeout(hookConsent, 50);
    }
  }
  hookConsent();

  // Conversions
  document.addEventListener('dada:lead', function (e) {
    var d = e.detail || {};
    event(d.type === 'newsletter' ? 'sign_up' : 'generate_lead', { method: d.source || 'form', page_path: location.pathname });
  });

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href.indexOf('mailto:') === 0) event('contact_click', { method: 'email', page_path: location.pathname });
    else if (href.indexOf('tel:') === 0) event('contact_click', { method: 'phone', page_path: location.pathname });
    else if (/^\/(en\/)?contact([?#]|$)/.test(href)) {
      event('cta_click', { link_text: (a.textContent || '').trim().slice(0, 60), page_path: location.pathname });
    }
  }, true);
})();
