// parts.js — процедурная модель учебного самолёта «ПЛАНЕР-01»
// Каждая деталь — THREE.Group, собранная в мировых координатах самолёта.
// Ось X — вперёд (нос), Y — вверх, Z — по размаху крыла.
import * as THREE from '../vendor/three.module.min.js';

export const AIRCRAFT_CENTER = new THREE.Vector3(0.0, 0.35, 0.0);

/* ------------------------------------------------------------------ */
/*  Материалы                                                          */
/* ------------------------------------------------------------------ */
export function createMaterials() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  return {
    skin: std({ color: 0xd9dfe6, metalness: 0.72, roughness: 0.3, side: THREE.DoubleSide }),
    skinDark: std({ color: 0x9ba6b3, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide }),
    accent: std({ color: 0xcc3b2e, metalness: 0.35, roughness: 0.45, side: THREE.DoubleSide }),
    accentDark: std({ color: 0x8e2419, metalness: 0.4, roughness: 0.5, side: THREE.DoubleSide }),
    frame: std({ color: 0x7f8b98, metalness: 0.92, roughness: 0.42 }),
    steel: std({ color: 0x9aa5b1, metalness: 0.95, roughness: 0.28 }),
    dark: std({ color: 0x333a43, metalness: 0.65, roughness: 0.55 }),
    black: std({ color: 0x14171b, metalness: 0.4, roughness: 0.75 }),
    rubber: std({ color: 0x191c20, metalness: 0.05, roughness: 0.95 }),
    glass: std({
      color: 0xa9dcff, metalness: 0.05, roughness: 0.06, transparent: true,
      opacity: 0.34, side: THREE.DoubleSide, depthWrite: false,
    }),
    prop: std({ color: 0x5a3d27, metalness: 0.15, roughness: 0.62, side: THREE.DoubleSide }),
    brass: std({ color: 0xb08d4f, metalness: 0.9, roughness: 0.35 }),
    cockpit: std({ color: 0x24282e, metalness: 0.3, roughness: 0.85, side: THREE.DoubleSide }),
    lightRed: std({ color: 0xff4a3d, emissive: 0xff2211, emissiveIntensity: 2.2 }),
    lightGreen: std({ color: 0x54ff8a, emissive: 0x11ff66, emissiveIntensity: 2.2 }),
    lightWhite: std({ color: 0xffffff, emissive: 0xfff2cc, emissiveIntensity: 2.6 }),
    dial: std({ color: 0x0e1216, metalness: 0.2, roughness: 0.9 }),
    needle: std({ color: 0xffd166, emissive: 0xffa500, emissiveIntensity: 0.7 }),
  };
}

/* ------------------------------------------------------------------ */
/*  Утилиты геометрии                                                  */
/* ------------------------------------------------------------------ */
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function mesh(geo, mat, pos, rot) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.copy(pos);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const cyl = (rt, rb, h, seg = 18, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const tor = (r, t, seg = 6, rad = 24, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, seg, rad, arc);

/** Крыло/оперение: плоский профиль (растёт по +Z), сведение к кромкам. */
function wingGeometry({ span, rootChord, tipChord, sweep, thickness }) {
  const rc = rootChord / 2;
  const tc = tipChord / 2;
  const s = new THREE.Shape();
  s.moveTo(0, -rc);
  s.lineTo(0, rc);
  s.bezierCurveTo(span * 0.35, rc - sweep * 0.25, span * 0.72, rc - sweep * 0.75, span, tc - sweep);
  s.lineTo(span, -tc - sweep * 0.9);
  s.bezierCurveTo(span * 0.7, -rc * 0.5 - sweep * 0.6, span * 0.3, -rc * 0.95, 0, -rc);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.34,
    bevelSize: thickness * 0.55,
    bevelSegments: 2,
    curveSegments: 16,
    steps: 1,
  });
  geo.translate(0, 0, -thickness / 2);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Плоская управляющая поверхность: шарнир в начале координат, растёт по +Z, хорда уходит в -X. */
function controlGeometry({ span, chord, taper = 0.72, thickness = 0.045, sweep = 0.03 }) {
  const geo = wingGeometry({ span, rootChord: chord, tipChord: chord * taper, sweep, thickness });
  geo.translate(-chord / 2, 0, 0);
  return geo;
}

