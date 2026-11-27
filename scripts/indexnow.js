#!/usr/bin/env node
/**
 * Tell Bing, Yandex, Seznam, Naver and other IndexNow search engines that pages
 * changed, so they recrawl within minutes instead of weeks. Bing's index also
 * feeds ChatGPT search and Microsoft Copilot.
 *
 * Run AFTER a production deploy (the key file must be live first):
 *   node scripts/indexnow.js            # submit every URL in the live sitemap
 *   node scripts/indexnow.js /en/about  # submit specific paths only
 *
 * The key is the <32 hex chars>.txt file in the project root; scripts/build.js
 * publishes it at https://<your-domain>/<key>.txt. Node 18+ (built-in fetch).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8')).siteUrl.replace(/\/+$/, '');
const keyFile = fs.readdirSync(ROOT).find((f) => /^[a-f0-9]{32}\.txt$/.test(f));
if (!keyFile) { console.error('No IndexNow key file (32 hex chars + .txt) found in the project root.'); process.exit(1); }
const key = keyFile.replace('.txt', '');
const host = new URL(SITE).host;

async function urls() {
  const args = process.argv.slice(2);
  if (args.length) return args.map((p) => SITE + (p.startsWith('/') ? p : '/' + p));
  const res = await fetch(SITE + '/sitemap.xml');
  if (!res.ok) throw new Error('Could not load ' + SITE + '/sitemap.xml (' + res.status + ')');
  const xml = await res.text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

(async () => {
  const keyCheck = await fetch(SITE + '/' + keyFile);
  if (!keyCheck.ok || (await keyCheck.text()).trim() !== key) {
    console.error('Key file is not live at ' + SITE + '/' + keyFile + ' yet. Deploy first, then run this again.');
    process.exit(1);
  }
  const list = await urls();
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key, keyLocation: SITE + '/' + keyFile, urlList: list })
  });
  console.log('Submitted ' + list.length + ' URL(s) for ' + host + ' -> HTTP ' + res.status + (res.status === 200 || res.status === 202 ? ' (accepted)' : ' ' + (await res.text())));
})().catch((e) => { console.error(e.message); process.exit(1); });
