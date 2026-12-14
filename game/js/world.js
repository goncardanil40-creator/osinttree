// world.js — окружение: небо, аэродром, ангар, природа и «живые» анимации.
import * as THREE from '../vendor/three.module.min.js';

/* ---------------------------- текстуры ---------------------------- */
function canvasTex(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function grassTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#3d5a34';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      const g = 40 + Math.random() * 55;
      ctx.fillStyle = `rgba(${28 + Math.random() * 22},${g},${24 + Math.random() * 18},0.7)`;
      ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 3);
    }
  });
}

function asphaltTexture() {
  return canvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#3a3d42';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = 30 + Math.random() * 70;
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.55)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6);
    }
    ctx.strokeStyle = 'rgba(230,230,225,0.85)';
    ctx.lineWidth = 7;
    ctx.setLineDash([46, 40]);
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(240,240,235,0.55)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 18); ctx.lineTo(w, 18); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, h - 18); ctx.lineTo(w, h - 18); ctx.stroke();
  }, 1);
}

function hangarTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#7d8a95';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      ctx.fillStyle = x % 32 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, 0, 8, h);
    }
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(40,45,50,${Math.random() * 0.14})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 6);
    }
  }, 3);
}

/* ---------------------------- материалы --------------------------- */
const mat = {
  grass: () => new THREE.MeshStandardMaterial({ map: grassTexture(), color: 0xffffff, roughness: 0.98, metalness: 0 }),
  asphalt: () => new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.9, metalness: 0.05 }),
  hangar: () => new THREE.MeshStandardMaterial({ map: hangarTexture(), roughness: 0.55, metalness: 0.65, side: THREE.DoubleSide }),
  metal: (c = 0x55606b) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.8 }),
  trunk: () => new THREE.MeshStandardMaterial({ color: 0x4a3526, roughness: 0.95 }),
  leafA: () => new THREE.MeshStandardMaterial({ color: 0x2f5a33, roughness: 0.95 }),
  leafB: () => new THREE.MeshStandardMaterial({ color: 0x3f7040, roughness: 0.95 }),
  hill: () => new THREE.MeshStandardMaterial({ color: 0x39563c, roughness: 1, flatShading: true }),
  cloud: () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, opacity: 0.92, flatShading: true }),
  bird: () => new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.9, side: THREE.DoubleSide }),
  fabric: () => new THREE.MeshStandardMaterial({ color: 0xe1562f, roughness: 0.85, side: THREE.DoubleSide }),
};

/* ---------------------------- небо -------------------------------- */
function createSky() {
  const geo = new THREE.SphereGeometry(220, 32, 20);
  const matSky = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x2a5b91) },
      mid: { value: new THREE.Color(0x8fb8d8) },
      bottom: { value: new THREE.Color(0xe8dcc4) },
      sunDir: { value: new THREE.Vector3(0.5, 0.55, 0.35).normalize() },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vWorld = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vWorld;
      uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir;
      void main() {
        float h = clamp(vWorld.y * 1.15 + 0.08, 0.0, 1.0);
        vec3 col = mix(bottom, mid, smoothstep(0.0, 0.34, h));
        col = mix(col, top, smoothstep(0.32, 1.0, h));
        float sun = pow(max(dot(normalize(vWorld), sunDir), 0.0), 220.0);
        float halo = pow(max(dot(normalize(vWorld), sunDir), 0.0), 8.0) * 0.22;
        col += vec3(1.0, 0.92, 0.75) * sun * 1.4 + vec3(1.0, 0.88, 0.7) * halo;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, matSky);
  sky.frustumCulled = false;
  return sky;
}

/* ---------------------------- деревья ------------------------------ */
function createTree() {
  const g = new THREE.Group();
  const h = 2.2 + Math.random() * 1.6;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, h * 0.5, 7), mat.trunk());
  trunk.position.y = h * 0.25;
  trunk.castShadow = true;
  g.add(trunk);
  const leafMat = Math.random() > 0.5 ? mat.leafA() : mat.leafB();
  for (let i = 0; i < 3; i++) {
    const r = (1.05 - i * 0.24) * (0.8 + Math.random() * 0.3);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h * 0.55, 8), leafMat);
    cone.position.y = h * 0.42 + i * h * 0.19;
    cone.rotation.y = Math.random() * 3;
    cone.castShadow = true;
    g.add(cone);
  }
  return g;
}