/** Вертикальный профиль (киль): профиль в плоскости XY. */
function finGeometry({ chord, height, tipChord, sweep, thickness }) {
  const s = new THREE.Shape();
  const c0 = chord / 2;
  s.moveTo(-c0, 0);
  s.lineTo(c0, 0);
  s.bezierCurveTo(c0 - sweep * 0.3, height * 0.4, -sweep * 0.6 + tipChord * 0.5, height * 0.8, -sweep + tipChord * 0.5, height);
  s.lineTo(-sweep - tipChord * 0.5, height);
  s.bezierCurveTo(-sweep * 0.7 - c0 * 0.6, height * 0.55, -c0, height * 0.25, -c0, 0);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.4,
    bevelSize: thickness * 0.5,
    bevelSegments: 2,
    curveSegments: 12,
    steps: 1,
  });
  geo.translate(0, 0, -thickness / 2);
  return geo;
}

/* ------------------------------------------------------------------ */
/*  Сборщики деталей                                                   */
/* ------------------------------------------------------------------ */

// профиль обшивки (радиус от оси X) — единый источник правды для каркаса и фюзеляжа
const HULL_PROFILE = [
  [-3.0, 0.055], [-2.75, 0.13], [-2.4, 0.2], [-1.9, 0.28], [-1.3, 0.38],
  [-0.6, 0.47], [0.1, 0.53], [0.9, 0.56], [1.6, 0.56], [2.15, 0.52],
  [2.6, 0.42], [2.85, 0.3], [3.0, 0.2],
];
const SKIN_SCALE = 1.035;

// сглаживание профиля: Catmull-Rom по опорным точкам (без «граней» на обшивке)
function smoothProfile(points, samples = 56) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, r]) => new THREE.Vector3(x, r, 0)),
    false, 'catmullrom', 0.5
  );
  return curve.getPoints(samples);
}

function hullRadius(x) {
  const p = HULL_PROFILE;
  for (let i = 0; i < p.length - 1; i++) {
    const [x0, r0] = p[i];
    const [x1, r1] = p[i + 1];
    if (x >= x0 && x <= x1) return (r0 + ((r1 - r0) * (x - x0)) / (x1 - x0 || 1)) * SKIN_SCALE;
  }
  return 0.3;
}

function buildFrame(M) {
  const g = new THREE.Group();
  // шпангоуты строго внутри обшивки
  const xs = [-2.85, -2.35, -1.8, -1.2, -0.55, 0.1, 0.75, 1.35, 1.95, 2.45, 2.85];
  xs.forEach((x, i) => {
    const r = Math.max(0.07, hullRadius(x) - 0.055);
    const ring = mesh(tor(r, 0.022, 6, 22), M.frame, V(x, 0, 0), [0, Math.PI / 2, 0]);
    g.add(ring);
    if (i % 2 === 0 && r > 0.16) {
      g.add(mesh(box(0.03, r * 1.7, 0.026), M.frame, V(x, 0, 0)));
      g.add(mesh(box(0.03, 0.026, r * 1.7), M.frame, V(x, 0, 0)));
    }
  });
  // продольный набор внутри оболочки
  [-1, 1].forEach((s) => {
    g.add(mesh(box(5.6, 0.042, 0.042), M.frame, V(0, 0.11, s * 0.13)));
    g.add(mesh(box(5.2, 0.036, 0.036), M.frame, V(0, -0.16, s * 0.1)));
  });

  // силовой набор крыла: внутри контура, не касаясь обшивки
  const wing = wingSkin(0.9, 0.34, 3.5, 1.18, 0.6);
  const chordAt = (z) => 1.18 - (1.18 - 0.6) * Math.min(1, Math.abs(z) / 3.5);
  [-1, 1].forEach((s) => {
    for (let i = 0; i <= 4; i++) {
      const z = s * (0.6 + i * 0.66);
      const c = chordAt(z) * 0.82;
      const xc = 0.9 + 0.34 * (Math.abs(z) / 3.5) + 0.1;
      g.add(mesh(box(c, 0.04, 0.032), M.frame, V(xc, -0.02, z)));
    }
    // лонжероны (внутри по хорде, пониже)
    g.add(mesh(box(0.07, 0.09, 3.0), M.frame, V(1.2, -0.02, s * 1.95)));
    g.add(mesh(box(0.06, 0.07, 2.9), M.frame, V(0.52, -0.02, s * 1.95)));
  });
  return g;
}

