import { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Group } from 'three';
import type { DominoTile } from '../game/types';
import { getDominoBackTexture, getDominoFaceTexture } from './dominoTextures';

function HandTile({
  tile,
  index,
  total,
  playable,
  selected,
  onClick,
}: {
  tile: DominoTile;
  index: number;
  total: number;
  playable: boolean;
  selected: boolean;
  onClick: (tile: DominoTile) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);

  const faceTex = useMemo(() => getDominoFaceTexture(tile.a, tile.b, 'vertical'), [tile.a, tile.b]);
  const backTex = useMemo(() => getDominoBackTexture(), []);

  const materials = useMemo(() => {
    const edge = new THREE.MeshStandardMaterial({
      color: selected ? '#ffe066' : '#e6d4b3',
      emissive: selected ? '#ffbb29' : '#000000',
      emissiveIntensity: selected ? 0.65 : 0,
      roughness: 0.3,
    });
    const front = new THREE.MeshStandardMaterial({
      map: faceTex,
      color: playable ? '#ffffff' : '#858098',
      emissive: selected ? '#ffca44' : '#000000',
      emissiveIntensity: selected ? 0.25 : 0,
      roughness: 0.22,
      metalness: 0.08,
    });
    const back = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.32 });
    return [edge, edge, edge, edge, front, back];
  }, [faceTex, backTex, playable, selected]);

  const tileW = total > 6 ? 0.235 : 0.26;
  const tileH = total > 6 ? 0.45 : 0.49;
  const stepX = total > 6 ? 0.246 : 0.275;
  const startX = -((total - 1) * stepX) / 2;
  const baseX = startX + index * stepX;
  const baseY = selected ? 0.14 : playable ? 0.035 : 0.0;
  const baseZ = selected ? 0.07 : 0.0;

  useFrame(() => {
    if (!meshRef.current) return;
    const targetY = baseY + (hovered && playable ? 0.075 : 0);
    meshRef.current.position.y += (targetY - meshRef.current.position.y) * 0.22;
  });

  return (
    <mesh
      ref={meshRef}
      position={[baseX, baseY, baseZ]}
      material={materials}
      castShadow
      onPointerOver={(e) => {
        e.stopPropagation();
        if (playable) {
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'default';
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (playable) onClick(tile);
      }}
    >
      <boxGeometry args={[tileW, tileH, 0.04]} />
    </mesh>
  );
}

export function PlayerHand3D({
  hand,
  isHumanTurn,
  legalTileIds,
  selectedTileId,
  visible,
  onTileClick,
}: {
  hand: DominoTile[];
  isHumanTurn: boolean;
  legalTileIds: Set<string>;
  selectedTileId: string | null;
  visible: boolean;
  onTileClick: (tile: DominoTile) => void;
}) {
  const groupRef = useRef<Group>(null);
  const { camera, size } = useThree();
  const forward = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);

  const stepX = hand.length > 6 ? 0.246 : 0.275;
  const tileW = hand.length > 6 ? 0.235 : 0.26;
  const rawSpan = Math.max(1.0, (hand.length - 1) * stepX + tileW + 0.14);
  const rackWidth = rawSpan + 0.12;
  const edgeSpan = rawSpan / 2;

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    groupRef.current.visible = visible && hand.length > 0;
    if (!visible) return;

    const pCam = camera as THREE.PerspectiveCamera;
    const dist = 2.05;
    const vFovRad = THREE.MathUtils.degToRad(pCam.fov || 52);
    const aspect = size.width / Math.max(1, size.height);
    const visibleH = 2 * dist * Math.tan(vFovRad / 2);
    const visibleW = visibleH * aspect;

    // Fit full wooden rack + all tiles cleanly inside viewport on every screen size
    const targetFillW = aspect < 0.85 ? 0.84 : 0.56;
    const scale = Math.min(1.05, Math.max(0.55, (visibleW * targetFillW) / rackWidth));
    const yOffset = aspect < 0.85 ? -visibleH * 0.345 : -visibleH * 0.34;

    forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);

    groupRef.current.position
      .copy(camera.position)
      .addScaledVector(forward, dist)
      .addScaledVector(up, yOffset + Math.sin(clock.elapsedTime * 1.4) * 0.006);
    groupRef.current.quaternion.copy(camera.quaternion);
    groupRef.current.rotation.x -= 0.08;
    groupRef.current.scale.setScalar(scale);
  });

  return (
    <group ref={groupRef}>
      {/* Warm wooden domino holder rack (matching mobile portrait reference!) */}
      <mesh position={[0, -0.225, -0.025]} castShadow receiveShadow>
        <boxGeometry args={[rackWidth, 0.085, 0.14]} />
        <meshStandardMaterial color="#7d4a22" roughness={0.55} />
      </mesh>
      <mesh position={[0, -0.175, 0.048]} castShadow>
        <boxGeometry args={[rackWidth, 0.065, 0.032]} />
        <meshStandardMaterial color="#965b2d" roughness={0.48} />
      </mesh>
      <mesh position={[0, -0.10, -0.06]} castShadow>
        <boxGeometry args={[rackWidth, 0.24, 0.025]} />
        <meshStandardMaterial color="#673a18" roughness={0.62} />
      </mesh>

      {/* Stand-in forearms framing outer edges of wooden rack */}
      <mesh position={[-edgeSpan - 0.28, -0.31, 0.09]} rotation={[0, 0, -1.04]}>
        <capsuleGeometry args={[0.085, 0.52, 6, 12]} />
        <meshStandardMaterial color="#dca071" roughness={0.55} />
      </mesh>
      <mesh position={[edgeSpan + 0.28, -0.31, 0.09]} rotation={[0, 0, 1.04]}>
        <capsuleGeometry args={[0.085, 0.52, 6, 12]} />
        <meshStandardMaterial color="#dca071" roughness={0.55} />
      </mesh>

      {hand.map((tile, idx) => (
        <HandTile
          key={tile.id}
          tile={tile}
          index={idx}
          total={hand.length}
          playable={isHumanTurn && legalTileIds.has(tile.id)}
          selected={selectedTileId === tile.id}
          onClick={onTileClick}
        />
      ))}
    </group>
  );
}
