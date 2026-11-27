/**
 * Haus of DADA - fluid intro screen.
 *
 * Runs right after the #preloader element (inserted by scripts/build.js), before
 * the rest of the page loads:
 *  - first visit in a browser session: a liquid ribbon (WebGL) flows behind the
 *    wordmark, then the layer lifts away with a wavy edge and the site opens
 *  - later page views in the same session: removed instantly
 *  - no WebGL -> animated CSS gradient fallback; reduced motion -> short and calm
 *  - safety: never stays longer than MAX_MS, even if the page never fires "load"
 */
(function () {
  'use strict';

  var el = document.getElementById('preloader');
  if (!el) return;

  var VISITED_KEY = 'dada_visited';
  var MIN_MS = 2300;   // let the liquid flow for a moment
  var MAX_MS = 4500;   // never block longer than this
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var firstVisit = true;
  try { firstVisit = !sessionStorage.getItem(VISITED_KEY); sessionStorage.setItem(VISITED_KEY, '1'); } catch (e) {}

  function markLoaded() { document.body && document.body.classList.add('page-loaded'); }

  if (!firstVisit) {
    el.parentNode.removeChild(el);
    if (document.body) markLoaded(); else document.addEventListener('DOMContentLoaded', markLoaded);
    return;
  }

  document.documentElement.classList.add('intro-active');
  var start = performance.now();
  var stopRender = null;

  // ---------- liquid ribbon shader ----------
  (function () {
    var canvas = el.querySelector('.intro__canvas');
    if (!canvas || reduce) { if (canvas) canvas.remove(); return; }
    var gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) { canvas.remove(); return; }

    var vert = 'attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }';
    var frag = [
      'precision highp float;',
      'uniform vec2 uRes; uniform float uTime; uniform float uFlood;',
      'vec3 lava(float k){',
      '  vec3 c = mix(vec3(.16,.03,0.), vec3(.85,.24,0.), smoothstep(0., .35, k));',
      '  c = mix(c, vec3(1.,.45,.04), smoothstep(.35, .65, k));',
      '  c = mix(c, vec3(1.,.72,.34), smoothstep(.65, .88, k));',
      '  c = mix(c, vec3(1.,.95,.85), smoothstep(.88, 1., k));',
      '  return c;',
      '}',
      'void main(){',
      '  vec2 uv = (gl_FragCoord.xy - .5*uRes) / uRes.y;',
      '  float aspect = uRes.x / uRes.y;',
      '  float sx = aspect < 1. ? .55 / aspect : 1.;',
      '  vec2 p = vec2(uv.x * sx, uv.y);',
      '  float t = uTime;',
      '  vec3 col = vec3(0.);',
      '  col += vec3(.35,.08,0.) * .25 * exp(-pow(p.y + .1 + .1*sin(p.x*1.3 + t*.2), 2.) * 10.);',
      '  for (int j = 0; j < 3; j++) {',
      '    float fj = float(j); float ph = fj * 2.17;',
      '    float amp = (aspect < 1. ? .26 : .18) * (1. + uFlood*.6);',
      '    float center = amp*sin(p.x*1.45 + t*.30 + ph) + .07*sin(p.x*2.9 - t*.43 + ph*1.31) + (fj - 1.) * (aspect < 1. ? .26 : .13);',
      '    float tw = sin(p.x*1.05 - t*.36 + ph*.73);',
      '    float w = (.05 + .30*abs(tw)) * (1. - fj*.25) * (1. + uFlood*1.6);',
      '    float s = (p.y - center) / w;',
      '    float facing = .5 + .5*tw;',
      '    float edge = clamp(1. - abs(s*2.), 0., 1.);',
      '    float body = smoothstep(.0, .08, edge);',
      '    float sheen = pow(edge, 2.5) * (.45 + .55*facing);',
      '    float spec = pow(clamp(1. - abs(s*2. - .35*tw), 0., 1.), 24.) * .9;',
      '    vec3 bodyCol = lava(.32 + .5*sheen + .4*spec) * (.6 + .6*facing);',
      '    float alpha = body * (.7 + .3*facing) * (1. - fj*.15);',
      '    col = mix(col, bodyCol, alpha);',
      '    float fib = 0.;',
      '    for (int i = 0; i < 18; i++) {',
      '      float fi = float(i) / 17.;',
      '      float y = center + (fi - .5) * w * 1.04 + .006*sin(p.x*9. + fi*23. + t*.8);',
      '      float d = p.y - y; float th = .0018 + .0022*abs(tw);',
      '      fib += exp(-d*d/(th*th)) * (.35 + .65*(1. - abs(fi - .5)*1.4) * facing);',
      '    }',
      '    col += lava(clamp(.45 + fib*.25, 0., 1.)) * fib * .22 * (1. - fj*.2);',
      '    float rim = exp(-pow((abs(s) - .5) * w * 420., 2.));',
      '    col += vec3(1.,.62,.25) * rim * .55 * (.4 + .6*facing);',
      '  }',
      '  col = 1. - exp(-col * 1.9);',
      '  col *= smoothstep(1.25, .25, length(uv * vec2(.9, 1.2)));',
      '  gl_FragColor = vec4(pow(col, vec3(.95)), 1.);',
      '}'
    ].join('\n');

    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    }
    var vs = sh(gl.VERTEX_SHADER, vert), fs = sh(gl.FRAGMENT_SHADER, frag);
    if (!vs || !fs) { canvas.remove(); return; }
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return; }
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var uRes = gl.getUniformLocation(prog, 'uRes');
    var uTime = gl.getUniformLocation(prog, 'uTime');
    var uFlood = gl.getUniformLocation(prog, 'uFlood');

    var scale = Math.min(window.devicePixelRatio || 1, 1.25) * (innerWidth < 640 ? .6 : .85);
    function resize() {
      var w = Math.floor(innerWidth * scale), h = Math.floor(innerHeight * scale);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
    }
    resize();
    window.addEventListener('resize', resize, { passive: true });

    var t = 8, last = performance.now(), running = true, flood = 0, frames = 0, slow = 0;
    function loop(now) {
      if (!running) return;
      var dt = Math.min((now - last) / 1000, .05); last = now;
      if (++frames < 60 && dt > .03) slow++;
      if (frames === 60 && slow > 25 && scale > .45) { scale *= .7; resize(); }
      // the ribbon speeds up and swells as the site is about to open
      var speed = el.classList.contains('is-leaving') ? 3.2 : 1.15;
      if (el.classList.contains('is-leaving')) flood = Math.min(flood + dt * 1.6, 1);
      t += dt * speed;
      gl.uniform1f(uTime, t);
      gl.uniform1f(uFlood, flood);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    el.classList.add('has-webgl');
    stopRender = function () {
      running = false;
      window.removeEventListener('resize', resize);
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    };
  })();

  // ---------- leave ----------
  var left = false;
  function leave() {
    if (left) return;
    left = true;
    el.classList.add('is-leaving');
    markLoaded();
    setTimeout(function () {
      el.classList.add('is-gone');
      document.documentElement.classList.remove('intro-active');
    }, reduce ? 250 : 1250);
    setTimeout(function () {
      if (stopRender) stopRender();
      if (el.parentNode) el.parentNode.removeChild(el);
    }, reduce ? 600 : 1700);
  }

  function whenReady() {
    var wait = Math.max(0, (reduce ? 500 : MIN_MS) - (performance.now() - start));
    setTimeout(leave, wait);
  }
  if (document.readyState === 'complete') whenReady();
  else window.addEventListener('load', whenReady);
  setTimeout(leave, MAX_MS);

  // tap / click / Escape skips the intro
  el.addEventListener('click', leave);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') leave(); }, { once: true });
})();
