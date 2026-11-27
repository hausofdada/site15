/* ============================================================
   marquee.js - Infinite horizontal scroll for Ticker & Industries
   ============================================================ */

function initMarquee(selector, opts = {}) {
  const track = document.querySelector(selector);
  if (!track) return;

  const defaults = { speed: 40, direction: 'left', pauseOnHover: true };
  const config   = { ...defaults, ...opts };

  // Clear existing clones if re-initializing
  const existingClones = track.querySelectorAll('.js-marquee-clone');
  existingClones.forEach(el => el.remove());

  const originalItems = Array.from(track.children);
  
  // Clone enough times to fill the screen width + one extra set
  // This handles small content on large screens
  const trackWidth = track.parentElement.offsetWidth;
  let currentWidth = 0;
  originalItems.forEach(item => currentWidth += item.offsetWidth + parseInt(window.getComputedStyle(track).gap || 0));

  // Minimum 2 sets for the loop logic (-50%), but more if needed for wide screens
  const repeatCount = Math.max(2, Math.ceil((trackWidth * 2) / (currentWidth || 1)));
  
  for (let i = 1; i < repeatCount; i++) {
    originalItems.forEach(item => {
      const clone = item.cloneNode(true);
      clone.classList.add('js-marquee-clone');
      track.appendChild(clone);
    });
  }

  // Use the physical width of one set for the animation
  const totalWidth = track.scrollWidth / repeatCount;
  const duration   = totalWidth / config.speed;
  const animName   = config.direction === 'right' ? 'marquee-right' : 'marquee-left';

  // Create dynamic keyframes if needed, but standard -50% works if we have exactly 2 sets.
  // Since we might have more, we calculate the percentage.
  const movePercentage = (1 / repeatCount) * 100;
  
  // We'll stick to a simpler approach: if we have N sets, we move by 100/N %
  track.style.setProperty('--move-dist', `-${movePercentage}%`);
  
  // Update: Instead of CSS percentage which can be tricky with gaps, 
  // we use a CSS variable for the translation and apply a custom animation.
  track.style.animation = 'none';
  track.offsetHeight; // trigger reflow
  
  // Apply animation
  // Note: marquee-left in animations.css is fixed to -50%. 
  // If we have 2 sets, it works. If more, we need a dynamic one or stick to 2.
  // For simplicity and performance, we'll ensure we have at least 2 sets and use -50% if repeatCount is 2.
  
  if (repeatCount === 2) {
    track.style.animation = `${animName} ${duration}s linear infinite`;
  } else {
    // Custom animation for more than 2 sets
    const keyframes = `
      @keyframes marquee-custom-${selector.replace('#','')} {
        0% { transform: translateX(0); }
        100% { transform: translateX(-${movePercentage}%); }
      }
    `;
    let styleTag = document.getElementById(`style-${selector.replace('#','')}`);
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = `style-${selector.replace('#','')}`;
      document.head.appendChild(styleTag);
    }
    styleTag.innerHTML = keyframes;
    track.style.animation = `marquee-custom-${selector.replace('#','')} ${duration}s linear infinite`;
  }

  /* Pause on hover */
  if (config.pauseOnHover) {
    const wrapper = track.closest('.marquee') || track.parentElement;
    wrapper?.addEventListener('mouseenter', () => {
      track.style.animationPlayState = 'paused';
    });
    wrapper?.addEventListener('mouseleave', () => {
      track.style.animationPlayState = 'running';
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const runInit = () => {
    initMarquee('#ticker-track', { speed: 50, direction: 'left', pauseOnHover: false });
    initMarquee('#industries-track', { speed: 38, direction: 'left', pauseOnHover: true });
    initMarquee('#logos-track', { speed: 30, direction: 'left', pauseOnHover: true });
  };

  // Run on load and resize
  window.addEventListener('load', runInit);
  
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(runInit, 250);
  });
});
