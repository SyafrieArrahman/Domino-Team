import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Board } from '../game/core';
import type { ChainNode, DominoTile } from '../game/types';
import { getArrowTexture, getDominoBackTexture, getDominoFaceTexture } from './dominoTextures';
import { FELT_SIZE } from './TerasWorld';

function PlacedTile({
  a,
  b,
  orient,
  position,
  width,
  height,
  isLast,
}: {
  a: number;
  b: number;
  orient: 'vertical' | 'horizontal';
  position: [number, number, number];
  width: number;
  height: number;
  isLast: boolean;
}) {
  const faceTex = useMemo(() => getDominoFaceTexture(a, b, orient), [a, b, orient]);
  const backTex = useMemo(() => getDominoBackTexture(), []);

  const materials = useMemo(() => {
    const side = new THREE.MeshStandardMaterial({
      color: isLast ? '#ffe47c' : '#e6d4b3',
      emissive: isLast ? '#ffbf2e' : '#000000',
      emissiveIntensity: isLast ? 0.65 : 0,
      roughness: 0.3,
    });
    const top = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.24,
      metalness: 0.08,
    });
    const bottom = new THREE.MeshStandardMaterial({
      map: backTex,
      roughness: 0.34,
    });
    return [side, side, top, bottom, side, side];
  }, [faceTex, backTex, isLast]);

  return (
    <mesh position={position} material={materials} castShadow receiveShadow>
      <boxGeometry args={[width, 0.052, height]} />
    </mesh>
  );
}

function DropArrow({
  position,
  size,
  side,
  onClick,
}: {
  position: [number, number, number];
  size: [number, number];
  side: 'left' | 'right' | 'center';
  onClick: (side: 'left' | 'right' | 'center') => void;
}) {
  const arrowRef = useRef<THREE.Mesh>(null);
  const arrowTex = useMemo(() => getArrowTexture(side === 'center' ? 'gold' : 'cyan'), [side]);

  useFrame(({ clock }) => {
    if (arrowRef.current) {
      arrowRef.current.position.y = 0.24 + Math.sin(clock.elapsedTime * 5) * 0.05;
    }
  });

  return (
    <group position={position}>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.015, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onClick(side);
        }}
        onPointerOver={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default';
        }}
      >
        <planeGeometry args={size} />
        <meshBasicMaterial
          color={side === 'center' ? '#ffe066' : '#5ff6ff'}
          transparent
          opacity={0.55}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={arrowRef} position={[0, 0.24, 0]} rotation={[-Math.PI * 0.25, 0, 0]}>
        <planeGeometry args={[0.32, 0.32]} />
        <meshBasicMaterial map={arrowTex} transparent opacity={0.94} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function DominoBoard3D({
  chain,
  anchorIndex,
  selectedTile,
  lastPlayedTileId,
  showLeftDrop,
  showRightDrop,
  showCenterDrop,
  onDropClick,
}: {
  chain: ChainNode[];
  anchorIndex: number;
  selectedTile: DominoTile | null;
  lastPlayedTileId: string | null;
  showLeftDrop: boolean;
  showRightDrop: boolean;
  showCenterDrop: boolean;
  onDropClick: (side: 'left' | 'right' | 'center') => void;
}) {
  const layout = useMemo(
    () => Board.placeChainNode(chain, anchorIndex, selectedTile),
    [chain, anchorIndex, selectedTile]
  );

  const { scale, offsetX, offsetZ } = useMemo(() => {
    const bw = Math.max(220, layout.bounds.maxX - layout.bounds.minX + 60);
    const bh = Math.max(150, layout.bounds.maxY - layout.bounds.minY + 60);
    const s = Math.min(0.0076, (FELT_SIZE * 0.8) / bw, (FELT_SIZE * 0.66) / bh);
    const cx = (layout.bounds.minX + layout.bounds.maxX) / 2;
    const cy = (layout.bounds.minY + layout.bounds.maxY) / 2;
    return {
      scale: s,
      offsetX: -cx * s,
      offsetZ: -cy * s - 0.14,
    };
  }, [layout.bounds]);

  return (
    <group>
      {layout.items.map((item) => {
        const x = (item.x + item.w / 2) * scale + offsetX;
        const z = (item.y + item.h / 2) * scale + offsetZ;
        return (
          <PlacedTile
            key={item.node.id}
            a={item.first}
            b={item.second}
            orient={item.orientation}
            position={[x, 0.032, z]}
            width={item.w * scale * 0.96}
            height={item.h * scale * 0.96}
            isLast={item.node.id === lastPlayedTileId}
          />
        );
      })}

      {showCenterDrop && (
        <DropArrow
          position={[0, 0, -0.14]}
          size={[0.38, 0.62]}
          side="center"
          onClick={onDropClick}
        />
      )}

      {showLeftDrop && layout.leftDrop && (
        <DropArrow
          position={[
            (layout.leftDrop.x + layout.leftDrop.w / 2) * scale + offsetX,
            0,
            (layout.leftDrop.y + layout.leftDrop.h / 2) * scale + offsetZ,
          ]}
          size={[Math.max(0.28, layout.leftDrop.w * scale * 1.08), Math.max(0.28, layout.leftDrop.h * scale * 1.08)]}
          side="left"
          onClick={onDropClick}
        />
      )}

      {showRightDrop && layout.rightDrop && (
        <DropArrow
          position={[
            (layout.rightDrop.x + layout.rightDrop.w / 2) * scale + offsetX,
            0,
            (layout.rightDrop.y + layout.rightDrop.h / 2) * scale + offsetZ,
          ]}
          size={[Math.max(0.28, layout.rightDrop.w * scale * 1.08), Math.max(0.28, layout.rightDrop.h * scale * 1.08)]}
          side="right"
          onClick={onDropClick}
        />
      )}
    </group>
  );
}