// границы обшивки крыла по хорде (для позиционирования нервюр)
function wingSkin(rootX, sweep, span, rootChord, tipChord) {
  return { rootX, sweep, span, rootChord, tipChord };
}

function buildFuselage(M) {
  const g = new THREE.Group();
  const profile = [
    [-3.0, 0.055], [-2.75, 0.13], [-2.4, 0.2], [-1.9, 0.28], [-1.3, 0.38],
    [-0.6, 0.47], [0.1, 0.53], [0.9, 0.56], [1.6, 0.56], [2.15, 0.52],
    [2.6, 0.42], [2.85, 0.3], [3.0, 0.2],
  ];
  const pts = profile.map(([x, r]) => new THREE.Vector2(r * 1.035, x));
  const geo = new THREE.LatheGeometry(pts, 44);
  const body = mesh(geo, M.skin, V(0, 0, 0), [0, 0, -Math.PI / 2]);
  g.add(body);

  // декоративные полосы
  const band = (x, w, mat) => {
    const r = profileInterp(profile, x) + 0.012;
    const m = mesh(cyl(r, r, w, 44, true), mat, V(x, 0, 0), [0, 0, -Math.PI / 2]);
    m.castShadow = false;
    g.add(m);
  };
  band(1.05, 0.13, M.accent);
  band(-1.55, 0.1, M.accent);
  band(2.35, 0.05, M.accentDark);

  // тёмное днище-люк
  g.add(mesh(box(1.5, 0.03, 0.4), M.skinDark, V(-0.2, -0.42, 0)));
  // гаргрот за кабиной
  const spine = mesh(box(2.1, 0.1, 0.3), M.skin, V(-1.05, 0.4, 0));
  spine.rotation.z = 0.055;
  g.add(spine);
  // ниша кабины
  g.add(mesh(box(1.25, 0.24, 0.56), M.cockpit, V(0.85, 0.34, 0)));
  return g;
}

function profileInterp(profile, x) {
  for (let i = 0; i < profile.length - 1; i++) {
    const [x0, r0] = profile[i];
    const [x1, r1] = profile[i + 1];
    if (x >= x0 && x <= x1) return r0 + ((r1 - r0) * (x - x0)) / (x1 - x0 || 1);
  }
  return 0.4;
}

function buildWing(M, sign) {
  const g = new THREE.Group();
  // консоль строится в «правой» системе и зеркалится масштабом по Z
  g.scale.z = sign;

  const geo = wingGeometry({ span: 3.5, rootChord: 1.18, tipChord: 0.6, sweep: 0.34, thickness: 0.14 });
  g.add(mesh(geo, M.skin, V(0.9, -0.02, 0.34)));

  // элерон: своя ось вращения у задней кромки
  const ail = new THREE.Group();
  ail.position.set(0.42, -0.02, 2.18);
  ail.add(mesh(controlGeometry({ span: 1.28, chord: 0.24, taper: 0.7, thickness: 0.05 }), M.skinDark));
  g.add(ail);

  // законцовка и навигационный огонь
  g.add(mesh(box(0.58, 0.1, 0.12), M.accent, V(0.78, -0.02, 3.84)));
  const lightMat = sign > 0 ? M.lightGreen : M.lightRed;
  const light = mesh(new THREE.SphereGeometry(0.055, 12, 10), lightMat, V(0.72, 0.02, 3.9));
  light.castShadow = false;
  g.add(light);

  // стойка/пилон под крылом
  g.add(mesh(box(0.16, 0.1, 0.3), M.skinDark, V(0.86, -0.11, 1.25)));
  return { group: g, aileron: ail, navLight: light };
}

