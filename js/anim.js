(function (root) {
  'use strict';

  let animLayer = null;
  let dealSessionId = 0;
  let dealTimers = [];
  let dealingActive = false;

  function ensureLayer() {
    if (animLayer && document.body.contains(animLayer)) return animLayer;
    animLayer = document.getElementById('dominoAnimLayer');
    if (!animLayer) {
      animLayer = document.createElement('div');
      animLayer.id = 'dominoAnimLayer';
      animLayer.className = 'domino-anim-layer';
      animLayer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(animLayer);
    }
    return animLayer;
  }

  function clearDealTimers() {
    dealTimers.forEach((id) => window.clearTimeout(id));
    dealTimers = [];
  }

  function scheduleDealTimer(fn, ms, session) {
    const id = window.setTimeout(() => {
      if (session !== dealSessionId) return;
      fn();
    }, ms);
    dealTimers.push(id);
    return id;
  }

  function isDealing() {
    return dealingActive;
  }

  function cancelDeal() {
    dealSessionId += 1;
    clearDealTimers();
    dealingActive = false;
    if (animLayer) {
      animLayer.querySelectorAll('.deal-deck-tile, .deal-fly-tile').forEach((el) => el.remove());
    }
    const handEl = document.getElementById('humanHand');
    if (handEl) {
      handEl.classList.remove('is-dealing');
      handEl.querySelectorAll('.hand-tile-wrap').forEach((w) => {
        w.classList.remove('is-hidden-slot', 'is-face-down', 'is-flipping');
      });
    }
  }

  function createGoldBackTile(extraClass = '') {
    const el = document.createElement('div');
    el.className = `domino-back-tile ${extraClass}`.trim();
    el.innerHTML = '<span class="back-inner"><span class="back-emblem"></span></span>';
    return el;
  }

  function pulseCountBadge(countEl, nextVal) {
    if (!countEl) return;
    countEl.textContent = String(nextVal);
    countEl.classList.remove('count-pop');
    void countEl.offsetWidth;
    countEl.classList.add('count-pop');
  }

  /**
   * Capture bounding rects of current tiles in #humanHand keyed by tileId
   */
  function captureHandRects(handEl) {
    const map = new Map();
    if (!handEl) return map;
    handEl.querySelectorAll('[data-tile-id]').forEach((el) => {
      const id = el.dataset.tileId;
      if (id) map.set(id, el.getBoundingClientRect());
    });
    return map;
  }

  function prefersReducedMotion() {
    return Boolean(
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  /**
   * Smooth FLIP transition for tiles inside #humanHand using pre-captured rects
   */
  function playHandFLIP(handEl, prevRects, duration = 260) {
    if (prefersReducedMotion()) return;
    if (!handEl || !prevRects || prevRects.size === 0) return;
    const nodes = Array.from(handEl.querySelectorAll('[data-tile-id]'));
    nodes.forEach((el) => {
      const id = el.dataset.tileId;
      const first = prevRects.get(id);
      if (!first) return;
      const last = el.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

      if (typeof el.animate === 'function') {
        el.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: 'translate(0, 0)' },
          ],
          {
            duration,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    });
  }

  /**
   * 3-phase Higgs-style Dealing Animation:
   * 1) 28 gold-backed tiles cascade in a curved ribbon into the center deck bar
   * 2) Peel from right end, deal round-robin to East(3) -> North(2) -> West(1) -> South(0)
   * 3) Sequential 3D Y-axis wave flip left-to-right on South(0) hand
   */
  function playDealSequence({ arenaEl, handEl, sfx, onComplete }) {
    cancelDeal();
    if (!arenaEl || !handEl) {
      if (onComplete) onComplete();
      return;
    }

    if (prefersReducedMotion()) {
      [0, 1, 2, 3].forEach((v) => {
        const el = document.getElementById(`seat${v}Count`);
        if (el) el.textContent = '7';
      });
      handEl.classList.remove('is-dealing');
      handEl.querySelectorAll('.hand-tile-wrap').forEach((w) => {
        w.classList.remove('is-hidden-slot', 'is-face-down', 'is-flipping');
      });
      if (onComplete) onComplete();
      return;
    }

    const session = dealSessionId;
    dealingActive = true;
    const layer = ensureLayer();

    const arenaRect = arenaEl.getBoundingClientRect();
    if (arenaRect.width < 80 || arenaRect.height < 60) {
      dealingActive = false;
      if (onComplete) onComplete();
      return;
    }

    // Prepare 7 hand slots in face-down hidden state before landing
    handEl.classList.add('is-dealing');
    const handWraps = Array.from(handEl.querySelectorAll('.hand-tile-wrap'));
    handWraps.forEach((wrap) => {
      wrap.classList.add('is-face-down', 'is-hidden-slot');
    });

    // Reset visible seat counters to 0 for live deal count-up
    const seatCounts = [0, 0, 0, 0];
    const countEls = [0, 1, 2, 3].map((v) => document.getElementById(`seat${v}Count`));
    countEls.forEach((el) => {
      if (el) el.textContent = '0';
    });

    // Target rects for opponent seats (1: West, 2: North, 3: East)
    const getSeatTarget = (visualSeat) => {
      const seatEl = document.getElementById(`seat${visualSeat}`);
      const avatarEl = seatEl && seatEl.querySelector('.seat-avatar');
      const r = (avatarEl || seatEl || arenaEl).getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height };
    };

    // Layout 28 tiles horizontally in center of arena
    const TOTAL = 28;
    const availW = Math.min(arenaRect.width - 28, 430);
    const tileW = Math.max(11, Math.min(20, Math.floor(availW / 24)));
    const tileH = Math.round(tileW * 2.05);
    const stepX = Math.max(8, Math.min(tileW * 0.78, (availW - tileW) / (TOTAL - 1)));
    const rowW = tileW + stepX * (TOTAL - 1);
    const startX = arenaRect.left + (arenaRect.width - rowW) / 2;
    const baseY = arenaRect.top + arenaRect.height * 0.48 - tileH / 2;

    const deckEls = [];
    for (let i = 0; i < TOTAL; i += 1) {
      const tile = createGoldBackTile('deal-deck-tile');
      const finalX = startX + i * stepX;
      tile.style.width = `${tileW}px`;
      tile.style.height = `${tileH}px`;
      tile.style.left = `${finalX}px`;
      tile.style.top = `${baseY}px`;
      tile.style.zIndex = String(10 + i);
      layer.appendChild(tile);
      deckEls.push({ el: tile, x: finalX, y: baseY });

      // Curved ribbon waterfall entry from upper-left
      const arcOffsetX = -65 - (TOTAL - i) * 2.2;
      const arcOffsetY = -58 - Math.sin((i / TOTAL) * Math.PI) * 34;
      const tiltDeg = -18 + (i / TOTAL) * 14;
      if (typeof tile.animate === 'function') {
        tile.animate(
          [
            {
              opacity: 0,
              transform: `translate(${arcOffsetX}px, ${arcOffsetY}px) rotate(${tiltDeg}deg) scale(0.86)`,
            },
            {
              opacity: 1,
              transform: `translate(${arcOffsetX * 0.22}px, ${arcOffsetY * 0.24}px) rotate(${tiltDeg * 0.25}deg) scale(1.03)`,
              offset: 0.65,
            },
            {
              opacity: 1,
              transform: 'translate(0, 0) rotate(0deg) scale(1)',
            },
          ],
          {
            duration: 260,
            delay: i * 11,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'both',
          }
        );
      }
    }

    if (sfx && typeof sfx.playTileShuffle === 'function') {
      sfx.playTileShuffle();
    }

    // Phase 2: Deal round-robin from right end (index 27 -> 0)
    // Order matches reference video: East (3) -> North (2) -> West (1) -> South (0)
    const DEAL_START_MS = 450;
    const DEAL_STEP_MS = 38;
    const FLIGHT_MS = 210;
    const seatOrder = [3, 2, 1, 0];
    let southLandedIdx = 0;

    for (let step = 0; step < TOTAL; step += 1) {
      const deckIdx = TOTAL - 1 - step;
      const targetVisualSeat = seatOrder[step % 4];
      const targetSouthSlot = targetVisualSeat === 0 ? southLandedIdx++ : -1;

      scheduleDealTimer(() => {
        const deckItem = deckEls[deckIdx];
        if (!deckItem || !deckItem.el.parentNode) return;
        const flying = deckItem.el;
        flying.classList.remove('deal-deck-tile');
        flying.classList.add('deal-fly-tile');
        flying.style.zIndex = String(60 + step);

        let destX = deckItem.x;
        let destY = deckItem.y;
        let endScaleX = 0.6;
        let endScaleY = 0.6;
        let endOpacity = 0.2;
        let arcLift = -22;

        if (targetVisualSeat === 0) {
          const slotWrap = handWraps[targetSouthSlot];
          if (slotWrap) {
            const sr = slotWrap.getBoundingClientRect();
            destX = sr.left + (sr.width - tileW) / 2;
            destY = sr.top + (sr.height - tileH) / 2;
            endScaleX = sr.width / tileW;
            endScaleY = sr.height / tileH;
            endOpacity = 1;
            arcLift = -16;
          } else {
            const hr = handEl.getBoundingClientRect();
            destX = hr.left + hr.width / 2;
            destY = hr.top + hr.height / 2;
          }
        } else {
          const st = getSeatTarget(targetVisualSeat);
          destX = st.cx - tileW / 2;
          destY = st.cy - tileH / 2;
          endScaleX = 0.55;
          endScaleY = 0.55;
          endOpacity = 0.15;
        }

        const dx = destX - deckItem.x;
        const dy = destY - deckItem.y;
        const midX = dx * 0.5;
        const midY = dy * 0.5 + arcLift;

        if (sfx && typeof sfx.playCardDealTick === 'function' && step % 2 === 0) {
          sfx.playCardDealTick(step);
        }

        if (typeof flying.animate === 'function') {
          const anim = flying.animate(
            [
              { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
              {
                transform: `translate(${midX}px, ${midY}px) scale(${(1 + endScaleX) * 0.52}, ${(1 + endScaleY) * 0.52})`,
                opacity: 1,
                offset: 0.55,
              },
              {
                transform: `translate(${dx}px, ${dy}px) scale(${endScaleX}, ${endScaleY})`,
                opacity: endOpacity,
              },
            ],
            {
              duration: FLIGHT_MS,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'forwards',
            }
          );
          anim.onfinish = () => {
            flying.remove();
            if (session !== dealSessionId) return;
            seatCounts[targetVisualSeat] += 1;
            pulseCountBadge(countEls[targetVisualSeat], seatCounts[targetVisualSeat]);
            if (targetVisualSeat === 0 && handWraps[targetSouthSlot]) {
              handWraps[targetSouthSlot].classList.remove('is-hidden-slot');
              handWraps[targetSouthSlot].classList.add('slot-landed');
            }
          };
        } else {
          flying.remove();
          seatCounts[targetVisualSeat] += 1;
          pulseCountBadge(countEls[targetVisualSeat], seatCounts[targetVisualSeat]);
          if (targetVisualSeat === 0 && handWraps[targetSouthSlot]) {
            handWraps[targetSouthSlot].classList.remove('is-hidden-slot');
          }
        }
      }, DEAL_START_MS + step * DEAL_STEP_MS, session);
    }

    // Phase 3: Sequential 3D Wave Flip (left to right) on Kamu's 7 tiles
    const FLIP_START_MS = DEAL_START_MS + TOTAL * DEAL_STEP_MS + FLIGHT_MS + 35;
    const FLIP_STAGGER_MS = 58;
    const FLIP_DURATION_MS = 320;

    handWraps.forEach((wrap, idx) => {
      scheduleDealTimer(() => {
        wrap.classList.remove('is-hidden-slot');
        wrap.classList.add('is-flipping');
        wrap.classList.remove('is-face-down');
        if (sfx && typeof sfx.playCardFlip === 'function') {
          sfx.playCardFlip(idx);
        }
      }, FLIP_START_MS + idx * FLIP_STAGGER_MS, session);
    });

    // Phase 4: Complete & clean up
    const FINISH_MS = FLIP_START_MS + Math.max(1, handWraps.length) * FLIP_STAGGER_MS + FLIP_DURATION_MS + 40;
    scheduleDealTimer(() => {
      dealingActive = false;
      handEl.classList.remove('is-dealing');
      handWraps.forEach((w) => w.classList.remove('is-flipping', 'is-face-down', 'is-hidden-slot', 'slot-landed'));
      if (onComplete) onComplete();
    }, FINISH_MS, session);
  }

  let boardShakeTimer = null;

  function triggerBoardSlamShake(slamTier) {
    const arenaEl = document.getElementById('boardArena');
    if (!arenaEl) return;
    arenaEl.classList.remove('slam-shake', 'slam-shake-heavy', 'slam-shake-epic');
    void arenaEl.offsetWidth;
    const cls = slamTier >= 2 ? 'slam-shake-epic' : slamTier >= 1 ? 'slam-shake-heavy' : 'slam-shake';
    arenaEl.classList.add(cls);
    window.clearTimeout(boardShakeTimer);
    boardShakeTimer = window.setTimeout(() => {
      arenaEl.classList.remove('slam-shake', 'slam-shake-heavy', 'slam-shake-epic');
      boardShakeTimer = null;
    }, slamTier >= 2 ? 480 : slamTier >= 1 ? 250 : 190);
  }

  function spawnSlamImpactFX(layer, cx, cy, slamTier) {
    // Epic finishing card: warm golden flash disc + 12 radial starburst spikes + triple shockwaves
    if (slamTier >= 2) {
      const flashDisc = document.createElement('div');
      flashDisc.className = 'slam-flash-burst';
      flashDisc.style.left = `${cx}px`;
      flashDisc.style.top = `${cy}px`;
      layer.appendChild(flashDisc);
      window.setTimeout(() => flashDisc.remove(), 520);

      const rayCount = 12;
      for (let r = 0; r < rayCount; r += 1) {
        const ray = document.createElement('span');
        ray.className = 'slam-ray';
        const deg = (360 / rayCount) * r + (Math.random() - 0.5) * 10;
        const len = 36 + (r % 2) * 20 + Math.round(Math.random() * 14);
        ray.style.left = `${cx}px`;
        ray.style.top = `${cy}px`;
        ray.style.width = `${len}px`;
        layer.appendChild(ray);
        if (typeof ray.animate === 'function') {
          const anim = ray.animate(
            [
              { opacity: 0.98, transform: `translate(0, -50%) rotate(${deg}deg) translateX(10px) scaleX(0.35)` },
              { opacity: 0.9, transform: `translate(0, -50%) rotate(${deg}deg) translateX(42px) scaleX(1.15)`, offset: 0.4 },
              { opacity: 0, transform: `translate(0, -50%) rotate(${deg}deg) translateX(88px) scaleX(0.2)` },
            ],
            { duration: 380 + (r % 3) * 45, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
          );
          anim.onfinish = () => ray.remove();
          anim.oncancel = () => ray.remove();
          window.setTimeout(() => ray.remove(), 560);
        } else {
          ray.remove();
        }
      }
    }

    const primary = document.createElement('div');
    primary.className = `tile-impact-ring${slamTier >= 1 ? ' is-double' : ''}${slamTier >= 2 ? ' is-heavy is-finisher' : ''}`;
    primary.style.left = `${cx}px`;
    primary.style.top = `${cy}px`;
    layer.appendChild(primary);
    window.setTimeout(() => primary.remove(), slamTier >= 2 ? 620 : 460);

    // Secondary delayed shockwave ring for punchy table slam feel
    const secondary = document.createElement('div');
    secondary.className = `tile-impact-ring is-secondary${slamTier >= 1 ? ' is-double' : ''}${slamTier >= 2 ? ' is-heavy is-finisher' : ''}`;
    secondary.style.left = `${cx}px`;
    secondary.style.top = `${cy}px`;
    layer.appendChild(secondary);
    window.setTimeout(() => secondary.remove(), slamTier >= 2 ? 720 : 560);

    // Tertiary mega shockwave ring exclusively on finishing card slam
    if (slamTier >= 2) {
      const tertiary = document.createElement('div');
      tertiary.className = 'tile-impact-ring is-tertiary is-finisher';
      tertiary.style.left = `${cx}px`;
      tertiary.style.top = `${cy}px`;
      layer.appendChild(tertiary);
      window.setTimeout(() => tertiary.remove(), 840);
    }

    // Felt dust & golden sparks radiating from impact point
    const dustCount = slamTier >= 2 ? 28 : slamTier >= 1 ? 10 : 6;
    const baseDist = slamTier >= 2 ? 96 : slamTier >= 1 ? 42 : 30;
    for (let i = 0; i < dustCount; i += 1) {
      const dot = document.createElement('span');
      const isGold = slamTier >= 1 && (slamTier >= 2 ? i % 3 !== 0 : i % 3 === 0);
      dot.className = `slam-dust${isGold ? ' is-gold' : ''}`;
      const size = slamTier >= 2
        ? (isGold ? 5 + (i % 4) : 3.5 + (i % 3))
        : (isGold ? 4 + (i % 3) : 3 + (i % 2) * 1.5);
      dot.style.width = `${size}px`;
      dot.style.height = `${size}px`;
      dot.style.left = `${cx - size / 2}px`;
      dot.style.top = `${cy - size / 2}px`;
      layer.appendChild(dot);

      const angle = (Math.PI * 2 * i) / dustCount + (Math.random() - 0.5) * 0.42;
      const dist = baseDist * (0.55 + Math.random() * 0.78);
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist * 0.82 - (Math.random() * (slamTier >= 2 ? 14 : 5));
      const dur = slamTier >= 2 ? 420 + Math.round(Math.random() * 240) : 260 + Math.round(Math.random() * 140);

      if (typeof dot.animate === 'function') {
        const anim = dot.animate(
          [
            { opacity: isGold ? 1 : 0.78, transform: 'translate(0, 0) scale(1.25)' },
            { opacity: 0, transform: `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(0.2)` },
          ],
          { duration: dur, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
        );
        anim.onfinish = () => dot.remove();
        anim.oncancel = () => dot.remove();
        window.setTimeout(() => dot.remove(), dur + 60);
      } else {
        dot.remove();
      }
    }
  }

  function jostleNearbyTiles(targetTileEl, cx, cy, slamTier) {
    const stage = targetTileEl && targetTileEl.closest('.board-stage');
    if (!stage) return;
    const maxDist = slamTier >= 2 ? 520 : slamTier >= 1 ? 260 : 210;
    const maxPush = slamTier >= 2 ? 11.5 : slamTier >= 1 ? 3.8 : 2.2;
    const maxRot = slamTier >= 2 ? 11 : slamTier >= 1 ? 3.2 : 1.8;

    const tiles = stage.querySelectorAll('.domino-tile');
    tiles.forEach((el) => {
      if (el === targetTileEl || typeof el.animate !== 'function') return;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width / 2;
      const ey = r.top + r.height / 2;
      const dx = ex - cx;
      const dy = ey - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 4 || dist > maxDist) return;

      const factor = Math.pow(1 - dist / maxDist, slamTier >= 2 ? 1.1 : 1.35);
      const nx = dx / dist;
      const ny = dy / dist;
      const px = nx * maxPush * factor;
      const py = (ny * maxPush - (slamTier >= 2 ? 3.5 : 1.2)) * factor;
      const rot = (dx >= 0 ? 1 : -1) * maxRot * factor;
      const delay = Math.min(slamTier >= 2 ? 115 : 70, Math.round(dist * 0.17));

      el.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg)' },
          { transform: `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`, offset: 0.28 },
          { transform: `translate(${(-px * 0.42).toFixed(1)}px, ${(-py * 0.34).toFixed(1)}px) rotate(${(-rot * 0.42).toFixed(2)}deg)`, offset: 0.62 },
          { transform: `translate(${(px * 0.16).toFixed(1)}px, ${(py * 0.12).toFixed(1)}px) rotate(${(rot * 0.14).toFixed(2)}deg)`, offset: 0.82 },
          { transform: 'translate(0, 0) rotate(0deg)' },
        ],
        {
          duration: slamTier >= 2 ? 380 : slamTier >= 1 ? 250 : 200,
          delay,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }
      );
    });
  }

  /**
   * Whip-slam tile flight + exact pip-preserving 90°/180° rotation
   * from hand tile (or opponent seat) onto exact board slot, with impact FX.
   */
  function animateTilePlayFlight({
    a,
    b,
    handA,
    handB,
    fromRect,
    targetTileEl,
    targetOrientation = 'horizontal',
    isDouble = false,
    isOpening = false,
    isFinishing = false,
    fromHumanHand = false,
    onImpact,
  }) {
    if (!fromRect || !targetTileEl || prefersReducedMotion()) {
      if (onImpact) onImpact();
      return;
    }

    const toRect = targetTileEl.getBoundingClientRect();
    if (toRect.width < 8 || toRect.height < 8) {
      if (onImpact) onImpact();
      return;
    }

    const Board = root.DominoApp && root.DominoApp.Board;
    if (!Board || typeof Board.renderTileElement !== 'function') {
      if (onImpact) onImpact();
      return;
    }

    const slamTier = isFinishing ? 2 : (isDouble || isOpening ? 1 : 0);
    const layer = ensureLayer();
    // Hide real board tile until flight clone lands
    targetTileEl.style.opacity = '0';
    targetTileEl.classList.remove('tile-land', 'is-heavy', 'is-finisher');

    // Natural board tile dimensions (keeps pips razor-sharp via transform scale!)
    const natW = targetOrientation === 'horizontal' ? 68 : 34;
    const natH = targetOrientation === 'horizontal' ? 34 : 68;
    const endScale = Math.max(0.45, Math.min(1.6, toRect.width / natW));

    // Create flying clone at natural board tile size centered on destination
    const clone = Board.renderTileElement(a, b, {
      orientation: targetOrientation,
      isLast: true,
    });
    clone.classList.add('play-flight-tile');
    if (slamTier >= 2) clone.classList.add('is-finisher-flight');
    clone.style.position = 'fixed';
    clone.style.margin = '0';
    clone.style.width = `${natW}px`;
    clone.style.height = `${natH}px`;

    const fromCx = fromRect.left + fromRect.width / 2;
    const fromCy = fromRect.top + fromRect.height / 2;
    const toCx = toRect.left + toRect.width / 2;
    const toCy = toRect.top + toRect.height / 2;
    clone.style.left = `${toCx - natW / 2}px`;
    clone.style.top = `${toCy - natH / 2}px`;
    clone.style.zIndex = slamTier >= 2 ? '92' : '78';

    const dx = fromCx - toCx;
    const dy = fromCy - toCy;
    const dist = Math.hypot(dx, dy);
    const arcLift = slamTier >= 2
      ? Math.min(130, Math.max(76, dist * 0.28 + 48))
      : Math.min(72, Math.max(28, dist * 0.19)) + (slamTier * 10);
    const dropHeight = slamTier >= 2
      ? Math.min(98, Math.max(72, 78 + dist * 0.05))
      : Math.min(48, Math.max(26, 28 + slamTier * 9));

    // Match visual start size to the exact hand tile / avatar rect
    const startRefLen = targetOrientation === 'horizontal' ? fromRect.height : fromRect.width;
    const startScale = Math.max(0.68, Math.min(1.65, startRefLen / natW));
    const apexScale = slamTier >= 2
      ? Math.min(2.05, Math.max(startScale * 1.38, endScale * 1.72))
      : Math.max(startScale * (1.08 + slamTier * 0.04), endScale * (1.3 + slamTier * 0.08));

    // Compute exact starting rotation so top/bottom pips match hand tile at t=0
    let startRot = 0;
    if (targetOrientation === 'horizontal') {
      if (fromHumanHand && handA !== undefined && handB !== undefined) {
        // On a horizontal [a | b] tile: +90deg puts `a` on TOP & `b` on BOTTOM; -90deg puts `b` on TOP & `a` on BOTTOM
        startRot = a === handA && b === handB ? 90 : -90;
      } else {
        startRot = dx >= 0 ? -78 : 78;
      }
    } else if (fromHumanHand && handA !== undefined && handB !== undefined && a === handB && b === handA && a !== b) {
      startRot = 180;
    } else {
      startRot = dx >= 0 ? -18 : 18;
    }

    layer.appendChild(clone);

    // Snappy wind-up -> hang -> hard slam drop duration (longer dramatic poise for final card!)
    const duration = slamTier >= 2
      ? Math.min(680, Math.max(590, Math.round(540 + dist * 0.26)))
      : Math.min(420, Math.max(305, Math.round(268 + dist * 0.25 + slamTier * 18)));

    let landed = false;
    const finishLanding = () => {
      if (landed) return;
      landed = true;
      clone.remove();
      targetTileEl.style.opacity = '';
      targetTileEl.classList.remove('tile-land', 'is-heavy', 'is-finisher');
      void targetTileEl.offsetWidth;
      targetTileEl.classList.add('tile-land');
      if (slamTier >= 2) {
        targetTileEl.classList.add('is-finisher');
      } else if (slamTier >= 1) {
        targetTileEl.classList.add('is-heavy');
      }

      triggerBoardSlamShake(slamTier);
      spawnSlamImpactFX(layer, toCx, toCy, slamTier);
      jostleNearbyTiles(targetTileEl, toCx, toCy, slamTier);
      if (slamTier >= 2 && root.DominoApp && root.DominoApp.FX && typeof root.DominoApp.FX.triggerFinisherSlamFX === 'function') {
        root.DominoApp.FX.triggerFinisherSlamFX(toCx, toCy);
      }

      if (onImpact) onImpact({ cx: toCx, cy: toCy, slamTier, isFinishing });
    };

    if (typeof clone.animate === 'function') {
      const keyframes = slamTier >= 2
        ? [
            {
              transform: `translate(${dx}px, ${dy}px) rotate(${startRot}deg) scale(${startScale.toFixed(3)})`,
              boxShadow: '0 0 0 3px rgba(255, 224, 122, 0.9), 0 14px 26px rgba(0,0,0,0.56)',
              easing: 'cubic-bezier(0.18, 0.88, 0.28, 1)',
            },
            {
              transform: `translate(${(dx * 0.34).toFixed(1)}px, ${(dy * 0.34 - arcLift).toFixed(1)}px) rotate(${(startRot * 0.32).toFixed(1)}deg) scale(${apexScale.toFixed(3)})`,
              boxShadow: '0 0 0 4px rgba(255, 232, 138, 0.98), 0 0 28px rgba(255, 196, 54, 0.85), 0 36px 56px rgba(0,0,0,0.68)',
              offset: 0.44,
              easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
            },
            {
              // Dramatic poised cock-back hang directly above the target slot
              transform: `translate(${(dx * 0.02).toFixed(1)}px, ${(-dropHeight * 1.14).toFixed(1)}px) rotate(${(dx >= 0 ? -9 : 9)}deg) scale(${(apexScale * 1.12).toFixed(3)})`,
              boxShadow: '0 0 0 5px rgba(255, 244, 184, 1), 0 0 44px rgba(255, 184, 36, 0.95), 0 46px 68px rgba(0,0,0,0.74)',
              offset: 0.72,
              easing: 'cubic-bezier(0.82, 0, 0.95, 0.15)',
            },
            {
              // Lightning-fast heavy slam smash onto the felt!
              transform: `translate(0, 4px) rotate(0deg) scale(${(endScale * 0.84).toFixed(3)})`,
              boxShadow: '0 2px 6px rgba(0,0,0,0.88), 0 0 0 6px rgba(255, 240, 168, 1), 0 0 36px rgba(255, 196, 54, 0.95)',
            },
          ]
        : [
            {
              transform: `translate(${dx}px, ${dy}px) rotate(${startRot}deg) scale(${startScale.toFixed(3)})`,
              boxShadow: '0 0 0 2px rgba(255, 233, 166, 0.8), 0 12px 22px rgba(0,0,0,0.52)',
              easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
            },
            {
              transform: `translate(${(dx * 0.42).toFixed(1)}px, ${(dy * 0.42 - arcLift).toFixed(1)}px) rotate(${(startRot * 0.38).toFixed(1)}deg) scale(${apexScale.toFixed(3)})`,
              boxShadow: '0 0 0 3px rgba(255, 233, 166, 0.92), 0 28px 42px rgba(0,0,0,0.62)',
              offset: 0.42,
              easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            },
            {
              // Brief poised wind-up directly above landing spot before whipping down
              transform: `translate(${(dx * 0.04).toFixed(1)}px, ${-dropHeight}px) rotate(${(startRot * 0.06).toFixed(1)}deg) scale(${(apexScale * 1.04).toFixed(3)})`,
              boxShadow: `0 0 0 ${slamTier >= 1 ? 4 : 3}px rgba(255, 233, 166, 0.95), 0 34px 48px rgba(0,0,0,0.66)`,
              offset: 0.66,
              easing: 'cubic-bezier(0.7, 0, 0.84, 0)',
            },
            {
              // Hard downward slam impact
              transform: `translate(0, 2px) rotate(0deg) scale(${(endScale * (slamTier >= 1 ? 0.93 : 0.95)).toFixed(3)})`,
              boxShadow: '0 1px 3px rgba(0,0,0,0.72), 0 0 0 3px rgba(255, 233, 166, 0.85)',
            },
          ];
      const anim = clone.animate(keyframes, {
        duration,
        fill: 'forwards',
      });
      anim.onfinish = finishLanding;
      anim.oncancel = finishLanding;
    } else {
      finishLanding();
    }
  }

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Anim = {
    isDealing,
    cancelDeal,
    captureHandRects,
    playHandFLIP,
    playDealSequence,
    animateTilePlayFlight,
  };
})(typeof window !== 'undefined' ? window : globalThis);
