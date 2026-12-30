import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { ArenaId, CharacterAnimState } from '../game/types';

interface FbxCharacterTestProps {
  url: string;
  textureUrl?: string;
  fallbackSrc: string;
  alt: string;
  arena: ArenaId;
  lookX: number;
  animState: CharacterAnimState;
  isActive?: boolean;
  seat?: 'left' | 'top' | 'right';
  phaseOffset?: number;
  className?: string;
}

interface PoseTarget {
  spineX: number;
  spineY: number;
  spineZ: number;
  chestX: number;
  chestY: number;
  neckY: number;
  headX: number;
  headY: number;
  headZ: number;
  lShdZ: number;
  rShdZ: number;
  lArmX: number;
  lArmZ: number;
  rArmX: number;
  rArmZ: number;
  lForeX: number;
  lForeY: number;
  lForeZ: number;
  rForeX: number;
  rForeY: number;
  rForeZ: number;
  lHandX: number;
  rHandX: number;
  bobY: number;
}

const ZERO_POSE: PoseTarget = {
  spineX: 0,
  spineY: 0,
  spineZ: 0,
  chestX: 0,
  chestY: 0,
  neckY: 0,
  headX: 0,
  headY: 0,
  headZ: 0,
  lShdZ: 0,
  rShdZ: 0,
  lArmX: 0,
  lArmZ: 0,
  rArmX: 0,
  rArmZ: 0,
  lForeX: 0,
  lForeY: 0,
  lForeZ: 0,
  rForeX: 0,
  rForeY: 0,
  rForeZ: 0,
  lHandX: 0,
  rHandX: 0,
  bobY: 0,
};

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

/** Build a chunky classic ivory/gold 3D domino tile mesh to hold inside character's hand */
function createHeldDominoMesh(): { group: THREE.Group; dispose: () => void } {
  const w = 0.088;
  const h = 0.168;
  const d = 0.028;

  // Front face (ivory + black pips)
  const frontCanvas = document.createElement('canvas');
  frontCanvas.width = 128;
  frontCanvas.height = 256;
  const fctx = frontCanvas.getContext('2d')!;
  fctx.fillStyle = '#f6efd9';
  fctx.fillRect(0, 0, 128, 256);
  fctx.strokeStyle = '#bda574';
  fctx.lineWidth = 8;
  fctx.strokeRect(4, 4, 120, 248);
  fctx.strokeStyle = '#8b7752';
  fctx.lineWidth = 4;
  fctx.beginPath();
  fctx.moveTo(18, 128);
  fctx.lineTo(110, 128);
  fctx.stroke();
  // Classic 6|4 pips
  fctx.fillStyle = '#171916';
  const drawPip = (x: number, y: number) => {
    fctx.beginPath();
    fctx.arc(x, y, 10, 0, Math.PI * 2);
    fctx.fill();
  };
  [36, 92].forEach((x) => [34, 66, 98].forEach((y) => drawPip(x, y)));
  [36, 92].forEach((x) => [160, 220].forEach((y) => drawPip(x, y)));
  const frontTex = new THREE.CanvasTexture(frontCanvas);
  frontTex.colorSpace = THREE.SRGBColorSpace;

  // Golden embossed back face matching opponent domino rows
  const backCanvas = document.createElement('canvas');
  backCanvas.width = 128;
  backCanvas.height = 256;
  const bctx = backCanvas.getContext('2d')!;
  const grad = bctx.createLinearGradient(0, 0, 128, 256);
  grad.addColorStop(0, '#f0cb6e');
  grad.addColorStop(0.5, '#d39f38');
  grad.addColorStop(1, '#9d6d18');
  bctx.fillStyle = grad;
  bctx.fillRect(0, 0, 128, 256);
  bctx.strokeStyle = '#fff1be';
  bctx.lineWidth = 8;
  bctx.strokeRect(8, 8, 112, 240);
  bctx.fillStyle = 'rgba(255, 242, 190, 0.45)';
  bctx.fillRect(46, 86, 36, 84);
  const backTex = new THREE.CanvasTexture(backCanvas);
  backTex.colorSpace = THREE.SRGBColorSpace;

  const sideMat = new THREE.MeshStandardMaterial({ color: 0xded0ae, roughness: 0.55, metalness: 0.08 });
  const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.42, metalness: 0.04 });
  const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.38, metalness: 0.25 });

  const geom = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geom, [sideMat, sideMat, sideMat, sideMat, frontMat, backMat]);
  // Offset so fingers pinch near the bottom edge of the domino
  mesh.position.set(0, 0.045, 0.04);
  mesh.rotation.set(-0.32, 0.12, 0.08);

  const group = new THREE.Group();
  group.add(mesh);
  group.visible = false;

  return {
    group,
    dispose: () => {
      geom.dispose();
      frontTex.dispose();
      backTex.dispose();
      sideMat.dispose();
      frontMat.dispose();
      backMat.dispose();
    },
  };
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _parentWQ = new THREE.Quaternion();
const _worldDelta = new THREE.Quaternion();
const _localDelta = new THREE.Quaternion();
const _handWP = new THREE.Vector3();
const _handWQ = new THREE.Quaternion();