function buildTailplane(M) {
  const g = new THREE.Group();
  const geo = wingGeometry({ span: 1.7, rootChord: 0.72, tipChord: 0.42, sweep: 0.16, thickness: 0.08 });
  const back = geo.clone();
  back.scale(1, 1, -1);
  geo.computeVertexNormals();
  back.computeVertexNormals();
  g.add(mesh(geo, M.skin, V(-2.15, 0.12, 0.02)));
  g.add(mesh(back, M.skin, V(-2.15, 0.12, 0.02)));

  // руль высоты — единая ось, две половины
  const elev = new THREE.Group();
  elev.position.set(-2.52, 0.12, 0);
  const eg = controlGeometry({ span: 1.5, chord: 0.2, taper: 0.75, thickness: 0.04 });
  const eg2 = eg.clone();
  eg2.scale(1, 1, -1);
  eg2.computeVertexNormals();
  elev.add(mesh(eg, M.skinDark));
  elev.add(mesh(eg2, M.skinDark));
  g.add(elev);
  return { group: g, elevator: elev };
}

function buildFin(M) {
  const g = new THREE.Group();
  // киль стоит на хвостовой части, профиль в плоскости XY
  const fin = mesh(finGeometry({ chord: 0.95, height: 1.28, tipChord: 0.5, sweep: 0.5, thickness: 0.09 }), M.skin, V(-2.35, 0.2, 0));
  g.add(fin);
  // руль направления — шарнир у задней кромки
  const rud = new THREE.Group();
  rud.position.set(-2.72, 0.22, 0);
  const rg = finGeometry({ chord: 0.26, height: 1.02, tipChord: 0.2, sweep: 0.2, thickness: 0.05 });
  rg.translate(-0.13, 0, 0);
  rud.add(mesh(rg, M.accent));
  g.add(rud);
  // маячок на киле
  const beacon = mesh(new THREE.SphereGeometry(0.05, 10, 8), M.lightWhite, V(-2.62, 1.46, 0));
  g.add(beacon);
  return { group: g, rudder: rud, beacon };
}

function buildEngine(M) {
  const g = new THREE.Group();
  // картер
  g.add(mesh(cyl(0.2, 0.24, 0.5, 20), M.dark, V(2.3, 0, 0), [0, 0, Math.PI / 2]));
  // радиальный блок: 7 цилиндров
  const R = 0.34;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const jug = mesh(cyl(0.09, 0.1, 0.36, 14), M.steel, V(2.26, Math.sin(a) * R, Math.cos(a) * R));
    jug.rotation.x = -a;
    g.add(jug);
    // рёбра охлаждения
    for (let k = 0; k < 3; k++) {
      const finRing = mesh(cyl(0.12, 0.12, 0.012, 14), M.frame, V(2.2 + k * 0.09, Math.sin(a) * R, Math.cos(a) * R));
      finRing.rotation.x = -a;
      g.add(finRing);
    }
  }
  // выхлопные патрубки
  [-1, 1].forEach((s) => {
    const p = mesh(cyl(0.055, 0.06, 0.34, 10), M.brass, V(2.05, -0.2, s * 0.36), [0, 0, Math.PI / 2.3]);
    g.add(p);
  });
  // маховик/втулка
  g.add(mesh(cyl(0.13, 0.13, 0.18, 16), M.steel, V(2.62, 0, 0), [0, 0, Math.PI / 2]));
  return g;
}

function buildCowling(M) {
  const g = new THREE.Group();
  const shell = mesh(cyl(0.52, 0.66, 0.86, 32, true), M.skin, V(2.55, 0, 0), [0, 0, -Math.PI / 2]);
  g.add(shell);
  g.add(mesh(tor(0.53, 0.035, 8, 32), M.accent, V(2.97, 0, 0), [0, Math.PI / 2, 0]));
  g.add(mesh(tor(0.66, 0.03, 8, 32), M.skinDark, V(2.13, 0, 0), [0, Math.PI / 2, 0]));
  // воздухозаборники
  [-1, 1].forEach((s) => {
    g.add(mesh(box(0.34, 0.16, 0.1), M.skinDark, V(2.5, 0.22, s * 0.5)));
  });
  g.add(mesh(box(0.3, 0.1, 0.24), M.black, V(2.9, 0.35, 0))); // всасывающий патрубок
  return g;
}

