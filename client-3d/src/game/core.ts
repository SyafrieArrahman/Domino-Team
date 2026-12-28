// Bridge directly to Domino-Team's canonical JS engine/rules/AI/board layout
// so Solo & future Online WebSocket multiplayer always stay 100% in sync.
import '@core/rules.js';
import '@core/ai.js';
import '@core/engine.js';
import '@core/board.js';

import type { ChainNode, DominoTile, GameState, LegalMove, RoundOutcome } from './types';

interface DominoAppGlobal {
  Rules: {
    SEAT_TEAM: Record<number, 'a' | 'b'>;
    SEAT_PLAYER_INDEX: Record<number, 0 | 1>;
    getMandatoryBalak(setNumber: number): number;
    getChainEnds(chain: ChainNode[]): { left: number; right: number } | null;
    getLegalMoves(
      hand: DominoTile[],
      chain: ChainNode[],
      mandatoryBalak: number | null,
      mandatoryAnyBalak?: boolean
    ): LegalMove[];
    sumHandPips(hand: DominoTile[]): number;
  };
  AI: {
    chooseMove(
      seat: number,
      hand: DominoTile[],
      chain: ChainNode[],
      mandatoryBalak: number | null,
      passedNumbers: number[][],
      mandatoryAnyBalak?: boolean,
      difficulty?: string
    ): { tile: DominoTile; side: 'left' | 'right' | 'center' } | null;
    chooseTeamStarter(state: GameState, teamKey: 'a' | 'b'): number;
  };
  Engine: {
    beginSet(state: GameState, setNumber: number, options?: Record<string, unknown>): void;
    beginNextRound(state: GameState, chosenStarterSeat: number): void;
    applySwitchStarter(state: GameState, seat: number): { ok: boolean; reason?: string; newSeat?: number };
    applyPlay(
      state: GameState,
      seat: number,
      tileId: string,
      side: 'left' | 'right' | 'center',
      options?: Record<string, unknown>
    ): {
      ok: boolean;
      tile?: DominoTile;
      wasEmpty?: boolean;
      finished?: boolean;
      winnerTeam?: 'a' | 'b';
      finishBonus?: { type: string; points: number; label: string };
      outcome?: RoundOutcome;
    };
    applyPass(
      state: GameState,
      seat: number,
      options?: Record<string, unknown>
    ): {
      ok: boolean;
      deadlock?: boolean;
      deadlockInfo?: RoundOutcome['deadlockInfo'];
      outcome?: RoundOutcome;
    };
  };
  Board: {
    placeChainNode(
      chain: ChainNode[],
      anchorIndex: number,
      selectedTile?: DominoTile | null
    ): {
      items: Array<{
        index: number;
        node: ChainNode;
        orientation: 'vertical' | 'horizontal';
        first: number;
        second: number;
        x: number;
        y: number;
        w: number;
        h: number;
      }>;
      leftDrop: { x: number; y: number; w: number; h: number; orientation: 'vertical' | 'horizontal'; side: 'left'; pip: number } | null;
      rightDrop: { x: number; y: number; w: number; h: number; orientation: 'vertical' | 'horizontal'; side: 'right'; pip: number } | null;
      bounds: { minX: number; maxX: number; minY: number; maxY: number };
    };
  };
}

const g = (globalThis as unknown as { DominoApp: DominoAppGlobal }).DominoApp;

export const Rules = g.Rules;
export const AI = g.AI;
export const Engine = g.Engine;
export const Board = g.Board;

export function createInitialGameState(): GameState {
  return {
    setupComplete: true,
    setTarget: 10,
    matchPointTarget: null,
    setNumber: 1,
    roundNumber: 1,
    aiSpeed: 'normal',
    aiLevel: 'normal',
    teams: {
      a: {
        name: 'Tim RT 05',
        players: ['Kamu', 'Kakek Darmo'],
        avatar: '🧔',
        score: 0,
        matches: 0,
      },
      b: {
        name: 'Tim Tetangga',
        players: ['Nisa', 'Rudi'],
        avatar: '🏘️',
        score: 0,
        matches: 0,
      },
    },
    waitingTeams: [],
    history: [],
    round: {
      phase: 'idle',
      hands: [[], [], [], []],
      chain: [],
      anchorIndex: 0,
      currentTurn: 0,
      starterSeat: 0,
      mandatoryBalak: 6,
      mandatoryAnyBalak: false,
      openingSwitchUsed: false,
      consecutivePasses: 0,
      passedNumbers: [[], [], [], []],
      lastPlayedSeat: null,
      lastPlayedTileId: null,
      lastResult: null,
      pendingStarterTeam: null,
    },
  };
}
