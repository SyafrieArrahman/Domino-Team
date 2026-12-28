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

  const tileW = total > 6 ? 0.24 : 0.265;
  const tileH = total > 6 ? 0.46 : 0.49;
  const stepX = total > 6 ? 0.248 : 0.275;
  const startX = -((total - 1) * stepX) / 2;
  const norm = total > 1 ? (index / (total - 1)) * 2 - 1 : 0;
  const baseX = startX + index * stepX;
  const baseY = -Math.abs(norm) * 0.018 + (selected ? 0.13 : playable ? 0.04 : -0.02);
  const baseZ = -Math.abs(norm) * 0.014 + (selected ? 0.08 : 0);

  useFrame(() => {
    if (!meshRef.current) return;
    const targetY = baseY + (hovered && playable ? 0.085 : 0);
    meshRef.current.position.y += (targetY - meshRef.current.position.y) * 0.22;
  });

  return (
    <mesh
      ref={meshRef}
      position={[baseX, baseY, baseZ]}
      rotation={[0, 0, -norm * 0.032]}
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
      <boxGeometry args={[tileW, tileH, 0.038]} />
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

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    groupRef.current.visible = visible && hand.length > 0;
    if (!visible) return;
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const aspect = size.width / Math.max(1, size.height);
    const scale = aspect < 0.85 ? 0.72 : aspect < 1.15 ? 0.88 : 1.0;

    groupRef.current.position
      .copy(camera.position)
      .addScaledVector(forward, 1.96)
      .addScaledVector(up, -0.56 + Math.sin(clock.elapsedTime * 1.4) * 0.008);
    groupRef.current.quaternion.copy(camera.quaternion);
    groupRef.current.rotation.x -= 0.07;
    groupRef.current.scale.setScalar(scale);
  });

  const edgeSpan = Math.max(0.45, ((hand.length - 1) * (hand.length > 6 ? 0.248 : 0.275)) / 2 + 0.16);

  return (
    <group ref={groupRef}>
      {/* Stand-in first-person forearms framing player's domino tiles */}
      <mesh position={[-edgeSpan - 0.30, -0.32, 0.08]} rotation={[0, 0, -1.02]}>
        <capsuleGeometry args={[0.095, 0.62, 6, 12]} />
        <meshStandardMaterial color="#dca071" roughness={0.55} />
      </mesh>
      <mesh position={[edgeSpan + 0.30, -0.32, 0.08]} rotation={[0, 0, 1.02]}>
        <capsuleGeometry args={[0.095, 0.62, 6, 12]} />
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