function buildProp(M) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.ConeGeometry(0.17, 0.42, 20), M.accent, V(3.16, 0, 0), [0, 0, -Math.PI / 2]));
  g.add(mesh(cyl(0.11, 0.11, 0.14, 16), M.steel, V(3.02, 0, 0), [0, 0, Math.PI / 2]));

  const blade = new THREE.Shape();
  blade.moveTo(0, 0);
  blade.bezierCurveTo(0.075, 0.3, 0.105, 0.85, 0.03, 1.42);
  blade.bezierCurveTo(0.0, 1.5, -0.055, 1.22, -0.07, 0.8);
  blade.bezierCurveTo(-0.082, 0.38, -0.05, 0.06, 0, 0);
  const bladeGeo = new THREE.ExtrudeGeometry(blade, {
    depth: 0.028, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.01, bevelSegments: 2, curveSegments: 12,
  });
  bladeGeo.translate(0, 0, -0.014);

  const spinner = new THREE.Group();
  spinner.position.set(3.05, 0, 0);
  for (let i = 0; i < 3; i++) {
    const holder = new THREE.Group();
    holder.rotation.x = (i / 3) * Math.PI * 2;
    const b = mesh(bladeGeo, M.prop, V(0, 0.12, 0));
    b.rotation.y = 0.42;                     // угол установки
    b.rotation.z = 0.02;
    holder.add(b);
    // жёлтая законцовка
    const tipMark = mesh(box(0.05, 0.16, 0.033), M.accent, V(0, 1.5, 0));
    tipMark.rotation.y = 0.42;
    holder.add(tipMark);
    spinner.add(holder);
  }
  g.add(spinner);

  // диск размытия (проявляется при вращении)
  const blur = mesh(new THREE.CircleGeometry(1.52, 48), M.glass.clone(), V(3.06, 0, 0), [0, Math.PI / 2, 0]);
  blur.material = new THREE.MeshBasicMaterial({
    color: 0xbfd2e4, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
  });
  blur.castShadow = false;
  g.add(blur);
  return { group: g, spinner, blur };
}

function buildCanopy(M) {
  const g = new THREE.Group();
  const dome = new THREE.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  const glass = mesh(dome, M.glass, V(0.85, 0.52, 0));
  glass.scale.set(0.78, 0.5, 0.42);
  glass.castShadow = false;
  g.add(glass);
  // каркас фонаря
  const frameMat = M.skinDark;
  const rib = (x, sc, rot) => {
    const m = mesh(tor(1, 0.014, 6, 26, Math.PI), frameMat, V(x, 0.52, 0), [0, Math.PI / 2, 0]);
    m.scale.set(0.42, sc, 1);
    if (rot) m.rotation.z = rot;
    g.add(m);
  };
  rib(0.16, 0.5); rib(0.85, 0.52); rib(1.42, 0.46);
  g.add(mesh(box(1.3, 0.03, 0.06), frameMat, V(0.8, 0.99, 0)));   // верхняя рейка
  g.add(mesh(box(1.5, 0.05, 0.86), M.skinDark, V(0.85, 0.5, 0))); // основание фонаря
  // козырёк
  const cowl = mesh(box(0.34, 0.04, 0.8), M.dark, V(1.52, 0.7, 0));
  cowl.rotation.z = -0.32;
  g.add(cowl);
  return g;
}

function buildPanel(M) {
  const g = new THREE.Group();
  const base = mesh(box(0.1, 0.42, 0.72), M.cockpit, V(1.32, 0.42, 0));
  base.rotation.z = 0.16;
  g.add(base);
  const needles = [];
  const dials = [
    [1.26, 0.52, -0.2], [1.26, 0.52, 0.16], [1.26, 0.34, -0.02],
    [1.26, 0.34, 0.3], [1.26, 0.3, -0.28], [1.26, 0.44, 0.34],
  ];
  dials.forEach(([x, y, z], i) => {
    const d = mesh(cyl(0.072, 0.072, 0.02, 18), M.dial, V(x, y, z), [0, 0, Math.PI / 2]);
    g.add(d);
    const face = mesh(cyl(0.06, 0.06, 0.004, 18), M.dark, V(x + 0.012, y, z), [0, 0, Math.PI / 2]);
    g.add(face);
    const pivot = new THREE.Group();
    pivot.position.set(x + 0.02, y, z);
    const n = mesh(box(0.004, 0.05, 0.008), M.needle, V(0, 0.024, 0));
    n.castShadow = false;
    pivot.add(n);
    g.add(pivot);
    needles.push({ pivot, phase: i * 1.7, speed: 1.4 + i * 0.35 });
  });
  // тумблеры
  for (let i = 0; i < 4; i++) {
    g.add(mesh(cyl(0.008, 0.008, 0.05, 8), M.brass, V(1.36, 0.2, -0.28 + i * 0.12), [0, 0, Math.PI / 2]));
  }
  return { group: g, needles };
}

