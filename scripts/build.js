#!/usr/bin/env node
/**
 * Static multilingual build (no dependencies). Vercel runs this on every deploy
 * (see vercel.json "buildCommand") and serves the result from dist/.
 *
 *   node scripts/build.js
 *
 * For every source page it writes
 *   dist/<page>.html     German (default language, x-default)
 *   dist/en/<page>.html  English
 * with all text translated at build time, so search engines and AI crawlers see
 * one complete language per URL. Each page gets its own lang attribute,
 * canonical, hreflang alternates, Open Graph locale, localized JSON-LD and
 * localized internal links. Also writes sitemap.xml with hreflang alternates.
 *
 * Text sources:
 *   assets/js/translations.js  original UI strings (keys like nav_home)
 *   i18n/content.json          page copy (keys like t_1a2b3c4d5e), see scripts/extract-strings.js
 *   i18n/seo.json              titles/descriptions for pages without keys + JSON-LD text pairs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('./lib/html');
const { ROOT, sourcePages, urlPath } = require('./lib/pages');

const DIST = path.join(ROOT, 'dist');
const LANGS = ['de', 'en'];
const DEFAULT_LANG = 'de';
const OG_LOCALE = { de: 'de_DE', en: 'en_US' };
const RUNTIME_KEY_PREFIXES = ['cookie_', 'legal_', 'newsletter_'];
const STATIC_COPY = ['assets', 'chatbot', 'robots.txt', 'google1d1c7a4d52259a4c.html', 'llms.txt'];
const NO_SITEMAP = new Set(['/404']);

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const SITE = config.siteUrl.replace(/\/+$/, '');
// GA4 Measurement ID: site.config.json "ga4MeasurementId", or the GA4_MEASUREMENT_ID env var on Vercel
const GA4_ID = (process.env.GA4_MEASUREMENT_ID || config.ga4MeasurementId || '').trim();
if (GA4_ID && !/^G-[A-Z0-9]+$/i.test(GA4_ID)) throw new Error('Invalid GA4 Measurement ID: ' + GA4_ID);

// ---------- dictionaries ----------
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'assets/js/translations.js'), 'utf8'), ctx);
const UI = ctx.window.DADA_TRANSLATIONS;
const CONTENT = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/content.json'), 'utf8'));
const SEO = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/seo.json'), 'utf8'));
const ATTRS = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/attrs.json'), 'utf8'));
// The company entity, identical on every page (see i18n/organization.json)
const ORG = (() => {
  const o = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/organization.json'), 'utf8').split('{{SITE}}').join(config.siteUrl.replace(/\/+$/, '')));
  delete o._comment;
  return o;
})();
const TRANSLATED_ATTRS = ['alt', 'aria-label', 'title'];

const DICT = {};
for (const lang of LANGS) {
  DICT[lang] = Object.assign({}, UI[lang] || {});
  for (const [k, v] of Object.entries(CONTENT)) if (v[lang]) DICT[lang][k] = v[lang];
}
const RAW_KEYS = new Set(Object.keys(CONTENT)); // values already are HTML

// JSON-LD text: map any language's string to the target language
const LD = { de: new Map(), en: new Map() };
for (const [de, en] of SEO.jsonld || []) {
  LD.de.set(en, de); LD.de.set(de, de);
  LD.en.set(de, en); LD.en.set(en, en);
}

const PAGES = sourcePages();
const PAGE_PATHS = new Set(PAGES.map(urlPath));

// ---------- helpers ----------
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function localPath(p, lang) {
  if (lang === DEFAULT_LANG) return p;
  return '/' + lang + (p === '/' ? '' : p); // "/en", not "/en/" (no trailing slashes)
}
const absUrl = (p, lang) => SITE + localPath(p, lang);

function outFile(p, lang) {
  const rel = p === '/' ? 'index.html' : p.slice(1) + '.html';
  return path.join(DIST, lang === DEFAULT_LANG ? '' : lang, rel);
}

/** Clean, language-specific URL for internal page links ("/about.html" -> "/en/about"). */
function localizeHref(href, lang) {
  if (!href || href[0] !== '/' || href.startsWith('//')) return href;
  const m = href.match(/^([^?#]*)(.*)$/);
  const p = (m[1] === '' ? '/' : m[1].replace(/\.html$/, '').replace(/\/index$/, '/').replace(/\/+$/, '')) || '/';
  return PAGE_PATHS.has(p) ? localPath(p, lang) + m[2] : href;
}

function localizeUrlString(s, lang) {
  if (lang === DEFAULT_LANG || typeof s !== 'string' || !s.startsWith(SITE)) return s;
  const rest = s.slice(SITE.length) || '/';
  const m = rest.match(/^([^?#]*)(.*)$/);
  const p = m[1].replace(/\/+$/, '') || '/';
  return PAGE_PATHS.has(p) ? absUrl(p, lang) + m[2] : s;
}

function translateJsonLd(node, lang, key) {
  if (Array.isArray(node)) return node.map((n) => translateJsonLd(n, lang, key));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === 'inLanguage' && typeof v === 'string') out[k] = lang;
      else if (k === '' ) continue;
      else out[k] = translateJsonLd(v, lang, k);
    }
    return out;
  }
  if (typeof node !== 'string') return node;
  if (key === 'url' || key === 'item' || (key === '@id' && /#webpage$|#service$|#article$/.test(node))) {
    const hashIdx = node.indexOf('#');
    if (key === '@id' && hashIdx > 0) return localizeUrlString(node.slice(0, hashIdx), lang) + node.slice(hashIdx);
    return localizeUrlString(node, lang);
  }
  const decoded = node.replace(/&amp;/g, '&');
  return LD[lang].has(decoded) ? LD[lang].get(decoded) : decoded;
}

function setMetaContent(doc, selectorFn, value) {
  H.find(doc, selectorFn).forEach((el) => H.setAttr(el, 'content', value));
}

// ---------- intro screen ----------
const INTRO_HTML =
  '\n      <div class="intro__fallback"></div>' +
  '\n      <canvas class="intro__canvas"></canvas>' +
  '\n      <div class="intro__veil"></div>' +
  '\n      <div class="intro__grain"></div>' +
  '\n      <div class="intro__content">' +
  '\n        <div class="intro__wordmark"><span class="intro__haus">HAUS</span><span class="intro__of">of</span><span class="intro__dada">DADA</span></div>' +
  '\n        <div class="intro__tagline" data-i18n="intro_tagline">Software · Marketing · Design</div>' +
  '\n        <div class="intro__progress"><span></span></div>' +
  '\n      </div>' +
  '\n      <div class="intro__wave"></div>\n    ';

// ---------- cache busting: /assets/x.js -> /assets/x.js?v=<content hash> ----------
const crypto = require('crypto');
const versionCache = new Map();
function versioned(url) {
  if (versionCache.has(url)) return versionCache.get(url);
  const file = path.join(DIST, url.split('?')[0]);
  let out = url;
  if (fs.existsSync(file)) out = url + '?v=' + crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
  versionCache.set(url, out);
  return out;
}

// ---------- language switcher ----------
let flagSeq = 0;
function langSwitcherHtml(p, lang) {
  const n = ++flagSeq;
  const flags = {
    en: '<svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><clipPath id="uk-s' + n + '"><path d="M0,0v30h60V0z"/></clipPath><clipPath id="uk-t' + n + '"><path d="M30,15h30v15zv15H0zH0V0zV0h30z"/></clipPath><g clip-path="url(#uk-s' + n + ')"><path d="M0,0v30h60V0z" fill="#012169"/><path d="M0,0 60,30M60,0 0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 60,30M60,0 0,30" clip-path="url(#uk-t' + n + ')" stroke="#C8102E" stroke-width="4"/><path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#C8102E" stroke-width="6"/></g></svg>',
    de: '<svg viewBox="0 0 5 3" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="5" height="1" fill="#000"/><rect y="1" width="5" height="1" fill="#DD0000"/><rect y="2" width="5" height="1" fill="#FFCE00"/></svg>',
    fr: '<svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="1" height="2" fill="#002654"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#CE1126"/></svg>'
  };
  const titles = { en: 'English', de: 'Deutsch', fr: 'Français' };
  const btn = (code) => {
    const active = code === lang;
    const href = code === 'fr' ? '' : ' data-href="' + localPath(p, code) + '"';
    return '<button type="button" role="radio" class="nav__lang-btn' + (active ? ' active' : '') + '" data-lang="' + code + '"' + href +
      ' aria-checked="' + active + '" aria-pressed="' + active + '" title="' + titles[code] + '"><span class="nav__lang-flag">' + flags[code] +
      '</span><span class="nav__lang-code">' + code.toUpperCase() + '</span></button>';
  };
  return '<span class="nav__lang-pill" aria-hidden="true"></span>' + ['en', 'de', 'fr'].map(btn).join('');
}

// ---------- page build ----------
const warnings = [];
const sitemapEntries = [];

function buildPage(file, lang) {
  const p = urlPath(file);
  const src = fs.readFileSync(file, 'utf8');
  const doc = H.parse(src);
  const dict = DICT[lang];
  const headEl = H.find(doc, (e) => e.name === 'head')[0];
  let noindex = false;

  H.walk(doc, (el) => {
    if (el.type !== 'element') return;
    const key = H.getAttr(el, 'data-i18n');
    if (key !== undefined) {
      const val = dict[key];
      if (val === undefined) {
        if (key) warnings.push(`${p} [${lang}] missing key ${key}`);
      } else if (el.name === 'meta') {
        H.setAttr(el, 'content', String(val).replace(/<[^>]+>/g, ''));
      } else if (el.name === 'title') {
        H.setInner(el, escText(String(val).replace(/<[^>]+>/g, '')));
      } else if (RAW_KEYS.has(key) || H.getAttr(el, 'data-i18n-html') !== undefined) {
        H.setInner(el, val);
        // keep the marker so the in-page French switch (assets/js/i18n.js) knows this is HTML
        if (H.getAttr(el, 'data-i18n-html') === undefined) H.setAttr(el, 'data-i18n-html', 'true');
      } else {
        H.setInner(el, escText(val));
      }
      // data-i18n stays on the element: the French option translates the page in place
    }
    const ph = H.getAttr(el, 'data-i18n-placeholder');
    if (ph !== undefined && dict[ph] !== undefined) H.setAttr(el, 'placeholder', dict[ph]);
    const aria = H.getAttr(el, 'data-i18n-aria');
    if (aria !== undefined && dict[aria] !== undefined) H.setAttr(el, 'aria-label', dict[aria]);
    if (ATTRS[lang] && el.name !== 'title' && el.name !== 'link') {
      for (const a of TRANSLATED_ATTRS) {
        const v = H.getAttr(el, a);
        if (v && ATTRS[lang][v] !== undefined) H.setAttr(el, a, ATTRS[lang][v]);
      }
    }
    if (el.name === 'meta' && H.getAttr(el, 'name') === 'robots' && /noindex/.test(H.getAttr(el, 'content') || '')) noindex = true;
  });

  // <html lang>
  const htmlEl = H.find(doc, (e) => e.name === 'html')[0];
  if (htmlEl) {
    H.setAttr(htmlEl, 'lang', lang);
    H.setAttr(htmlEl, 'data-page-lang', lang); // the URL's language; "lang" may become "fr" in the browser
  }

  // Titles/descriptions for pages without i18n keys in the head
  const meta = SEO.meta && SEO.meta[p] && SEO.meta[p][lang];
  if (meta) {
    const t = H.find(doc, (e) => e.name === 'title')[0];
    if (t) H.setInner(t, escText(meta.title));
    setMetaContent(doc, (e) => e.name === 'meta' && (H.getAttr(e, 'property') === 'og:title' || H.getAttr(e, 'name') === 'twitter:title'), meta.title);
    setMetaContent(doc, (e) => e.name === 'meta' && (H.getAttr(e, 'name') === 'description' || H.getAttr(e, 'property') === 'og:description' || H.getAttr(e, 'name') === 'twitter:description'), meta.description);
  }

  // Canonical, og:url, og:locale, hreflang
  const canonicalUrl = absUrl(p, lang);
  H.find(doc, (e) => e.name === 'link' && (H.getAttr(e, 'rel') === 'canonical' || (H.getAttr(e, 'rel') === 'alternate' && H.getAttr(e, 'hreflang') !== undefined)))
    .forEach((e) => { e.parent.children = e.parent.children.filter((c) => c !== e); });
  setMetaContent(doc, (e) => e.name === 'meta' && H.getAttr(e, 'property') === 'og:url', canonicalUrl);
  setMetaContent(doc, (e) => e.name === 'meta' && H.getAttr(e, 'property') === 'og:locale', OG_LOCALE[lang]);
  setMetaContent(doc, (e) => e.name === 'meta' && H.getAttr(e, 'property') === 'og:locale:alternate', OG_LOCALE[lang === 'de' ? 'en' : 'de']);
  if (headEl) {
    const links = ['\n    <link rel="canonical" href="' + canonicalUrl + '">'];
    if (!noindex) {
      for (const l of LANGS) links.push('\n    <link rel="alternate" hreflang="' + l + '" href="' + absUrl(p, l) + '">');
      links.push('\n    <link rel="alternate" hreflang="x-default" href="' + absUrl(p, DEFAULT_LANG) + '">');
    }
    // insert right after <meta name="viewport"> (or <meta charset>), keeping charset first
    const anchor = headEl.children.findIndex((c) => c.type === 'element' && c.name === 'meta' && H.getAttr(c, 'name') === 'viewport');
    const charset = headEl.children.findIndex((c) => c.type === 'element' && c.name === 'meta' && H.getAttr(c, 'charset') !== undefined);
    const at = (anchor >= 0 ? anchor : charset) + 1;
    headEl.children.splice(at, 0, { type: 'text', raw: true, text: links.join('') });
  }

  // JSON-LD
  H.find(doc, (e) => e.name === 'script' && H.getAttr(e, 'type') === 'application/ld+json').forEach((el) => {
    const raw = H.innerHTML(el);
    let data;
    try { data = JSON.parse(raw); } catch (err) { warnings.push(`${p} invalid JSON-LD: ${err.message}`); return; }
    if (Array.isArray(data['@graph'])) {
      // one canonical company node; drop empty keys left by old edits
      data['@graph'] = data['@graph'].map((n) => (n && n['@id'] === ORG['@id'] ? ORG : n));
      data['@graph'].forEach((n) => {
        if (n && typeof n === 'object' && '' in n) {
          if (!n.about && n[''] && n['']['@id'] === ORG['@id']) n.about = n[''];
          delete n[''];
        }
      });
    }
    const indent = (raw.match(/\n([ \t]*)\S/) || [, '    '])[1];
    const json = JSON.stringify(translateJsonLd(data, lang), null, 2).split('\n').map((l) => indent + l).join('\n');
    H.setInner(el, '\n' + json + '\n' + indent.slice(0, Math.max(0, indent.length - 2)));
  });

  // Language switcher: EN / DE link to their real URLs, FR translates the current page in place
  H.find(doc, (e) => /(^|\s)nav__lang(\s|$)/.test(H.getAttr(e, 'class') || '')).forEach((box) => {
    H.setInner(box, langSwitcherHtml(p, lang));
    H.setAttr(box, 'role', 'radiogroup');
  });

  // Intro screen: liquid flow, then the site opens (assets/js/intro.js runs right after it)
  const intro = H.find(doc, (e) => H.getAttr(e, 'id') === 'preloader')[0];
  if (intro) {
    H.setAttr(intro, 'class', 'preloader');
    H.setAttr(intro, 'aria-hidden', 'true');
    H.setInner(intro, INTRO_HTML);
    const siblings = intro.parent.children;
    siblings.splice(siblings.indexOf(intro) + 1, 0, { type: 'text', raw: true, text: '\n    <script src="/assets/js/intro.js"></script>' });
  }

  // Drop HTML comments (old commented-out markup, notes) from the output
  H.walk(doc, (n) => {
    if (n.children) n.children = n.children.filter((c) => !(c.type === 'comment' && c.text.startsWith('<!--') && !c.text.startsWith('<!--[if')));
  });

  // Internal links (clean URLs everywhere, /en/ prefix on English pages)
  {
    H.walk(doc, (el) => {
      if (el.type !== 'element') return;
      if (el.name === 'a' || el.name === 'link') {
        const href = H.getAttr(el, 'href');
        if (el.name === 'a' && href) {
          const loc = localizeHref(href, lang);
          if (loc !== href) H.setAttr(el, 'href', loc);
        }
      }
      if (el.name === 'form') {
        const action = H.getAttr(el, 'action');
        if (action && action[0] === '/' && !action.startsWith('/api/')) H.setAttr(el, 'action', localizeHref(action, lang));
      }
    });
    // links inside already-translated raw HTML chunks
    H.walk(doc, (n) => {
      if (n.type === 'text' && n.raw && /href="\//.test(n.text) && !(n.parent && n.parent.name === 'script')) {
        // only real href attributes: "data-href" on the language buttons must keep its target
        n.text = n.text.replace(/(^|[\s<])href="(\/[^"]*)"/g, (m, pre, h) => pre + 'href="' + localizeHref(h, lang) + '"');
      }
    });
  }

  let html = H.serialize(doc);

  // Google Analytics 4: only when an ID is configured; the script itself waits for consent
  if (GA4_ID) {
    html = html.replace('</head>', '    <meta name="dada-ga4" content="' + GA4_ID + '">\n    <script src="/assets/js/analytics.js" defer></script>\n</head>');
  }

  // Root-absolute asset paths (pages now live at different depths)
  html = html.replace(/(["'(\s,])(?:\.\.\/)*(assets|chatbot)\//g, '$1/$2/');
  // Per-language runtime strings instead of the 100 KB all-language file
  html = html.replace(/<script src="\/assets\/js\/translations\.js"([^>]*)><\/script>/, '<script src="/assets/js/i18n-' + lang + '.js"$1></script>');
  // Version every script and stylesheet so browsers fetch the new file after each deploy
  html = html.replace(/((?:src|href)=")(\/(?:assets|chatbot)\/[^"?#]+\.(?:js|css))(")/g, (m, a, url, b) => a + versioned(url) + b);

  const out = outFile(p, lang);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);

  if (!noindex && !NO_SITEMAP.has(p)) {
    sitemapEntries.push({ p, lang, lastmod: fs.statSync(file).mtime.toISOString().slice(0, 10) });
  }
}

// ---------- run ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

// IndexNow key file (see scripts/indexnow.js)
for (const f of fs.readdirSync(ROOT)) if (/^[a-f0-9]{32}\.txt$/.test(f)) STATIC_COPY.push(f);

for (const item of STATIC_COPY) {
  const from = path.join(ROOT, item);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(DIST, item), { recursive: true });
}

for (const lang of LANGS) {
  const pack = {};
  for (const [k, v] of Object.entries(DICT[lang])) if (RUNTIME_KEY_PREFIXES.some((pre) => k.startsWith(pre))) pack[k] = v;
  fs.writeFileSync(
    path.join(DIST, 'assets/js/i18n-' + lang + '.js'),
    '/* generated by scripts/build.js */\nwindow.DADA_TRANSLATIONS = window.DADA_TRANSLATIONS || {};\nwindow.DADA_TRANSLATIONS.' + lang + ' = ' + JSON.stringify(pack) + ';\n'
  );
}

// French: no separate URLs. The full dictionary is loaded on demand when a visitor picks FR,
// and assets/js/i18n.js swaps every [data-i18n] text on the page.
{
  const fr = Object.assign({}, UI.fr || {});
  let missingFr = 0;
  for (const [k, v] of Object.entries(CONTENT)) {
    if (v.fr) fr[k] = v.fr;
    else missingFr++;
  }
  const frMeta = {};
  for (const [p, m] of Object.entries(SEO.meta || {})) if (m.fr) frMeta[p] = m.fr;
  fs.writeFileSync(
    path.join(DIST, 'assets/js/i18n-fr.js'),
    '/* generated by scripts/build.js - French dictionary, loaded only when a visitor selects FR */\n' +
    'window.DADA_TRANSLATIONS = window.DADA_TRANSLATIONS || {};\n' +
    'window.DADA_TRANSLATIONS.fr = ' + JSON.stringify(fr) + ';\n' +
    'window.DADA_FR_META = ' + JSON.stringify(frMeta) + ';\n'
  );
  if (missingFr) warnings.push(missingFr + ' content string(s) have no French translation yet (i18n/content.json "fr")');
  // point the language switcher at the versioned dictionary (fresh copy after every deploy)
  const i18nJs = path.join(DIST, 'assets/js/i18n.js');
  fs.writeFileSync(i18nJs, fs.readFileSync(i18nJs, 'utf8').replace("'/assets/js/i18n-fr.js'", "'" + versioned('/assets/js/i18n-fr.js') + "'"));
}

for (const file of PAGES) for (const lang of LANGS) buildPage(file, lang);

// sitemap with hreflang alternates
const byPath = {};
sitemapEntries.forEach((e) => { (byPath[e.p] = byPath[e.p] || []).push(e); });
const priority = (p) => (p === '/' ? '1.0' : p === '/services' || p === '/contact' || p.startsWith('/services/') ? '0.9' : p.startsWith('/blog/') ? '0.7' : '0.8');
const urls = [];
for (const [p, entries] of Object.entries(byPath).sort((a, b) => Number(priority(b[0])) - Number(priority(a[0])) || a[0].localeCompare(b[0]))) {
  for (const e of entries) {
    const alts = entries.map((x) => '    <xhtml:link rel="alternate" hreflang="' + x.lang + '" href="' + absUrl(p, x.lang) + '"/>').join('\n');
    urls.push(
      '  <url>\n    <loc>' + absUrl(p, e.lang) + '</loc>\n    <lastmod>' + e.lastmod + '</lastmod>\n    <priority>' + priority(p) + '</priority>\n' +
      alts + '\n    <xhtml:link rel="alternate" hreflang="x-default" href="' + absUrl(p, DEFAULT_LANG) + '"/>\n  </url>'
    );
  }
}
fs.writeFileSync(
  path.join(DIST, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' + urls.join('\n') + '\n</urlset>\n'
);

console.log(`Built ${PAGES.length} pages x ${LANGS.length} languages -> dist/ (${urls.length} sitemap URLs, site ${SITE})`);
console.log(GA4_ID ? `Google Analytics 4: ${GA4_ID} (loads only after analytics consent)` : 'Google Analytics 4: off (no ga4MeasurementId set)');
if (warnings.length) {
  console.log(warnings.length + ' warning(s):');
  warnings.forEach((w) => console.log('  ' + w));
}
