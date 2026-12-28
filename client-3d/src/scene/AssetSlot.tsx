import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Group } from 'three';
import type { AssetManifest, AssetSlotConfig, AssetStatusMap, CharacterAnimState } from '../game/types';

export function useAssetManifest() {
  const [manifest, setManifest] = useState<AssetManifest | null>(null);
  const [statuses, setStatuses] = useState<AssetStatusMap>({});
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(`/models/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as AssetManifest;
        if (cancelled) return;
        setManifest(data);

        const initial: AssetStatusMap = {};
        Object.keys(data.slots).forEach((k) => {
          initial[k] = 'checking';
        });
        setStatuses(initial);

        await Promise.all(
          Object.entries(data.slots).map(async ([key, slot]) => {
            try {
              const head = await fetch(`${slot.url}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
              const ctype = (head.headers.get('content-type') || '').toLowerCase();
              const exists = head.ok && !ctype.includes('text/html');
              if (!cancelled) {
                setStatuses((prev) => ({ ...prev, [key]: exists ? 'loaded' : 'missing' }));
              }
            } catch {
              if (!cancelled) {
                setStatuses((prev) => ({ ...prev, [key]: 'missing' }));
              }
            }
          })
        );
      } catch {
        // Ignore manifest errors in early offline dev
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  return {
    manifest,
    statuses,
    reload: () => {
      // Clear drei GLTF cache so newly replaced .glb files reload fresh
      if (manifest) {
        Object.values(manifest.slots).forEach((s) => useGLTF.clear(s.url));
      }
      setReloadTick((t) => t + 1);
    },
  };
}

class ModelErrorBoundary extends Component<
  { fallback: React.ReactNode; onError?: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch() {
    this.props.onError?.();
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function materialBatchKey(mat: THREE.Material): string {
  const std = mat as THREE.MeshStandardMaterial;
  const col = std.color ? std.color.getHexString() : 'none';
  const em = std.emissive ? std.emissive.getHexString() : 'none';
  const mapId = std.map ? std.map.uuid : 'nomap';
  return `${mat.type}|${col}|${em}|${(std.roughness ?? 0.5).toFixed(2)}|${(std.metalness ?? 0).toFixed(2)}|${(mat.opacity ?? 1).toFixed(2)}|${mat.transparent ? 1 : 0}|${mapId}`;
}

function optimizeStaticScene(source: THREE.Object3D): THREE.Group {
  const cloned = cloneSkinned(source);
  cloned.updateMatrixWorld(true);

  let hasSkinned = false;
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const meshCount = { total: 0 };

  cloned.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
    if ((obj as THREE.Mesh).isMesh) meshCount.total += 1;
  });

  if (hasSkinned || meshCount.total <= 2) {
    cloned.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        m.castShadow = !mat?.transparent;
        m.receiveShadow = true;
      }
    });
    const wrap = new THREE.Group();
    wrap.add(cloned);
    return wrap;
  }

  let aborted = false;
  cloned.traverse((obj) => {
    if (aborted) return;
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    if (Array.isArray(m.material)) {
      aborted = true;
      return;
    }
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    geo.applyMatrix4(m.matrixWorld);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    // Keep only position + normal (+ uv when present uniformly later) for safe merge
    for (const attr of Object.keys(geo.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        geo.deleteAttribute(attr);
      }
    }
    const key = materialBatchKey(m.material);
    const bucket = buckets.get(key);
    if (bucket) bucket.geos.push(geo);
    else buckets.set(key, { mat: m.material, geos: [geo] });
  });

  if (aborted || buckets.size === 0) {
    cloned.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        m.castShadow = !mat?.transparent;
        m.receiveShadow = true;
      }
    });
    const wrap = new THREE.Group();
    wrap.add(cloned);
    return wrap;
  }

  const mergedGroup = new THREE.Group();
  for (const { mat, geos } of buckets.values()) {
    const allHaveUv = geos.every((g) => Boolean(g.getAttribute('uv')));
    if (!allHaveUv) {
      geos.forEach((g) => {
        if (g.getAttribute('uv')) g.deleteAttribute('uv');
      });
    }
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) {
      geos.forEach((g) => {
        const mesh = new THREE.Mesh(g, mat);
        mesh.castShadow = !mat.transparent;
        mesh.receiveShadow = true;
        mergedGroup.add(mesh);
      });
      continue;
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = !mat.transparent;
    mesh.receiveShadow = true;
    mergedGroup.add(mesh);
  }
  return mergedGroup;
}

function LoadedGltf({
  slot,
  activeAnim = 'idle',
  onAnimationsFound,
}: {
  slot: AssetSlotConfig;
  activeAnim?: CharacterAnimState;
  onAnimationsFound?: (names: string[]) => void;
}) {
  const gltf = useGLTF(slot.url);
  const groupRef = useRef<Group>(null);

  const clonedScene = useMemo(() => {
    if (gltf.animations.length === 0) {
      return optimizeStaticScene(gltf.scene);
    }
    const c = cloneSkinned(gltf.scene);
    c.traverse((obj: unknown) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        m.castShadow = !mat?.transparent;
        m.receiveShadow = true;
      }
    });
    return c;
  }, [gltf.scene, gltf.animations.length]);

  const { actions, names } = useAnimations(gltf.animations, groupRef);

  useEffect(() => {
    if (names.length > 0) onAnimationsFound?.(names);
  }, [names, onAnimationsFound]);

  useEffect(() => {
    if (names.length === 0) return;
    const matchName =
      names.find((n) => n.toLowerCase() === activeAnim.toLowerCase()) ||
      names.find((n) => n.toLowerCase().includes(activeAnim.toLowerCase())) ||
      names.find((n) => n.toLowerCase().includes('idle')) ||
      names[0];
    const action = actions[matchName];
    if (!action) return;

    Object.values(actions).forEach((a) => {
      if (a && a !== action) a.fadeOut(0.22);
    });
    action.reset().fadeIn(0.22).play();
  }, [activeAnim, actions, names]);

  return (
    <group
      ref={groupRef}
      position={slot.position}
      rotation={slot.rotation}
      scale={slot.scale}
    >
      <primitive object={clonedScene} />
    </group>
  );
}

export function AssetSlot({
  slotKey,
  slot,
  status,
  activeAnim,
  fallback,
  onAnimationsFound,
}: {
  slotKey: string;
  slot?: AssetSlotConfig;
  status?: 'checking' | 'loaded' | 'missing' | 'error';
  activeAnim?: CharacterAnimState;
  fallback: React.ReactNode;
  onAnimationsFound?: (slotKey: string, names: string[]) => void;
}) {
  if (!slot || status !== 'loaded') {
    return <>{fallback}</>;
  }

  return (
    <ModelErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <LoadedGltf
          slot={slot}
          activeAnim={activeAnim}
          onAnimationsFound={(names) => onAnimationsFound?.(slotKey, names)}
        />
      </Suspense>
    </ModelErrorBoundary>
  );
}
