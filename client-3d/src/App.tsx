import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AI, Engine, Rules, createInitialGameState } from './game/core';
import { SoundFX } from './game/sound';
import type { ArenaId, CameraViewMode, CharacterAnimState, DominoTile, GameState } from './game/types';
import { Stage25D } from './stage/Stage25D';
import type { ComicCalloutEvent, ImpactBurstEvent } from './stage/ComicVfx';
import { GameHud } from './ui/GameHud';
import { ResultModal } from './ui/ResultModal';
import { CharacterModal } from './ui/CharacterModal';
import { getCharacterById, getInitialPlayerCharId, savePlayerCharId } from './game/roster';

const AI_REPLIES = [
  'Santai, masih awal!',
  'Waduh, serem nih...',
  'Gaskeun terus!',
  'Kopi dulu biar fokus.',
  'Nah itu dia!',
];

function getInitialArena(): ArenaId {
  try {
    const param = new URLSearchParams(window.location.search).get('arena');
    if (param === 'teras_siang' || param === 'saung_sawah' || param === 'warkop' || param === 'teras' || param === 'magenta') return param;
    const saved = localStorage.getItem('domino_arena_v3');
    if (saved === 'teras_siang' || saved === 'saung_sawah' || saved === 'warkop' || saved === 'teras' || saved === 'magenta') return saved;
    return 'teras_siang';
  } catch {
    return 'teras_siang';
  }
}

