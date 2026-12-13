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

  function placeChainNode(chain, anchorIndex) {
    if (!chain || chain.length === 0) {
      return {
        items: [],
        leftDrop: null,
        rightDrop: null,
        bounds: { minX: -120, maxX: 120, minY: -60, maxY: 60 },
      };
    }

    const items = new Array(chain.length);
    const anchor = chain[anchorIndex];
    const anchorOrient = anchor.isDouble ? 'vertical' : 'horizontal';
    const anchorSize = tileSize(anchorOrient);

    items[anchorIndex] = {
      index: anchorIndex,
      node: anchor,
      orientation: anchorOrient,
      first: anchor.leftVal,
      second: anchor.rightVal,
      x: -anchorSize.w / 2,
      y: -anchorSize.h / 2,
      w: anchorSize.w,
      h: anchorSize.h,
    };

    // Walk right arm: anchorIndex + 1 .. chain.length - 1
    let rHeading = 'R';
    let rPrev = items[anchorIndex];
    let rEdgeX = rPrev.x + rPrev.w;
    let rCenterY = 0;

    for (let i = anchorIndex + 1; i < chain.length; i += 1) {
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

    // Walk left arm: anchorIndex - 1 .. 0
    let lHeading = 'L';
    let lPrev = items[anchorIndex];
    let lEdgeX = lPrev.x;
    let lCenterY = 0;

    for (let i = anchorIndex - 1; i >= 0; i -= 1) {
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

    const leftDrop =
      lHeading === 'L'
        ? { x: lEdgeX - GAP - 46, y: lCenterY - 20, w: 46, h: 40, side: 'left', pip: chain[0].leftVal }
        : { x: lEdgeX + GAP, y: lCenterY - 20, w: 46, h: 40, side: 'left', pip: chain[0].leftVal };

    const rightDrop =
      rHeading === 'R'
        ? { x: rEdgeX + GAP, y: rCenterY - 20, w: 46, h: 40, side: 'right', pip: chain[chain.length - 1].rightVal }
        : { x: rEdgeX - GAP - 46, y: rCenterY - 20, w: 46, h: 40, side: 'right', pip: chain[chain.length - 1].rightVal };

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

  function applyScale(arenaEl, stageEl, bounds) {
    const topInset = 42;
    const bottomInset = 16;
    const sideInset = 14;
    const availW = Math.max(180, arenaEl.clientWidth - sideInset * 2);
    const availH = Math.max(90, arenaEl.clientHeight - topInset - bottomInset);
    const boxW = Math.max(140, bounds.maxX - bounds.minX);
    const boxH = Math.max(80, bounds.maxY - bounds.minY);
    const scale = Math.min(1.06, availW / boxW, availH / boxH);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    stageEl.style.left = `${arenaEl.clientWidth / 2}px`;
    stageEl.style.top = `${topInset + availH / 2}px`;
    stageEl.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)}) translate(${-cx}px, ${-cy}px)`;
  }

  function renderBoard(arenaEl, chain, anchorIndex, options = {}) {
    if (!arenaEl) return;
    const {
      lastIndex = -1,
      showLeftDrop = false,
      showRightDrop = false,
      onDropClick = null,
      emptyLabel = 'Belum ada kartu di meja',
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

    const layout = placeChainNode(chain, anchorIndex);
    for (const item of layout.items) {
      const tileEl = renderTileElement(item.first, item.second, {
        orientation: item.orientation,
        isLast: item.index === lastIndex,
      });
      tileEl.style.position = 'absolute';
      tileEl.style.left = `${item.x}px`;
      tileEl.style.top = `${item.y}px`;
      stageEl.appendChild(tileEl);
    }

    const drops = [];
    if (showLeftDrop && layout.leftDrop) drops.push({ ...layout.leftDrop, label: `Kiri (${layout.leftDrop.pip})` });
    if (showRightDrop && layout.rightDrop) drops.push({ ...layout.rightDrop, label: `Kanan (${layout.rightDrop.pip})` });

    for (const drop of drops) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drop-zone';
      btn.style.left = `${drop.x}px`;
      btn.style.top = `${drop.y}px`;
      btn.style.width = `${drop.w}px`;
      btn.style.height = `${drop.h}px`;
      btn.textContent = `+ ${drop.pip}`;
      btn.setAttribute('aria-label', `Taruh kartu di ${drop.label}`);
      if (typeof onDropClick === 'function') {
        btn.addEventListener('click', () => onDropClick(drop.side));
      }
      stageEl.appendChild(btn);
    }

    applyScale(arenaEl, stageEl, layout.bounds);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (!lastRenderArgs) return;
      const { arenaEl, chain, anchorIndex } = lastRenderArgs;
      const stageEl = arenaEl && arenaEl.querySelector('.board-stage');
      if (stageEl && chain && chain.length > 0) {
        const layout = placeChainNode(chain, anchorIndex);
        applyScale(arenaEl, stageEl, layout.bounds);
      }
    });
  }

  const Board = {
    renderTileElement,
    placeChainNode,
    renderBoard,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Board = Board;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Board;
  }
})(typeof window !== 'undefined' ? window : globalThis);
