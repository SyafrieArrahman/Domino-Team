import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useAnimations, useGLTF } from '@react-three/drei';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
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
    const c = cloneSkinned(gltf.scene);
    c.traverse((obj: unknown) => {
      const m = obj as { isMesh?: boolean; castShadow?: boolean; receiveShadow?: boolean };
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return c;
  }, [gltf.scene]);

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
