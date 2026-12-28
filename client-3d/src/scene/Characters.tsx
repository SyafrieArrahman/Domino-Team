import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Group } from 'three';
import type { AssetManifest, AssetStatusMap, CharacterAnimState } from '../game/types';
import { AssetSlot } from './AssetSlot';
import { getDominoBackTexture } from './dominoTextures';

function OpponentStandIn({
  shirtColor,
  hairColor,
  hasGlasses,
  position,
  rotationY,
  isTurn,
}: {
  shirtColor: string;
  hairColor: string;
  hasGlasses?: boolean;
  position: [number, number, number];
  rotationY: number;
  isTurn: boolean;
}) {
  const gRef = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!gRef.current) return;
    gRef.current.position.y = position[1] + Math.sin(clock.elapsedTime * 1.8 + position[0]) * 0.02;
  });

  return (
    <group ref={gRef} position={position} rotation={[0, rotationY, 0]}>
      {/* Torso */}
      <mesh position={[0, 1.88, 0]} castShadow>
        <capsuleGeometry args={[0.34, 0.56, 8, 16]} />
        <meshStandardMaterial color={shirtColor} roughness={0.68} />
      </mesh>
      {/* Head */}
      <mesh position={[0, 2.75, 0.02]} castShadow>
        <sphereGeometry args={[0.38, 20, 16]} />
        <meshStandardMaterial color="#d69c6f" roughness={0.55} />
      </mesh>
      {/* Hair cap */}
      <mesh position={[0, 2.86, -0.02]}>
        <sphereGeometry args={[0.40, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
        <meshStandardMaterial color={hairColor} roughness={0.5} />
      </mesh>
      {/* Eyes */}
      {[-0.13, 0.13].map((ex) => (
        <mesh key={ex} position={[ex, 2.78, 0.34]}>
          <sphereGeometry args={[0.048, 10, 8]} />
          <meshBasicMaterial color="#1c161b" />
        </mesh>
      ))}
      {hasGlasses &&
        [-0.13, 0.13].map((gx) => (
          <mesh key={gx} position={[gx, 2.78, 0.37]}>
            <torusGeometry args={[0.095, 0.014, 8, 18]} />
            <meshStandardMaterial color="#3b352f" metalness={0.6} roughness={0.3} />
          </mesh>
        ))}
      {/* Subtle turn glow ring */}
      {isTurn && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.66, 0.08]}>
          <ringGeometry args={[0.52, 0.68, 28]} />
          <meshBasicMaterial color="#ffd95a" transparent opacity={0.72} />
        </mesh>
      )}
    </group>
  );
}

function OpponentCardFan({
  count,
  position,
  rotationY,
}: {
  count: number;
  position: [number, number, number];
  rotationY: number;
}) {
  const backTex = useMemo(() => getDominoBackTexture(), []);
  const clamped = Math.max(0, Math.min(7, count));
  if (clamped === 0) return null;
  const spacing = 0.165;
  const startX = -((clamped - 1) * spacing) / 2;

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Small wooden rack under opponent cards */}
      <mesh position={[0, 0.145, 0.64]} castShadow receiveShadow>
        <boxGeometry args={[Math.max(0.45, clamped * spacing + 0.12), 0.05, 0.09]} />
        <meshStandardMaterial color="#784620" roughness={0.58} />
      </mesh>
      {Array.from({ length: clamped }).map((_, i) => (
        <mesh
          key={i}
          position={[startX + i * spacing, 0.3, 0.64]}
          rotation={[0, 0, -(i - (clamped - 1) / 2) * 0.03]}
          castShadow
        >
          <boxGeometry args={[0.15, 0.30, 0.024]} />
          <meshStandardMaterial map={backTex} roughness={0.34} />
        </mesh>
      ))}
    </group>
  );
}

export function Characters({
  manifest,
  statuses,
  handCounts,
  activeTurnVisual,
  animStates,
  onAnimationsFound,
}: {
  manifest: AssetManifest | null;
  statuses: AssetStatusMap;
  handCounts: [number, number, number, number];
  activeTurnVisual: number;
  animStates: Record<number, CharacterAnimState>;
  onAnimationsFound?: (key: string, names: string[]) => void;
}) {
  const s = manifest?.slots || {};

  const { size } = useThree();
  const aspect = size.width / Math.max(1, size.height);
  const portraitT = Math.min(1, Math.max(0, (1.1 - aspect) / (1.1 - 0.46)));
  const sideZ = -0.25 - portraitT * 0.78;
  const sideX = 2.25 - portraitT * 0.24;

  const seats: Array<{
    vs: number;
    key: 'nisa' | 'kakek_darmo' | 'rudi';
    pos: [number, number, number];
    fanPos: [number, number, number];
    ry: number;
    shirt: string;
    hair: string;
    glasses?: boolean;
  }> = [
    {
      vs: 1,
      key: 'nisa',
      pos: [-sideX, -1.65, sideZ],
      fanPos: [-sideX, 0.0, sideZ],
      ry: 1.32 - portraitT * 0.32,
      shirt: '#1fa06c',
      hair: '#17171f',
    },
    {
      vs: 2,
      key: 'kakek_darmo',
      pos: [0, -1.65, -2.28],
      fanPos: [0, 0.0, -2.28],
      ry: 0,
      shirt: '#e64d3b',
      hair: '#e2e6eb',
      glasses: true,
    },
    {
      vs: 3,
      key: 'rudi',
      pos: [sideX, -1.65, sideZ],
      fanPos: [sideX, 0.0, sideZ],
      ry: -1.32 + portraitT * 0.32,
      shirt: '#f7721b',
      hair: '#17171f',
    },
  ];

  return (
    <group>
      {seats.map((seat) => (
        <group key={seat.key}>
          <AssetSlot
            slotKey={seat.key}
            slot={s[seat.key]}
            status={statuses[seat.key]}
            activeAnim={animStates[seat.vs] || 'idle'}
            onAnimationsFound={onAnimationsFound}
            fallback={
              <OpponentStandIn
                shirtColor={seat.shirt}
                hairColor={seat.hair}
                hasGlasses={seat.glasses}
                position={seat.pos}
                rotationY={seat.ry}
                isTurn={activeTurnVisual === seat.vs}
              />
            }
          />
          <OpponentCardFan
            count={handCounts[seat.vs]}
            position={seat.fanPos}
            rotationY={seat.ry}
          />
        </group>
      ))}
    </group>
  );
}
