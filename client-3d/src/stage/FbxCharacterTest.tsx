import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { ArenaId } from '../game/types';

interface FbxCharacterTestProps {
  url: string;
  fallbackSrc: string;
  alt: string;
  arena: ArenaId;
  lookX: number;
  className?: string;
}

function getArenaLight(arena: ArenaId) {
  if (arena === 'teras' || arena === 'warkop') {
    return { hemiSky: 0xffe2b8, hemiGround: 0x2b201c, hemiInt: 1.35, keyColor: 0xffce84, keyInt: 1.9, rimColor: 0x90b4ff, rimInt: 0.9, exposure: 1.1 };
  }
  if (arena === 'magenta') {
    return { hemiSky: 0xffffff, hemiGround: 0x666666, hemiInt: 1.4, keyColor: 0xffffff, keyInt: 1.4, rimColor: 0xffffff, rimInt: 0.5, exposure: 1.05 };
  }
  return { hemiSky: 0xfff6e3, hemiGround: 0x8a6140, hemiInt: 1.65, keyColor: 0xffe8bd, keyInt: 2.0, rimColor: 0xe3f2ff, rimInt: 0.9, exposure: 1.18 };
}

function findBone(root: THREE.Object3D, suffix: string): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((o) => {
    if (!found && o instanceof THREE.Bone && (o.name === `mixamorig:${suffix}` || o.name === `mixamorig${suffix}` || o.name.endsWith(suffix))) {
      found = o;
    }
  });
  return found;
}

/** Rotate a bone by a world-space axis/angle regardless of its local FBX bind orientation */
function rotateBoneWorld(bone: THREE.Bone | null, axis: THREE.Vector3, angleRad: number) {
  if (!bone || !bone.parent) return;
  bone.parent.updateWorldMatrix(true, false);
  const parentWorldQ = new THREE.Quaternion();
  bone.parent.getWorldQuaternion(parentWorldQ);
  const worldDelta = new THREE.Quaternion().setFromAxisAngle(axis, angleRad);
  const localDelta = parentWorldQ.clone().invert().multiply(worldDelta).multiply(parentWorldQ);
  bone.quaternion.premultiply(localDelta);
  bone.updateMatrixWorld(true);
}

