/**
 * QuadraAberta — Motor de Apresentação 16:9
 * - Escala responsiva automática para caber sem scroll em qualquer monitor/projetor
 * - Navegação por teclado (←, →, Espaço, PageUp/PageDown, Home/End)
 * - Suporte a Tela Cheia (Tecla F + Botão no rodapé)
 * - Suporte a gestos touch (swipe) e URL hash (#slide-X)
 */

(function () {
  const STAGE_WIDTH = 1600;
  const STAGE_HEIGHT = 900;

  const slides = Array.from(document.querySelectorAll('.slide'));
  const totalSlides = slides.length;
  const progressBar = document.getElementById('progressBar');
  const slideCounter = document.getElementById('slideCounter');
  const hudDots = document.getElementById('hudDots');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const root = document.documentElement;

  let currentIndex = 0;

  // Inicializa ícones Lucide quando carregado
  function initIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  // Escala proporcionalmente o palco 1600x900 para nunca gerar scroll vertical
  function updateStageScale() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.min(vw / STAGE_WIDTH, vh / STAGE_HEIGHT);
    root.style.setProperty('--stage-scale', scale.toFixed(4));
  }

  // Cria indicadores clicáveis no rodapé
  function buildDots() {
    if (!hudDots) return;
    hudDots.innerHTML = '';
    slides.forEach((_, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'hud-dot-btn';
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', `Ir para Slide ${idx + 1}`);
      dot.title = `Slide ${idx + 1}`;
      dot.addEventListener('click', () => goToSlide(idx));
      hudDots.appendChild(dot);
    });
  }

  // Navega para um slide específico
  function goToSlide(index, updateHash = true) {
    const clamped = Math.max(0, Math.min(totalSlides - 1, index));
    currentIndex = clamped;

    slides.forEach((slide, idx) => {
      const isActive = idx === currentIndex;
      slide.classList.toggle('active', isActive);
      slide.setAttribute('aria-hidden', String(!isActive));
    });

    // Atualiza cor de destaque ambiental do slide ativo
    const accent = slides[currentIndex].dataset.accent || 'emerald';
    document.body.setAttribute('data-accent', accent);

    // Barra de progresso e contador "Slide X / 10"
    const progressPercent = ((currentIndex + 1) / totalSlides) * 100;
    if (progressBar) {
      progressBar.style.width = `${progressPercent}%`;
    }
    if (slideCounter) {
      slideCounter.textContent = `Slide ${currentIndex + 1} / ${totalSlides}`;
    }

    // Atualiza dots e botões
    if (hudDots) {
      Array.from(hudDots.children).forEach((dot, idx) => {
        const active = idx === currentIndex;
        dot.classList.toggle('active', active);
        dot.setAttribute('aria-selected', String(active));
      });
    }
    if (prevBtn) prevBtn.disabled = currentIndex === 0;
    if (nextBtn) nextBtn.disabled = currentIndex === totalSlides - 1;

    if (updateHash) {
      history.replaceState(null, '', `#slide-${currentIndex + 1}`);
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

  // Alterna Tela Cheia (Tecla F ou botão)
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function updateFullscreenButton() {
    if (!fullscreenBtn) return;
    const isFull = Boolean(document.fullscreenElement);
    fullscreenBtn.innerHTML = `<i data-lucide="${isFull ? 'minimize-2' : 'maximize-2'}"></i>`;
    initIcons();
  }

  // Lê hash inicial se existir (#slide-3)
  function readInitialHash() {
    const match = window.location.hash.match(/^#slide-(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= 1 && num <= totalSlides) {
        return num - 1;
      }
    }
    return 0;
  }

  // Eventos de Teclado
  document.addEventListener('keydown', (event) => {
    // Ignora atalhos com Ctrl/Alt/Meta (ex.: Ctrl+P para imprimir PDF)
    if (event.ctrlKey || event.altKey || event.metaKey) return;

    const tag = (event.target && event.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    switch (event.key) {
      case 'ArrowRight':
      case 'PageDown':
        event.preventDefault();
        nextSlide();
        break;
      case ' ':
        // Se o foco estiver em um link ou botão, respeita ativação padrão exceto no palco geral
        if (tag !== 'A' && tag !== 'BUTTON') {
          event.preventDefault();
          if (event.shiftKey) {
            prevSlide();
          } else {
            nextSlide();
          }
        }
        break;
      case 'ArrowLeft':
      case 'PageUp':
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
      default:
        break;
    }
  });

  // Eventos de Clique nos Botões
  prevBtn?.addEventListener('click', prevSlide);
  nextBtn?.addEventListener('click', nextSlide);
  fullscreenBtn?.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    updateFullscreenButton();
    updateStageScale();
  });

  // Suporte a Swipe em Telas Touch
  let touchStartX = 0;
  let touchStartY = 0;

  document.addEventListener('touchstart', (e) => {
    if (e.changedTouches.length > 0) {
      touchStartX = e.changedTouches[0].screenX;
      touchStartY = e.changedTouches[0].screenY;
    }
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    if (e.changedTouches.length > 0) {
      const dx = e.changedTouches[0].screenX - touchStartX;
      const dy = e.changedTouches[0].screenY - touchStartY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) nextSlide();
        else prevSlide();
      }
    }
  }, { passive: true });

  window.addEventListener('resize', updateStageScale);
  window.addEventListener('hashchange', () => {
    goToSlide(readInitialHash(), false);
  });

  // Inicialização
  updateStageScale();
  buildDots();
  goToSlide(readInitialHash(), false);
  initIcons();
  window.addEventListener('load', initIcons);
})();
