import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Group } from 'three';
import type { AssetManifest, AssetStatusMap } from '../game/types';
import { AssetSlot } from './AssetSlot';
import { getCeramicFloorTexture, getRTSignTexture, getTableclothTexture } from './dominoTextures';

export const TABLE_SIZE = 4.0;
export const FELT_SIZE = 3.64;
export const FLOOR_Y = -1.65;

function TableStandIn() {
  const clothTex = useMemo(() => getTableclothTexture(), []);
  const rimW = (TABLE_SIZE - FELT_SIZE) / 2;

  return (
    <group>
      {/* Tabletop wood slab */}
      <mesh position={[0, -0.075, 0]} receiveShadow castShadow>
        <boxGeometry args={[TABLE_SIZE, 0.14, TABLE_SIZE]} />
        <meshStandardMaterial color="#7a4923" roughness={0.55} />
      </mesh>
      {/* Raised wood border */}
      {[
        { pos: [0, 0.012, (TABLE_SIZE - rimW) / 2] as [number, number, number], args: [TABLE_SIZE, 0.036, rimW] as [number, number, number] },
        { pos: [0, 0.012, -(TABLE_SIZE - rimW) / 2] as [number, number, number], args: [TABLE_SIZE, 0.036, rimW] as [number, number, number] },
        { pos: [(TABLE_SIZE - rimW) / 2, 0.012, 0] as [number, number, number], args: [rimW, 0.036, FELT_SIZE] as [number, number, number] },
        { pos: [-(TABLE_SIZE - rimW) / 2, 0.012, 0] as [number, number, number], args: [rimW, 0.036, FELT_SIZE] as [number, number, number] },
      ].map((r, i) => (
        <mesh key={i} position={r.pos} castShadow receiveShadow>
          <boxGeometry args={r.args} />
          <meshStandardMaterial color="#875126" roughness={0.48} />
        </mesh>
      ))}
      {/* Green batik vinyl tablecloth */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow>
        <planeGeometry args={[FELT_SIZE, FELT_SIZE]} />
        <meshStandardMaterial map={clothTex} roughness={0.36} metalness={0.04} />
      </mesh>
      {/* Table legs */}
      {[
        [-1.65, -1.65],
        [1.65, -1.65],
        [-1.65, 1.65],
        [1.65, 1.65],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, FLOOR_Y + 0.78, z]} castShadow receiveShadow>
          <boxGeometry args={[0.18, 1.56, 0.18]} />
          <meshStandardMaterial color="#613819" roughness={0.62} />
        </mesh>
      ))}
    </group>
  );
}