/* ---------------------------- облака ------------------------------- */
function createCloud() {
  const g = new THREE.Group();
  const m = mat.cloud();
  const n = 4 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const r = 2.4 + Math.random() * 3.4;
    const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), m);
    s.position.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 7);
    s.rotation.set(Math.random(), Math.random(), Math.random());
    g.add(s);
  }
  g.userData.speed = 0.35 + Math.random() * 0.5;
  return g;
}

/* ---------------------------- птицы -------------------------------- */
function createBird() {
  const g = new THREE.Group();
  const m = mat.bird();
  const wingGeoL = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.5, 0.12, -0.75),
    new THREE.Vector3(-0.9, 0.02, -0.65),
  ]);
  wingGeoL.setIndex([0, 1, 2]);
  wingGeoL.computeVertexNormals();
  const wingL = new THREE.Mesh(wingGeoL, m);
  const wingR = new THREE.Mesh(wingGeoL, m);
  wingR.scale.z = -1;
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.4, 4, 6), m);
  body.rotation.z = Math.PI / 2;
  g.add(wingL, wingR, body);
  g.userData = { wingL, wingR, phase: Math.random() * 6.28, radius: 16 + Math.random() * 22, speed: 0.11 + Math.random() * 0.07, height: 24 + Math.random() * 14, offset: Math.random() * 6.28 };
  return g;
}

