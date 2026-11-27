/**
 * Haus of DADA - Node.js server for Hostinger (or any Node host).
 *
 *   npm start   -> builds dist/ (scripts/build.js) and starts this server on $PORT
 *
 * Does what vercel.json does on Vercel:
 *  - serves dist/ with clean URLs (/about -> about.html, /en -> en/index.html)
 *  - 301 /page.html -> /page and /page/ -> /page
 *  - 301 every known non-canonical host (www, old domains) to the canonical domain
 *  - X-Robots-Tag: noindex on any other host (e.g. the Hostinger preview domain)
 *  - security headers + Content-Security-Policy, long cache for fonts
 *  - mounts the serverless-style handlers in api/*.js at /api/<name>
 */
'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
const SITE = config.siteUrl.replace(/\/+$/, '');
const CANONICAL_HOST = new URL(SITE).host;
const KNOWN_HOSTS = new Set((config.knownSiteUrls || []).map((u) => new URL(u).host).filter((h) => h !== CANONICAL_HOST));
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/ is missing. Run "node scripts/build.js" first (npm start does this automatically).');
  process.exit(1);
}

// Security headers, kept in sync with vercel.json
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const globalHeaders = ((vercel.headers || []).find((h) => h.source === '/(.*)' && !h.missing && !h.has) || { headers: [] }).headers;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

const hostOf = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();

// 1. Canonical host + HTTPS
app.use((req, res, next) => {
  const host = hostOf(req);
  if (KNOWN_HOSTS.has(host)) return res.redirect(301, SITE + req.originalUrl);
  if (host === CANONICAL_HOST && req.headers['x-forwarded-proto'] === 'http') return res.redirect(301, SITE + req.originalUrl);
  if (host !== CANONICAL_HOST && !LOCAL_HOST.test(host)) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  for (const h of globalHeaders) res.setHeader(h.key, h.value);
  next();
});

// 2. API (Vercel-style handlers: module.exports = async (req, res) => {...})
app.use('/api', express.json({ limit: '100kb' }));
const apiDir = path.join(ROOT, 'api');
for (const file of fs.readdirSync(apiDir).filter((f) => f.endsWith('.js'))) {
  const name = file.replace(/\.js$/, '');
  let handler;
  try {
    handler = require(path.join(apiDir, file));
  } catch (err) {
    console.error(JSON.stringify({ event: 'API_LOAD_ERROR', api: name, message: err.message }));
    handler = (req, res) => res.status(500).json({ error: 'Service unavailable' });
  }
  app.all('/api/' + name, async (req, res) => {
    try {
      await handler(req, res);
      if (!res.headersSent && !res.writableEnded) res.end();
    } catch (err) {
      console.error(JSON.stringify({ event: 'API_ERROR', api: name, message: err.message }));
      if (!res.headersSent) res.status(500).json({ error: 'Internal error' });
    }
  });
}
app.all('/api/*splat', (req, res) => res.status(404).json({ error: 'Not found' }));

// 3. Clean URLs
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const [p, q] = [req.path, req.originalUrl.slice(req.path.length)];
  if (/\.html$/.test(p)) {
    const clean = p.replace(/\/index\.html$/, '/').replace(/\.html$/, '') || '/';
    return res.redirect(301, (clean.length > 1 ? clean.replace(/\/$/, '') : clean) + q);
  }
  if (p.length > 1 && p.endsWith('/')) return res.redirect(301, p.replace(/\/+$/, '') + q);
  next();
});

function resolvePage(p) {
  let rel;
  try { rel = decodeURIComponent(p); } catch (e) { return null; }
  if (rel.includes('\0') || rel.includes('..')) return null;
  const base = path.join(DIST, rel);
  if (!base.startsWith(DIST)) return null;
  const candidates = rel === '/' ? [path.join(DIST, 'index.html')] : [base + '.html', path.join(base, 'index.html')];
  return candidates.find((f) => fs.existsSync(f) && fs.statSync(f).isFile()) || null;
}

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (path.extname(req.path)) return next(); // real files handled by express.static
  const file = resolvePage(req.path);
  if (!file) return next();
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.sendFile(file);
});

// 4. Static assets
app.use('/assets/fonts', express.static(path.join(DIST, 'assets/fonts'), { immutable: true, maxAge: '365d' }));
app.use(express.static(DIST, { index: false, extensions: false, maxAge: '1h' }));

// 5. 404
app.use((req, res) => {
  const lang404 = req.path.startsWith('/en/') && fs.existsSync(path.join(DIST, 'en/404.html')) ? 'en/404.html' : '404.html';
  res.status(404).sendFile(path.join(DIST, lang404));
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  console.log(JSON.stringify({ event: 'SERVER_START', port: PORT, site: SITE, canonicalHost: CANONICAL_HOST }));
});
