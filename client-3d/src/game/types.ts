export interface DominoTile {
  id: string;
  a: number;
  b: number;
}

export interface ChainNode {
  id: string;
  leftVal: number;
  rightVal: number;
  isDouble: boolean;
  playedBy: number | null;
}

export interface LegalMove {
  tile: DominoTile;
  side: 'left' | 'right' | 'center';
}

export interface TeamState {
  name: string;
  players: [string, string];
  avatar: string;
  score: number;
  matches: number;
}

export interface RoundOutcome {
  type: string;
  winnerTeam: 'a' | 'b' | null;
  points: number;
  setWin?: boolean;
  setWinner?: 'a' | 'b';
  matchWinner?: 'a' | 'b';
  deadlockInfo?: {
    closerSeat: number;
    leftOpponentSeat: number;
    closerPips: number;
    leftOpponentPips: number;
    winner: 'a' | 'b' | null;
    isTie: boolean;
    points: number;
  };
  finishBonus?: {
    type: string;
    points: number;
    label: string;
  };
}

export interface RoundState {
  phase: 'idle' | 'playing' | 'round_over' | 'set_over' | 'match_waiting_queue';
  hands: DominoTile[][];
  chain: ChainNode[];
  anchorIndex: number;
  currentTurn: number;
  starterSeat: number;
  mandatoryBalak: number | null;
  mandatoryAnyBalak: boolean;
  openingSwitchUsed: boolean;
  consecutivePasses: number;
  passedNumbers: number[][];
  lastPlayedSeat: number | null;
  lastPlayedTileId: string | null;
  lastResult: RoundOutcome | null;
  pendingStarterTeam: 'a' | 'b' | null;
}

export interface GameState {
  setupComplete: boolean;
  setTarget: number;
  matchPointTarget: number | null;
  setNumber: number;
  roundNumber: number;
  aiSpeed: 'fast' | 'normal' | 'slow';
  aiLevel: 'easy' | 'normal' | 'pro';
  teams: {
    a: TeamState;
    b: TeamState;
  };
  waitingTeams: unknown[];
  history: string[];
  round: RoundState;
}

export interface AssetSlotConfig {
  url: string;
  label: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  animations?: string[];
}

export interface AssetManifest {
  version: number;
  description: string;
  slots: Record<string, AssetSlotConfig>;
}

export type AssetStatusMap = Record<string, 'checking' | 'loaded' | 'missing' | 'error'>;

export type CameraViewMode = 'pov' | 'top' | 'orbit';

export type ArenaId = 'teras_siang' | 'saung_sawah' | 'teras' | 'warkop' | 'magenta';

export type CharacterAnimState = 'idle' | 'think' | 'play' | 'banting' | 'pass' | 'celebrate' | 'laugh';
