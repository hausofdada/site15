/**
 * Minimal, dependency-free HTML tree parser + serializer, good enough for this
 * site's hand-written pages. It keeps the original source text of every tag so
 * serializing an unchanged tree returns the input byte-for-byte.
 */
'use strict';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
// Elements whose content can sit inside a translatable text run.
const INLINE = new Set(['a', 'abbr', 'b', 'br', 'code', 'em', 'i', 'small', 'span', 'strong', 'sub', 'sup', 'u', 'mark', 'time', 's', 'del', 'ins', 'q', 'cite']);

function parseAttrs(tagSrc) {
  const attrs = [];
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const inner = tagSrc.replace(/^<\s*[^\s>\/]+/, '').replace(/\/?>$/, '');
  let m;
  while ((m = re.exec(inner))) {
    attrs.push({ name: m[1].toLowerCase(), value: m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : null });
  }
  return attrs;
}

function parse(src) {
  const root = { type: 'root', children: [] };
  const stack = [root];
  let i = 0;
  const top = () => stack[stack.length - 1];
  const pushText = (text) => { if (text) top().children.push({ type: 'text', text }); };

  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { pushText(src.slice(i)); break; }
    pushText(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      const stop = end < 0 ? src.length : end + 3;
      top().children.push({ type: 'comment', text: src.slice(lt, stop) });
      i = stop;
      continue;
    }
    if (src[lt + 1] === '!' || src[lt + 1] === '?') {
      const end = src.indexOf('>', lt);
      top().children.push({ type: 'comment', text: src.slice(lt, end + 1) });
      i = end + 1;
      continue;
    }
    if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt);
      const name = src.slice(lt + 2, end).trim().toLowerCase();
      // pop to the matching open element (tolerate stray closers)
      for (let s = stack.length - 1; s > 0; s--) {
        if (stack[s].name === name) {
          stack[s].closeSrc = src.slice(lt, end + 1);
          stack.length = s;
          break;
        }
      }
      i = end + 1;
      continue;
    }
    if (!/[a-zA-Z]/.test(src[lt + 1] || '')) { pushText('<'); i = lt + 1; continue; }
    // find end of the start tag, respecting quotes
    let j = lt + 1, q = null;
    while (j < src.length) {
      const c = src[j];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') break;
      j++;
    }
    const openSrc = src.slice(lt, j + 1);
    const name = (openSrc.match(/^<\s*([^\s>\/]+)/) || [])[1].toLowerCase();
    const el = { type: 'element', name, openSrc, attrs: parseAttrs(openSrc), children: [], closeSrc: null, parent: top() };
    top().children.push(el);
    i = j + 1;
    if (VOID.has(name) || openSrc.endsWith('/>')) continue;
    if (RAW.has(name)) {
      const close = src.toLowerCase().indexOf('</' + name, i);
      const stop = close < 0 ? src.length : close;
      if (stop > i) el.children.push({ type: 'text', text: src.slice(i, stop), raw: true });
      const end = src.indexOf('>', stop);
      el.closeSrc = src.slice(stop, end + 1);
      i = end + 1;
      continue;
    }
    stack.push(el);
  }
  return root;
}

function serialize(node) {
  if (node.type === 'text' || node.type === 'comment') return node.text;
  const inner = node.children.map(serialize).join('');
  if (node.type === 'root') return inner;
  return node.openSrc + inner + (node.closeSrc || '');
}

function innerHTML(el) {
  return el.children.map(serialize).join('');
}

function setInner(el, html) {
  el.children = [{ type: 'text', text: html, raw: true }];
}

function getAttr(el, name) {
  const a = el.attrs && el.attrs.find((x) => x.name === name);
  return a ? a.value : undefined;
}

function escapeAttr(v) {
  return String(v).replace(/&(?!(?:[a-z]+|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/"/g, '&quot;');
}

/** Set (or add) an attribute by editing openSrc in place, preserving everything else. */
function setAttr(el, name, value) {
  const re = new RegExp('(\\s' + name.replace(/[-]/g, '\\-') + ')(\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s>]+))?(?=[\\s/>])', 'i');
  const val = value === null ? '' : '="' + escapeAttr(value).replace(/\$/g, '$$$$') + '"';
  const head = el.openSrc.match(/^<\s*[^\s>\/]+/)[0];
  const rest = el.openSrc.slice(head.length);
  if (re.test(rest)) {
    el.openSrc = head + rest.replace(re, '$1' + val);
  } else {
    el.openSrc = head + rest.replace(/\s*(\/?)>$/, (m, slash) => ' ' + name + (value === null ? '' : '="' + escapeAttr(value) + '"') + slash + '>');
  }
  el.attrs = parseAttrs(el.openSrc);
}

function removeAttr(el, name) {
  const head = el.openSrc.match(/^<\s*[^\s>\/]+/)[0];
  const re = new RegExp('\\s' + name.replace(/[-]/g, '\\-') + '(\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s>]+))?', 'i');
  el.openSrc = head + el.openSrc.slice(head.length).replace(re, '');
  el.attrs = parseAttrs(el.openSrc);
}

function walk(node, fn, parent = null) {
  if (fn(node, parent) === false) return;
  if (node.children) node.children.forEach((c) => walk(c, fn, node));
}

function find(node, pred) {
  const out = [];
  walk(node, (n) => { if (n.type === 'element' && pred(n)) out.push(n); });
  return out;
}

function textContent(node) {
  if (node.type === 'text') return node.text;
  if (node.type === 'comment') return '';
  if (node.type === 'element' && (node.name === 'script' || node.name === 'style' || node.name === 'svg')) return '';
  return (node.children || []).map(textContent).join('');
}

module.exports = { parse, serialize, innerHTML, setInner, getAttr, setAttr, removeAttr, walk, find, textContent, INLINE, VOID };
