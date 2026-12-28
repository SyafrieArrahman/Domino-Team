import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js';

(() => {
  'use strict';

  const host = document.querySelector('.tabletop');
  if (!host || !('WebGLRenderingContext' in window || 'WebGL2RenderingContext' in window)) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  } catch (error) {
    console.warn('[Domino3D] WebGL unavailable; keeping the CSS board.', error);
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setSize(host.clientWidth, host.clientHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.id = 'domino3dScene';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(0, 10.8, 9.2);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xc7dcff, 0x352319, 1.55));
  const warm = new THREE.DirectionalLight(0xffd18a, 2.6);
  warm.position.set(-3.5, 8, 4);
  warm.castShadow = true;
  warm.shadow.mapSize.set(1024, 1024);
  warm.shadow.camera.left = -8;
  warm.shadow.camera.right = 8;
  warm.shadow.camera.top = 7;
  warm.shadow.camera.bottom = -7;
  scene.add(warm);

  const wood = new THREE.MeshStandardMaterial({ color: 0x4b2818, roughness: 0.38, metalness: 0.04 });
  const felt = new THREE.MeshStandardMaterial({ color: 0x14553a, roughness: 0.92, metalness: 0.0 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xb58a42, roughness: 0.34, metalness: 0.42 });

  const table = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.52, 8.2), wood);
  table.position.y = -0.28;
  table.castShadow = true;
  table.receiveShadow = true;
  scene.add(table);

  const playingSurface = new THREE.Mesh(new THREE.BoxGeometry(11.78, 0.055, 7.78), felt);
  playingSurface.position.y = 0.012;
  playingSurface.receiveShadow = true;
  scene.add(playingSurface);

  const rim = new THREE.Mesh(new THREE.BoxGeometry(11.9, 0.025, 7.9), trim);
  rim.position.y = -0.005;
  scene.add(rim);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(11.76, 0.035, 7.76), felt);
  inner.position.y = 0.025;
  scene.add(inner);

  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
  };

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  window.addEventListener('pagehide', () => {
    observer.disconnect();
    renderer.dispose();
  }, { once: true });

  resize();
  console.info('[Domino3D] 3D tabletop foundation ready; DOM tiles remain the gameplay source of truth.');
})();
