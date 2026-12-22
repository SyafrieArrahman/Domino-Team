(function (root) {
  'use strict';

  const LONG = 68;
  const SHORT = 34;
  const GAP = 4;
  const ARM_LIMIT = 205;

  const PIP_PATTERNS_V = {
    0: [],
    1: [5],
    2: [1, 9],
    3: [1, 5, 9],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 3, 4, 6, 7, 9],
  };

  const PIP_PATTERNS_H = {
    0: [],
    1: [5],
    2: [3, 7],
    3: [3, 5, 7],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 2, 3, 7, 8, 9],
  };

  function createHalf(value, orientation) {
    const half = document.createElement('div');
    half.className = 'domino-half';
    const map = orientation === 'horizontal' ? PIP_PATTERNS_H : PIP_PATTERNS_V;
    const activePips = map[value] || [];
    for (let pos = 1; pos <= 9; pos += 1) {
      const dot = document.createElement('span');
      dot.className = activePips.includes(pos) ? 'pip active' : 'pip';
      half.appendChild(dot);
    }
    return half;
  }

  function renderTileElement(a, b, options = {}) {
    const {
      orientation = 'vertical',
      playable = false,
      selected = false,
      disabled = false,
      compact = false,
      isLast = false,
      isLanding = false,
      isMandatory = false,
      interactive = false,
    } = options;

    const el = document.createElement(interactive ? 'button' : 'div');
    if (interactive) el.type = 'button';

    const classes = ['domino-tile', orientation];
    if (playable) classes.push('playable');
    if (selected) classes.push('selected');
    if (disabled) classes.push('disabled');
    if (compact) classes.push('compact');
    if (isLast) classes.push('last-played');
    if (isLanding) classes.push('tile-land');
    if (isMandatory) classes.push('mandatory-tile');
    el.className = classes.join(' ');
    el.setAttribute('aria-label', `Kartu ${a}-${b}`);

    const divider = document.createElement('div');
    divider.className = 'domino-divider';

    el.appendChild(createHalf(a, orientation));
    el.appendChild(divider);
    el.appendChild(createHalf(b, orientation));

    return el;
  }

  function tileSize(orientation) {
    return orientation === 'vertical'
      ? { w: SHORT, h: LONG }
      : { w: LONG, h: SHORT };
  }

  function computeGhostSlot(side, edgeX, centerY, heading, prevItem, pipVal, selectedTile) {
    const isDouble = Boolean(selectedTile && selectedTile.a === selectedTile.b);
    let orient = isDouble ? 'vertical' : 'horizontal';
    let { w, h } = tileSize(orient);
    let x;
    let y;

    if (side === 'left') {
      if (heading === 'L') {
        if (edgeX - GAP - w < -ARM_LIMIT) {
          orient = 'vertical';
          w = SHORT;
          h = LONG;
          x = prevItem.x;
          y = prevItem.y - GAP - LONG;
        } else {
          x = edgeX - GAP - w;
          y = centerY - h / 2;
        }
      } else if (edgeX + GAP + w > ARM_LIMIT) {
        orient = 'vertical';
        w = SHORT;
        h = LONG;
        x = prevItem.x + prevItem.w - SHORT;
        y = prevItem.y - GAP - LONG;
      } else {
        x = edgeX + GAP;
        y = centerY - h / 2;
      }
    } else if (heading === 'R') {
      if (edgeX + GAP + w > ARM_LIMIT) {
        orient = 'vertical';
        w = SHORT;
        h = LONG;
        x = prevItem.x + prevItem.w - SHORT;
        y = prevItem.y + prevItem.h + GAP;
      } else {
        x = edgeX + GAP;
        y = centerY - h / 2;
      }
    } else if (edgeX - GAP - w < -ARM_LIMIT) {
      orient = 'vertical';
      w = SHORT;
      h = LONG;
      x = prevItem.x;
      y = prevItem.y + prevItem.h + GAP;
    } else {
      x = edgeX - GAP - w;
      y = centerY - h / 2;
    }

    return { x, y, w, h, orientation: orient, side, pip: pipVal };
  }

  function placeChainNode(chain, anchorIndex, selectedTile = null) {
    if (!chain || chain.length === 0) {
      return {
        items: [],
        leftDrop: null,
        rightDrop: null,
        bounds: { minX: -120, maxX: 120, minY: -60, maxY: 60 },
      };
    }

    const safeAnchor = Math.max(0, Math.min(chain.length - 1, Number(anchorIndex) || 0));
    const items = new Array(chain.length);
    const anchor = chain[safeAnchor];
    const anchorOrient = anchor.isDouble ? 'vertical' : 'horizontal';
    const anchorSize = tileSize(anchorOrient);

    items[safeAnchor] = {
      index: safeAnchor,
      node: anchor,
      orientation: anchorOrient,
      first: anchor.leftVal,
      second: anchor.rightVal,
      x: -anchorSize.w / 2,
      y: -anchorSize.h / 2,
      w: anchorSize.w,
      h: anchorSize.h,
    };

    // Walk right arm: safeAnchor + 1 .. chain.length - 1
    let rHeading = 'R';
    let rPrev = items[safeAnchor];
    let rEdgeX = rPrev.x + rPrev.w;
    let rCenterY = 0;

    for (let i = safeAnchor + 1; i < chain.length; i += 1) {
      const node = chain[i];
      if (rHeading === 'R') {
        const orient = node.isDouble ? 'vertical' : 'horizontal';
        const { w, h } = tileSize(orient);
        if (rEdgeX + GAP + w > ARM_LIMIT) {
          const tx = rPrev.x + rPrev.w - SHORT;
          const ty = rPrev.y + rPrev.h + GAP;
          items[i] = {
            index: i,
            node,
            orientation: 'vertical',
            first: node.leftVal,
            second: node.rightVal,
            x: tx,
            y: ty,
            w: SHORT,
            h: LONG,
          };
          rHeading = 'L';
          rEdgeX = tx;
          rCenterY = ty + LONG - SHORT / 2;
        } else {
          const tx = rEdgeX + GAP;
          const ty = rCenterY - h / 2;
          items[i] = {
            index: i,
            node,
            orientation: orient,
            first: node.leftVal,
            second: node.rightVal,
            x: tx,
            y: ty,
            w,
            h,
          };
          rEdgeX = tx + w;
        }
      } else {
        const orient = node.isDouble ? 'vertical' : 'horizontal';
        const { w, h } = tileSize(orient);
        if (rEdgeX - GAP - w < -ARM_LIMIT) {
          const tx = rPrev.x;
          const ty = rPrev.y + rPrev.h + GAP;
          items[i] = {
            index: i,
            node,
            orientation: 'vertical',
            first: node.leftVal,
            second: node.rightVal,
            x: tx,
            y: ty,
            w: SHORT,
            h: LONG,
          };
          rHeading = 'R';
          rEdgeX = tx + SHORT;
          rCenterY = ty + LONG - SHORT / 2;
        } else {
          const tx = rEdgeX - GAP - w;
          const ty = rCenterY - h / 2;
          items[i] = {
            index: i,
            node,
            orientation: orient,
            first: node.rightVal,
            second: node.leftVal,
            x: tx,
            y: ty,
            w,
            h,
          };
          rEdgeX = tx;
        }
      }
      rPrev = items[i];
    }

    // Walk left arm: safeAnchor - 1 .. 0
    let lHeading = 'L';
    let lPrev = items[safeAnchor];
    let lEdgeX = lPrev.x;
    let lCenterY = 0;

    for (let i = safeAnchor - 1; i >= 0; i -= 1) {
      const node = chain[i];
      if (lHeading === 'L') {
        const orient = node.isDouble ? 'vertical' : 'horizontal';
        const { w, h } = tileSize(orient);
        if (lEdgeX - GAP - w < -ARM_LIMIT) {
          const tx = lPrev.x;
          const ty = lPrev.y - GAP - LONG;
          items[i] = {
            index: i,
            node,
            orientation: 'vertical',
            first: node.leftVal,
            second: node.rightVal,
            x: tx,
            y: ty,
            w: SHORT,
            h: LONG,
          };
          lHeading = 'R';
          lEdgeX = tx + SHORT;
          lCenterY = ty + SHORT / 2;
        } else {
          const tx = lEdgeX - GAP - w;
          const ty = lCenterY - h / 2;
          items[i] = {
            index: i,
            node,
            orientation: orient,
            first: node.leftVal,
            second: node.rightVal,
            x: tx,
            y: ty,
            w,
            h,
          };
          lEdgeX = tx;
        }
      } else {
        const orient = node.isDouble ? 'vertical' : 'horizontal';
        const { w, h } = tileSize(orient);
        if (lEdgeX + GAP + w > ARM_LIMIT) {
          const tx = lPrev.x + lPrev.w - SHORT;
          const ty = lPrev.y - GAP - LONG;
          items[i] = {
            index: i,
            node,
            orientation: 'vertical',
            first: node.leftVal,
            second: node.rightVal,
            x: tx,
            y: ty,
            w: SHORT,
            h: LONG,
          };
          lHeading = 'L';
          lEdgeX = tx;
          lCenterY = ty + SHORT / 2;
        } else {
          const tx = lEdgeX + GAP;
          const ty = lCenterY - h / 2;
          items[i] = {
            index: i,
            node,
            orientation: orient,
            first: node.rightVal,
            second: node.leftVal,
            x: tx,
            y: ty,
            w,
            h,
          };
          lEdgeX = tx + w;
        }
      }
      lPrev = items[i];
    }

    const leftDrop = computeGhostSlot(
      'left',
      lEdgeX,
      lCenterY,
      lHeading,
      lPrev,
      chain[0].leftVal,
      selectedTile
    );

    const rightDrop = computeGhostSlot(
      'right',
      rEdgeX,
      rCenterY,
      rHeading,
      rPrev,
      chain[chain.length - 1].rightVal,
      selectedTile
    );

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const expand = (rect) => {
      minX = Math.min(minX, rect.x);
      maxX = Math.max(maxX, rect.x + rect.w);
      minY = Math.min(minY, rect.y);
      maxY = Math.max(maxY, rect.y + rect.h);
    };

    items.forEach(expand);
    expand(leftDrop);
    expand(rightDrop);

    return { items, leftDrop, rightDrop, bounds: { minX, maxX, minY, maxY } };
  }

  let lastRenderArgs = null;
  let lastChainSignature = '';
  let userZoom = 1;
  let panX = 0;
  let panY = 0;
  let interactionsBound = false;

  function clampZoom(z) {
    return Math.min(1.85, Math.max(1, z));
  }

  function clampPan(arenaEl) {
    if (!arenaEl || userZoom <= 1.01) {
      panX = 0;
      panY = 0;
      return;
    }
    const maxX = Math.max(40, arenaEl.clientWidth * (userZoom - 1) * 0.55);
    const maxY = Math.max(30, arenaEl.clientHeight * (userZoom - 1) * 0.55);
    panX = Math.min(maxX, Math.max(-maxX, panX));
    panY = Math.min(maxY, Math.max(-maxY, panY));
  }

  function updateZoomButton(arenaEl, chainLen) {
    if (!arenaEl) return;
    let btn = arenaEl.querySelector('.board-zoom-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'board-zoom-btn';
      btn.setAttribute('aria-label', 'Perbesar atau reset zoom papan');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        userZoom = userZoom > 1.05 ? 1 : 1.45;
        if (userZoom === 1) {
          panX = 0;
          panY = 0;
        }
        reapplyCurrentScale();
      });
      arenaEl.appendChild(btn);
    }
    const show = chainLen >= 6 || userZoom > 1.05;
    btn.hidden = !show;
    btn.classList.toggle('is-zoomed', userZoom > 1.05);
    btn.textContent = userZoom > 1.05 ? `🔍 ${userZoom.toFixed(1)}×` : '🔍 Zoom';
  }

  function bindBoardInteractions(arenaEl) {
    if (!arenaEl || interactionsBound) return;
    interactionsBound = true;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origPanX = 0;
    let origPanY = 0;
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let lastTapAt = 0;

    arenaEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      if (userZoom > 1.05 && e.isPrimary) {
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        origPanX = panX;
        origPanY = panY;
        arenaEl.classList.add('is-panning');
      }
    });

    arenaEl.addEventListener('pointermove', (e) => {
      if (!dragging || !e.isPrimary) return;
      panX = origPanX + (e.clientX - startX);
      panY = origPanY + (e.clientY - startY);
      reapplyCurrentScale();
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      arenaEl.classList.remove('is-panning');
    };
    arenaEl.addEventListener('pointerup', endDrag);
    arenaEl.addEventListener('pointercancel', endDrag);
    arenaEl.addEventListener('pointerleave', endDrag);

    // Double-tap on board felt toggles zoom cleanly
    arenaEl.addEventListener('touchend', (e) => {
      if (e.touches.length > 0 || e.target.closest('button')) return;
      const now = Date.now();
      if (now - lastTapAt < 280 && lastRenderArgs && lastRenderArgs.chain && lastRenderArgs.chain.length >= 4) {
        userZoom = userZoom > 1.05 ? 1 : 1.45;
        if (userZoom === 1) {
          panX = 0;
          panY = 0;
        }
        reapplyCurrentScale();
        lastTapAt = 0;
      } else {
        lastTapAt = now;
      }
    }, { passive: true });

    // Two-finger pinch zoom on mobile touchscreens
    const touchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    arenaEl.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        dragging = false;
        pinchStartDist = touchDist(e.touches[0], e.touches[1]);
        pinchStartZoom = userZoom;
      }
    }, { passive: true });

    arenaEl.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && pinchStartDist > 10) {
        const ratio = touchDist(e.touches[0], e.touches[1]) / pinchStartDist;
        userZoom = clampZoom(pinchStartZoom * ratio);
        reapplyCurrentScale();
      }
    }, { passive: true });
  }

  function applyScale(arenaEl, stageEl, bounds) {
    const topInset = 32;
    const bottomInset = 10;
    const sideInset = 12;
    const availW = Math.max(180, arenaEl.clientWidth - sideInset * 2);
    const availH = Math.max(84, arenaEl.clientHeight - topInset - bottomInset);
    const boxW = Math.max(140, bounds.maxX - bounds.minX);
    const boxH = Math.max(80, bounds.maxY - bounds.minY);
    const fitScale = Math.min(1.06, availW / boxW, availH / boxH);
    const scale = fitScale * userZoom;
    clampPan(arenaEl);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    stageEl.style.left = `${arenaEl.clientWidth / 2 + panX}px`;
    stageEl.style.top = `${topInset + availH / 2 + panY}px`;
    stageEl.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)}) translate(${-cx}px, ${-cy}px)`;
    updateZoomButton(arenaEl, lastRenderArgs && lastRenderArgs.chain ? lastRenderArgs.chain.length : 0);
  }

  function reapplyCurrentScale() {
    if (!lastRenderArgs) return;
    const { arenaEl, chain, anchorIndex, options } = lastRenderArgs;
    const stageEl = arenaEl && arenaEl.querySelector('.board-stage');
    if (stageEl && chain && chain.length > 0) {
      const layout = placeChainNode(chain, anchorIndex, options && options.selectedTile);
      applyScale(arenaEl, stageEl, layout.bounds);
    }
  }

  function resetZoom() {
    userZoom = 1;
    panX = 0;
    panY = 0;
    reapplyCurrentScale();
  }

  function renderBoard(arenaEl, chain, anchorIndex, options = {}) {
    if (!arenaEl) return;
    bindBoardInteractions(arenaEl);
    const {
      lastIndex = -1,
      showLeftDrop = false,
      showRightDrop = false,
      showCenterDrop = false,
      selectedTile = null,
      onDropClick = null,
      emptyLabel = 'Belum ada kartu di meja',
      suppressLandAnim = false,
    } = options;

    lastRenderArgs = { arenaEl, chain, anchorIndex, options };
    let stageEl = arenaEl.querySelector('.board-stage');
    if (!stageEl) {
      stageEl = document.createElement('div');
      stageEl.className = 'board-stage';
      arenaEl.appendChild(stageEl);
    }
    stageEl.replaceChildren();

    const existingEmpty = arenaEl.querySelector('.board-empty');
    if (!chain || chain.length === 0) {
      lastChainSignature = '';
      userZoom = 1;
      panX = 0;
      panY = 0;
      updateZoomButton(arenaEl, 0);
      if (showCenterDrop) {
        if (existingEmpty) existingEmpty.remove();
        const isDouble = Boolean(selectedTile && selectedTile.a === selectedTile.b);
        const orient = isDouble ? 'vertical' : 'horizontal';
        const { w, h } = tileSize(orient);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `drop-zone ghost-slot center-slot ${orient}`;
        btn.dataset.side = 'center';
        btn.dataset.orientation = orient;
        btn.style.left = `${-w / 2}px`;
        btn.style.top = `${-h / 2}px`;
        btn.style.width = `${w}px`;
        btn.style.height = `${h}px`;
        btn.setAttribute('aria-label', 'Taruh kartu pembuka di tengah meja');
        const inner = document.createElement('span');
        inner.className = 'ghost-slot-inner';
        const pipTag = document.createElement('b');
        pipTag.className = 'ghost-slot-pip';
        pipTag.textContent = selectedTile ? `${selectedTile.a}|${selectedTile.b}` : '★';
        const sideTag = document.createElement('small');
        sideTag.className = 'ghost-slot-side';
        sideTag.textContent = 'MEJA';
        inner.append(pipTag, sideTag);
        btn.appendChild(inner);
        if (typeof onDropClick === 'function') {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onDropClick('center');
          });
        }
        stageEl.appendChild(btn);
        applyScale(arenaEl, stageEl, { minX: -110, maxX: 110, minY: -55, maxY: 55 });
        return;
      }
      let empty = existingEmpty;
      if (!empty) {
        empty = document.createElement('div');
        empty.className = 'board-empty';
        arenaEl.appendChild(empty);
      }
      empty.textContent = emptyLabel;
      stageEl.style.transform = 'translate(-50%, -50%)';
      return;
    }

    if (existingEmpty) existingEmpty.remove();

    const sig = chain.map((n) => n.id).join(',');
    const shouldAnimateLand = sig !== lastChainSignature && chain.length > 0;
    lastChainSignature = sig;

    const layout = placeChainNode(chain, anchorIndex, selectedTile);
    for (const item of layout.items) {
      const isLast = item.index === lastIndex;
      const tileEl = renderTileElement(item.first, item.second, {
        orientation: item.orientation,
        isLast,
        isLanding: isLast && shouldAnimateLand && !suppressLandAnim,
      });
      tileEl.dataset.tileId = item.node.id;
      tileEl.dataset.orientation = item.orientation;
      tileEl.dataset.firstVal = String(item.first);
      tileEl.dataset.secondVal = String(item.second);
      tileEl.style.position = 'absolute';
      tileEl.style.left = `${item.x}px`;
      tileEl.style.top = `${item.y}px`;
      stageEl.appendChild(tileEl);
    }

    const drops = [];
    if (showLeftDrop && layout.leftDrop) {
      drops.push({ ...layout.leftDrop, sideLabel: 'Kiri', label: `Kiri (${layout.leftDrop.pip})` });
    }
    if (showRightDrop && layout.rightDrop) {
      drops.push({ ...layout.rightDrop, sideLabel: 'Kanan', label: `Kanan (${layout.rightDrop.pip})` });
    }

    for (const drop of drops) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `drop-zone ghost-slot ${drop.orientation}`;
      btn.dataset.side = drop.side;
      btn.dataset.orientation = drop.orientation;
      btn.style.left = `${drop.x}px`;
      btn.style.top = `${drop.y}px`;
      btn.style.width = `${drop.w}px`;
      btn.style.height = `${drop.h}px`;
      btn.setAttribute('aria-label', `Taruh kartu di ${drop.label}`);

      const inner = document.createElement('span');
      inner.className = 'ghost-slot-inner';
      const pipTag = document.createElement('b');
      pipTag.className = 'ghost-slot-pip';
      pipTag.textContent = String(drop.pip);
      const sideTag = document.createElement('small');
      sideTag.className = 'ghost-slot-side';
      sideTag.textContent = drop.sideLabel;
      inner.append(pipTag, sideTag);
      btn.appendChild(inner);

      if (typeof onDropClick === 'function') {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          onDropClick(drop.side);
        });
      }
      stageEl.appendChild(btn);
    }

    applyScale(arenaEl, stageEl, layout.bounds);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      reapplyCurrentScale();
    });
  }

  const Board = {
    renderTileElement,
    placeChainNode,
    renderBoard,
    resetZoom,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Board = Board;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Board;
  }
})(typeof window !== 'undefined' ? window : globalThis);