export function App() {
  const [playerCharId, setPlayerCharId] = useState<string>(getInitialPlayerCharId);
  const [charModalOpen, setCharModalOpen] = useState(false);
  const playerChar = useMemo(() => getCharacterById(playerCharId), [playerCharId]);

  const [gameState, setGameState] = useState<GameState>(() => {
    const s = createInitialGameState();
    s.teams.a.players[0] = getCharacterById(getInitialPlayerCharId()).name;
    Engine.beginSet(s, 1, { teamHasHumanFn: (t: string) => t === 'a' });
    return s;
  });
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [slamMode, setSlamMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [arena, setArena] = useState<ArenaId>(getInitialArena);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('cam') === 'top' ? 'top' : 'pov';
  });
  const [bubbles, setBubbles] = useState<Record<number, string>>({});
  const [animStates, setAnimStates] = useState<Record<number, CharacterAnimState>>({
    1: 'idle',
    2: 'idle',
    3: 'idle',
  });
  const [slamPulse, setSlamPulse] = useState(0);
  const [slamIsHeavy, setSlamIsHeavy] = useState(false);
  const [burstKind, setBurstKind] = useState<ImpactBurstEvent['kind']>('normal');
  const [callout, setCallout] = useState<ComicCalloutEvent | null>(null);
  const aiTimerRef = useRef<number | null>(null);
  const calloutIdRef = useRef(0);
  const calloutTimerRef = useRef<number | null>(null);

  const cloneState = (s: GameState): GameState => structuredClone(s);

  const seatNameFrom = (s: GameState, seat: number) => {
    const team = Rules.SEAT_TEAM[seat];
    const idx = Rules.SEAT_PLAYER_INDEX[seat];
    return s.teams[team].players[idx];
  };

  const triggerCallout = useCallback((text: string, tone: ComicCalloutEvent['tone'], sub?: string, ms = 1200) => {
    calloutIdRef.current += 1;
    const id = calloutIdRef.current;
    setCallout({ id, text, tone, sub });
    if (calloutTimerRef.current) window.clearTimeout(calloutTimerRef.current);
    calloutTimerRef.current = window.setTimeout(() => {
      setCallout((cur) => (cur?.id === id ? null : cur));
    }, ms);
  }, []);

  const triggerShake = useCallback((heavy: boolean, kind: ImpactBurstEvent['kind'] = 'normal') => {
    setSlamIsHeavy(heavy);
    setBurstKind(kind);
    setSlamPulse((n) => n + 1);
  }, []);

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

        const isDouble = Boolean(res.tile && res.tile.a === res.tile.b);
        const actor = seatNameFrom(next, seat);
        SoundFX.playTilePlace(isSlam);

        if (res.finished && res.finishBonus) {
          SoundFX.playOutcome(res.finishBonus.type);
          triggerShake(true, 'finish');
          const label =
            res.finishBonus.type === 'polo'
              ? 'POLO x3!'
              : res.finishBonus.type === 'ceki_locked'
                ? 'CEKI x2!'
                : res.finishBonus.type === 'ceki'
                  ? 'CEKI!'
                  : 'HABIS!';
          triggerCallout(label, 'win', `${actor} menutup ronde!`, 1850);
          if (seat !== 0) flashAnim(seat, 'celebrate', 2200);
        } else if (isSlam) {
          triggerShake(true, 'banting');
          triggerCallout('BANTING!', 'slam', actor, 1050);
          if (seat !== 0) flashAnim(seat, 'banting', 950);
        } else if (isDouble) {
          triggerShake(false, 'balak');
          triggerCallout('BALAK!', 'gold', `${res.tile!.a}|${res.tile!.b} · ${actor}`, 900);
          if (seat !== 0) flashAnim(seat, 'play', 950);
        } else {
          triggerShake(false, 'normal');
          if (seat !== 0) flashAnim(seat, 'play', 950);
        }
        return next;
      });
      setSelectedTileId(null);
      if (seat === 0 && isSlam) setSlamMode(false);
    },
    [flashAnim, triggerCallout, triggerShake]
  );

  const performPass = useCallback(
    (seat: number) => {
      setGameState((prev) => {
        const next = cloneState(prev);
        const res = Engine.applyPass(next, seat, {
          teamHasHumanFn: (t: string) => t === 'a',
        });
        if (!res.ok) return prev;

        const actor = seatNameFrom(next, seat);
        SoundFX.playPassKnock();
        showBubble(seat, 'Lewat dulu deh, saya.');
        if (seat !== 0) flashAnim(seat, 'pass', 1200);
        if (res.deadlock) {
          SoundFX.playOutcome('kandang');
          triggerShake(true, 'finish');
          triggerCallout('KANDANG!', 'danger', 'Meja terkunci!', 1850);
        } else {
          triggerCallout('LEWAT!', 'pass', actor, 900);
        }
        return next;
      });
      setSelectedTileId(null);
    },
    [flashAnim, showBubble, triggerCallout, triggerShake]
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

  const handleSetArena = (nextArena: ArenaId) => {
    SoundFX.playClick();
    setArena(nextArena);
    try {
      localStorage.setItem('domino_arena_v3', nextArena);
    } catch {
      // ignore storage errors
    }
  };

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

  const handleSelectPlayerChar = useCallback((id: string) => {
    SoundFX.playClick();
    savePlayerCharId(id);
    setPlayerCharId(id);
    const chosen = getCharacterById(id);
    setGameState((prev) => {
      const next = cloneState(prev);
      next.teams.a.players[0] = chosen.name;
      return next;
    });
  }, []);

  const handleRestart = () => {
    const next = createInitialGameState();
    next.teams.a.players[0] = playerChar.name;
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
      const bySum = [...hand].sort((x, y) => x.a + x.b - (y.a + y.b) || x.a - y.a);
      const alreadyBySum = hand.every((t, i) => t.id === bySum[i].id);
      next.round.hands[0] = alreadyBySum
        ? [...hand].sort((x, y) => (y.a === y.b ? 1 : 0) - (x.a === x.b ? 1 : 0) || y.b - x.b || y.a - x.a)
        : bySum;
      return next;
    });
  };

  const handleReorderHand = useCallback((fromIndex: number, toIndex: number) => {
    setGameState((prev) => {
      const hand = prev.round.hands[0];
      if (!hand || fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= hand.length || toIndex >= hand.length) {
        return prev;
      }
      const next = cloneState(prev);
      const list = next.round.hands[0];
      const [moved] = list.splice(fromIndex, 1);
      list.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const handleDragPlay = useCallback(
    (tile: DominoTile, preferSide: 'left' | 'right' | 'ask') => {
      if (!isHumanTurn) return;
      const moves = legalMoves.filter((m) => m.tile.id === tile.id);
      if (moves.length === 0) return;
      const hasBothEnds =
        moves.length >= 2 &&
        Boolean(ends && ends.left !== ends.right) &&
        myHand.length > 1;
      if (hasBothEnds && preferSide === 'ask') {
        SoundFX.playClick();
        setSelectedTileId(tile.id);
        return;
      }
      const chosen =
        (preferSide !== 'ask' && moves.find((m) => m.side === preferSide)) ||
        moves.find((m) => m.side === 'center') ||
        moves[0];
      performPlay(0, tile.id, chosen.side, slamMode);
    },
    [isHumanTurn, legalMoves, ends, myHand.length, performPlay, slamMode]
  );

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
            ? 'Klik slot Kiri / Kanan di meja'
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
      <Stage25D
        arena={arena}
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
        isPlaying={gameState.round.phase === 'playing'}
        animStates={animStates}
        cameraMode={cameraMode}
        slamPulse={slamPulse}
        slamIsHeavy={slamIsHeavy}
        burstKind={burstKind}
        callout={callout}
        onTileClick={handleTileClick}
        onDropClick={handleDropClick}
        onReorderHand={handleReorderHand}
        onDragPlay={handleDragPlay}
      />

      <GameHud
        state={gameState}
        mySeat={0}
        playerChar={playerChar}
        canPass={canPass}
        canSwitchPartner={canSwitchPartner}
        slamMode={slamMode}
        cameraMode={cameraMode}
        arena={arena}
        muted={muted}
        bubbles={bubbles}
        bannerText={bannerText}
        ends={ends}
        onToggleSlam={() => setSlamMode((s) => !s)}
        onSetCamera={setCameraMode}
        onSetArena={handleSetArena}
        onToggleMute={() => {
          const next = !muted;
          setMuted(next);
          SoundFX.setMuted(next);
        }}
        onPass={() => performPass(0)}
        onSwitchPartner={handleSwitchPartner}
        onSortHand={handleSortHand}
        onQuickChat={handleQuickChat}
        onOpenCharacters={() => {
          SoundFX.playClick();
          setCharModalOpen(true);
        }}
        onRestart={handleRestart}
      />

      <CharacterModal
        open={charModalOpen}
        selectedId={playerCharId}
        onSelect={handleSelectPlayerChar}
        onClose={() => setCharModalOpen(false)}
      />

      <ResultModal
        state={gameState}
        onNextRound={handleNextRound}
        onNewSet={handleNewSet}
      />
    </main>
  );
}