function buildSeat(M) {
  const g = new THREE.Group();
  g.add(mesh(box(0.42, 0.07, 0.44), M.cockpit, V(0.8, 0.32, 0)));
  const back = mesh(box(0.09, 0.5, 0.42), M.cockpit, V(0.55, 0.55, 0));
  back.rotation.z = 0.17;
  g.add(back);
  g.add(mesh(box(0.24, 0.14, 0.34), M.dark, V(0.82, 0.4, 0)));   // подушка
  g.add(mesh(box(0.05, 0.34, 0.4), M.dark, V(0.55, 0.58, 0)));   // спинка
  // привязные ремни
  [-1, 1].forEach((s) => {
    g.add(mesh(box(0.02, 0.42, 0.06), M.accent, V(0.9, 0.48, s * 0.1)));
  });
  return g;
}

function buildTank(M) {
  const g = new THREE.Group();
  const t = mesh(new THREE.CapsuleGeometry(0.2, 0.66, 8, 16), M.steel, V(-0.75, -0.04, 0), [0, 0, Math.PI / 2]);
  g.add(t);
  [-1, 1].forEach((s) => {
    g.add(mesh(tor(0.21, 0.018, 6, 18), M.frame, V(-0.75 + s * 0.28, -0.04, 0), [0, Math.PI / 2, 0]));
  });
  g.add(mesh(cyl(0.035, 0.035, 0.16, 10), M.brass, V(-0.4, 0.14, 0)));
  g.add(mesh(box(0.09, 0.035, 0.46), M.dark, V(-0.75, 0.12, 0)));   // стяжные ленты
  return g;
}

function buildRadio(M) {
  const g = new THREE.Group();
  g.add(mesh(box(0.3, 0.2, 0.26), M.dark, V(-0.6, 0.3, 0.18)));
  for (let i = 0; i < 3; i++) {
    g.add(mesh(cyl(0.025, 0.025, 0.025, 12), M.brass, V(-0.48, 0.3, 0.05 + i * 0.08), [0, 0, Math.PI / 2]));
  }
  // антенна на гаргроте
  g.add(mesh(cyl(0.006, 0.006, 1.1, 8), M.steel, V(-1.35, 0.95, 0), [0, 0, 0.22]));
  g.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), M.accent, V(-1.47, 1.5, 0)));
  return g;
}

function buildGear(M) {
  const g = new THREE.Group();
  [-1, 1].forEach((s) => {
    // стойка от обшивки фюзеляжа вниз
    g.add(mesh(cyl(0.045, 0.052, 0.86, 12), M.steel, V(0.42, -0.52, s * 1.3)));
    // амортизатор
    g.add(mesh(cyl(0.072, 0.072, 0.28, 14), M.dark, V(0.42, -0.7, s * 1.3)));
    // подкос к фюзеляжу
    const brace = mesh(cyl(0.028, 0.028, 0.92, 10), M.steel, V(0.24, -0.36, s * 1.02), [0.55 * s, 0, 0.22]);
    g.add(brace);
    g.add(mesh(box(0.1, 0.14, 0.18), M.steel, V(0.42, -0.9, s * 1.3)));

    // колесо: касается земли (низ = -1.35)
    const wheel = new THREE.Group();
    wheel.position.set(0.42, -1.02, s * 1.3);
    wheel.add(mesh(cyl(0.325, 0.325, 0.155, 26), M.rubber, V(0, 0, 0), [Math.PI / 2, 0, 0]));
    wheel.add(mesh(cyl(0.19, 0.19, 0.145, 20), M.skinDark, V(0, 0, 0), [Math.PI / 2, 0, 0]));
    wheel.add(mesh(cyl(0.07, 0.07, 0.19, 12), M.steel, V(0, 0, 0), [Math.PI / 2, 0, 0]));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const tread = mesh(box(0.05, 0.045, 0.155), M.black, V(Math.cos(a) * 0.342, Math.sin(a) * 0.342, 0));
      tread.rotation.z = a;
      wheel.add(tread);
    }
    g.add(wheel);
    g.userData['wheel' + (s > 0 ? 'R' : 'L')] = wheel;
  });
  return { group: g, wheels: [g.userData.wheelL, g.userData.wheelR] };
}

