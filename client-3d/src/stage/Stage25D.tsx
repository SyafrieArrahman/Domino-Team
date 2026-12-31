import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Board } from '../game/core';
import type {
  ArenaId,
  CameraViewMode,
  ChainNode,
  CharacterAnimState,
  DominoTile,
} from '../game/types';
import {
  AmbientMotes,
  ComicCallout,
  ImpactBurst,
  type ComicCalloutEvent,
  type ImpactBurstEvent,
} from './ComicVfx';
import {
  IconChevronLeft,
  IconChevronRight,
  IconCup,
  IconDominoMark,
} from '../ui/Icons';
import { DominoBack2D, DominoTile2D } from './DominoTile2D';
import { FbxCharacterTest } from './FbxCharacterTest';

interface Stage25DProps {
  arena: ArenaId;
  chain: ChainNode[];
  anchorIndex: number;
  selectedTile: DominoTile | null;
  lastPlayedTileId: string | null;
  showLeftDrop: boolean;
  showRightDrop: boolean;
  showCenterDrop: boolean;
  myHand: DominoTile[];
  isHumanTurn: boolean;
  legalTileIds: Set<string>;
  selectedTileId: string | null;
  handCounts: [number, number, number, number];
  activeTurnVisual: number;
  isPlaying: boolean;
  animStates: Record<number, CharacterAnimState>;
  cameraMode: CameraViewMode;
  slamPulse: number;
  slamIsHeavy: boolean;
  burstKind: ImpactBurstEvent['kind'];
  callout: ComicCalloutEvent | null;
  onTileClick: (tile: DominoTile) => void;
  onDropClick: (side: 'left' | 'right' | 'center') => void;
  onReorderHand: (fromIndex: number, toIndex: number) => void;
  onDragPlay: (tile: DominoTile, preferSide: 'left' | 'right' | 'ask') => void;
}

const MAX_BOARD_DISPLAY_W = 540;
const MAX_BOARD_DISPLAY_H = 260;