export function FbxCharacterTest({
  url,
  fallbackSrc,
  alt,
  arena,
  lookX,
  className = 'char-sprite',
}: FbxCharacterTestProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lookRef = useRef(lookX);
  const [failed, setFailed] = useState(false);

  lookRef.current = lookX;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let rafId = 0;

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const preset = getArenaLight(arena);
    renderer.toneMappingExposure = preset.exposure;
    renderer.setSize(480, 480, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 25);

    scene.add(new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiInt));
    const key = new THREE.DirectionalLight(preset.keyColor, preset.keyInt);
    key.position.set(1.8, 2.8, 2.8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xfff1dc, 0.9);
    fill.position.set(-2.2, 1.4, 2.4);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(preset.rimColor, preset.rimInt);
    rim.position.set(-1.6, 2.0, -2.0);
    scene.add(rim);

    const pivot = new THREE.Group();
    scene.add(pivot);

    let headBone: THREE.Bone | null = null;
    let neckBone: THREE.Bone | null = null;
    let spineBone: THREE.Bone | null = null;
    let headBaseQ: THREE.Quaternion | null = null;
    let neckBaseQ: THREE.Quaternion | null = null;
    let spineBaseQ: THREE.Quaternion | null = null;

    // Preload cleaned & compressed sRGB WebP texture atlas (FBX v7700 embedded PNG decodes black in FBXLoader)
    const texLoader = new THREE.TextureLoader();
    const fallbackTex = texLoader.load('/models/characters/bima_tex.webp');
    fallbackTex.colorSpace = THREE.SRGBColorSpace;
    fallbackTex.flipY = true;

    const loader = new FBXLoader();
    loader.load(
      url,
      (fbx) => {
        if (disposed) return;

        // Normalize height to 1.70 units, feet at y=0, centered on X/Z
        const box = new THREE.Box3().setFromObject(fbx);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const scale = size.y > 0.001 ? 1.7 / size.y : 1;
        fbx.scale.setScalar(scale);
        fbx.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        pivot.add(fbx);
        fbx.updateMatrixWorld(true);

        // Always bind the cleanly extracted sRGB texture (FBX v7700 embedded map decodes black in FBXLoader)
        fbx.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.material = new THREE.MeshStandardMaterial({
              map: fallbackTex,
              color: 0xffffff,
              roughness: 0.82,
              metalness: 0.04,
            });
          }
        });

        // World-space relaxed seated pose (check actual X side of each arm!)
        const lArm = findBone(fbx, 'LeftArm');
        const rArm = findBone(fbx, 'RightArm');
        const lFore = findBone(fbx, 'LeftForeArm');
        const rFore = findBone(fbx, 'RightForeArm');
        const lUpLeg = findBone(fbx, 'LeftUpLeg');
        const rUpLeg = findBone(fbx, 'RightUpLeg');
        const lLeg = findBone(fbx, 'LeftLeg');
        const rLeg = findBone(fbx, 'RightLeg');
        headBone = findBone(fbx, 'Head');
        neckBone = findBone(fbx, 'Neck');
        spineBone = findBone(fbx, 'Spine');

        const lp = new THREE.Vector3();
        const rp = new THREE.Vector3();
        if (lArm && rArm) {
          lArm.getWorldPosition(lp);
          rArm.getWorldPosition(rp);
          const lSign = lp.x >= 0 ? -1 : 1; // drop toward Y-down around world Z
          const rSign = rp.x >= 0 ? -1 : 1;
          // Drop upper arms down naturally alongside torso (~36 deg) and slightly forward
          rotateBoneWorld(lArm, new THREE.Vector3(0, 0, 1), lSign * 0.62);
          rotateBoneWorld(rArm, new THREE.Vector3(0, 0, 1), rSign * 0.62);
          rotateBoneWorld(lArm, new THREE.Vector3(1, 0, 0), -0.26);
          rotateBoneWorld(rArm, new THREE.Vector3(1, 0, 0), -0.26);
        }
        // Bend forearms forward/inward slightly as if resting arms near the domino table
        if (lFore && rFore) {
          const lfp = new THREE.Vector3();
          const rfp = new THREE.Vector3();
          lFore.getWorldPosition(lfp);
          rFore.getWorldPosition(rfp);
          rotateBoneWorld(lFore, new THREE.Vector3(0, 1, 0), lfp.x >= 0 ? -0.95 : 0.95);
          rotateBoneWorld(rFore, new THREE.Vector3(0, 1, 0), rfp.x >= 0 ? -0.95 : 0.95);
          rotateBoneWorld(lFore, new THREE.Vector3(1, 0, 0), -0.25);
          rotateBoneWorld(rFore, new THREE.Vector3(1, 0, 0), -0.25);
        }
        // Bend legs into seated posture (hidden behind table rail)
        rotateBoneWorld(lUpLeg, new THREE.Vector3(1, 0, 0), -1.35);
        rotateBoneWorld(rUpLeg, new THREE.Vector3(1, 0, 0), -1.35);
        rotateBoneWorld(lLeg, new THREE.Vector3(1, 0, 0), 1.35);
        rotateBoneWorld(rLeg, new THREE.Vector3(1, 0, 0), 1.35);

        if (headBone) headBaseQ = headBone.quaternion.clone();
        if (neckBone) neckBaseQ = neckBone.quaternion.clone();
        if (spineBone) spineBaseQ = spineBone.quaternion.clone();

        // Slightly higher/closer framing matching Kakek Darmo's head size!
        camera.position.set(0, 1.34, 2.02);
        camera.lookAt(0, 1.27, 0);
      },
      undefined,
      (err) => {
        console.error('FbxCharacterTest load error:', err);
        if (!disposed) setFailed(true);
      }
    );

    const clock = new THREE.Clock();
    let curLook = 0;
    const qTmp = new THREE.Quaternion();
    const xAxis = new THREE.Vector3(1, 0, 0);
    const yAxis = new THREE.Vector3(0, 1, 0);

    const animate = () => {
      if (disposed) return;
      const t = clock.getElapsedTime();
      curLook += (lookRef.current - curLook) * 0.08;

      if (spineBaseQ && spineBone) {
        qTmp.setFromAxisAngle(xAxis, Math.sin(t * 1.8) * 0.016);
        spineBone.quaternion.copy(spineBaseQ).multiply(qTmp);
      }
      if (neckBaseQ && neckBone) {
        qTmp.setFromAxisAngle(yAxis, curLook * 0.14);
        neckBone.quaternion.copy(neckBaseQ).multiply(qTmp);
      }
      if (headBaseQ && headBone) {
        qTmp.setFromAxisAngle(yAxis, curLook * 0.24 + Math.sin(t * 0.85) * 0.04);
        headBone.quaternion.copy(headBaseQ).multiply(qTmp);
      }
      pivot.rotation.y = curLook * 0.12;
      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      fallbackTex.dispose();
      renderer.dispose();
    };
  }, [url, arena]);

  if (failed) {
    return <img src={fallbackSrc} alt={alt} className={className} draggable={false} />;
  }
  return <canvas ref={canvasRef} className={className} style={{ aspectRatio: '1 / 1', pointerEvents: 'none' }} aria-label={alt} />;
}
