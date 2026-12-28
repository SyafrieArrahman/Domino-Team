/* Domino Team — first real-time 3D cartoon scene prototype.
 * Three.js is loaded from jsDelivr; if unavailable, the existing CSS presentation remains.
 * All gameplay/UI DOM stays interactive above this decorative, pointer-transparent canvas.
 */
(async function () {
  'use strict';
  const shell = document.getElementById('appShell');
  if (!shell || shell.querySelector('#cartoon3dCanvas')) return;
  let THREE;
  try {
    THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
  } catch (error) {
    console.warn('[Domino Team] 3D renderer unavailable; using CSS fallback.', error);
    return;
  }
  const canvas = document.createElement('canvas');
  canvas.id = 'cartoon3dCanvas';
  canvas.setAttribute('aria-hidden', 'true');
  shell.prepend(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setSize(shell.clientWidth, shell.clientHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x8bb8a3, 13, 28);
  const camera = new THREE.PerspectiveCamera(38, shell.clientWidth / shell.clientHeight, 0.1, 60);
  camera.position.set(0, 6.7, 12.6);
  camera.lookAt(0, 1.55, -1.05);

  scene.add(new THREE.HemisphereLight(0xdff7ff, 0x4d6043, 2.0));
  const sun = new THREE.DirectionalLight(0xffe3b2, 3.1);
  sun.position.set(-4, 9, 6); scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9ed9ff, 1.1);
  fill.position.set(5, 5, -5); scene.add(fill);

  const mat = (color, roughness = 0.78) => new THREE.MeshStandardMaterial({ color, roughness });
  const green = mat(0x17643f), wood = mat(0x70452a), trim = mat(0xc99550);
  const skin = mat(0xe8b58b), darkSkin = mat(0xb87958), black = mat(0x29211e);
  const white = mat(0xfff3dc), eye = mat(0x211b18, 0.35);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), mat(0x6f9b75));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.18; scene.add(ground);

  // Table slab and warm wooden rim.
  const table = new THREE.Mesh(new THREE.BoxGeometry(8.3, 0.34, 4.9), wood);
  table.position.set(0, 0.92, -0.25); scene.add(table);
  const felt = new THREE.Mesh(new THREE.BoxGeometry(8.05, 0.035, 4.65), green);
  felt.position.set(0, 1.105, -0.25); scene.add(felt);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(7.78, 0.012, 4.38), mat(0x23764b));
  inner.position.set(0, 1.128, -0.25); scene.add(inner);

  // Tropical silhouettes and warm lanterns give the room depth without heavy assets.
  function palm(x, z, scale) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.11*scale,.18*scale,2.6*scale,7), mat(0x80613c));
    trunk.position.set(x,1.15*scale,z); trunk.rotation.z = -.12; scene.add(trunk);
    for(let i=0;i<6;i++){
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(.22*scale,1.7*scale,5), mat(i%2?0x397d4b:0x5b9b56));
      leaf.position.set(x+Math.cos(i*Math.PI/3)*.72*scale,2.35*scale,z+Math.sin(i*Math.PI/3)*.72*scale);
      leaf.rotation.z = Math.cos(i*Math.PI/3)*.9; leaf.rotation.x = Math.sin(i*Math.PI/3)*.8; scene.add(leaf);
    }
  }
  palm(-6,-3,1.05); palm(6,-3,.9); palm(-6,4,.75); palm(6,4,.85);

  function sphere(parent, color, pos, scale, segments=20) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1,segments,14), color);
    m.position.set(...pos); m.scale.set(...scale); parent.add(m); return m;
  }
  function makeCharacter({x,z,shirt,hair,skinColor,turn=0,scale=1,kind='adult'}) {
    const g = new THREE.Group(); g.position.set(x,0,z); g.rotation.y=turn; g.scale.setScalar(scale); scene.add(g);
    const shirtMat=mat(shirt), hairMat=mat(hair), faceMat=mat(skinColor);
    // seated body, shoulders, neck and oversized friendly head
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.58,.82,5,12),shirtMat);
    body.position.set(0,1.35,0); body.scale.set(1,.88,.72); g.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(.19,.22,.3,12),faceMat);
    neck.position.set(0,2.12,.02); g.add(neck);
    sphere(g,faceMat,[0,2.68,.02],[.69,.76,.62],28);
    // hair cap and side locks
    sphere(g,hairMat,[0,3.16,-.03],[.7,.36,.63],24);
    sphere(g,hairMat,[-.55,2.83,.02],[.18,.42,.4],16);
    sphere(g,hairMat,[.55,2.83,.02],[.18,.42,.4],16);
    // eyes, cheeks, nose, curved-smile approximation
    for(const ex of [-.25,.25]){
      sphere(g,white,[ex,2.77,.555],[.14,.19,.075],16);
      sphere(g,eye,[ex,2.76,.622],[.068,.105,.035],12);
      sphere(g,white,[ex-.025,2.81,.65],[.025,.035,.014],8);
      sphere(g,mat(0xe99482),[ex*1.7,2.48,.52],[.14,.085,.035],12);
    }
    sphere(g,faceMat,[0,2.57,.64],[.12,.12,.1],12);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(.17,.025,8,18,Math.PI),mat(0x7a3e35));
    smile.position.set(0,2.39,.57); smile.rotation.z=Math.PI; g.add(smile);
    // arms reach toward the table; hands rest close to dominoes
    for(const side of [-1,1]){
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.16,.72,4,10),shirtMat);
      arm.position.set(side*.62,1.55,.32); arm.rotation.z=side*.72; g.add(arm);
      sphere(g,faceMat,[side*.95,1.23,.7],[.2,.17,.2],14);
    }
    // tiny fan of domino backs held in both hands
    for(let i=0;i<5;i++){
      const tile = new THREE.Mesh(new THREE.BoxGeometry(.22,.5,.075),mat(0x17131a));
      tile.position.set((i-2)*.14,1.28,.83); tile.rotation.z=(i-2)*-.07; g.add(tile);
      const back = new THREE.Mesh(new THREE.BoxGeometry(.17,.44,.014),mat(0x31533e));
      back.position.set((i-2)*.14,1.28,.88); back.rotation.z=(i-2)*-.07; g.add(back);
      const inset = new THREE.Mesh(new THREE.BoxGeometry(.125,.37,.008),mat(0x1d3028));
      inset.position.set((i-2)*.14,1.28,.891); inset.rotation.z=(i-2)*-.07; g.add(inset);
    }
    return g;
  }
  const chars = [
    makeCharacter({x:0,z:-3.45,shirt:0xd6533e,hair:0xddd1bd,skinColor:0xd99b76,scale:1.05}),
    makeCharacter({x:-2.85,z:-1.35,shirt:0x218b62,hair:0x211b19,skinColor:0xe8b58b,turn:.28,scale:.86}),
    makeCharacter({x:2.85,z:-1.35,shirt:0xe77829,hair:0x211b19,skinColor:0xe8b58b,turn:-.28,scale:.86})
  ];

  // First-person forearms and hands at the bottom edge.
  const player = new THREE.Group(); player.position.set(0,.1,4.1); scene.add(player);
  const sleeve=mat(0x263b31), handMat=mat(0xd99c72);
  for(const side of [-1,1]){
    const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.23,.9,5,12),sleeve);
    arm.position.set(side*1.25,.55,-.05); arm.rotation.z=side*-.62; player.add(arm);
    sphere(player,handMat,[side*.72,.7,-.38],[.42,.2,.3],18);
  }

  const resize=()=>{
    const w=Math.max(1,shell.clientWidth),h=Math.max(1,shell.clientHeight);
    renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
  };
  const observer=new ResizeObserver(resize); observer.observe(shell);
  let frame=0;
  function render(){
    if(!shell.isConnected){observer.disconnect();renderer.dispose();return;}
    frame+=.012;
    chars.forEach((c,i)=>{c.position.y=Math.sin(frame+i*1.7)*.018; c.rotation.z=Math.sin(frame*.7+i)*.008;});
    renderer.render(scene,camera);
    requestAnimationFrame(render);
  }
  render();
})();