/** Rotate a bone by a world-space axis/angle regardless of its local FBX bind orientation */
function rotateBoneWorld(bone: THREE.Bone | null, axis: THREE.Vector3, angleRad: number) {
  if (!bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_parentWQ);
  _worldDelta.setFromAxisAngle(axis, angleRad);
  _localDelta.copy(_parentWQ).invert().multiply(_worldDelta).multiply(_parentWQ);
  bone.quaternion.premultiply(_localDelta);
  bone.updateMatrixWorld(true);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function getForcedAnimFromUrl(): CharacterAnimState | null {
  try {
    const a = new URLSearchParams(window.location.search).get('anim');
    if (a === 'idle' || a === 'think' || a === 'play' || a === 'banting' || a === 'pass' || a === 'celebrate' || a === 'laugh') {
      return a;
    }
  } catch {
    // ignore
  }
  return null;
}

export function FbxCharacterTest({
  url,
  textureUrl = '/models/characters/bima_tex.webp',
  fallbackSrc,
  alt,
  arena,
  lookX,
  animState,
  isActive = false,
  seat = 'top',
  phaseOffset = 0,
  className = 'char-sprite',
}: FbxCharacterTestProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lookRef = useRef(lookX);
  const animRef = useRef<CharacterAnimState>(animState);
  const activeRef = useRef(isActive);
  const animStartRef = useRef(0);
  const lastAnimRef = useRef<CharacterAnimState>(animState);
  const [failed, setFailed] = useState(false);

  const forcedAnim = getForcedAnimFromUrl();
  const effectiveAnim = forcedAnim || animState;

  lookRef.current = lookX;
  activeRef.current = isActive;
  if (lastAnimRef.current !== effectiveAnim) {
    lastAnimRef.current = effectiveAnim;
    animStartRef.current = performance.now() / 1000;
  }
  animRef.current = effectiveAnim;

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
    const isSide = seat === 'left' || seat === 'right';
    const cw = isSide ? 480 : 560;
    const ch = isSide ? 560 : 480;
    renderer.setSize(cw, ch, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(isSide ? 32 : 29, cw / ch, 0.1, 25);

    scene.add(new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiInt));
    const key = new THREE.DirectionalLight(preset.keyColor, preset.keyInt);
    key.position.set(seat === 'left' ? -1.4 : 1.8, 2.8, 2.8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xfff1dc, 0.9);
    fill.position.set(seat === 'left' ? 2.2 : -2.2, 1.4, 2.4);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(preset.rimColor, preset.rimInt);
    rim.position.set(-1.6, 2.0, -2.0);
    scene.add(rim);

    // Side seats sit facing almost straight INWARD toward the domino table & each other!
    const baseYaw = seat === 'left' ? 1.48 : seat === 'right' ? -1.48 : 0;

    const pivot = new THREE.Group();
    pivot.rotation.y = baseYaw;
    scene.add(pivot);

    // Real 3D domino held in right hand during play / banting (tracked in scene space to avoid Mixamo cm bone scale!)
    const heldDomino = createHeldDominoMesh();
    scene.add(heldDomino.group);

    // Rig bone handles + seated base quaternions
    const bones: Record<string, THREE.Bone | null> = {};
    const baseQ: Record<string, THREE.Quaternion> = {};
    let lOut = -1;
    let rOut = 1;
    let loaded = false;

    const texLoader = new THREE.TextureLoader();
    const fallbackTex = texLoader.load(textureUrl);
    fallbackTex.colorSpace = THREE.SRGBColorSpace;
    fallbackTex.flipY = true;

    const loader = new FBXLoader();
    loader.load(
      url,
      (fbx) => {
        if (disposed) return;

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

        // Apply cleaned & compressed sRGB WebP atlas (FBX v7700 embedded PNG decodes black in FBXLoader)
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

        const names = [
          'Spine',
          'Spine1',
          'Spine2',
          'Neck',
          'Head',
          'LeftShoulder',
          'RightShoulder',
          'LeftArm',
          'RightArm',
          'LeftForeArm',
          'RightForeArm',
          'LeftHand',
          'RightHand',
          'LeftUpLeg',
          'RightUpLeg',
          'LeftLeg',
          'RightLeg',
        ];
        for (const n of names) {
          bones[n] = findBone(fbx, n);
        }

        const lp = new THREE.Vector3();
        const rp = new THREE.Vector3();
        if (bones.LeftArm && bones.RightArm) {
          bones.LeftArm.getWorldPosition(lp);
          bones.RightArm.getWorldPosition(rp);
          lOut = lp.x >= 0 ? 1 : -1;
          rOut = rp.x >= 0 ? 1 : -1;
          rotateBoneWorld(bones.LeftArm, Z_AXIS, -lOut * 0.6);
          rotateBoneWorld(bones.RightArm, Z_AXIS, -rOut * 0.6);
          rotateBoneWorld(bones.LeftArm, X_AXIS, -0.26);
          rotateBoneWorld(bones.RightArm, X_AXIS, -0.26);
        }
        if (bones.LeftForeArm && bones.RightForeArm) {
          rotateBoneWorld(bones.LeftForeArm, Y_AXIS, -lOut * 0.88);
          rotateBoneWorld(bones.RightForeArm, Y_AXIS, -rOut * 0.88);
          rotateBoneWorld(bones.LeftForeArm, X_AXIS, -0.28);
          rotateBoneWorld(bones.RightForeArm, X_AXIS, -0.28);
        }
        rotateBoneWorld(bones.LeftUpLeg, X_AXIS, -1.35);
        rotateBoneWorld(bones.RightUpLeg, X_AXIS, -1.35);
        rotateBoneWorld(bones.LeftLeg, X_AXIS, 1.35);
        rotateBoneWorld(bones.RightLeg, X_AXIS, 1.35);

        for (const n of names) {
          const b = bones[n];
          if (b) baseQ[n] = b.quaternion.clone();
        }

        if (isSide) {
          // Side seated framing: show head down to upper legs tucked naturally behind side rails
          camera.position.set(0, 1.15, 2.38);
          camera.lookAt(0, 1.05, 0);
        } else {
          // Across seat framing: close waist-up portrait matching table scale
          camera.position.set(0, 1.33, 1.94);
          camera.lookAt(0, 1.25, 0);
        }
        loaded = true;
      },
      undefined,
      (err) => {
        console.error('FbxCharacterTest load error:', err);
        if (!disposed) setFailed(true);
      }
    );

    const curPose: PoseTarget = { ...ZERO_POSE };
    const tgtPose: PoseTarget = { ...ZERO_POSE };
    const clock = new THREE.Clock();
    let curLook = 0;

    const animate = () => {
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime + phaseOffset;
      const nowSec = performance.now() / 1000;
      const state = animRef.current;
      const rawElapsed = Math.max(0, nowSec - animStartRef.current);
      const elapsed = forcedAnim && (state === 'play' || state === 'banting' || state === 'pass')
        ? (t % 1.25)
        : rawElapsed;

      curLook += (lookRef.current - curLook) * Math.min(1, dt * 6);

      const breath = Math.sin(t * 1.9);
      const slowSway = Math.sin(t * 0.72);
      const tableGlance = Math.sin(t * 0.48) * 0.12 + Math.sin(t * 1.13) * 0.04;
      const activeLean = activeRef.current ? 0.075 : 0;

      Object.assign(tgtPose, ZERO_POSE);
      tgtPose.spineX = breath * 0.024 + activeLean;
      tgtPose.spineZ = slowSway * 0.02;
      tgtPose.chestX = breath * 0.018;
      // Keep side characters looking mostly across the table at each other & the dominoes
      const gazeScale = isSide ? 0.25 : 1.0;
      tgtPose.neckY = curLook * 0.08 * gazeScale + tableGlance * 0.45;
      tgtPose.headY = curLook * 0.14 * gazeScale + tableGlance;
      tgtPose.headX = Math.sin(t * 1.05) * 0.035 + (isSide ? 0.14 : 0) + (activeRef.current ? 0.06 : 0);
      tgtPose.headZ = slowSway * 0.03;
      tgtPose.lShdZ = -lOut * breath * 0.025;
      tgtPose.rShdZ = -rOut * breath * 0.025;
      tgtPose.lArmX = Math.sin(t * 1.9 + 0.4) * 0.035;
      tgtPose.rArmX = Math.sin(t * 1.9 - 0.3) * 0.035;
      tgtPose.lForeX = Math.sin(t * 0.95) * 0.04;
      tgtPose.rForeX = Math.cos(t * 0.88) * 0.04;
      tgtPose.bobY = breath * 0.008;

      let dampSpeed = 6.5;
      let showHeldDomino = false;

      if (state === 'think') {
        const scan = Math.sin(t * 2.1);
        tgtPose.spineX = 0.14 + breath * 0.02;
        tgtPose.spineZ = -rOut * 0.04;
        tgtPose.chestX = 0.06;
        tgtPose.headX = 0.14 + Math.sin(t * 1.7) * 0.035;
        tgtPose.headY = curLook * 0.18 + scan * 0.16;
        tgtPose.headZ = -rOut * 0.09;
        tgtPose.rArmX = -1.06;
        tgtPose.rArmZ = rOut * 0.12;
        tgtPose.rForeX = -1.08 + Math.sin(t * 2.6) * 0.04;
        tgtPose.rForeY = -rOut * 0.18;
        tgtPose.rForeZ = rOut * 0.28;
        tgtPose.rHandX = 0.22;
        tgtPose.lArmX = -0.3;
        tgtPose.lForeX = -0.18;
        dampSpeed = 7.5;
      } else if (state === 'play') {
        const p = Math.min(1, elapsed / 0.88);
        const pick = smoothstep(0, 0.24, p) * (1 - smoothstep(0.24, 0.48, p));
        const push = smoothstep(0.2, 0.48, p) * (1 - smoothstep(0.55, 0.94, p));
        showHeldDomino = p > 0.06 && p < 0.56;
        tgtPose.spineX = -0.05 * pick + 0.27 * push;
        tgtPose.spineY = -rOut * (0.14 * pick - 0.10 * push);
        tgtPose.chestX = 0.1 * push;
        tgtPose.headX = 0.22 * push + 0.12 * pick;
        tgtPose.headY = curLook * 0.12;
        tgtPose.rShdZ = rOut * (0.06 * pick + 0.09 * push);
        tgtPose.rArmX = -0.75 * pick - 1.38 * push;
        tgtPose.rArmZ = -rOut * 0.18 * pick + rOut * 0.08 * push;
        tgtPose.rForeX = -0.82 * pick + 0.18 * push;
        tgtPose.rForeY = rOut * 0.25 * push;
        tgtPose.rHandX = 0.32 * push;
        tgtPose.lArmX = -0.18 * push;
        tgtPose.bobY = -0.025 * push;
        dampSpeed = 14;
      } else if (state === 'banting') {
        const p = Math.min(1, elapsed / 0.92);
        const wind = smoothstep(0.0, 0.28, p) * (1 - smoothstep(0.28, 0.42, p));
        const slam = smoothstep(0.28, 0.43, p) * (1 - smoothstep(0.62, 0.95, p));
        const recoil = Math.sin(Math.max(0, p - 0.43) * 26) * Math.exp(-Math.max(0, p - 0.43) * 10) * (p > 0.43 && p < 0.72 ? 1 : 0);
        showHeldDomino = p > 0.04 && p < 0.47;

        tgtPose.spineX = -0.22 * wind + 0.36 * slam + recoil * 0.06;
        tgtPose.spineY = -rOut * (0.24 * wind - 0.18 * slam);
        tgtPose.chestX = -0.08 * wind + 0.16 * slam;
        tgtPose.headX = -0.12 * wind + 0.28 * slam;
        tgtPose.rShdZ = -rOut * 0.12 * wind + rOut * 0.08 * slam;
        tgtPose.rArmX = -2.28 * wind - 0.95 * slam + recoil * 0.22;
        tgtPose.rArmZ = -rOut * 0.42 * wind + rOut * 0.08 * slam;
        tgtPose.rForeX = -0.45 * wind + 0.3 * slam;
        tgtPose.rForeY = rOut * (0.72 * wind + 0.25 * slam);
        tgtPose.rHandX = -0.2 * wind + 0.55 * slam;
        tgtPose.lArmX = -0.52 * wind - 0.22 * slam;
        tgtPose.lArmZ = lOut * 0.22 * (wind + slam * 0.6);
        tgtPose.bobY = 0.032 * wind - 0.048 * slam + recoil * 0.015;
        dampSpeed = 20;
      } else if (state === 'pass') {
        const env = 1 - smoothstep(0.65, 1.15, elapsed);
        const shake = Math.sin(elapsed * 16) * env;
        tgtPose.spineX = -0.08 * env;
        tgtPose.headY = curLook * 0.14 + shake * 0.42;
        tgtPose.headZ = Math.sin(elapsed * 8) * 0.09 * env;
        tgtPose.lShdZ = -lOut * 0.08 * env;
        tgtPose.rShdZ = -rOut * 0.08 * env;
        tgtPose.lArmX = -0.55 * env;
        tgtPose.rArmX = -0.55 * env;
        tgtPose.lArmZ = -lOut * 0.24 * env;
        tgtPose.rArmZ = -rOut * 0.24 * env;
        tgtPose.lForeX = -0.45 * env;
        tgtPose.rForeX = -0.45 * env;
        tgtPose.lForeY = lOut * 0.55 * env;
        tgtPose.rForeY = rOut * 0.55 * env;
        dampSpeed = 13;
      } else if (state === 'celebrate') {
        const pump = Math.sin(t * 10.5);
        tgtPose.spineX = -0.08 + Math.abs(pump) * 0.05;
        tgtPose.headX = -0.1;
        tgtPose.headZ = Math.sin(t * 5.2) * 0.07;
        tgtPose.lArmX = -2.25 + pump * 0.22;
        tgtPose.rArmX = -2.25 - pump * 0.22;
        tgtPose.lArmZ = -lOut * 0.62;
        tgtPose.rArmZ = -rOut * 0.62;
        tgtPose.lForeX = -0.18;
        tgtPose.rForeX = -0.18;
        tgtPose.lForeY = lOut * 0.92;
        tgtPose.rForeY = rOut * 0.92;
        tgtPose.lForeZ = -lOut * 0.28;
        tgtPose.rForeZ = -rOut * 0.28;
        tgtPose.bobY = Math.abs(pump) * 0.028;
        dampSpeed = 12;
      } else if (state === 'laugh') {
        const chuck = Math.sin(t * 18);
        tgtPose.spineX = -0.12 + chuck * 0.05;
        tgtPose.headX = -0.18 + chuck * 0.06;
        tgtPose.headY = Math.sin(t * 6) * 0.1;
        tgtPose.lShdZ = lOut * (0.06 + chuck * 0.055);
        tgtPose.rShdZ = rOut * (0.06 + chuck * 0.055);
        tgtPose.lArmX = -0.35;
        tgtPose.rArmX = -0.35;
        tgtPose.bobY = chuck * 0.014;
        dampSpeed = 14;
      }

      const alpha = 1 - Math.exp(-dampSpeed * dt);
      (Object.keys(ZERO_POSE) as (keyof PoseTarget)[]).forEach((k) => {
        curPose[k] += (tgtPose[k] - curPose[k]) * alpha;
      });

      if (loaded) {
        for (const n of Object.keys(baseQ)) {
          const b = bones[n];
          if (b) b.quaternion.copy(baseQ[n]);
        }
        pivot.position.y = curPose.bobY;
        pivot.rotation.y = baseYaw;

        // Real 3D camera orbit yaw around each character as player turns their head left/right
        const camDist = isSide ? 2.38 : 1.94;
        const camY = isSide ? 1.15 : 1.33;
        const targetY = isSide ? 1.05 : 1.25;
        const orbitAngle = curLook * (isSide ? 0.32 : 0.38);
        camera.position.set(
          Math.sin(orbitAngle) * camDist,
          camY,
          Math.cos(orbitAngle) * camDist
        );
        camera.lookAt(0, targetY, 0);

        rotateBoneWorld(bones.Spine, X_AXIS, curPose.spineX);
        rotateBoneWorld(bones.Spine, Y_AXIS, curPose.spineY);
        rotateBoneWorld(bones.Spine, Z_AXIS, curPose.spineZ);

        rotateBoneWorld(bones.Spine1, X_AXIS, curPose.chestX);
        rotateBoneWorld(bones.Spine1, Y_AXIS, curPose.chestY);

        rotateBoneWorld(bones.Neck, Y_AXIS, curPose.neckY);

        rotateBoneWorld(bones.Head, X_AXIS, curPose.headX);
        rotateBoneWorld(bones.Head, Y_AXIS, curPose.headY);
        rotateBoneWorld(bones.Head, Z_AXIS, curPose.headZ);

        rotateBoneWorld(bones.LeftShoulder, Z_AXIS, curPose.lShdZ);
        rotateBoneWorld(bones.RightShoulder, Z_AXIS, curPose.rShdZ);

        rotateBoneWorld(bones.LeftArm, X_AXIS, curPose.lArmX);
        rotateBoneWorld(bones.LeftArm, Z_AXIS, curPose.lArmZ);

        rotateBoneWorld(bones.RightArm, X_AXIS, curPose.rArmX);
        rotateBoneWorld(bones.RightArm, Z_AXIS, curPose.rArmZ);

        rotateBoneWorld(bones.LeftForeArm, X_AXIS, curPose.lForeX);
        rotateBoneWorld(bones.LeftForeArm, Y_AXIS, curPose.lForeY);
        rotateBoneWorld(bones.LeftForeArm, Z_AXIS, curPose.lForeZ);

        rotateBoneWorld(bones.RightForeArm, X_AXIS, curPose.rForeX);
        rotateBoneWorld(bones.RightForeArm, Y_AXIS, curPose.rForeY);
        rotateBoneWorld(bones.RightForeArm, Z_AXIS, curPose.rForeZ);

        rotateBoneWorld(bones.LeftHand, X_AXIS, curPose.lHandX);
        rotateBoneWorld(bones.RightHand, X_AXIS, curPose.rHandX);

        // Sync held 3D domino cleanly in world space onto character's right hand during play/banting
        if (showHeldDomino && bones.RightHand) {
          bones.RightHand.updateWorldMatrix(true, false);
          bones.RightHand.getWorldPosition(_handWP);
          bones.RightHand.getWorldQuaternion(_handWQ);
          heldDomino.group.position.copy(_handWP);
          heldDomino.group.quaternion.copy(_handWQ);
          heldDomino.group.visible = true;
        } else {
          heldDomino.group.visible = false;
        }
      }

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      heldDomino.dispose();
      fallbackTex.dispose();
      renderer.dispose();
    };
  }, [url, textureUrl, arena, seat, phaseOffset, forcedAnim]);

  if (failed) {
    return <img src={fallbackSrc} alt={alt} className={className} draggable={false} />;
  }
  const sideCls = seat === 'left' || seat === 'right' ? 'char-fbx-side' : '';
  return (
    <canvas
      ref={canvasRef}
      className={`${className} char-fbx-canvas ${sideCls}`.trim()}
      aria-label={alt}
    />
  );
}
