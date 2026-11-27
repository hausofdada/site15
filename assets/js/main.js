/* ============================================================
   main.js - Global: Navbar, FAQ Accordion, Scroll Reveal,
              Mobile Menu, Showreel Modal
   ============================================================ */

document.addEventListener('DOMContentLoaded', () => {

  /* ── 0. ANNOUNCEMENT BAR ── */
  const announceBar = document.getElementById('announce-bar');
  const announceClose = document.getElementById('announce-close');
  const dismissed = sessionStorage.getItem('announce-dismissed');

  if (dismissed) {
    announceBar?.classList.add('dismissed');
    document.getElementById('nav')?.classList.add('no-announce');
  }

  announceClose?.addEventListener('click', () => {
    announceBar?.classList.add('dismissed');
    document.getElementById('nav')?.classList.add('no-announce');
    sessionStorage.setItem('announce-dismissed', '1');
  });

  /* ── 1. NAVBAR SCROLL BEHAVIOUR ── */
  const nav = document.getElementById('nav');
  const progressBar = document.getElementById('nav-progress');
  const backToTop = document.getElementById('back-to-top');
  const scrollThreshold = 60;


  const handleNavScroll = () => {
    nav?.classList.toggle('scrolled', window.scrollY > scrollThreshold);
    /* Scroll progress */
    if (progressBar) {
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      progressBar.style.width = docH > 0 ? (window.scrollY / docH * 100) + '%' : '0%';
    }
    /* Back to top visibility */
    backToTop?.classList.toggle('visible', window.scrollY > 400);
  };
  window.addEventListener('scroll', handleNavScroll, { passive: true });
  handleNavScroll();

  /* Back to top click */
  backToTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ── 2. MOBILE MENU ── */
  const hamburger = document.getElementById('hamburger');
  const mobileMenu = document.getElementById('mobile-menu');
  const mobileLinks = document.querySelectorAll('.nav__mobile-link');

  const openMenu = () => {
    nav?.classList.add('menu-open');
    mobileMenu?.classList.add('open');
    document.body.style.overflow = 'hidden';
  };
  const closeMenu = () => {
    nav?.classList.remove('menu-open');
    mobileMenu?.classList.remove('open');
    document.body.style.overflow = '';
  };

  hamburger?.addEventListener('click', () => {
    nav?.classList.contains('menu-open') ? closeMenu() : openMenu();
  });
  mobileLinks.forEach(link => link.addEventListener('click', closeMenu));

  /* ── 2b. DESKTOP MEGA MENU ── */
  const navItems = document.querySelectorAll('.nav__item');
  navItems.forEach(item => {
    let closeTimer;
    item.addEventListener('mouseenter', () => {
      clearTimeout(closeTimer);
      item.classList.add('open');
    });
    item.addEventListener('mouseleave', () => {
      closeTimer = setTimeout(() => item.classList.remove('open'), 120);
    });
    // Keyboard / click toggle
    const trigger = item.querySelector('.nav__item-trigger');
    trigger?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = item.classList.contains('open');
      navItems.forEach(i => i.classList.remove('open'));
      if (!isOpen) item.classList.add('open');
    });
  });
  // Close mega-menu when clicking outside
  document.addEventListener('click', () => {
    navItems.forEach(i => i.classList.remove('open'));
  });

  /* ── 2c. MOBILE SERVICES ACCORDION ── */
  const mobileItemTriggers = document.querySelectorAll('.nav__mobile-item-trigger');
  mobileItemTriggers.forEach(trigger => {
    trigger.addEventListener('click', () => {
      const item = trigger.closest('.nav__mobile-item');
      const isOpen = item?.classList.contains('open');
      // Close all
      document.querySelectorAll('.nav__mobile-item').forEach(i => i.classList.remove('open'));
      if (!isOpen) item?.classList.add('open');
    });
  });
  // Sub-links in mobile also close the whole menu
  document.querySelectorAll('.nav__mobile-sub-link').forEach(link => {
    link.addEventListener('click', closeMenu);
  });

  /* ── 3. SCROLL REVEAL ── */
  const revealEls = document.querySelectorAll('.reveal');
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

  revealEls.forEach(el => revealObserver.observe(el));

  /* ── 4. FAQ ACCORDION ── */
  const faqItems = document.querySelectorAll('.faq__item');

  faqItems.forEach(item => {
    const trigger = item.querySelector('.faq__question');
    trigger?.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');
      // Close all
      faqItems.forEach(i => {
        i.classList.remove('open');
        i.querySelector('.faq__question')?.setAttribute('aria-expanded', 'false');
      });
      // Open clicked if it was closed
      if (!isOpen) {
        item.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });
  });



  /* ── 7. PRICING TOGGLE ── */
  const toggleProject = document.getElementById('toggle-project');
  const toggleRetainer = document.getElementById('toggle-retainer');
  const pricePeriods = document.querySelectorAll('.pricing-period');

  const SYMBOLS = { eur: '€', usd: '$' };

  let activeMode = 'project'; // 'project' | 'retainer'
  let activeCurrency = 'eur';    // 'eur' | 'usd'

  const currencyBtns = document.querySelectorAll('.currency-switch-btn');

  // Fade helper - swap text with opacity transition
  const fadeSwap = (el, newText) => {
    el.style.transition = 'opacity 0.18s ease';
    el.style.opacity = '0';
    setTimeout(() => {
      el.textContent = newText;
      el.style.opacity = '1';
    }, 180);
  };

  const applyPricingUI = () => {
    const amounts = document.querySelectorAll('.pricing-amount, .contact__budget-text');
    const symbols = document.querySelectorAll('.pricing-currency');
    const sym = SYMBOLS[activeCurrency];

    amounts.forEach(el => {
      // 1. Try project/retainer mode first (for pricing cards)
      const modeKey = activeCurrency + (activeMode === 'project' ? 'Project' : 'Retainer');
      let val = el.dataset[modeKey];

      // 2. Fallback to simple eur/usd attributes (for contact form)
      if (!val) {
        val = el.dataset[activeCurrency];
      }

      if (!val) return;
      fadeSwap(el, val);
    });

    symbols.forEach(el => {
      // Look for parent pricing-price or svc-detail__price
      const parent = el.closest('.pricing-price') || el.closest('.svc-detail__price');
      const amt = parent?.querySelector('.pricing-amount');
      if (!amt) return;
      const modeKey = activeCurrency + (activeMode === 'project' ? 'Project' : 'Retainer');
      if (!amt.dataset[modeKey] && !amt.dataset[activeCurrency]) return;
      fadeSwap(el, sym);
    });

    pricePeriods.forEach(el => {
      // Only auto-update if it's in a standard pricing card
      if (el.closest('.pricing-card')) {
        el.textContent = activeMode === 'project' ? '/project' : '/month';
      }
    });

    // Update ALL currency buttons across the site
    currencyBtns.forEach(btn => {
      const active = btn.dataset.currency === activeCurrency;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // Billing toggle state
    [toggleProject, toggleRetainer].forEach(b => b?.classList.remove('active'));
    (activeMode === 'project' ? toggleProject : toggleRetainer)?.classList.add('active');

    localStorage.setItem('dadaCurrency', activeCurrency);
  };

  const switchCurrency = (c) => { activeCurrency = c; applyPricingUI(); };
  const switchBilling = (m) => { activeMode = m; applyPricingUI(); };

  currencyBtns.forEach(btn => {
    btn.addEventListener('click', () => switchCurrency(btn.dataset.currency));
  });
  toggleProject?.addEventListener('click', () => switchBilling('project'));
  toggleRetainer?.addEventListener('click', () => switchBilling('retainer'));

  // Restore saved preference on load (default EUR for Berlin studio)
  const savedCurr = localStorage.getItem('dadaCurrency');
  if (savedCurr === 'usd') activeCurrency = 'usd';
  applyPricingUI();

  /* ── 8. GALLERY FILTER ── */
  const galleryFilters = document.querySelectorAll('.gallery__filter');
  const galleryItems = document.querySelectorAll('.gallery__item');

  galleryFilters.forEach(btn => {
    btn.addEventListener('click', () => {
      galleryFilters.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const filter = btn.dataset.filter;
      galleryItems.forEach(item => {
        if (filter === 'all' || item.dataset.category === filter) {
          item.classList.remove('hidden');
        } else {
          item.classList.add('hidden');
        }
      });
    });
  });

  /* ── 9. CONTACT FORM - CUSTOM BACKEND ── */
  const contactForm = document.getElementById('contact-form');

  if (contactForm) {
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const btn = document.getElementById('cf-submit');
      const success = document.getElementById('cf-success');
      let errorEl = document.getElementById('cf-error');

      btn.textContent = 'Sending...';
      btn.disabled = true;
      if (errorEl) errorEl.style.display = 'none';

      // Collect data
      const formData = new FormData(contactForm);
      const data = {
        name: formData.get('name'),
        email: formData.get('email'),
        brand: formData.get('brand'),
        phone: formData.get('phone'),
        service: contactForm.querySelector('#service')?.options[contactForm.querySelector('#service')?.selectedIndex]?.text,
        budget: contactForm.querySelector('input[name="budget"]:checked')?.nextElementSibling?.innerText,
        brief: formData.get('brief'),
        timeline: contactForm.querySelector('#timeline')?.options[contactForm.querySelector('#timeline')?.selectedIndex]?.text,
        companyFax: formData.get('companyFax')
      };

      try {
        const res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });

        if (res.ok) {
          const fields = document.getElementById('cf-fields');
          if (fields) fields.style.display = 'none';
          contactForm.classList.add('is-success');
          if (success) success.style.display = 'flex';
          contactForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
          document.dispatchEvent(new CustomEvent('dada:lead', { detail: { source: 'contact_form', type: 'lead' } }));
        } else {
          throw new Error('Failed to send');
        }
      } catch (err) {
        btn.textContent = 'Send My Brief →';
        btn.disabled = false;
        if (!errorEl) {
          errorEl = document.createElement('p');
          errorEl.id = 'cf-error';
          errorEl.style.cssText = 'color:#ff4200;font-size:.8rem;margin-top:.5rem;text-align:center;';
          btn.after(errorEl);
        }
        errorEl.textContent = 'Failed to send brief. Please check your connection or try again.';
        errorEl.style.display = 'block';
      }
    });
  }





  /* ── 10. NEWSLETTER FORM - FORMSPREE FETCH ── */
  const newsletterForm = document.getElementById('footer-newsletter');

  if (newsletterForm) {
    newsletterForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      const btn = newsletterForm.querySelector('button[type="submit"]');
      btn.textContent = '…';
      btn.disabled = true;

      try {
        const res = await fetch(newsletterForm.action, {
          method: 'POST',
          headers: { 'Accept': 'application/json' },
          body: new FormData(newsletterForm),
        });

        if (res.ok) {
          const success = document.createElement('p');
          success.style.cssText = 'color:#FF4200;font-family:Satoshi,sans-serif;font-size:.9rem;font-weight:600;margin:0;';
          success.textContent = window.DADA_TRANSLATE('newsletter_success');
          newsletterForm.replaceWith(success);
          document.dispatchEvent(new CustomEvent('dada:lead', { detail: { source: 'newsletter', type: 'newsletter' } }));
        } else {
          throw new Error('server ' + res.status);
        }
      } catch {
        btn.textContent = '→';
        btn.disabled = false;
      }
    });
  }

});
