#!/usr/bin/env node
/**
 * Finds visible text that is not yet translatable, tags it with data-i18n and
 * adds it to i18n/content.json so the build can produce real German and English
 * pages.
 *
 *   node scripts/extract-strings.js          # dry run: report what would be tagged
 *   node scripts/extract-strings.js --write  # tag the HTML and update i18n/content.json
 *   node scripts/extract-strings.js --todo   # list entries still missing a translation
 *
 * Run it after adding new copy to a page, then fill in the missing "de"/"en"
 * values in i18n/content.json and run the build.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const H = require('./lib/html');
const { ROOT, sourcePages } = require('./lib/pages');

const CONTENT_PATH = path.join(ROOT, 'i18n', 'content.json');
const WRITE = process.argv.includes('--write');
const TODO = process.argv.includes('--todo');

const content = fs.existsSync(CONTENT_PATH) ? JSON.parse(fs.readFileSync(CONTENT_PATH, 'utf8')) : {};

if (TODO) {
  const missing = Object.entries(content).filter(([, v]) => !v.de || !v.en);
  missing.forEach(([k, v]) => console.log(k + '\t' + (v.de ? 'en' : 'de') + '\t' + (v.de || v.en)));
  console.log(missing.length + ' entr' + (missing.length === 1 ? 'y' : 'ies') + ' missing a translation');
  process.exit(0);
}

const SKIP_TAGS = new Set(['script', 'style', 'svg', 'noscript', 'template', 'iframe', 'code', 'pre']);
const GERMAN = /[äöüßÄÖÜ]|\b(und|der|die|das|für|mit|wir|ist|nicht|ihre|ihr|sie|auf|bei|von|zu|ein|eine|einen|unsere|unser|oder|auch|werden|kostenlos|jetzt|alle|mehr|über)\b/i;

function norm(s) {
  return s.replace(/\s+/g, ' ').trim();
}

function plain(html) {
  return norm(html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z#0-9]+;/gi, 'x'));
}

function worthTranslating(text) {
  if (!/[a-zA-ZäöüÄÖÜß]{2,}/.test(text)) return false; // numbers, arrows, symbols
  const t = text.replace(/[^\p{L}\s]/gu, ' ').trim();
  if (/^(Haus of DADA|DADA|vision@hausofdada\.de|Berlin|Instagram|LinkedIn|Behance|Figma|Webflow|Shopify|React|Next\.js)$/i.test(text.trim())) return false;
  if (/^\S+@\S+$/.test(text.trim())) return false;
  return t.length > 0;
}

function hasI18nAncestor(el) {
  for (let p = el; p && p.type === 'element'; p = p.parent) {
    if (H.getAttr(p, 'data-i18n') !== undefined) return true;
    if (H.getAttr(p, 'data-no-i18n') !== undefined) return true;
  }
  return false;
}

function contentIsInline(el) {
  return el.children.every((c) => {
    if (c.type === 'text' || c.type === 'comment') return true;
    if (c.type !== 'element') return true;
    if (!H.INLINE.has(c.name)) return false;
    return contentIsInline(c);
  });
}

function subtreeHasI18n(el) {
  return H.find(el, (e) => e !== el && (H.getAttr(e, 'data-i18n') !== undefined || H.getAttr(e, 'data-no-i18n') !== undefined)).length > 0;
}

function keyFor(html) {
  return 't_' + crypto.createHash('sha1').update(norm(html).replace(/&amp;/g, '&')).digest('hex').slice(0, 10);
}

let tagged = 0;
let newKeys = 0;
const looseText = [];

for (const file of sourcePages()) {
  const rel = path.relative(ROOT, file);
  const src = fs.readFileSync(file, 'utf8');
  const doc = H.parse(src);
  const body = H.find(doc, (e) => e.name === 'body')[0];
  if (!body) continue;
  let changed = false;

  (function visit(el) {
    if (el.type !== 'element' || SKIP_TAGS.has(el.name)) return;
    if (H.getAttr(el, 'data-i18n') !== undefined || H.getAttr(el, 'data-no-i18n') !== undefined) return;
    const text = norm(H.textContent(el));
    if (!text) return;
    // Tag the outermost element whose content is a single run of text/inline markup
    // and that doesn't already contain translated pieces.
    if (el !== body && contentIsInline(el) && !subtreeHasI18n(el)) {
      if (!worthTranslating(text) || hasI18nAncestor(el)) return;
      const html = norm(H.innerHTML(el));
      const key = keyFor(html);
      if (!content[key]) {
        const lang = GERMAN.test(plain(html)) ? 'de' : 'en';
        content[key] = { en: lang === 'en' ? html : '', de: lang === 'de' ? html : '', src: lang, page: rel.split(path.sep).join('/') };
        newKeys++;
      }
      H.setAttr(el, 'data-i18n', key);
      if (/<[a-z]/i.test(html)) H.setAttr(el, 'data-i18n-html', 'true');
      tagged++;
      changed = true;
      return;
    }
    // Text sitting directly next to block children: wrap it in a <span> so it can be tagged.
    el.children = el.children.map((c) => {
      if (c.type !== 'text' || c.raw || !worthTranslating(norm(c.text)) || hasI18nAncestor(el)) return c;
      const lead = c.text.match(/^\s*/)[0];
      const trail = c.text.match(/\s*$/)[0];
      const html = norm(c.text);
      const key = keyFor(html);
      if (!content[key]) {
        const lang = GERMAN.test(plain(html)) ? 'de' : 'en';
        content[key] = { en: lang === 'en' ? html : '', de: lang === 'de' ? html : '', src: lang, page: rel.split(path.sep).join('/') };
        newKeys++;
      }
      looseText.push(rel + ': wrapped "' + html.slice(0, 60) + '" in <' + el.name + '>');
      tagged++;
      changed = true;
      return { type: 'text', raw: true, text: lead + '<span data-i18n="' + key + '">' + html + '</span>' + trail };
    });
    el.children.forEach(visit);
  })(body);

  if (changed && WRITE) fs.writeFileSync(file, H.serialize(doc));
}

if (WRITE) {
  fs.mkdirSync(path.dirname(CONTENT_PATH), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(content).sort((a, b) => (a[1].page || '').localeCompare(b[1].page || '')));
  fs.writeFileSync(CONTENT_PATH, JSON.stringify(sorted, null, 2) + '\n');
}

console.log((WRITE ? 'Tagged ' : 'Would tag ') + tagged + ' element(s); ' + newKeys + ' new string(s).');
if (looseText.length) {
  console.log('Loose text that needs a wrapper element (not tagged):');
  looseText.forEach((l) => console.log('  ' + l));
}