function buildTailWheel(M) {
  const g = new THREE.Group();
  g.add(mesh(cyl(0.03, 0.036, 0.88, 10), M.steel, V(-2.62, -0.62, 0), [0, 0, 0.1]));
  g.add(mesh(cyl(0.062, 0.062, 0.12, 12), M.dark, V(-2.68, -1.0, 0)));
  const wheel = new THREE.Group();
  wheel.position.set(-2.72, -1.19, 0);
  wheel.add(mesh(cyl(0.155, 0.155, 0.1, 20), M.rubber, V(0, 0, 0), [Math.PI / 2, 0, 0]));
  wheel.add(mesh(cyl(0.08, 0.08, 0.11, 14), M.skinDark, V(0, 0, 0), [Math.PI / 2, 0, 0]));
  g.add(wheel);
  return { group: g, wheel };
}

/* ------------------------------------------------------------------ */
/*  Описание деталей в порядке сборки                                  */
/* ------------------------------------------------------------------ */
export const PART_DEFS = [
  { id: 'frame', title: 'Силовой набор', hint: 'Шпангоуты, лонжероны и нервюры — каркас планера.', build: buildFrame, group: 'Планер' },
  { id: 'fuselage', title: 'Фюзеляж', hint: 'Обшивка корпуса: клёпка по шпангоутам.', build: buildFuselage, group: 'Планер' },
  { id: 'wingL', title: 'Крыло левое', hint: 'Ставится на лонжероны, крепление — 4 болта.', build: (M) => buildWing(M, -1), group: 'Планер' },
  { id: 'wingR', title: 'Крыло правое', hint: 'Зеркально левому, не перепутай законцовки.', build: (M) => buildWing(M, 1), group: 'Планер' },
  { id: 'tailplane', title: 'Горизонтальное оперение', hint: 'Стабилизатор с рулём высоты.', build: buildTailplane, group: 'Планер' },
  { id: 'fin', title: 'Киль', hint: 'Вертикальное оперение с рулём направления.', build: buildFin, group: 'Планер' },
  { id: 'engine', title: 'Двигатель', hint: 'Радиальный, 7 цилиндров. Ставится на мотораму.', build: buildEngine, group: 'Силовая установка' },
  { id: 'cowling', title: 'Капот', hint: 'Закрывает двигатель, следи за зазорами.', build: buildCowling, group: 'Силовая установка' },
  { id: 'prop', title: 'Воздушный винт', hint: 'Трёхлопастной, момент затяжки — по мануалу.', build: buildProp, group: 'Силовая установка' },
  { id: 'canopy', title: 'Фонарь кабины', hint: 'Остекление и каркас, герметичность по контуру.', build: buildCanopy, group: 'Кабина' },
  { id: 'panel', title: 'Приборная панель', hint: 'Шесть приборов: скорость, высота, обороты…', build: buildPanel, group: 'Кабина' },
  { id: 'seat', title: 'Кресло пилота', hint: 'С привязными ремнями и подушкой.', build: buildSeat, group: 'Кабина' },
  { id: 'tank', title: 'Топливный бак', hint: 'Ставится в фюзеляж до закрытия обшивки.', build: buildTank, group: 'Системы' },
  { id: 'radio', title: 'Радиостанция', hint: 'Блок связи и антенна на гаргроте.', build: buildRadio, group: 'Системы' },
  { id: 'gear', title: 'Основные шасси', hint: 'Стойки с амортизаторами и тормозные колёса.', build: buildGear, group: 'Шасси' },
  { id: 'tailwheel', title: 'Хвостовое колесо', hint: 'Последний шаг — самолёт встаёт на все точки.', build: buildTailWheel, group: 'Шасси' },
];

