import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AI, Engine, Rules, createInitialGameState } from './game/core';
import { SoundFX } from './game/sound';
import type { CameraViewMode, CharacterAnimState, DominoTile, GameState } from './game/types';
import { useAssetManifest } from './scene/AssetSlot';
import { DominoScene } from './scene/DominoScene';
import { GameHud } from './ui/GameHud';
import { AssetDebugPanel } from './ui/AssetDebugPanel';
import { ResultModal } from './ui/ResultModal';

const AI_REPLIES = [
  'Santai, masih awal!',
  'Waduh, serem nih...',
  'Gaskeun terus!',
  'Kopi dulu biar fokus.',
  'Nah itu dia!',
];

export function App() {
  const { manifest, statuses, reload } = useAssetManifest();
  const [gameState, setGameState] = useState<GameState>(() => {
    const s = createInitialGameState();
    Engine.beginSet(s, 1, { teamHasHumanFn: (t: string) => t === 'a' });
    return s;
  });
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [slamMode, setSlamMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('cam') === 'orbit' ? 'orbit' : params.get('cam') === 'top' ? 'top' : 'pov';
  });
  const [hybridBg, setHybridBg] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('domino_3d_hybrid_bg');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [debugOpen, setDebugOpen] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1' || params.get('debug') === 'assets';
  });
  const [bubbles, setBubbles] = useState<Record<number, string>>({});
  const [animStates, setAnimStates] = useState<Record<number, CharacterAnimState>>({
    1: 'idle',
    2: 'idle',
    3: 'idle',
  });
  const [foundAnims, setFoundAnims] = useState<Record<string, string[]>>({});
  const shakeRef = useRef(0);
  const aiTimerRef = useRef<number | null>(null);

  const cloneState = (s: GameState): GameState => structuredClone(s);

  const showBubble = useCallback((seat: number, text: string) => {
    setBubbles((prev) => ({ ...prev, [seat]: text }));
    window.setTimeout(() => {
      setBubbles((prev) => {
        if (prev[seat] !== text) return prev;
        const next = { ...prev };
        delete next[seat];
        return next;
      });
    }, 3000);
  }, []);

  const flashAnim = useCallback((seat: number, anim: CharacterAnimState, ms = 1100) => {
    setAnimStates((prev) => ({ ...prev, [seat]: anim }));
    if (anim !== 'idle') {
      window.setTimeout(() => {
        setAnimStates((prev) => ({ ...prev, [seat]: 'idle' }));
      }, ms);
    }
  }, []);

  const performPlay = useCallback(
    (seat: number, tileId: string, side: 'left' | 'right' | 'center', isSlam = false) => {
      setGameState((prev) => {
        const next = cloneState(prev);
        const res = Engine.applyPlay(next, seat, tileId, side, {
          teamHasHumanFn: (t: string) => t === 'a',
        });
        if (!res.ok) return prev;

        SoundFX.playTilePlace(isSlam);
        if (isSlam) shakeRef.current = 0.22;
        else shakeRef.current = Math.max(shakeRef.current, 0.045);

        if (seat !== 0) {
          flashAnim(seat, isSlam ? 'banting' : 'play', 950);
        }

        if (res.finished && res.finishBonus) {
          SoundFX.playOutcome(res.finishBonus.type);
          if (seat !== 0) flashAnim(seat, 'celebrate', 2200);
          shakeRef.current = 0.26;
        }
        return next;
      });
      setSelectedTileId(null);
      if (seat === 0 && isSlam) setSlamMode(false);
    },
    [flashAnim]
  );

  const performPass = useCallback(
    (seat: number) => {
      setGameState((prev) => {
        const next = cloneState(prev);
        const res = Engine.applyPass(next, seat, {
          teamHasHumanFn: (t: string) => t === 'a',
        });
        if (!res.ok) return prev;

        SoundFX.playPassKnock();
        showBubble(seat, 'Lewat dulu deh, saya.');
        if (seat !== 0) flashAnim(seat, 'pass', 1200);
        if (res.deadlock) {
          SoundFX.playOutcome('kandang');
          shakeRef.current = 0.22;
        }
        return next;
      });
      setSelectedTileId(null);
    },
    [flashAnim, showBubble]
  );

  // Schedule AI turns automatically
  useEffect(() => {
    if (aiTimerRef.current) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
    const { phase, currentTurn, hands, chain, mandatoryBalak, mandatoryAnyBalak } = gameState.round;
    if (phase !== 'playing' || currentTurn === 0) return;

    flashAnim(currentTurn, 'think', 700);
    aiTimerRef.current = window.setTimeout(() => {
      const hand = hands[currentTurn] || [];
      const move = AI.chooseMove(
        currentTurn,
        hand,
        chain,
        mandatoryBalak,
        gameState.round.passedNumbers,
        mandatoryAnyBalak,
        gameState.aiLevel
      );
      if (!move) {
        performPass(currentTurn);
      } else {
        performPlay(currentTurn, move.tile.id, move.side, move.tile.a === move.tile.b && Math.random() < 0.35);
      }
    }, 950);

    return () => {
      if (aiTimerRef.current) window.clearTimeout(aiTimerRef.current);
    };
  }, [gameState, performPass, performPlay, flashAnim]);

  const myHand = gameState.round.hands[0] || [];
  const isHumanTurn = gameState.round.phase === 'playing' && gameState.round.currentTurn === 0;
  const ends = useMemo(() => Rules.getChainEnds(gameState.round.chain), [gameState.round.chain]);
  const isEmpty = gameState.round.chain.length === 0;
  const mandatory = isEmpty ? gameState.round.mandatoryBalak : null;
  const mandatoryAny = isEmpty && Boolean(gameState.round.mandatoryAnyBalak);

  const legalMoves = useMemo(
    () =>
      isHumanTurn
        ? Rules.getLegalMoves(myHand, gameState.round.chain, mandatory, mandatoryAny)
        : [],
    [isHumanTurn, myHand, gameState.round.chain, mandatory, mandatoryAny]
  );

  const legalTileIds = useMemo(() => new Set(legalMoves.map((m) => m.tile.id)), [legalMoves]);

  const selectedTile = useMemo(
    () => myHand.find((t) => t.id === selectedTileId) || null,
    [myHand, selectedTileId]
  );

  let showLeftDrop = false;
  let showRightDrop = false;
  let showCenterDrop = false;
  if (isHumanTurn && selectedTile) {
    if (ends) {
      showLeftDrop = selectedTile.a === ends.left || selectedTile.b === ends.left;
      showRightDrop = selectedTile.a === ends.right || selectedTile.b === ends.right;
    } else {
      showCenterDrop = true;
    }
  }

  const handleTileClick = useCallback(
    (tile: DominoTile) => {
      if (!isHumanTurn) return;
      const moves = legalMoves.filter((m) => m.tile.id === tile.id);
      if (moves.length === 0) return;
      if (moves.length === 1 || !ends || ends.left === ends.right || myHand.length === 1) {
        performPlay(0, tile.id, moves[0].side, slamMode);
        return;
      }
      SoundFX.playClick();
      setSelectedTileId((prev) => (prev === tile.id ? null : tile.id));
    },
    [isHumanTurn, legalMoves, ends, myHand.length, performPlay, slamMode]
  );

  const handleDropClick = useCallback(
    (side: 'left' | 'right' | 'center') => {
      if (selectedTileId) performPlay(0, selectedTileId, side, slamMode);
    },
    [selectedTileId, performPlay, slamMode]
  );

  const handleSwitchPartner = () => {
    setGameState((prev) => {
      const next = cloneState(prev);
      const res = Engine.applySwitchStarter(next, 0);
      if (!res.ok) return prev;
      showBubble(0, 'Giliran Kakek dulu deh!');
      return next;
    });
  };

  const handleNextRound = (starterSeat: number) => {
    setGameState((prev) => {
      const next = cloneState(prev);
      Engine.beginNextRound(next, starterSeat);
      return next;
    });
    setSelectedTileId(null);
  };

  const handleNewSet = () => {
    setGameState((prev) => {
      const next = cloneState(prev);
      Engine.beginSet(next, prev.setNumber + 1, { teamHasHumanFn: (t: string) => t === 'a' });
      return next;
    });
    setSelectedTileId(null);
  };

  const handleRestart = () => {
    const next = createInitialGameState();
    Engine.beginSet(next, 1, { teamHasHumanFn: (t: string) => t === 'a' });
    setGameState(next);
    setSelectedTileId(null);
  };

  const handleSortHand = () => {
    SoundFX.playClick();
    setGameState((prev) => {
      const next = cloneState(prev);
      const hand = next.round.hands[0];
      if (!hand || hand.length <= 1) return prev;
      // Sort doubles first or ascending total pips, toggling cleanly on repeated taps
      const bySum = [...hand].sort((x, y) => x.a + x.b - (y.a + y.b) || x.a - y.a);
      const alreadyBySum = hand.every((t, i) => t.id === bySum[i].id);
      next.round.hands[0] = alreadyBySum
        ? [...hand].sort((x, y) => (y.a === y.b ? 1 : 0) - (x.a === x.b ? 1 : 0) || y.b - x.b || y.a - x.a)
        : bySum;
      return next;
    });
  };

  const handleQuickChat = (text: string) => {
    SoundFX.playClick();
    showBubble(0, text);
    const botSeat = [1, 2, 3][Math.floor(Math.random() * 3)];
    window.setTimeout(() => {
      showBubble(botSeat, AI_REPLIES[Math.floor(Math.random() * AI_REPLIES.length)]);
      flashAnim(botSeat, 'laugh', 1200);
    }, 900);
  };

  const seatName = (seat: number) => {
    const team = Rules.SEAT_TEAM[seat];
    const idx = Rules.SEAT_PLAYER_INDEX[seat];
    return gameState.teams[team].players[idx];
  };

  const bannerText =
    gameState.round.phase !== 'playing'
      ? 'Ronde Selesai'
      : isHumanTurn
        ? legalMoves.length === 0
          ? 'Tidak ada kartu cocok — klik Lewat'
          : selectedTileId
            ? 'Klik panah Kiri / Kanan di meja'
            : isEmpty && mandatory !== null
              ? `Giliran Kamu · Wajib Balak ${mandatory}|${mandatory}`
              : 'Giliran Kamu'
        : `Giliran ${seatName(gameState.round.currentTurn)}`;

  const handCounts: [number, number, number, number] = [
    gameState.round.hands[0]?.length ?? 0,
    gameState.round.hands[1]?.length ?? 0,
    gameState.round.hands[2]?.length ?? 0,
    gameState.round.hands[3]?.length ?? 0,
  ];

  const canPass = isHumanTurn && !isEmpty && legalMoves.length === 0;
  const canSwitchPartner =
    isHumanTurn && isEmpty && mandatory === null && !mandatoryAny && !gameState.round.openingSwitchUsed;

  return (
    <main className="app-3d">
      <DominoScene
        manifest={manifest}
        statuses={statuses}
        chain={gameState.round.chain}
        anchorIndex={gameState.round.anchorIndex}
        selectedTile={selectedTile}
        lastPlayedTileId={gameState.round.lastPlayedTileId}
        showLeftDrop={showLeftDrop}
        showRightDrop={showRightDrop}
        showCenterDrop={showCenterDrop}
        myHand={myHand}
        isHumanTurn={isHumanTurn}
        legalTileIds={legalTileIds}
        selectedTileId={selectedTileId}
        handCounts={handCounts}
        activeTurnVisual={gameState.round.currentTurn}
        animStates={animStates}
        cameraMode={cameraMode}
        hybridBg={hybridBg}
        shakeRef={shakeRef}
        onTileClick={handleTileClick}
        onDropClick={handleDropClick}
        onAnimationsFound={(key, names) => setFoundAnims((p) => ({ ...p, [key]: names }))}
      />

      <GameHud
        state={gameState}
        mySeat={0}
        canPass={canPass}
        canSwitchPartner={canSwitchPartner}
        slamMode={slamMode}
        cameraMode={cameraMode}
        hybridBg={hybridBg}
        muted={muted}
        bubbles={bubbles}
        bannerText={bannerText}
        ends={ends}
        onToggleSlam={() => setSlamMode((s) => !s)}
        onSetCamera={setCameraMode}
        onToggleHybridBg={() => {
          setHybridBg((prev) => {
            const next = !prev;
            try {
              localStorage.setItem('domino_3d_hybrid_bg', next ? '1' : '0');
            } catch {
              // ignore storage errors
            }
            return next;
          });
        }}
        onToggleMute={() => {
          const next = !muted;
          setMuted(next);
          SoundFX.setMuted(next);
        }}
        onToggleDebug={() => setDebugOpen((d) => !d)}
        onPass={() => performPass(0)}
        onSwitchPartner={handleSwitchPartner}
        onSortHand={handleSortHand}
        onQuickChat={handleQuickChat}
        onRestart={handleRestart}
      />

      <AssetDebugPanel
        open={debugOpen}
        manifest={manifest}
        statuses={statuses}
        foundAnims={foundAnims}
        cameraMode={cameraMode}
        onClose={() => setDebugOpen(false)}
        onReload={reload}
        onSetCamera={setCameraMode}
        onTriggerAnim={(seat, anim) => flashAnim(seat, anim, 1800)}
      />

      <ResultModal
        state={gameState}
        onNextRound={handleNextRound}
        onNewSet={handleNewSet}
      />
    </main>
  );
}