/* ------------------------- основной мир ---------------------------- */
export function createWorld(scene, renderer) {
  const updaters = [];

  /* свет */
  const hemi = new THREE.HemisphereLight(0xbdd8ef, 0x3b4a33, 1.05);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d6, 2.5);
  sun.position.set(26, 34, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 120;
  const d = 26;
  Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  const rim = new THREE.DirectionalLight(0x9ec6ff, 0.55);
  rim.position.set(-24, 14, -18);
  scene.add(rim);

  /* небо и туман */
  scene.add(createSky());
  scene.fog = new THREE.Fog(0xb9cddd, 70, 195);
  renderer.setClearColor(0x9dbdd6);

  /* земля */
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400, 1, 1), mat.grass());
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  /* бетонная площадка перед ангаром */
  const apronTex = canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#8d8f8d';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) {
      const v = 110 + Math.random() * 60;
      ctx.fillStyle = `rgba(${v},${v},${v - 4},0.35)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.strokeStyle = 'rgba(60,60,60,0.35)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  }, 5);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(30, 26), new THREE.MeshStandardMaterial({ map: apronTex, roughness: 0.92 }));
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, 0.01, 0);
  apron.receiveShadow = true;
  scene.add(apron);

  /* рулёжная дорожка / ВПП на горизонте */
  const runway = new THREE.Mesh(new THREE.PlaneGeometry(220, 16), mat.asphalt());
  runway.rotation.x = -Math.PI / 2;
  runway.rotation.z = -0.06;
  runway.position.set(-10, 0.015, -34);
  runway.receiveShadow = true;
  scene.add(runway);

  const runwayLights = new THREE.Group();
  for (let i = -9; i <= 9; i++) {
    [-1, 1].forEach((s) => {
      const l = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 6, 6),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xfff3c4 : 0x9fe8ff })
      );
      l.position.set(i * 11, 0.12, -34 + s * 8.2);
      runwayLights.add(l);
    });
  }
  scene.add(runwayLights);

  /* ангар позади */
  const hangar = new THREE.Group();
  const hw = 13, hh = 8.2, hd = 13;
  const shellMat = mat.hangar();
  const back = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, hh), shellMat);
  back.position.set(0, hh / 2, -hd);
  back.receiveShadow = true;
  hangar.add(back);
  [-1, 1].forEach((s) => {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(hd, hh), shellMat);
    side.rotation.y = Math.PI / 2;
    side.position.set(s * hw, hh / 2, -hd / 2);
    side.receiveShadow = true;
    hangar.add(side);
  });
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(hw * 1.02, hw * 1.02, hd, 28, 1, true, 0, Math.PI), shellMat);
  roof.rotation.z = Math.PI / 2;
  roof.rotation.y = Math.PI / 2;
  roof.position.set(0, hh, -hd / 2);
  roof.scale.set(1, 1, 0.36);
  roof.receiveShadow = true;
  hangar.add(roof);
  // рёбра ангара
  for (let i = 0; i <= 6; i++) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(hw * 0.99, 0.12, 6, 22, Math.PI), mat.metal(0x4a545e));
    arch.position.set(0, hh, -hd + i * (hd / 6));
    arch.scale.set(1, 0.36, 1);
    hangar.add(arch);
  }
  // пол ангара
  const hfloor = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, hd), new THREE.MeshStandardMaterial({ color: 0x5a5f63, roughness: 0.9 }));
  hfloor.rotation.x = -Math.PI / 2;
  hfloor.position.set(0, 0.02, -hd / 2);
  hfloor.receiveShadow = true;
  hangar.add(hfloor);
  hangar.position.set(-1, 0, -20);
  scene.add(hangar);

  /* фонари освещения площадки */
  [[10, 6], [-12, 8], [12, -9]].forEach(([x, z]) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 7, 8), mat.metal(0x6d7780));
    pole.position.set(x, 3.5, z);
    pole.castShadow = true;
    scene.add(pole);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe9a8, emissiveIntensity: 2.4 }));
    lamp.position.set(x, 7.05, z);
    scene.add(lamp);
    const glow = new THREE.PointLight(0xffe9b0, 14, 22, 2);
    glow.position.set(x, 6.9, z);
    scene.add(glow);
  });

  /* лес по краям */
  const forest = new THREE.Group();
  for (let i = 0; i < 150; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 30 + Math.random() * 60;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (z < -14 && Math.abs(x) < 18) continue;      // не заслоняем ангар
    if (Math.abs(z) < 16 && Math.abs(x) < 20) continue; // площадка
    const t = createTree();
    t.position.set(x, 0, z);
    const sc = 0.85 + Math.random() * 0.9;
    t.scale.setScalar(sc);
    forest.add(t);
  }
  scene.add(forest);

  /* далёкие холмы */
  const hills = new THREE.Group();
  for (let i = 0; i < 22; i++) {
    const a = -Math.PI * 0.15 + (i / 21) * Math.PI * 1.3;
    const r = 130 + Math.random() * 45;
    const h = 12 + Math.random() * 26;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(26 + Math.random() * 30, h, 7), mat.hill());
    hill.position.set(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r);
    hill.rotation.y = Math.random() * 3;
    hills.add(hill);
  }
  scene.add(hills);

  /* облака */
  const clouds = [];
  for (let i = 0; i < 16; i++) {
    const c = createCloud();
    c.position.set(-150 + Math.random() * 300, 42 + Math.random() * 34, -140 + Math.random() * 260);
    scene.add(c);
    clouds.push(c);
  }
  updaters.push((t, dt) => {
    clouds.forEach((c) => {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 165) c.position.x = -165;
    });
  });

  /* птицы */
  const birds = [];
  for (let i = 0; i < 9; i++) {
    const b = createBird();
    scene.add(b);
    birds.push(b);
  }
  updaters.push((t) => {
    birds.forEach((b, i) => {
      const u = b.userData;
      const ang = t * u.speed + u.offset;
      b.position.set(Math.cos(ang) * u.radius, u.height + Math.sin(t * 0.4 + i) * 2, Math.sin(ang) * u.radius - 12);
      b.rotation.y = -ang + Math.PI / 2;
      const flap = Math.sin(t * 7 + u.phase) * 0.5;
      u.wingL.rotation.x = flap;
      u.wingR.rotation.x = flap;
    });
  });

  /* ветроуказатель (живой, колышется) */
  const windsock = new THREE.Group();
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 5.4, 8), mat.metal(0x8a939c));
  mast.position.y = 2.7;
  mast.castShadow = true;
  windsock.add(mast);
  const sockSegs = [];
  const sockRoot = new THREE.Group();
  sockRoot.position.set(0, 5.3, 0);
  sockRoot.rotation.y = -0.6;
  for (let i = 0; i < 6; i++) {
    const r0 = 0.34 - i * 0.035;
    const seg = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(r0, r0 - 0.035, 0.42, 12, 1, true), mat.fabric());
    cone.rotation.z = -Math.PI / 2;
    cone.position.x = 0.2;
    seg.add(cone);
    seg.position.x = i * 0.4;
    if (i > 0) sockSegs[i - 1].add(seg);
    else sockRoot.add(seg);
    sockSegs.push(seg);
  }
  windsock.add(sockRoot);
  windsock.position.set(13.5, 0, 6);
  scene.add(windsock);
  updaters.push((t) => {
    sockSegs.forEach((s, i) => {
      s.rotation.z = Math.sin(t * 2.4 + i * 0.8) * 0.09;
      s.rotation.y = Math.sin(t * 1.7 + i * 0.6) * 0.13;
      s.position.x = 0.4 * (i + 1) * 0.96;
    });
    sockRoot.rotation.y = -0.6 + Math.sin(t * 0.6) * 0.16;
  });

  /* трава-колосья у площадки (инстансы) */
  const bladeGeo = new THREE.ConeGeometry(0.035, 0.55, 3);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x4f7a3c, roughness: 1 });
  const COUNT = 1400;
  const grass = new THREE.InstancedMesh(bladeGeo, bladeMat, COUNT);
  const dummy = new THREE.Object3D();
  const grassPos = [];
  for (let i = 0; i < COUNT; i++) {
    let x, z;
    do {
      x = (Math.random() - 0.5) * 90;
      z = (Math.random() - 0.5) * 90;
    } while (Math.abs(x) < 16 && Math.abs(z) < 14);
    grassPos.push({ x, z, ph: Math.random() * 6.28 });
    dummy.position.set(x, 0.26, z);
    dummy.scale.setScalar(0.7 + Math.random() * 0.9);
    dummy.rotation.y = Math.random() * 3;
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
  }
  grass.castShadow = false;
  grass.receiveShadow = true;
  scene.add(grass);
  updaters.push((t) => {
    for (let i = 0; i < COUNT; i++) {
      const p = grassPos[i];
      dummy.position.set(p.x, 0.26, p.z);
      dummy.rotation.set(Math.sin(t * 1.6 + p.ph) * 0.09, p.ph, Math.cos(t * 1.3 + p.ph) * 0.09);
      dummy.scale.setScalar(0.7 + ((i % 7) / 7) * 0.7);
      dummy.updateMatrix();
      grass.setMatrixAt(i, dummy.matrix);
    }
    grass.instanceMatrix.needsUpdate = true;
  });

  /* пыль в воздухе */
  const dustCount = 400;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 44;
    dustPos[i * 3 + 1] = Math.random() * 9 + 0.4;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xfff0cd, size: 0.055, transparent: true, opacity: 0.55, depthWrite: false,
  }));
  scene.add(dust);
  updaters.push((t, dt) => {
    const arr = dustGeo.attributes.position.array;
    for (let i = 0; i < dustCount; i++) {
      arr[i * 3] += dt * (0.12 + (i % 5) * 0.03);
      arr[i * 3 + 1] += Math.sin(t * 0.9 + i) * dt * 0.06;
      if (arr[i * 3] > 22) arr[i * 3] = -22;
    }
    dustGeo.attributes.position.needsUpdate = true;
  });

  /* мигающие огни ВПП */
  updaters.push((t) => {
    runwayLights.children.forEach((l, i) => {
      l.material.opacity = 1;
      const on = (t * 1.6 + i * 0.3) % 2 < 1.1;
      l.visible = on;
    });
  });

  return {
    sun,
    update(t, dt) {
      updaters.forEach((fn) => fn(t, dt));
    },
  };
}
