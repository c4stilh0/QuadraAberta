/**
 * QuadraAberta — Motor de Apresentação 16:9 (Sistemas Distribuídos e Mobile - UNA)
 * - Escala responsiva exata 16:9 (1600x900) sem scroll interno em qualquer tela/projetor
 * - Navegação por teclado: ← / →, PageUp / PageDown, Espaço, Home / End, 1-9 / 0
 * - Tela Cheia: tecla F ou botão no HUD
 * - Backup PDF Paisagem: tecla P ou Ctrl+P (@media print nativo 1600x900)
 */
(function () {
  'use strict';

  const STAGE_WIDTH = 1600;
  const STAGE_HEIGHT = 900;

  const slides = Array.from(document.querySelectorAll('.slide'));
  const totalSlides = slides.length;
  const counterEl = document.getElementById('slide-counter');
  const progressEl = document.getElementById('progress-bar');
  const dotsContainer = document.getElementById('slide-dots');
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const btnFullscreen = document.getElementById('btn-fullscreen');
  const btnPrint = document.getElementById('btn-print');
  const btnQr = document.getElementById('btn-qr');
  const btnExpandQr = document.getElementById('btn-expand-qr');
  const btnCloseQr = document.getElementById('btn-close-qr');
  const qrModal = document.getElementById('qr-modal');

  let currentIndex = 0;
  let touchStartX = null;
  let touchStartY = null;

  function renderIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function updateStageScale() {
    const scaleX = window.innerWidth / STAGE_WIDTH;
    const scaleY = window.innerHeight / STAGE_HEIGHT;
    const scale = Math.min(scaleX, scaleY);
    document.documentElement.style.setProperty('--deck-scale', scale.toFixed(5));
  }

  function buildSlideDots() {
    if (!dotsContainer) return;
    dotsContainer.innerHTML = '';
    slides.forEach((slide, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-dot-btn';
      const label = slide.getAttribute('aria-label') || `Slide ${idx + 1}`;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.addEventListener('click', () => goToSlide(idx));
      dotsContainer.appendChild(btn);
    });
  }

  function parseHashIndex() {
    const match = window.location.hash.match(/^#slide-(\d+)$/i);
    if (!match) return 0;
    const num = parseInt(match[1], 10);
    if (Number.isNaN(num) || num < 1 || num > totalSlides) return 0;
    return num - 1;
  }

  function goToSlide(index, updateHash = true) {
    const bounded = Math.max(0, Math.min(totalSlides - 1, index));
    currentIndex = bounded;

    slides.forEach((slide, idx) => {
      const isActive = idx === currentIndex;
      slide.classList.toggle('active', isActive);
      slide.setAttribute('aria-hidden', isActive ? 'false' : 'true');
    });

    if (counterEl) {
      const currentStr = String(currentIndex + 1).padStart(2, '0');
      const totalStr = String(totalSlides).padStart(2, '0');
      counterEl.textContent = `${currentStr} / ${totalStr}`;
    }

    if (progressEl) {
      const pct = ((currentIndex + 1) / totalSlides) * 100;
      progressEl.style.width = `${pct}%`;
    }

    if (dotsContainer) {
      const dots = dotsContainer.querySelectorAll('.hud-dot-btn');
      dots.forEach((dot, idx) => {
        dot.classList.toggle('active', idx === currentIndex);
        dot.setAttribute('aria-selected', idx === currentIndex ? 'true' : 'false');
      });
    }

    if (updateHash) {
      const targetHash = `#slide-${currentIndex + 1}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }

  function nextSlide() {
    if (currentIndex < totalSlides - 1) {
      goToSlide(currentIndex + 1);
    }
  }

  function prevSlide() {
    if (currentIndex > 0) {
      goToSlide(currentIndex - 1);
    }
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignora bloqueio de navegador caso não disparado por gesto direto
    }
  }

  function syncFullscreenButton() {
    if (!btnFullscreen) return;
    const isFs = Boolean(document.fullscreenElement);
    btnFullscreen.innerHTML = `<i data-lucide="${isFs ? 'minimize-2' : 'maximize-2'}" class="icon-xs"></i>`;
    renderIcons();
    updateStageScale();
  }

  function toggleQrModal(forceState) {
    if (!qrModal) return;
    const willOpen = typeof forceState === 'boolean' ? forceState : !qrModal.classList.contains('open');
    qrModal.classList.toggle('open', willOpen);
    qrModal.setAttribute('aria-hidden', willOpen ? 'false' : 'true');
  }

  function handleKeyDown(event) {
    // Ignora combinações com Ctrl, Alt ou Meta (preserva Ctrl+P, Ctrl+F, Alt+Tab, etc.)
    if (event.ctrlKey || event.altKey || event.metaKey) return;

    const tag = (event.target && event.target.tagName) ? event.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (event.key === 'Escape' && qrModal && qrModal.classList.contains('open')) {
      event.preventDefault();
      toggleQrModal(false);
      return;
    }

    switch (event.key) {
      case 'q':
      case 'Q':
        event.preventDefault();
        toggleQrModal();
        break;

      case 'ArrowRight':
      case 'ArrowDown':
      case 'PageDown':
      case ' ':
        event.preventDefault();
        nextSlide();
        break;

      case 'ArrowLeft':
      case 'ArrowUp':
      case 'PageUp':
      case 'Backspace':
        event.preventDefault();
        prevSlide();
        break;

      case 'Home':
        event.preventDefault();
        goToSlide(0);
        break;

      case 'End':
        event.preventDefault();
        goToSlide(totalSlides - 1);
        break;

      case 'f':
      case 'F':
        event.preventDefault();
        toggleFullscreen();
        break;

      case 'p':
      case 'P':
        event.preventDefault();
        window.print();
        break;

      default:
        if (/^[1-9]$/.test(event.key)) {
          const idx = parseInt(event.key, 10) - 1;
          if (idx < totalSlides) {
            event.preventDefault();
            goToSlide(idx);
          }
        } else if (event.key === '0' && totalSlides >= 10) {
          event.preventDefault();
          goToSlide(9);
        }
        break;
    }
  }

  // Suporte a swipe horizontal em telas touch
  function handleTouchStart(e) {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  }

  function handleTouchEnd(e) {
    if (touchStartX === null || touchStartY === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) nextSlide();
      else prevSlide();
    }
    touchStartX = null;
    touchStartY = null;
  }

  // Inicialização
  renderIcons();
  buildSlideDots();
  updateStageScale();
  goToSlide(parseHashIndex(), false);

  window.addEventListener('resize', updateStageScale);
  window.addEventListener('hashchange', () => goToSlide(parseHashIndex(), false));
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('touchstart', handleTouchStart, { passive: true });
  window.addEventListener('touchend', handleTouchEnd, { passive: true });
  document.addEventListener('fullscreenchange', syncFullscreenButton);

  window.addEventListener('beforeprint', () => {
    toggleQrModal(false);
    document.documentElement.style.setProperty('--deck-scale', '1');
  });
  window.addEventListener('afterprint', updateStageScale);

  if (btnPrev) btnPrev.addEventListener('click', prevSlide);
  if (btnNext) btnNext.addEventListener('click', nextSlide);
  if (btnFullscreen) btnFullscreen.addEventListener('click', toggleFullscreen);
  if (btnPrint) btnPrint.addEventListener('click', () => window.print());
  if (btnQr) btnQr.addEventListener('click', () => toggleQrModal());
  if (btnExpandQr) btnExpandQr.addEventListener('click', () => toggleQrModal(true));
  if (btnCloseQr) btnCloseQr.addEventListener('click', () => toggleQrModal(false));
  if (qrModal) {
    qrModal.addEventListener('click', (e) => {
      if (e.target === qrModal) toggleQrModal(false);
    });
  }
})();