function PorchStandIn({ showCeiling }: { showCeiling: boolean }) {
  const floorTex = useMemo(() => getCeramicFloorTexture(), []);
  const signTex = useMemo(() => getRTSignTexture(), []);

  return (
    <group>
      {/* Vintage ceramic porch floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, -1.5]} receiveShadow>
        <planeGeometry args={[18, 16]} />
        <meshStandardMaterial map={floorTex} roughness={0.48} />
      </mesh>
      {/* Night yard ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y - 0.04, -6]} receiveShadow>
        <planeGeometry args={[52, 52]} />
        <meshStandardMaterial color="#1f3540" roughness={0.95} />
      </mesh>
      {/* Back walls framing doorway */}
      <mesh position={[-3.2, FLOOR_Y + 2.2, -5.2]} receiveShadow>
        <boxGeometry args={[5.2, 4.4, 0.35]} />
        <meshStandardMaterial color="#d8d7ce" roughness={0.85} />
      </mesh>
      <mesh position={[3.9, FLOOR_Y + 2.2, -5.2]} receiveShadow>
        <boxGeometry args={[5.2, 4.4, 0.35]} />
        <meshStandardMaterial color="#d8d7ce" roughness={0.85} />
      </mesh>
      <mesh position={[0.35, FLOOR_Y + 3.72, -5.2]}>
        <boxGeometry args={[2.6, 1.35, 0.35]} />
        <meshStandardMaterial color="#d8d7ce" roughness={0.85} />
      </mesh>
      {/* Warm living room interior blockout */}
      <mesh position={[0.35, FLOOR_Y + 2.1, -8.5]}>
        <planeGeometry args={[4.6, 4.2]} />
        <meshStandardMaterial color="#f2d69f" emissive="#80501d" emissiveIntensity={0.4} roughness={0.9} />
      </mesh>
      <mesh position={[0.55, FLOOR_Y + 0.42, -7.8]}>
        <boxGeometry args={[2.1, 0.6, 0.85]} />
        <meshStandardMaterial color="#e67e78" roughness={0.82} />
      </mesh>
      <mesh position={[0.55, FLOOR_Y + 0.9, -8.15]}>
        <boxGeometry args={[2.1, 0.72, 0.22]} />
        <meshStandardMaterial color="#e67e78" roughness={0.82} />
      </mesh>
      {/* Crisp KETUA RT 05 signboard */}
      <mesh position={[2.38, FLOOR_Y + 2.55, -4.98]}>
        <boxGeometry args={[1.18, 0.62, 0.05]} />
        <meshStandardMaterial map={signTex} roughness={0.35} />
      </mesh>
      {/* Porch roof eaves & warm wooden ceiling rafters (hidden in Top/Orbit views) */}
      <mesh position={[0.3, FLOOR_Y + 4.3, -4.2]}>
        <boxGeometry args={[12.2, 0.24, 3.2]} />
        <meshStandardMaterial color="#45535c" roughness={0.62} />
      </mesh>
      {showCeiling && (
        <group>
          <mesh position={[0, 4.35, -3.2]} rotation={[0.08, 0, 0]}>
            <boxGeometry args={[14, 0.14, 8.2]} />
            <meshStandardMaterial color="#875229" emissive="#2c1708" emissiveIntensity={0.65} roughness={0.82} />
          </mesh>
          {[-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.2].map((rx) => (
            <mesh key={rx} position={[rx, 4.18, -3.2]} rotation={[0.08, 0, 0]}>
              <boxGeometry args={[0.16, 0.22, 8.2]} />
              <meshStandardMaterial color="#a66835" emissive="#301a09" emissiveIntensity={0.55} roughness={0.74} />
            </mesh>
          ))}
          {/* Horizontal wooden fascia beam */}
          <mesh position={[0, 3.62, -4.65]}>
            <boxGeometry args={[14, 0.22, 0.22]} />
            <meshStandardMaterial color="#734520" emissive="#241206" emissiveIntensity={0.5} roughness={0.78} />
          </mesh>
        </group>
      )}
      {/* Hanging warm porch pendant lamp above table back */}
      {showCeiling && (
        <group position={[0, 2.55, -1.6]}>
          <mesh position={[0, 0.85, 0]}>
            <cylinderGeometry args={[0.015, 0.015, 1.7, 8]} />
            <meshStandardMaterial color="#3b3026" roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.0, 0]}>
            <coneGeometry args={[0.42, 0.24, 20, 1, true]} />
            <meshStandardMaterial color="#323438" roughness={0.42} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, -0.05, 0]}>
            <sphereGeometry args={[0.11, 14, 12]} />
            <meshBasicMaterial color="#fff1be" />
          </mesh>
        </group>
      )}
      {[-4.8, -1.25, 3.35].map((px) => (
        <mesh key={px} position={[px, FLOOR_Y + 2.15, -4.75]} castShadow>
          <boxGeometry args={[0.24, 4.3, 0.24]} />
          <meshStandardMaterial color="#d8d7ce" roughness={0.8} />
        </mesh>
      ))}
      {/* Porch white railing */}
      <mesh position={[-3.0, FLOOR_Y + 1.05, -4.75]}>
        <boxGeometry args={[3.45, 0.09, 0.16]} />
        <meshStandardMaterial color="#e2ecf2" roughness={0.55} />
      </mesh>
    </group>
  );
}