/* ------------------------------------------------------------------ */
/*  Позиции «разобранного» состояния (локальные координаты планера)    */
/* ------------------------------------------------------------------ */
const EXPLODE_TARGETS = {
  frame:     { x: 0.0, y: 0.5, z: 0.0 },     // остаётся каркасом на месте
  fuselage:  { x: 0.0, y: 6.2, z: 0.0 },     // обшивка поднимается над каркасом
  wingL:     { x: 0.2, y: 1.6, z: -7.2 },
  wingR:     { x: 0.2, y: 1.6, z: 7.2 },
  tailplane: { x: -6.6, y: 2.4, z: 0.0 },
  fin:       { x: -4.6, y: 4.6, z: 0.0 },
  engine:    { x: 5.6, y: 0.4, z: 0.0 },
  cowling:   { x: 5.4, y: 2.6, z: 0.0 },
  prop:      { x: 3.4, y: 4.4, z: 0.0 },
  canopy:    { x: 3.2, y: 5.2, z: 0.0 },
  panel:     { x: 6.6, y: 1.9, z: 2.2 },
  seat:      { x: 3.0, y: 3.4, z: -2.8 },
  tank:      { x: -1.4, y: 6.2, z: 0.0 },
  radio:     { x: -1.6, y: 4.6, z: 3.2 },
  gear:      { x: 1.2, y: 1.6, z: 5.2 },
  tailwheel: { x: -5.4, y: 1.6, z: -2.6 },
};

const EXPLODE_SPIN = {
  fuselage:  { x: 0.12, y: 0.35, z: 0.18 },
  wingL:     { x: 0.0, y: 0.42, z: -0.5 },
  wingR:     { x: 0.0, y: -0.42, z: 0.5 },
  tailplane: { x: 0.0, y: 0.35, z: 0.22 },
  fin:       { x: 0.0, y: 0.4, z: -0.3 },
  engine:    { x: 0.0, y: 0.3, z: 0.0 },
  cowling:   { x: 0.3, y: 0.2, z: 0.0 },
  prop:      { x: 0.6, y: 0.2, z: 0.0 },
  canopy:    { x: -0.2, y: 0.35, z: 0.1 },
  panel:     { x: 0.1, y: -0.5, z: 0.4 },
  seat:      { x: -0.2, y: 0.5, z: -0.2 },
  tank:      { x: 0.2, y: 0.4, z: 0.3 },
  radio:     { x: -0.1, y: 0.3, z: 0.5 },
  gear:      { x: 0.2, y: 0.1, z: 0.35 },
  tailwheel: { x: -0.3, y: 0.2, z: -0.4 },
};

function defaultExplode(center) {
  return { x: center.x * 2.2, y: 3.0, z: center.z * 2.2 };
}

// лёгкий детерминированный «разброс», чтобы ряды не висели идеально ровно
function dtJitter(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return (h / 997 - 0.5) * 0.7;
}

/**
 * Создаёт все детали.

 * @returns {Array} [{id,title,hint,group,group,update?,bboxCenter, explodedOffset}]
 */
export function buildAircraft(materials) {
  const parts = [];
  for (const def of PART_DEFS) {
    const built = def.build(materials);
    const group = built.isObject3D ? built : built.group;
    group.name = def.id;
    group.traverse((o) => {
      if (o.isMesh) {
        o.userData.partId = def.id;
        o.castShadow = o.castShadow !== false;
        o.receiveShadow = true;
      }
    });
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    // «разобранная» точка: деталь улетает в свою сторону от центра планера
    const target = EXPLODE_TARGETS[def.id] || defaultExplode(center);
    const offset = new THREE.Vector3(target.x - center.x, target.y + dtJitter(def.id) - center.y, target.z - center.z);
    const spin = EXPLODE_SPIN[def.id] || [0.25, 0.4, 0.2];

    parts.push({
      def,
      id: def.id,
      title: def.title,
      hint: def.hint,
      group,
      built,
      center,
      size,
      offset,
      baseScale: group.scale.clone(),
      pulse: 0,
      t: 0,
      explode: new THREE.Quaternion().setFromEuler(new THREE.Euler(spin[0], spin[1], spin[2])),
      driftPhase: Math.random() * Math.PI * 2,
    });
  }
  return parts;
}
