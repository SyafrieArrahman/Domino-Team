(function (root) {
  'use strict';

  let canvas = null;
  let ctx = null;
  let particles = [];
  let rafId = null;

  function ensureCanvas() {
    if (canvas && ctx) return true;
    canvas = document.getElementById('fx');
    if (!canvas) return false;
    ctx = canvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    return Boolean(ctx);
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function prefersReducedMotion() {
    return Boolean(
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function spawnParticles(count, colors, originX, originY, spread) {
    if (prefersReducedMotion()) return;
    if (!ensureCanvas()) return;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.random() - 0.5) * spread - Math.PI / 2;
      const speed = 4 + Math.random() * 11;
      particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - Math.random() * 2,
        gravity: 0.25 + Math.random() * 0.14,
        drag: 0.985,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.26,
        life: 1,
        decay: 0.008 + Math.random() * 0.008,
      });
    }
    if (!rafId) tick();
  }

  function tick() {
    if (!ctx) {
      rafId = null;
      return;
    }
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    particles = particles.filter((p) => p.life > 0.02 && p.y < window.innerHeight + 40);
    for (const p of particles) {
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      p.life -= p.decay;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size * 0.55);
      ctx.restore();
    }
    if (particles.length > 0) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      rafId = null;
    }
  }

  function showPopup(text, variant) {
    const popup = document.createElement('div');
    popup.className = `fx-popup fx-${variant}`;
    popup.textContent = text;
    document.body.appendChild(popup);
    window.setTimeout(() => {
      popup.remove();
    }, 1500);
  }

  function triggerFlash() {
    if (prefersReducedMotion()) return;
    const flash = document.getElementById('flash');
    if (!flash) return;
    flash.classList.remove('active');
    void flash.offsetWidth;
    flash.classList.add('active');
  }

  function triggerShake() {
    if (prefersReducedMotion()) return;
    const shell = document.querySelector('.app-shell');
    if (!shell) return;
    shell.classList.remove('shake');
    void shell.offsetWidth;
    shell.classList.add('shake');
    window.setTimeout(() => shell.classList.remove('shake'), 520);
  }

  function triggerScoreFX(points, customLabel) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(points >= 3 ? [30, 40, 60] : points === 2 ? 24 : 12);
      } catch {
        // Ignore unsupported vibrate errors.
      }
    }

    const w = window.innerWidth;
    const h = window.innerHeight;

    if (points === 1) {
      showPopup(customLabel || '+1 BIASA', 'biasa');
      return;
    }

    if (points === 2) {
      showPopup(customLabel || '+2 CEKI!', 'ceki');
      spawnParticles(60, ['#ffe9a6', '#d8ae4e', '#f4ecd6', '#f0c869'], w * 0.5, h * 0.44, Math.PI * 1.4);
      return;
    }

    if (points >= 3) {
      showPopup(customLabel || '+3 POLO!', 'polo');
      triggerFlash();
      triggerShake();
      const rainbow = ['#ffe9a6', '#d8ae4e', '#f4ecd6', '#67e8b1', '#ff7d6b', '#ffd426'];
      spawnParticles(140, rainbow, w * 0.5, h * 0.45, Math.PI * 1.8);
      spawnParticles(60, rainbow, w * 0.12, h * 0.92, Math.PI * 0.7);
      spawnParticles(60, rainbow, w * 0.88, h * 0.92, Math.PI * 0.7);
    }
  }

  function triggerSetWinFX() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    triggerFlash();
    const gold = ['#ffe9a6', '#d8ae4e', '#f4ecd6', '#46d18d'];
    spawnParticles(110, gold, w * 0.25, h * 0.35, Math.PI * 1.5);
    spawnParticles(110, gold, w * 0.75, h * 0.35, Math.PI * 1.5);
  }

  function triggerFinisherSlamFX(cx, cy) {
    if (prefersReducedMotion()) return;
    const x = Number.isFinite(cx) ? cx : window.innerWidth * 0.5;
    const y = Number.isFinite(cy) ? cy : window.innerHeight * 0.48;
    triggerFlash();
    triggerShake();
    const sparks = ['#fff7d6', '#ffe9a6', '#ffd426', '#ff9f43', '#f4ecd6', '#ff6b4a'];
    spawnParticles(72, sparks, x, y, Math.PI * 1.95);
    spawnParticles(24, ['#ffffff', '#ffe9a6', '#ffd426'], x, y, Math.PI * 1.2);
  }

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.FX = {
    triggerScoreFX,
    triggerSetWinFX,
    triggerFinisherSlamFX,
  };
})(typeof window !== 'undefined' ? window : globalThis);