function KleponStandIn({ pos }: { pos: [number, number, number] }) {
  return (
    <group position={pos}>
      <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.28, 0.19, 0.045, 24]} />
        <meshStandardMaterial color="#f4f8fc" roughness={0.22} />
      </mesh>
      {[
        [-0.08, 0.08, 0.04],
        [0.04, 0.08, 0.08],
        [0.10, 0.08, -0.02],
        [-0.04, 0.08, -0.08],
        [0.0, 0.15, 0.0],
      ].map(([x, y, z], i) => (
        <mesh key={i} position={[x, y, z]} castShadow>
          <sphereGeometry args={[0.058, 12, 10]} />
          <meshStandardMaterial color="#7bc043" roughness={0.55} />
        </mesh>
      ))}
    </group>
  );
}

function CupStandIn({ pos, color, liquid }: { pos: [number, number, number]; color: string; liquid: string }) {
  return (
    <group position={pos}>
      <mesh position={[0, 0.015, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.19, 0.13, 0.028, 20]} />
        <meshStandardMaterial color="#f7e9b8" roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.105, 0]} castShadow>
        <cylinderGeometry args={[0.11, 0.084, 0.16, 20]} />
        <meshStandardMaterial color={color} roughness={0.24} />
      </mesh>
      <mesh position={[0, 0.18, 0]}>
        <cylinderGeometry args={[0.1, 0.1, 0.01, 18]} />
        <meshStandardMaterial color={liquid} roughness={0.18} />
      </mesh>
    </group>
  );
}

function GlassStandIn({ pos, color }: { pos: [number, number, number]; color: string }) {
  return (
    <group position={pos}>
      <mesh position={[0, 0.16, 0]} castShadow>
        <cylinderGeometry args={[0.088, 0.07, 0.32, 16]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.32} roughness={0.08} />
      </mesh>
      <mesh position={[0, 0.125, 0]}>
        <cylinderGeometry args={[0.076, 0.062, 0.24, 14]} />
        <meshStandardMaterial color={color} roughness={0.25} />
      </mesh>
    </group>
  );
}

function BananaTreeStandIn({ pos }: { pos: [number, number, number] }) {
  return (
    <group position={pos}>
      <mesh position={[0, 1.5, 0]} castShadow>
        <cylinderGeometry args={[0.18, 0.28, 3.0, 10]} />
        <meshStandardMaterial color="#677e48" roughness={0.85} />
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const ang = (i / 6) * Math.PI * 2;
        return (
          <group key={i} position={[0, 2.85, 0]} rotation={[0, ang, 0]}>
            <mesh position={[0, 0.2, 1.0]} rotation={[0.35, 0, 0]}>
              <boxGeometry args={[0.58, 0.04, 2.1]} />
              <meshStandardMaterial color="#439148" roughness={0.65} />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0.3, 2.2, 0.2]}>
        <cylinderGeometry args={[0.14, 0.1, 0.65, 8]} />
        <meshStandardMaterial color="#dce06d" roughness={0.55} />
      </mesh>
    </group>
  );
}

function BirdcageStandIn({ pos }: { pos: [number, number, number] }) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.z = Math.sin(clock.elapsedTime * 0.9) * 0.05;
  });
  return (
    <group ref={ref} position={pos}>
      <mesh position={[0, -0.35, 0]}>
        <cylinderGeometry args={[0.012, 0.012, 0.7, 6]} />
        <meshStandardMaterial color="#b78b56" />
      </mesh>
      <mesh position={[0, -0.92, 0]}>
        <cylinderGeometry args={[0.26, 0.26, 0.45, 10, 1, true]} />
        <meshStandardMaterial color="#ba8b4f" wireframe />
      </mesh>
    </group>
  );
}

