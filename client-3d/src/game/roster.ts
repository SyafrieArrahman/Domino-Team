export interface CharacterDef {
  id: string;
  name: string;
  tag: string;
  avatarUrl: string;
  spriteUrl: string;
  /** Optional transparent animated WebP preview shown inside CharacterModal */
  previewAnimUrl?: string;
  /** Future rigged Mixamo GLB drop-in path (e.g. /models/characters/char_bomber.glb) */
  modelUrl: string;
  accent: string;
  isClassic?: boolean;
}

export const CHARACTER_ROSTER: CharacterDef[] = [
  {
    id: 'char_bomber',
    name: 'Raka',
    tag: 'Jaket Bomber',
    avatarUrl: '/sprites/roster/char_bomber_avatar.webp',
    spriteUrl: '/sprites/roster/char_bomber.webp',
    modelUrl: '/models/characters/char_bomber.glb',
    accent: '#d8b48a',
  },
  {
    id: 'char_kacamata',
    name: 'Bima',
    tag: 'Kacamata',
    avatarUrl: '/sprites/roster/char_kacamata_avatar.webp',
    spriteUrl: '/sprites/roster/char_kacamata.webp',
    modelUrl: '/models/characters/char_kacamata.glb',
    accent: '#7aa6c8',
  },
  {
    id: 'char_topi',
    name: 'Dito',
    tag: 'Topi Hitam',
    avatarUrl: '/sprites/roster/char_topi_avatar.webp',
    spriteUrl: '/sprites/roster/char_topi.webp',
    previewAnimUrl: '/sprites/roster/char_topi_anim.webp',
    modelUrl: '/models/characters/char_topi.glb',
    accent: '#8fbc6a',
  },
  {
    id: 'char_singlet',
    name: 'Bagas',
    tag: 'Singlet Santai',
    avatarUrl: '/sprites/roster/char_singlet_avatar.webp',
    spriteUrl: '/sprites/roster/char_singlet.webp',
    modelUrl: '/models/characters/char_singlet.glb',
    accent: '#df6b57',
  },
  {
    id: 'char_polos',
    name: 'Fajar',
    tag: 'Kaos Polos',
    avatarUrl: '/sprites/roster/char_polos_avatar.webp',
    spriteUrl: '/sprites/roster/char_polos.webp',
    modelUrl: '/models/characters/char_polos.glb',
    accent: '#89b492',
  },
  {
    id: 'char_mullet',
    name: 'Aji',
    tag: 'Anak Band',
    avatarUrl: '/sprites/roster/char_mullet_avatar.webp',
    spriteUrl: '/sprites/roster/char_mullet.webp',
    modelUrl: '/models/characters/char_mullet.glb',
    accent: '#c084a4',
  },
];

export const DEFAULT_PLAYER_CHAR_ID = 'char_bomber';

export interface TableLineup {
  /** Seat 0 (human player) */
  player: CharacterDef;
  /** Seat 1 (left opponent) */
  left: CharacterDef;
  /** Seat 2 (across partner) */
  across: CharacterDef;
  /** Seat 3 (right opponent) */
  right: CharacterDef;
}

export function getCharacterById(id: string | null | undefined): CharacterDef {
  return CHARACTER_ROSTER.find((c) => c.id === id) || CHARACTER_ROSTER[0];
}

/**
 * Picks the human player's chosen character for seat 0 and deterministically fills
 * the 3 other seats from the remaining roster so every seat has a unique character.
 */
export function buildTableLineup(playerCharId: string): TableLineup {
  const player = getCharacterById(playerCharId);
  const others = CHARACTER_ROSTER.filter((c) => c.id !== player.id);
  return {
    player,
    left: others[0] || player,
    across: others[1] || player,
    right: others[2] || player,
  };
}

export function getInitialPlayerCharId(): string {
  try {
    const param = new URLSearchParams(window.location.search).get('char');
    if (param && CHARACTER_ROSTER.some((c) => c.id === param)) return param;
    const saved = localStorage.getItem('domino_player_char_v1');
    if (saved && CHARACTER_ROSTER.some((c) => c.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PLAYER_CHAR_ID;
}

export function savePlayerCharId(id: string): void {
  try {
    localStorage.setItem('domino_player_char_v1', id);
  } catch {
    // ignore storage errors
  }
}