function OpponentStandingRow({ count, side }: { count: number; side: 'left' | 'top' | 'right' }) {
  const n = Math.min(7, Math.max(0, count));
  if (n === 0) return null;
  return (
    <div className={`opp-stand-row row-${side}`} aria-hidden="true">
      <span className="opp-row-shadow" />
      <div className="opp-row-tiles">
        {Array.from({ length: n }).map((_, i) => (
          <div key={i} className="opp-stand-tile">
            <DominoBack2D className="opp-stand-back" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Stage25D({
  arena,
  chain,
  anchorIndex,
  selectedTile,
  lastPlayedTileId,
  showLeftDrop,
  showRightDrop,
  showCenterDrop,
  myHand,
  isHumanTurn,
  legalTileIds,
  selectedTileId,
  handCounts,
  activeTurnVisual,
  isPlaying,
  animStates,
  cameraMode,
  slamPulse,
  slamIsHeavy,
  burstKind,
  callout,
  onTileClick,
  onDropClick,
  onReorderHand,
  onDragPlay,
}: Stage25DProps) {
  const boardWellRef = useRef<HTMLDivElement | null>(null);
  const [wellSize, setWellSize] = useState({ w: 432, h: 520 });
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [shaking, setShaking] = useState<'none' | 'light' | 'heavy'>('none');
  const [activeBurst, setActiveBurst] = useState<ImpactBurstEvent | null>(null);

  // Measure UNTRANSFORMED CSS box size (offsetWidth/offsetHeight) — NOT getBoundingClientRect(),
  // which returns the perspectively shrunk screen rect and made tabletop dominoes tiny!
  useEffect(() => {
    const el = boardWellRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 40 && h > 40) {
        setWellSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cameraMode]);

  // Brief impact shake on domino drop / Banting
  useEffect(() => {
    if (slamPulse === 0) return;
    setShaking(slamIsHeavy ? 'heavy' : 'light');
    const t = window.setTimeout(() => setShaking('none'), slamIsHeavy ? 420 : 220);
    return () => window.clearTimeout(t);
  }, [slamPulse, slamIsHeavy]);

  const [look, setLook] = useState({ x: 0, y: 0 });
  const [lockedLook, setLockedLook] = useState<-1 | 0 | 1>(0);
  const [isDraggingLook, setIsDraggingLook] = useState(false);
  const dragRef = useRef<{ active: boolean; startX: number; moved: boolean; pointerId: number | null }>({
    active: false,
    startX: 0,
    moved: false,
    pointerId: null,
  });

  // Subtle passive pointer look on wide desktop pointers (when not actively dragging or locked)
  useEffect(() => {
    const fine = window.matchMedia?.('(pointer: fine)').matches;
    if (!fine) return;
    const onMove = (e: PointerEvent) => {
      if (dragRef.current.active) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      setParallax({ x: nx, y: ny });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isTopView) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, .hand-rack-tray, .wood-popover')) return;
    dragRef.current = { active: true, startX: e.clientX, moved: false, pointerId: e.pointerId };
    setIsDraggingLook(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture issues
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const span = Math.max(110, Math.min(220, window.innerWidth * 0.42));
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 8) dragRef.current.moved = true;
    // Dragging finger RIGHT turns head LEFT toward Nisa (-1); drag LEFT turns head RIGHT toward Rudi (+1)
    const clamped = Math.max(-1, Math.min(1, lockedLook - dx / span));
    setLook({ x: clamped, y: 0 });
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
    const wasTap = !dragRef.current.moved;
    dragRef.current = { active: false, startX: 0, moved: false, pointerId: null };
    setIsDraggingLook(false);
    // Tap clears a locked peek; drag smoothly snaps back to center (or lock if pulled near the edge!)
    if (wasTap) {
      setLockedLook(0);
      setLook({ x: 0, y: 0 });
    } else if (Math.abs(look.x) > 0.62) {
      const target: -1 | 1 = look.x < 0 ? -1 : 1;
      setLockedLook(target);
      setLook({ x: target, y: 0 });
    } else {
      setLockedLook(0);
      setLook({ x: 0, y: 0 });
    }
  };

  const togglePeek = (dir: -1 | 1) => {
    const next: -1 | 0 | 1 = lockedLook === dir ? 0 : dir;
    setLockedLook(next);
    setLook({ x: next, y: 0 });
  };

  // Canonical domino layout from shared JS core
  const layout = useMemo(() => {
    if (chain.length === 0) {
      return { items: [], leftDrop: null, rightDrop: null, bounds: { minX: -40, maxX: 40, minY: -40, maxY: 40 } };
    }
    return Board.placeChainNode(chain, anchorIndex, selectedTile);
  }, [chain, anchorIndex, selectedTile]);

  // Trigger comic impact burst at exact center coordinates of the newly placed domino
  useEffect(() => {
    if (!lastPlayedTileId || slamPulse === 0) return;
    const landed = layout.items.find((it) => it.node.id === lastPlayedTileId);
    if (!landed) return;
    const burst: ImpactBurstEvent = {
      id: slamPulse,
      x: landed.x + landed.w / 2,
      y: landed.y + landed.h / 2,
      kind: burstKind,
    };
    setActiveBurst(burst);
    const t = window.setTimeout(() => {
      setActiveBurst((cur) => (cur?.id === burst.id ? null : cur));
    }, burstKind === 'normal' ? 520 : 880);
    return () => window.clearTimeout(t);
  }, [slamPulse, lastPlayedTileId, burstKind, layout.items]);

  const [handDrag, setHandDrag] = useState<{
    tileId: string;
    index: number;
    dx: number;
    dy: number;
    readyToPlay: boolean;
    dragZone: 'left' | 'right' | 'ask';
  } | null>(null);
  const handDragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    tile: DominoTile | null;
    index: number;
    legal: boolean;
    startX: number;
    startY: number;
    stepX: number;
    moved: boolean;
    captured: boolean;
  }>({
    active: false,
    pointerId: null,
    tile: null,
    index: -1,
    legal: false,
    startX: 0,
    startY: 0,
    stepX: 52,
    moved: false,
    captured: false,
  });
  const suppressClickRef = useRef(false);

  const handleHandPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    tile: DominoTile,
    index: number,
    legal: boolean
  ) => {
    e.stopPropagation();
    const slotW = e.currentTarget.offsetWidth || 50;
    handDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      tile,
      index,
      legal,
      startX: e.clientX,
      startY: e.clientY,
      stepX: slotW + 5,
      moved: false,
      captured: false,
    };
  };

  const handleHandPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = handDragRef.current;
    if (!st.active || st.pointerId !== e.pointerId || !st.tile) return;
    e.stopPropagation();
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
      suppressClickRef.current = true;
      if (!st.captured) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
          st.captured = true;
        } catch {
          // ignore pointer capture issues
        }
      }
    }
    if (!st.moved) return;

    const readyToPlay = st.legal && dy < -64;
    const nx = e.clientX / Math.max(1, window.innerWidth);
    const dragZone: 'left' | 'right' | 'ask' = nx < 0.34 ? 'left' : nx > 0.66 ? 'right' : 'ask';

    // Live horizontal reorder while keeping drag offset aligned under finger/cursor
    if (!readyToPlay && Math.abs(dy) < 52 && myHand.length > 1) {
      const shiftSlots = Math.round(dx / st.stepX);
      if (shiftSlots !== 0) {
        const targetIdx = Math.max(0, Math.min(myHand.length - 1, st.index + shiftSlots));
        if (targetIdx !== st.index) {
          const deltaIdx = targetIdx - st.index;
          onReorderHand(st.index, targetIdx);
          st.index = targetIdx;
          st.startX += deltaIdx * st.stepX;
          setHandDrag({
            tileId: st.tile.id,
            index: targetIdx,
            dx: e.clientX - st.startX,
            dy,
            readyToPlay: false,
            dragZone: 'ask',
          });
          return;
        }
      }
    }

    setHandDrag({
      tileId: st.tile.id,
      index: st.index,
      dx,
      dy,
      readyToPlay,
      dragZone,
    });
  };

  const handleHandPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = handDragRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dy = e.clientY - st.startY;
    const tile = st.tile;
    const wasMoved = st.moved;
    const shouldPlay = wasMoved && st.legal && dy < -64 && tile !== null;
    const nx = e.clientX / Math.max(1, window.innerWidth);
    const preferSide: 'left' | 'right' | 'ask' = nx < 0.34 ? 'left' : nx > 0.66 ? 'right' : 'ask';

    handDragRef.current.active = false;
    handDragRef.current.pointerId = null;
    handDragRef.current.tile = null;
    handDragRef.current.captured = false;
    setHandDrag(null);

    if (shouldPlay && tile) {
      onDragPlay(tile, preferSide);
    }

    if (wasMoved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
  };

  const chainTransform = useMemo(() => {
    if (layout.items.length === 0) {
      return { scale: 1, cx: 0, cy: 0 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const expand = (r: { x: number; y: number; w: number; h: number }) => {
      minX = Math.min(minX, r.x);
      maxX = Math.max(maxX, r.x + r.w);
      minY = Math.min(minY, r.y);
      maxY = Math.max(maxY, r.y + r.h);
    };
    layout.items.forEach(expand);
    if (showLeftDrop && layout.leftDrop) expand(layout.leftDrop);
    if (showRightDrop && layout.rightDrop) expand(layout.rightDrop);

    const spanX = Math.max(96, maxX - minX + 18);
    const spanY = Math.max(72, maxY - minY + 16);
    const availW = Math.max(120, wellSize.w || MAX_BOARD_DISPLAY_W);
    const availH = Math.max(90, wellSize.h || MAX_BOARD_DISPLAY_H);
    const scale = Math.min(availW / spanX, availH / spanY, cameraMode === 'top' ? 1.38 : 1.72);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return { scale, cx, cy };
  }, [layout, showLeftDrop, showRightDrop, wellSize, cameraMode]);

  const isTopView = cameraMode === 'top';
  const isMagenta = arena === 'magenta';
  const activeSeat = isPlaying ? activeTurnVisual : -1;

  const charClass = (seat: number) =>
    [
      'char-slot',
      `char-seat-${seat}`,
      activeSeat === seat ? 'is-active' : 'is-inactive',
      `anim-${animStates[seat] || 'idle'}`,
    ].join(' ');

  // Combine drag/locked head-turn (±1) with gentle passive desktop pointer drift (±0.14)
  const effectiveLookX = isTopView
    ? 0
    : isDraggingLook
      ? look.x
      : lockedLook !== 0
        ? lockedLook
        : parallax.x * 0.14;
  const stageLookVars = {
    ['--look-x' as string]: effectiveLookX.toFixed(3),
    ['--look-y' as string]: (isTopView ? 0 : parallax.y * 0.18).toFixed(3),
  } as CSSProperties;

  const bgParallaxStyle: CSSProperties =
    isTopView || isMagenta
      ? {}
      : {
          transform: `translate3d(${(-effectiveLookX * 105).toFixed(1)}px, ${(-parallax.y * 5).toFixed(1)}px, 0) scale(1.48)`,
        };

  const stageShakeClass = shaking === 'heavy' ? 'shake-heavy' : shaking === 'light' ? 'shake-light' : '';

  return (
    <div
      className={`stage25d arena-${arena} ${isTopView ? 'mode-top' : 'mode-pov'} ${isDraggingLook ? 'is-looking' : ''} ${lockedLook !== 0 ? 'is-peek-locked' : ''} ${stageShakeClass}`}
      style={stageLookVars}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
    >
      {/* ===== Layer 0: Arena Backdrop (solid pure #FF00FF in Magenta Guide mode!) ===== */}
      <div className="stage-bg" style={bgParallaxStyle} aria-hidden="true" />
      {!isMagenta && <div className="stage-lighting-vignette" aria-hidden="true" />}
      {!isMagenta && <AmbientMotes />}

      {/* Subtle 1-tap head-turn peek buttons (noleh ke Nisa / Rudi / kembali tengah) */}
      {!isTopView && (
        <>
          <button
            type="button"
            className={`look-peek-btn look-peek-left ${lockedLook === -1 ? 'is-active' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              togglePeek(-1);
            }}
            aria-label={lockedLook === -1 ? 'Lihat ke tengah' : 'Noleh kiri ke Dito'}
            title={lockedLook === -1 ? 'Tengah' : 'Lihat Dito'}
          >
            {lockedLook === -1 ? <IconChevronRight size={20} /> : <IconChevronLeft size={20} />}
          </button>
          <button
            type="button"
            className={`look-peek-btn look-peek-right ${lockedLook === 1 ? 'is-active' : ''}`}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              togglePeek(1);
            }}
            aria-label={lockedLook === 1 ? 'Lihat ke tengah' : 'Noleh kanan ke Bagas'}
            title={lockedLook === 1 ? 'Tengah' : 'Lihat Bagas'}
          >
            {lockedLook === 1 ? <IconChevronLeft size={20} /> : <IconChevronRight size={20} />}
          </button>
        </>
      )}

      {/* ===== Layer 1 & 2: Steep First-Person 2.5D Table with Head-Turn Parallax ===== */}
      <div className="stage-world">
        <div className="table-perspective-wrap">
          {/* Seat 2: Bima (across partner, 3D rigged Mixamo) */}
          <div className={charClass(2)} aria-hidden="true">
            <span className="char-turn-aura" />
            <FbxCharacterTest
              url="/models/characters/char_bima_test.fbx"
              textureUrl="/models/characters/bima_tex.webp"
              fallbackSrc="/sprites/roster/char_kacamata.webp"
              alt="Bima"
              arena={arena}
              lookX={effectiveLookX}
              animState={animStates[2] || 'idle'}
              isActive={activeSeat === 2}
              seat="top"
              phaseOffset={1.7}
              className="char-sprite"
            />
          </div>

          {/* Seat 1: Dito (left opponent, 3D rigged Mixamo) */}
          <div className={charClass(1)} aria-hidden="true">
            <span className="char-turn-aura" />
            <span className="side-chair-shadow" />
            <FbxCharacterTest
              url="/models/characters/char_dito.fbx"
              textureUrl="/models/characters/dito_tex.webp"
              fallbackSrc="/sprites/roster/char_topi.webp"
              alt="Dito"
              arena={arena}
              lookX={effectiveLookX}
              animState={animStates[1] || 'idle'}
              isActive={activeSeat === 1}
              seat="left"
              phaseOffset={0.0}
              className="char-sprite"
            />
          </div>

          {/* Seat 3: Bagas (right opponent, 3D rigged Mixamo) */}
          <div className={charClass(3)} aria-hidden="true">
            <span className="char-turn-aura" />
            <span className="side-chair-shadow" />
            <FbxCharacterTest
              url="/models/characters/char_bagas.fbx"
              textureUrl="/models/characters/bagas_tex.webp"
              fallbackSrc="/sprites/roster/char_singlet.webp"
              alt="Bagas"
              arena={arena}
              lookX={effectiveLookX}
              animState={animStates[3] || 'idle'}
              isActive={activeSeat === 3}
              seat="right"
              phaseOffset={3.1}
              className="char-sprite"
            />
          </div>

          {/* Grounded table legs + soft ambient floor shadow beneath table */}
          <div className="table-legs" aria-hidden="true">
            <span className="table-leg table-leg-left" />
            <span className="table-leg table-leg-right" />
          </div>
          <div className="table-floor-shadow" aria-hidden="true" />

          <div className="table-slab">
            <div className="table-wood-rim">
              <div className="table-cloth">
                {/* Active turn warm edge marker */}
                {activeSeat >= 0 && (
                  <span className={`turn-edge-glow seat-${activeSeat}`} aria-hidden="true" />
                )}

                {/* Subtle batik woven sheen */}
                <span className="table-cloth-vignette" aria-hidden="true" />
              </div>

              {/* Domino Chain Field mounted outside .table-cloth overflow:hidden to prevent iOS Safari flicker */}
              <div className="board-well" ref={boardWellRef}>
                <div
                  className="board-chain-origin"
                  style={{
                    transform: `scale(${chainTransform.scale}) translate(${-chainTransform.cx}px, ${-chainTransform.cy}px)`,
                  }}
                >
                  {layout.items.map((item) => (
                    <div
                      key={item.node.id}
                      className={`chain-node-pos ${item.node.id === lastPlayedTileId ? 'is-just-played' : ''}`}
                      style={{
                        left: `${item.x + item.w / 2}px`,
                        top: `${item.y + item.h / 2}px`,
                        width: `${item.w}px`,
                        height: `${item.h}px`,
                      }}
                    >
                      <DominoTile2D
                        a={item.first}
                        b={item.second}
                        orient={item.orientation}
                        isLast={item.node.id === lastPlayedTileId}
                        className="chain-tile"
                      />
                    </div>
                  ))}

                  {/* Tarkam-style comic impact burst (ring + dust + stars!) */}
                  {activeBurst && <ImpactBurst burst={activeBurst} />}

                  {showCenterDrop && (
                    <button
                      type="button"
                      className="drop-slot drop-center"
                      onClick={() => onDropClick('center')}
                      aria-label="Letakkan di tengah meja"
                    >
                      <span>+</span>
                    </button>
                  )}

                  {showLeftDrop && layout.leftDrop && (
                    <button
                      type="button"
                      className="drop-slot drop-left"
                      style={{
                        left: `${layout.leftDrop.x + layout.leftDrop.w / 2}px`,
                        top: `${layout.leftDrop.y + layout.leftDrop.h / 2}px`,
                        width: `${layout.leftDrop.w}px`,
                        height: `${layout.leftDrop.h}px`,
                      }}
                      onClick={() => onDropClick('left')}
                      aria-label={`Letakkan di ujung kiri (${layout.leftDrop.pip})`}
                    >
                      <span>{layout.leftDrop.pip}</span>
                    </button>
                  )}

                  {showRightDrop && layout.rightDrop && (
                    <button
                      type="button"
                      className="drop-slot drop-right"
                      style={{
                        left: `${layout.rightDrop.x + layout.rightDrop.w / 2}px`,
                        top: `${layout.rightDrop.y + layout.rightDrop.h / 2}px`,
                        width: `${layout.rightDrop.w}px`,
                        height: `${layout.rightDrop.h}px`,
                      }}
                      onClick={() => onDropClick('right')}
                      aria-label={`Letakkan di ujung kanan (${layout.rightDrop.pip})`}
                    >
                      <span>{layout.rightDrop.pip}</span>
                    </button>
                  )}
                </div>

                {/* Empty board subtle hint icon */}
                {chain.length === 0 && !showCenterDrop && (
                  <div className="empty-board-mark" aria-hidden="true">
                    {arena === 'warkop' ? <IconCup size={42} /> : <IconDominoMark size={44} />}
                  </div>
                )}
              </div>
            </div>
            {/* Physical wooden slab front thickness edge */}
            <div className="table-front-lip" aria-hidden="true" />
          </div>

          {/* Separate 3D standing-cards plane sharing exact perspective of .table-slab (eliminates iOS Safari preserve-3d z-fighting!) */}
          <div className="table-3d-cards-plane" aria-hidden="true">
            <OpponentStandingRow count={handCounts[2]} side="top" />
            <OpponentStandingRow count={handCounts[1]} side="left" />
            <OpponentStandingRow count={handCounts[3]} side="right" />
          </div>
        </div>
      </div>

      {/* ===== Tarkam-Style Bold Comic Callout Banner ===== */}
      {callout && <ComicCallout callout={callout} />}

      {/* ===== Live Left / Right end selector banner when dragging a dual-end domino upward ===== */}
      {handDrag?.readyToPlay && (() => {
        const dragged = myHand.find((t) => t.id === handDrag.tileId);
        if (!dragged || chain.length === 0) return null;
        const leftEnd = chain[0].leftVal;
        const rightEnd = chain[chain.length - 1].rightVal;
        const matchL = dragged.a === leftEnd || dragged.b === leftEnd;
        const matchR = dragged.a === rightEnd || dragged.b === rightEnd;
        if (!matchL || !matchR || leftEnd === rightEnd) return null;
        return (
          <div className="drag-side-guide" aria-hidden="true">
            <span className={`drag-zone-chip ${handDrag.dragZone === 'left' ? 'is-active' : ''}`}>
              ← Kiri ({leftEnd})
            </span>
            <span className={`drag-zone-chip is-mid ${handDrag.dragZone === 'ask' ? 'is-active' : ''}`}>
              Lepas: Pilih Ujung
            </span>
            <span className={`drag-zone-chip ${handDrag.dragZone === 'right' ? 'is-active' : ''}`}>
              Kanan ({rightEnd}) →
            </span>
          </div>
        );
      })()}

      {/* ===== Layer 3: Foreground Player Hand (Tap, Drag-to-Reorder, or Drag-Up-to-Play) ===== */}
      <div
        className={`hand-rack-zone ${isTopView ? 'is-compact' : ''}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="hand-rack-tray">
          <div className="hand-tiles-row">
            {myHand.map((tile, index) => {
              const legal = isHumanTurn && legalTileIds.has(tile.id);
              const selected = selectedTileId === tile.id;
              const dimmed = isHumanTurn && !legal;
              const isDragging = handDrag?.tileId === tile.id;
              const dragStyle: CSSProperties | undefined = isDragging
                ? {
                    transform: `translate3d(${handDrag.dx}px, ${handDrag.dy}px, 0) scale(${handDrag.readyToPlay ? 1.12 : 1.07}) rotate(${Math.max(-8, Math.min(8, handDrag.dx * 0.05))}deg)`,
                  }
                : undefined;
              return (
                <div
                  key={tile.id}
                  className={`hand-drag-slot ${isDragging ? 'is-dragging' : ''} ${isDragging && handDrag.readyToPlay ? 'is-drag-play-ready' : ''}`}
                  style={dragStyle}
                  onPointerDown={(e) => handleHandPointerDown(e, tile, index, legal)}
                  onPointerMove={handleHandPointerMove}
                  onPointerUp={handleHandPointerUp}
                  onPointerCancel={handleHandPointerUp}
                >
                  <DominoTile2D
                    a={tile.a}
                    b={tile.b}
                    orient="vertical"
                    playable={legal}
                    selected={selected}
                    dimmed={dimmed}
                    className="hand-tile"
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      onTileClick(tile);
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div className="hand-rack-front" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
