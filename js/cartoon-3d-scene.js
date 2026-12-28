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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.setSize(shell.clientWidth, shell.clientHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x8bb8a3, 13, 28);
  const camera = new THREE.PerspectiveCamera(48, shell.clientWidth / shell.clientHeight, 0.1, 70);
  camera.position.set(0, 7.2, 13.8);
  camera.lookAt(0, 1.75, -1.25);

  scene.add(new THREE.HemisphereLight(0xdff7ff, 0x4d6043, 2.0));
  const sun = new THREE.DirectionalLight(0xffd9a1, 2.5);
  sun.position.set(-4, 9, 6); sun.castShadow = true; sun.shadow.mapSize.set(1024,1024); scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9ed9ff, 1.1);
  fill.position.set(5, 5, -5); scene.add(fill);

  const mat = (color, roughness = 0.78) => new THREE.MeshStandardMaterial({ color, roughness });
  const green = mat(0x17643f), wood = mat(0x70452a), trim = mat(0xc99550);
  const skin = mat(0xe8b58b), darkSkin = mat(0xb87958), black = mat(0x29211e);
  const white = mat(0xfff3dc), eye = mat(0x211b18, 0.35);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), mat(0x6f9b75));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.18; scene.add(ground);

  // Table slab and warm wooden rim.
  const table = new THREE.Mesh(new THREE.BoxGeometry(7.35, 0.34, 3.65), wood);
  table.position.set(0, 0.92, -0.25); scene.add(table);
  const felt = new THREE.Mesh(new THREE.BoxGeometry(7.12, 0.035, 3.42), green);
  felt.position.set(0, 1.105, -0.25); scene.add(felt);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(6.88, 0.012, 3.18), mat(0x23764b));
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
    makeCharacter({x:0,z:-3.45,shirt:0xc94d37,hair:0xd8cdbb,skinColor:0xd99b76,scale:1.02,kind:'elder'}),
    makeCharacter({x:-1.95,z:-1.95,shirt:0x278654,hair:0x211b19,skinColor:0xe8b58b,turn:.52,scale:.76,kind:'young'}),
    makeCharacter({x:1.95,z:-1.95,shirt:0xe77829,hair:0x211b19,skinColor:0xe8b58b,turn:-.52,scale:.76,kind:'young'})
  ];

  // First-person forearms and hands at the bottom edge.
  const player = new THREE.Group(); player.position.set(0,.1,4.1); scene.add(player);
  const sleeve=mat(0x263b31), handMat=mat(0xd99c72);
  for(const side of [-1,1]){
    const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.23,.9,5,12),sleeve);
    arm.position.set(side*1.25,.55,-.05); arm.rotation.z=side*-.62; player.add(arm);
    sphere(player,handMat,[side*.72,.7,-.38],[.42,.2,.3],18);
  }


  // Indonesian evening porch environment and tactile batik tablecloth.
  const canvasTexture = (draw, w=512, h=512) => {
    const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
    const ctx=cv.getContext('2d'); draw(ctx,w,h);
    const tex=new THREE.CanvasTexture(cv); tex.colorSpace=THREE.SRGBColorSpace;
    tex.wrapS=tex.wrapT=THREE.RepeatWrapping; tex.anisotropy=4; return tex;
  };
  const batikTex=canvasTexture((ctx,w,h)=>{
    ctx.fillStyle='#176044';ctx.fillRect(0,0,w,h);
    for(let y=12;y<h;y+=48) for(let x=12;x<w;x+=48){
      ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);
      ctx.strokeStyle='#b7bd72';ctx.lineWidth=2;ctx.globalAlpha=.68;
      ctx.strokeRect(-11,-11,22,22);ctx.beginPath();ctx.ellipse(0,0,5,13,0,0,Math.PI*2);ctx.stroke();
      ctx.beginPath();ctx.arc(0,0,3,0,Math.PI*2);ctx.fillStyle='#e2d69a';ctx.fill();
      ctx.beginPath();ctx.moveTo(-15,0);ctx.quadraticCurveTo(0,-18,15,0);ctx.quadraticCurveTo(0,18,-15,0);ctx.stroke();
      ctx.restore();
    }
  });
  batikTex.repeat.set(3,2);
  felt.material=new THREE.MeshStandardMaterial({map:batikTex,roughness:.96});
  inner.material=new THREE.MeshStandardMaterial({map:batikTex,roughness:1});

  const box=(w,h,d,material,x,y,z,parent=scene)=>{
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
  };
  const woodLight=mat(0x9a6138), woodDark=mat(0x4b2d20), plaster=mat(0xbca17a), tileMat=mat(0x8b6245);
  // Rear wall, side posts, porch roof and rafters.
  box(13,5,.28,plaster,0,3.45,-6.0);
  box(.28,5,.32,woodDark,-5.6,3.3,-5.75); box(.28,5,.32,woodDark,5.6,3.3,-5.75);
  box(12.2,.22,.35,woodDark,0,5.9,-5.72);
  for(let x=-5.2;x<=5.21;x+=1.3) box(.12,.18,5.5,woodLight,x,5.6,-3.1);
  box(12.5,.22,5.8,woodDark,0,6.05,-3.0);
  // Floorboards and a warm interior doorway.
  const floor=box(12,.12,8,tileMat,0,.02,-6.1);
  for(let x=-5.5;x<5.6;x+=.8) box(.018,.012,7.7,woodDark,x,.09,-6.1);
  box(2.5,3.8,.18,woodDark,3.6,2.15,-5.78);
  box(2.15,3.45,.08,mat(0xdbc59a),3.6,2.18,-5.66);
  box(.95,2.2,.08,woodLight,3.95,1.85,-5.58);
  // Porch railing and posts frame the tropical garden outside.
  for(const x of [-5.1,-3.5,3.5,5.1]) box(.16,2.0,.18,woodLight,x,1.15,-4.95);
  box(10.5,.18,.22,woodDark,0,1.95,-4.95);
  box(10.5,.12,.18,woodLight,0,.65,-4.95);
  // Hanging lanterns with warm emissive bulbs.
  function lantern(x,y,z,scale=1){
    const metal=mat(0x4c3526,.5), glow=new THREE.MeshStandardMaterial({color:0xffd58b,emissive:0xffb94d,emissiveIntensity:2.1});
    const cable=new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,.55*scale,8),metal);cable.position.set(x,y+.5*scale,z);scene.add(cable);
    const shade=new THREE.Mesh(new THREE.CylinderGeometry(.34*scale,.48*scale,.22*scale,16,1,true),metal);shade.position.set(x,y+.12*scale,z);scene.add(shade);
    const bulb=new THREE.Mesh(new THREE.SphereGeometry(.16*scale,16,12),glow);bulb.position.set(x,y-.05*scale,z);scene.add(bulb);
    const light=new THREE.PointLight(0xffc878,1.7*scale,7*scale);light.position.copy(bulb.position);scene.add(light);
  }
  lantern(0,5.05,-3.5,1.15);lantern(-4.5,3.8,-4.4,.72);lantern(5.0,3.8,-4.4,.72);
  // Bird cage, wall sign and framed wall art.
  const cageMat=mat(0x5a3d28,.55);
  const cage=new THREE.Group();cage.position.set(-3.9,3.25,-5.35);scene.add(cage);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.52,.035,8,24),cageMat);ring.rotation.x=Math.PI/2;cage.add(ring);
  for(let i=0;i<12;i++){const a=i*Math.PI/6;const bar=new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,1.25,6),cageMat);bar.position.set(Math.cos(a)*.48,-.05,Math.sin(a)*.48);cage.add(bar);}
  const base=new THREE.Mesh(new THREE.CylinderGeometry(.5,.42,.12,20),woodLight);base.position.y=-.68;cage.add(base);
  const sign=box(1.45,.72,.08,mat(0x315f48),4.8,3.25,-5.45);sign.rotation.z=-.03;
  box(1.55,.82,.05,woodDark,4.8,3.25,-5.5);
  for(const x of [1.7,2.65]){box(.55,.75,.08,woodLight,x,3.5,-5.58);box(.42,.6,.04,mat(0xd9c7a4),x,3.5,-5.51);}
  // Potted tropical plants on the veranda.
  function plant(x,z,s=1){
    const pot=mat(0x9b5e3d),leaf=mat(0x367d45),leaf2=mat(0x64a34e);
    const p=new THREE.Mesh(new THREE.CylinderGeometry(.25*s,.18*s,.42*s,12),pot);p.position.set(x,.3*s,z);scene.add(p);
    for(let i=0;i<7;i++){const a=i*Math.PI*2/7;const l=new THREE.Mesh(new THREE.ConeGeometry(.18*s,.95*s,7),i%2?leaf:leaf2);l.position.set(x+Math.cos(a)*.32*s,.9*s,z+Math.sin(a)*.32*s);l.rotation.z=Math.cos(a)*.65;l.rotation.x=Math.sin(a)*.65;scene.add(l);}
  }
  plant(-4.8,-4.0,1.2);plant(4.7,-4.1,1.1);plant(2.8,-5.0,.8);plant(-2.5,-5.0,.85);
  // Coffee cups and a small plate of fritters make the table feel lived-in.
  const cupMat=mat(0xf1e5cf), coffeeMat=mat(0x4a2a19);
  function cup(x,z){
    const cup=new THREE.Mesh(new THREE.CylinderGeometry(.22,.18,.22,20),cupMat);cup.position.set(x,1.34,z);scene.add(cup);
    const coffee=new THREE.Mesh(new THREE.CircleGeometry(.17,20),coffeeMat);coffee.rotation.x=-Math.PI/2;coffee.position.set(x,1.455,z);scene.add(coffee);
    const handle=new THREE.Mesh(new THREE.TorusGeometry(.12,.035,8,16),cupMat);handle.position.set(x+.23,1.36,z);scene.add(handle);
  }
  cup(-2.9,-1.85);cup(2.9,-1.85);
  const plate= new THREE.Mesh(new THREE.CylinderGeometry(.52,.52,.07,28),mat(0xf1e6d1));plate.position.set(-3.15,1.31,.55);scene.add(plate);
  for(let i=0;i<4;i++){const snack=new THREE.Mesh(new THREE.SphereGeometry(.17,12,8),mat(0xc58a39));snack.scale.set(1,.45,.7);snack.position.set(-3.35+(i%2)*.4,1.39,.4+Math.floor(i/2)*.3);scene.add(snack);}


  // Character identity details: the partner reads as a friendly grandfather.
  const elder=chars[0], glassesMat=mat(0x594638,.32), beardMat=mat(0xe4d8c4);
  for(const side of [-1,1]){
    const rim=new THREE.Mesh(new THREE.TorusGeometry(.19,.025,8,24),glassesMat);
    rim.position.set(side*.25,2.78,.64);elder.add(rim);
    const brow=new THREE.Mesh(new THREE.CapsuleGeometry(.035,.18,3,8),beardMat);
    brow.position.set(side*.3,2.98,.58);brow.rotation.z=side*.15;elder.add(brow);
  }
  const bridge=new THREE.Mesh(new THREE.CylinderGeometry(.022,.022,.18,8),glassesMat);
  bridge.rotation.z=Math.PI/2;bridge.position.set(0,2.78,.65);elder.add(bridge);
  sphere(elder,beardMat,[0,2.28,.49],[.34,.22,.24],18);
  for(let y=1.55;y<1.9;y+=.16){const button=new THREE.Mesh(new THREE.SphereGeometry(.035,8,8),mat(0xf2c48b));button.position.set(0,y,.53);elder.add(button);}
  // Wooden card rack in the player's foreground.
  const rackWood=mat(0x8c522e,.5), rackTrim=mat(0xc28b4e,.42);
  box(5.5,.22,.24,rackWood,0,1.12,3.35,scene);
  box(5.5,.07,.28,rackTrim,0,1.26,3.35,scene);
  box(.16,.25,.72,rackWood,-2.67,1.18,3.22,scene);
  box(.16,.25,.72,rackWood,2.67,1.18,3.22,scene);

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