function CatStandIn({ pos }: { pos: [number, number, number] }) {
  return (
    <group position={pos} rotation={[0, 0.35, 0]}>
      <mesh position={[0, 0.22, 0]}>
        <capsuleGeometry args={[0.13, 0.2, 6, 10]} />
        <meshStandardMaterial color="#7e8a92" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.42, 0.04]}>
        <sphereGeometry args={[0.13, 12, 10]} />
        <meshStandardMaterial color="#7e8a92" roughness={0.8} />
      </mesh>
    </group>
  );
}

export function TerasWorld({
  manifest,
  statuses,
  activeTurnVisual,
  showCeiling = true,
  hybridBg = true,
  onAnimationsFound,
}: {
  manifest: AssetManifest | null;
  statuses: AssetStatusMap;
  activeTurnVisual: number;
  showCeiling?: boolean;
  hybridBg?: boolean;
  onAnimationsFound?: (key: string, names: string[]) => void;
}) {
  const s = manifest?.slots || {};
  const tokenRef = useRef<THREE.Mesh>(null);
  const edgeTargets: Record<number, [number, number]> = {
    0: [0, 1.32],
    1: [-1.42, -0.1],
    2: [0, -1.32],
    3: [1.42, -0.1],
  };

  useFrame(({ clock }) => {
    if (!tokenRef.current) return;
    const [tx, tz] = edgeTargets[activeTurnVisual] || edgeTargets[0];
    tokenRef.current.position.x += (tx - tokenRef.current.position.x) * 0.1;
    tokenRef.current.position.z += (tz - tokenRef.current.position.z) * 0.1;
    const mat = tokenRef.current.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = 0.8 + Math.sin(clock.elapsedTime * 4) * 0.28;
  });

  const floorTex = useMemo(() => getCeramicFloorTexture(), []);

  return (
    <group>
      {hybridBg ? (
        /* Invisible shadow catcher so 3D table & characters cast soft grounded shadows onto painted 2D floor */
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, -1.0]} receiveShadow>
          <planeGeometry args={[14, 14]} />
          <shadowMaterial transparent opacity={0.32} />
        </mesh>
      ) : (
        <>
          {/* Full 3D background mode */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, -1.5]} receiveShadow>
            <planeGeometry args={[18, 16]} />
            <meshStandardMaterial map={floorTex} roughness={0.48} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y - 0.04, -6]} receiveShadow>
            <planeGeometry args={[52, 52]} />
            <meshStandardMaterial color="#1f3540" roughness={0.95} />
          </mesh>

          {showCeiling && (
            <group>
              <mesh position={[0, 4.35, -3.2]} rotation={[0.08, 0, 0]}>
                <boxGeometry args={[14, 0.14, 8.2]} />
                <meshStandardMaterial color="#875229" emissive="#2c1708" emissiveIntensity={0.65} roughness={0.82} />
              </mesh>
              {[-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.2].map((rx) => (
                <mesh key={rx} position={[rx, 4.18, -3.2]} rotation={[0.08, 0, 0]}>
                  <boxGeometry args={[0.16, 0.22, 8.2]} />
                  <meshStandardMaterial color="#a66835" emissive="#301a09" emissiveIntensity={0.55} roughness={0.74} />
                </mesh>
              ))}
              <mesh position={[0, 3.62, -4.65]}>
                <boxGeometry args={[14, 0.22, 0.22]} />
                <meshStandardMaterial color="#734520" emissive="#241206" emissiveIntensity={0.5} roughness={0.78} />
              </mesh>
              <group position={[0, 2.55, -1.6]}>
                <mesh position={[0, 0.85, 0]}>
                  <cylinderGeometry args={[0.015, 0.015, 1.7, 8]} />
                  <meshStandardMaterial color="#3b3026" roughness={0.7} />
                </mesh>
                <mesh position={[0, 0.0, 0]}>
                  <coneGeometry args={[0.42, 0.24, 20, 1, true]} />
                  <meshStandardMaterial color="#323438" roughness={0.42} side={THREE.DoubleSide} />
                </mesh>
                <mesh position={[0, -0.05, 0]}>
                  <sphereGeometry args={[0.11, 14, 12]} />
                  <meshBasicMaterial color="#fff1be" />
                </mesh>
              </group>
            </group>
          )}

          <AssetSlot
            slotKey="teras_rt05"
            slot={s.teras_rt05}
            status={statuses.teras_rt05}
            fallback={<PorchStandIn showCeiling={false} />}
            onAnimationsFound={onAnimationsFound}
          />
          <AssetSlot
            slotKey="pohon_pisang_kiri"
            slot={s.pohon_pisang_kiri}
            status={statuses.pohon_pisang_kiri}
            fallback={<BananaTreeStandIn pos={[-4.8, FLOOR_Y, -2.6]} />}
          />
          <AssetSlot
            slotKey="pohon_pisang_kanan"
            slot={s.pohon_pisang_kanan}
            status={statuses.pohon_pisang_kanan}
            fallback={<BananaTreeStandIn pos={[4.5, FLOOR_Y, -2.4]} />}
          />
          <AssetSlot
            slotKey="lampu_jalan"
            slot={s.lampu_jalan}
            status={statuses.lampu_jalan}
            fallback={
              <group position={[-4.3, FLOOR_Y, -6.2]}>
                <mesh position={[0, 2.2, 0]}>
                  <cylinderGeometry args={[0.05, 0.07, 4.4, 8]} />
                  <meshStandardMaterial color="#3b4952" roughness={0.5} />
                </mesh>
                <mesh position={[0.15, 4.35, 0]}>
                  <sphereGeometry args={[0.18, 12, 10]} />
                  <meshBasicMaterial color="#eaffd8" />
                </mesh>
              </group>
            }
          />
          <AssetSlot
            slotKey="kucing"
            slot={s.kucing}
            status={statuses.kucing}
            activeAnim="idle"
            fallback={<CatStandIn pos={[-2.55, FLOOR_Y + 1.09, -4.65]} />}
          />
          <AssetSlot
            slotKey="sangkar_burung"
            slot={s.sangkar_burung}
            status={statuses.sangkar_burung}
            fallback={<BirdcageStandIn pos={[-1.92, FLOOR_Y + 4.1, -3.55]} />}
          />
        </>
      )}

      {/* Table */}
      <AssetSlot
        slotKey="meja_domino"
        slot={s.meja_domino}
        status={statuses.meja_domino}
        fallback={<TableStandIn />}
      />

      {/* Table props */}
      <AssetSlot
        slotKey="klepon"
        slot={s.klepon}
        status={statuses.klepon}
        fallback={<KleponStandIn pos={[-1.32, 0, 1.32]} />}
      />
      <AssetSlot
        slotKey="kopi_susu"
        slot={s.kopi_susu}
        status={statuses.kopi_susu}
        fallback={<CupStandIn pos={[1.35, 0, 1.28]} color="#7accc8" liquid="#d48735" />}
      />
      <AssetSlot
        slotKey="kopi_tubruk"
        slot={s.kopi_tubruk}
        status={statuses.kopi_tubruk}
        fallback={<CupStandIn pos={[-0.78, 0, -1.52]} color="#f0f4f7" liquid="#2b1b12" />}
      />
      <AssetSlot
        slotKey="es_susu"
        slot={s.es_susu}
        status={statuses.es_susu}
        fallback={<GlassStandIn pos={[-1.38, 0, -1.45]} color="#fff3dc" />}
      />
      <AssetSlot
        slotKey="es_jeruk"
        slot={s.es_jeruk}
        status={statuses.es_jeruk}
        fallback={<GlassStandIn pos={[1.22, 0, -1.48]} color="#f9b024" />}
      />

      {/* Active turn glowing coaster token */}
      <mesh ref={tokenRef} position={[0, 0.016, 1.32]}>
        <cylinderGeometry args={[0.125, 0.135, 0.024, 24]} />
        <meshStandardMaterial color="#fff8d6" emissive="#ffe07a" emissiveIntensity={0.9} roughness={0.2} />
      </mesh>
    </group>
  );
}
