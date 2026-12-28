import { useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type {
  AssetManifest,
  AssetStatusMap,
  CameraViewMode,
  ChainNode,
  CharacterAnimState,
  DominoTile,
} from '../game/types';
import { TerasWorld } from './TerasWorld';
import { Characters } from './Characters';
import { DominoBoard3D } from './DominoBoard3D';
import { PlayerHand3D } from './PlayerHand3D';

function CameraRig({
  cameraMode,
  shakeRef,
}: {
  cameraMode: CameraViewMode;
  shakeRef: React.MutableRefObject<number>;
}) {
  const { camera, size } = useThree();
  const targetPos = useRef(new THREE.Vector3(0, 2.25, 3.85));
  const targetLook = useRef(new THREE.Vector3(0, 0.3, -0.58));
  const curLook = useRef(new THREE.Vector3(0, 0.3, -0.58));

  const aspect = size.width / Math.max(1, size.height);
  // 0 on desktop landscape (aspect >= 1.25), 1 on tall mobile portrait (aspect <= 0.46)
  const portraitT = Math.min(1, Math.max(0, (1.25 - aspect) / (1.25 - 0.46)));

  useEffect(() => {
    const pCamera = camera as THREE.PerspectiveCamera;
    if (cameraMode === 'pov') {
      pCamera.fov = 52 + portraitT * 20; // 52° desktop → 72° close portrait POV
    } else if (cameraMode === 'top') {
      pCamera.fov = 50 + portraitT * 18; // 50° desktop → 68° portrait top view
    } else {
      pCamera.fov = 52;
    }
    pCamera.updateProjectionMatrix();
  }, [camera, cameraMode, portraitT]);

  useFrame(({ pointer }) => {
    if (cameraMode === 'orbit') {
      if (shakeRef.current > 0.002) {
        shakeRef.current *= 0.85;
      } else {
        shakeRef.current = 0;
      }
      return;
    }

    if (cameraMode === 'top') {
      const ty = 4.95 + portraitT * 0.8;
      const tz = 1.75 + portraitT * 0.45;
      targetPos.current.set(0, ty, tz);
      targetLook.current.set(0, 0, -0.1);
    } else {
      // Closer seated POV on portrait so the domino table fills the screen big & clear
      const py = 2.25 + portraitT * 0.25;
      const pz = 3.85 + portraitT * 1.35;
      const ly = 0.30 - portraitT * 0.04;
      const lz = -0.58 - portraitT * 0.12;
      const parallaxScale = 1 - portraitT * 0.82;
      targetPos.current.set(pointer.x * 0.14 * parallaxScale, py + pointer.y * 0.05 * parallaxScale, pz);
      targetLook.current.set(pointer.x * 0.12 * parallaxScale, ly + pointer.y * 0.07 * parallaxScale, lz);
    }

    camera.position.lerp(targetPos.current, 0.12);
    curLook.current.lerp(targetLook.current, 0.12);

    if (shakeRef.current > 0.002) {
      camera.position.x += (Math.random() - 0.5) * shakeRef.current;
      camera.position.y += (Math.random() - 0.5) * shakeRef.current * 0.7;
      shakeRef.current *= 0.84;
    } else {
      shakeRef.current = 0;
    }
    camera.lookAt(curLook.current);
  });

  if (cameraMode === 'orbit') {
    return (
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI * 0.49}
        minDistance={1.5}
        maxDistance={12}
        target={[0, 0.25, -0.5]}
      />
    );
  }
  return null;
}

export function DominoScene({
  manifest,
  statuses,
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
  animStates,
  cameraMode,
  hybridBg,
  shakeRef,
  onTileClick,
  onDropClick,
  onAnimationsFound,
}: {
  manifest: AssetManifest | null;
  statuses: AssetStatusMap;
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
  animStates: Record<number, CharacterAnimState>;
  cameraMode: CameraViewMode;
  hybridBg: boolean;
  shakeRef: React.MutableRefObject<number>;
  onTileClick: (tile: DominoTile) => void;
  onDropClick: (side: 'left' | 'right' | 'center') => void;
  onAnimationsFound?: (key: string, names: string[]) => void;
}) {
  return (
    <div className="canvas-wrap">
      {hybridBg && (
        <div
          className={`hybrid-backdrop ${cameraMode !== 'pov' ? 'is-dimmed' : ''}`}
          aria-hidden="true"
        />
      )}
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        camera={{ position: [0, 2.22, 3.72], fov: 52, near: 0.1, far: 100 }}
        gl={{
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.12,
        }}
      >
        {!hybridBg && <color attach="background" args={['#1d3a4f']} />}
        {!hybridBg && <fogExp2 attach="fog" args={['#2b5163', 0.032]} />}

        {/* Lightweight baked PBR reflections (rendered once at startup) */}
        <Environment resolution={64} frames={1}>
          <Lightformer form="ring" intensity={1.7} color="#ffe3b3" position={[0, 5, 1]} rotation={[Math.PI / 2, 0, 0]} scale={6} />
          <Lightformer form="rect" intensity={1.0} color="#7bc0e8" position={[6, 4, -5]} rotation={[0, -Math.PI / 3, 0]} scale={[8, 4, 1]} />
          <Lightformer form="rect" intensity={1.2} color="#ffbe70" position={[0, 1.5, -8]} scale={[4, 3, 1]} />
        </Environment>

        {/* Optimized 3-light rig: cool night hemi + 1 shadow-casting key dirLight + 1 warm doorway fill */}
        <hemisphereLight args={['#a9d5f0', '#3d4f3f', 1.05]} />
        <directionalLight
          position={[2.8, 6.2, 3.4]}
          intensity={1.65}
          color="#ffe9c8"
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0005}
          shadow-normalBias={0.03}
          shadow-camera-near={1}
          shadow-camera-far={18}
          shadow-camera-left={-5.5}
          shadow-camera-right={5.5}
          shadow-camera-top={5.5}
          shadow-camera-bottom={-5.5}
        />
        <pointLight position={[0.35, 1.35, -6.2]} intensity={14} distance={14} decay={1.5} color="#ffcb7a" />

        <TerasWorld
          manifest={manifest}
          statuses={statuses}
          activeTurnVisual={activeTurnVisual}
          showCeiling={cameraMode === 'pov'}
          hybridBg={hybridBg}
          onAnimationsFound={onAnimationsFound}
        />

        <Characters
          manifest={manifest}
          statuses={statuses}
          handCounts={handCounts}
          activeTurnVisual={activeTurnVisual}
          animStates={animStates}
          onAnimationsFound={onAnimationsFound}
        />

        <DominoBoard3D
          chain={chain}
          anchorIndex={anchorIndex}
          selectedTile={selectedTile}
          lastPlayedTileId={lastPlayedTileId}
          showLeftDrop={showLeftDrop}
          showRightDrop={showRightDrop}
          showCenterDrop={showCenterDrop}
          onDropClick={onDropClick}
        />

        <PlayerHand3D
          hand={myHand}
          isHumanTurn={isHumanTurn}
          legalTileIds={legalTileIds}
          selectedTileId={selectedTileId}
          visible={cameraMode === 'pov'}
          onTileClick={onTileClick}
        />

        {/* Baked once (frames={1}) instead of re-rendering 60x/sec */}
        <ContactShadows frames={1} resolution={256} position={[0, 0.005, 0]} opacity={0.32} scale={5} blur={1.8} far={2} />
        <CameraRig cameraMode={cameraMode} shakeRef={shakeRef} />
      </Canvas>
    </div>
  );
}
