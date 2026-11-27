'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SKIP_DIRS = new Set(['node_modules', '.git', '.vercel', 'scripts', 'api', 'lib', 'chatbot', 'assets', 'i18n', 'dist', 'en', '.vscode', '.claude']);
const NOT_PAGES = new Set(['google1d1c7a4d52259a4c.html']);

/** Source HTML pages (German is the default language and lives at the root). */
function sourcePages(dir = ROOT, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) sourcePages(full, out);
    } else if (e.name.endsWith('.html') && !NOT_PAGES.has(e.name)) {
      out.push(full);
    }
  }
  return out.sort();
}

/** "/services/branding-berlin" for services/branding-berlin.html, "/" for index.html */
function urlPath(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/').replace(/\.html$/, '');
  if (rel === 'index') return '/';
  return '/' + rel.replace(/\/index$/, '');
}

module.exports = { ROOT, sourcePages, urlPath };
