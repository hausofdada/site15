/**
 * Haus of DADA - language handling.
 *
 * Production pages are pre-translated by scripts/build.js: German lives at /,
 * English at /en/. The language buttons therefore navigate to the matching page
 * (from the build's data-href or the page's hreflang links) instead of swapping
 * text in place, so every URL always shows one complete language.
 *
 * When a source page is opened directly (local preview without a build), the
 * old in-place translation still works as a fallback.
 */
(function () {
  const STORAGE_KEY = 'dada_lang';
  const SUPPORTED = ['de', 'en'];

  function pageLang() {
    const l = (document.documentElement.lang || 'de').slice(0, 2).toLowerCase();
    return SUPPORTED.includes(l) ? l : 'de';
  }

  function isBuilt() {
    return !!document.querySelector('link[rel="alternate"][hreflang]');
  }

  function alternateUrl(lang, btn) {
    if (btn && btn.getAttribute('data-href')) return btn.getAttribute('data-href');
    const link = document.querySelector('link[rel="alternate"][hreflang="' + lang + '"]');
    if (!link) return null;
    try {
      const u = new URL(link.href, location.href);
      return u.pathname + u.search; // stay on the current host (preview deployments, localhost)
    } catch (e) {
      return null;
    }
  }

  function remember(lang) {
    try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) {}
  }

  // ---- fallback for unbuilt source pages ----
  function applyInPlace(lang) {
    const t = (window.DADA_TRANSLATIONS || {})[lang] || {};
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (t[key] === undefined) return;
      if (el.tagName === 'META') el.setAttribute('content', t[key]);
      else if (el.tagName === 'TITLE') document.title = t[key];
      else if (el.hasAttribute('data-i18n-html')) el.innerHTML = t[key];
      else el.textContent = t[key];
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (t[key] !== undefined) el.placeholder = t[key];
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      if (t[key] !== undefined) el.setAttribute('aria-label', t[key]);
    });
    document.documentElement.lang = lang;
  }

  function updateToggle(lang) {
    document.querySelectorAll('.nav__lang-btn').forEach((btn) => {
      const active = btn.getAttribute('data-lang') === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function init() {
    const built = isBuilt();
    if (!built) {
      let saved = null;
      try { saved = localStorage.getItem(STORAGE_KEY); } catch (e) {}
      if (SUPPORTED.includes(saved) && saved !== pageLang()) applyInPlace(saved);
    }
    updateToggle(pageLang());

    document.querySelectorAll('.nav__lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lang = btn.getAttribute('data-lang');
        if (!SUPPORTED.includes(lang)) return;
        remember(lang);
        if (lang === pageLang()) return;
        const url = alternateUrl(lang, btn);
        if (url) {
          location.href = url + location.hash;
        } else {
          applyInPlace(lang);
          updateToggle(lang);
        }
      });
    });
  }

  window.DADA_TRANSLATE = (key) => {
    const t = (window.DADA_TRANSLATIONS || {})[pageLang()] || {};
    return t[key] || key;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
