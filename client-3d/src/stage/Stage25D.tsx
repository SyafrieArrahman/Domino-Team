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
import { DominoBack2D, DominoTile2D } from './DominoTile2D';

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
}: Stage25DProps) {
  const boardWellRef = useRef<HTMLDivElement | null>(null);
  const [wellSize, setWellSize] = useState({ w: 540, h: 250 });
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [shaking, setShaking] = useState<'none' | 'light' | 'heavy'>('none');
  const [activeBurst, setActiveBurst] = useState<ImpactBurstEvent | null>(null);

  // Keep domino chain scale tightly matched to the rendered green tablecloth container
  useEffect(() => {
    const el = boardWellRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setWellSize({ w: r.width, h: r.height });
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

    const spanX = Math.max(120, maxX - minX + 36);
    const spanY = Math.max(92, maxY - minY + 32);
    const availW = Math.max(120, wellSize.w || MAX_BOARD_DISPLAY_W);
    const availH = Math.max(90, wellSize.h || MAX_BOARD_DISPLAY_H);
    const scale = Math.min(availW / spanX, availH / spanY, cameraMode === 'top' ? 1.24 : 1.04);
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
          transform: `scale(1.28) translate3d(${(-effectiveLookX * 46).toFixed(1)}px, ${(-parallax.y * 6).toFixed(1)}px, 0)`,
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
            onClick={(e) => {
              e.stopPropagation();
              togglePeek(-1);
            }}
            aria-label={lockedLook === -1 ? 'Lihat ke tengah' : 'Noleh kiri ke Nisa'}
            title={lockedLook === -1 ? 'Tengah' : 'Lihat Nisa'}
          >
            {lockedLook === -1 ? '›' : '‹'}
          </button>
          <button
            type="button"
            className={`look-peek-btn look-peek-right ${lockedLook === 1 ? 'is-active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              togglePeek(1);
            }}
            aria-label={lockedLook === 1 ? 'Lihat ke tengah' : 'Noleh kanan ke Rudi'}
            title={lockedLook === 1 ? 'Tengah' : 'Lihat Rudi'}
          >
            {lockedLook === 1 ? '‹' : '›'}
          </button>
        </>
      )}

      {/* ===== Layer 1 & 2: Steep First-Person 2.5D Table with Head-Turn Parallax ===== */}
      <div className="stage-world">
        <div className="table-perspective-wrap">
          {/* Seat 2: Kakek Darmo (across, behind far table edge) */}
          <div className={charClass(2)} aria-hidden="true">
            <span className="char-turn-aura" />
            <img src="/sprites/kakek_darmo.webp" alt="Kakek Darmo" className="char-sprite" draggable={false} />
          </div>

          {/* Seat 1: Nisa (seated full-body BEHIND left table edge so knees/feet tuck under!) */}
          <div className={charClass(1)} aria-hidden="true">
            <span className="char-turn-aura" />
            <span className="side-chair-shadow" />
            <img src="/sprites/nisa.webp" alt="Nisa" className="char-sprite" draggable={false} />
          </div>

          {/* Seat 3: Rudi (seated full-body BEHIND right table edge so knees/feet tuck under!) */}
          <div className={charClass(3)} aria-hidden="true">
            <span className="char-turn-aura" />
            <span className="side-chair-shadow" />
            <img src="/sprites/rudi.webp" alt="Rudi" className="char-sprite" draggable={false} />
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

                {/* Domino Chain Field (auto-scaled to fit nicely inside table cloth) */}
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
                      {arena === 'warkop' ? '☕' : '🀱'}
                    </div>
                  )}
                </div>
              </div>
            </div>
            {/* 3D standing opponent domino rows mounted directly on the tabletop plane! */}
            <div className="table-3d-cards" aria-hidden="true">
              <OpponentStandingRow count={handCounts[2]} side="top" />
              <OpponentStandingRow count={handCounts[1]} side="left" />
              <OpponentStandingRow count={handCounts[3]} side="right" />
            </div>
            {/* Physical wooden slab front thickness edge */}
            <div className="table-front-lip" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* ===== Tarkam-Style Bold Comic Callout Banner ===== */}
      {callout && <ComicCallout callout={callout} />}

      {/* ===== Layer 3: Foreground Carved-Teak Player Hand Rack ===== */}
      <div
        className={`hand-rack-zone ${isTopView ? 'is-compact' : ''}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="hand-rack-tray">
          <div className="hand-tiles-row">
            {myHand.map((tile) => {
              const legal = isHumanTurn && legalTileIds.has(tile.id);
              const selected = selectedTileId === tile.id;
              const dimmed = isHumanTurn && !legal;
              return (
                <DominoTile2D
                  key={tile.id}
                  a={tile.a}
                  b={tile.b}
                  orient="vertical"
                  playable={legal}
                  selected={selected}
                  dimmed={dimmed}
                  className="hand-tile"
                  onClick={() => onTileClick(tile)}
                />
              );
            })}
          </div>
          <div className="hand-rack-front" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
