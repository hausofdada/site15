/* ============================================================
   animations.js - Animated counters + stagger reveals
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {

  /* ── 0. CYCLING HERO TAGLINE ── */
  const taglineWords = document.querySelectorAll('.hero__tagline-word');
  if (taglineWords.length) {
    const DUR = 300; // ms per transition

    // Init: show first word in place, hide rest above viewport
    taglineWords.forEach((el, i) => {
      el.style.transition = 'none';
      el.style.opacity    = i === 0 ? '1' : '0';
      el.style.transform  = i === 0 ? 'translateY(0)' : 'translateY(-8px)';
    });

    let current = 0;
    setInterval(() => {
      const outEl = taglineWords[current];
      current = (current + 1) % taglineWords.length;
      const inEl = taglineWords[current];

      // Exit current word: fade + slide down 8px
      outEl.style.transition = `opacity ${DUR}ms ease, transform ${DUR}ms ease`;
      outEl.style.opacity    = '0';
      outEl.style.transform  = 'translateY(8px)';

      // After exit completes, snap next word to entry position then animate in
      setTimeout(() => {
        inEl.style.transition = 'none';
        inEl.style.opacity    = '0';
        inEl.style.transform  = 'translateY(-8px)';

        // Force a reflow so the snap applies before the transition
        void inEl.offsetWidth;

        inEl.style.transition = `opacity ${DUR}ms ease, transform ${DUR}ms ease`;
        inEl.style.opacity    = '1';
        inEl.style.transform  = 'translateY(0)';
      }, DUR);
    }, 2000);
  }

  /* ── 1. ANIMATED COUNTERS ── */

  const easeOutQuad = t => t * (2 - t);

  const counterObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      counterObserver.unobserve(entry.target); // trigger once only

      const el       = entry.target;
      const target   = parseFloat(el.dataset.target) || 0;
      const suffix   = el.dataset.suffix || '';
      const decimals = el.dataset.decimals !== undefined
        ? parseInt(el.dataset.decimals)
        : (String(el.dataset.target).includes('.') ? 1 : 0);
      const duration = 2000; // ms
      const start    = performance.now();

      const tick = now => {
        const elapsed = Math.min((now - start) / duration, 1);
        el.textContent = (easeOutQuad(elapsed) * target).toFixed(decimals) + suffix;
        if (elapsed < 1) requestAnimationFrame(tick);
        else el.textContent = target.toFixed(decimals) + suffix;
      };

      requestAnimationFrame(tick);
    });
  }, { threshold: 0.3 });

  // Init: show final value immediately so JS-off or slow-scroll never shows "0"
  document.querySelectorAll('[data-target]').forEach(el => {
    const target   = parseFloat(el.dataset.target) || 0;
    const suffix   = el.dataset.suffix || '';
    const decimals = el.dataset.decimals !== undefined
      ? parseInt(el.dataset.decimals)
      : (String(el.dataset.target).includes('.') ? 1 : 0);
    el.textContent = target.toFixed(decimals) + suffix;
    counterObserver.observe(el);
  });


  /* ── 2. STAGGER CARD REVEALS ── */
  const staggerGroups = document.querySelectorAll('[data-stagger]');

  const staggerObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const group    = entry.target;
      const children = Array.from(group.children);
      const delay    = parseInt(group.dataset.stagger) || 80; // ms between items

      children.forEach((child, i) => {
        setTimeout(() => {
          child.classList.add('is-visible');
        }, i * delay);
      });

      staggerObserver.unobserve(group);
    });
  }, { threshold: 0.1 });

  staggerGroups.forEach(g => {
    Array.from(g.children).forEach(child => child.classList.add('reveal'));
    staggerObserver.observe(g);
  });

  /* ── 3. PARALLAX HERO BLOB (subtle, RAF) ── */
  const blob1 = document.querySelector('.hero__blob--1');
  const blob2 = document.querySelector('.hero__blob--2');

  if (blob1 || blob2) {
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          const y = window.scrollY;
          if (blob1) blob1.style.transform = `translateY(${y * 0.12}px)`;
          if (blob2) blob2.style.transform = `translateY(${y * 0.08}px)`;
          ticking = false;
        });
        ticking = true;
      }
    }, { passive: true });
  }

  /* ── 4. CARD TILT - gallery items + pricing cards ── */
  document.querySelectorAll('.gallery__item, .pricing-card, .value-card').forEach(card => {
    card.addEventListener('mousemove', e => {
      const rect = card.getBoundingClientRect();
      const x    = (e.clientX - rect.left) / rect.width  - 0.5;
      const y    = (e.clientY - rect.top)  / rect.height - 0.5;
      card.style.transform = `perspective(900px) rotateX(${-y * 4}deg) rotateY(${x * 4}deg) translateY(-4px)`;
    });
    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  });


  /* ── 5. PRELOADER + PAGE TRANSITIONS ── */
  (function () {
    const preloader   = document.getElementById('preloader');
    const pageTrans   = document.getElementById('page-transition');
    const VISITED_KEY = 'dada_visited';

    // ── Dismiss preloader ──────────────────────────────────────────────────
    function dismissPreloader(delay) {
      if (!preloader) return;
      setTimeout(() => {
        preloader.classList.add('is-hidden');
        document.body.classList.add('page-loaded');
      }, delay);
    }

    // First visit: show full animated preloader for 1.6 s then wipe away
    // Repeat visits: hide instantly (or skip if sessionStorage says so)
    const isFirstVisit = !sessionStorage.getItem(VISITED_KEY);

    if (isFirstVisit) {
      sessionStorage.setItem(VISITED_KEY, '1');
      window.addEventListener('load', () => dismissPreloader(1600));
    } else {
      // Hide immediately on DOMContentLoaded so there's zero wait
      if (preloader) {
        preloader.style.display = 'none';
        document.body.classList.add('page-loaded');
      }
    }

    // ── Page-wipe between-page navigation ──────────────────────────────────
    if (!pageTrans) return;

    // Wipe IN when navigating away
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href]');
      if (!link) return;

      const href = link.getAttribute('href');
      // Skip: external, anchors, tel, mailto, JS, open-in-new-tab
      if (
        !href ||
        href.startsWith('#') ||
        href.startsWith('tel:') ||
        href.startsWith('mailto:') ||
        href.startsWith('javascript:') ||
        href.startsWith('http://') ||
        href.startsWith('https://') ||
        link.target === '_blank' ||
        e.ctrlKey || e.metaKey || e.shiftKey
      ) return;

      e.preventDefault();
      pageTrans.classList.remove('wipe-out');
      pageTrans.classList.add('wipe-in');

      setTimeout(() => {
        window.location.href = href;
      }, 420); // slightly after animation completes
    });

    // Wipe OUT when new page loads
    window.addEventListener('pageshow', () => {
      if (pageTrans.classList.contains('wipe-in')) {
        pageTrans.classList.remove('wipe-in');
        pageTrans.classList.add('wipe-out');
      }
    });
  })();


  /* ── 6. CUSTOM CURSOR LOGIC ── */
  const dot = document.querySelector('.cursor-dot');
  const outline = document.querySelector('.cursor-outline');

  if (dot && outline) {
    let mouseX = 0, mouseY = 0;
    let dotX = 0, dotY = 0;
    let outlineX = 0, outlineY = 0;

    window.addEventListener('mousemove', e => {
      mouseX = e.clientX;
      mouseY = e.clientY;
    });

    const animateCursor = () => {
      // Smooth follow logic
      dotX += (mouseX - dotX) * 0.2;
      dotY += (mouseY - dotY) * 0.2;
      outlineX += (mouseX - outlineX) * 0.1;
      outlineY += (mouseY - outlineY) * 0.1;

      dot.style.left = `${dotX}px`;
      dot.style.top = `${dotY}px`;
      outline.style.left = `${outlineX}px`;
      outline.style.top = `${outlineY}px`;

      requestAnimationFrame(animateCursor);
    };
    animateCursor();

    // Hover states
    const interactiveElements = 'a, button, .gallery__item, .pricing-card, .value-card, .faq__item';
    document.querySelectorAll(interactiveElements).forEach(el => {
      el.addEventListener('mouseenter', () => document.body.classList.add('cursor-active'));
      el.addEventListener('mouseleave', () => document.body.classList.remove('cursor-active'));
    });
  }

});

