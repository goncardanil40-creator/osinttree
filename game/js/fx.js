// fx.js — частицы: искры при установке, пыль, след винта, конфетти.
import * as THREE from '../vendor/three.module.min.js';

const MAX_PARTICLES = 900;

export class FX {
  constructor(scene) {
    this.scene = scene;
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));

    const mat = new THREE.PointsMaterial({
      size: 0.14,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      life: 0, maxLife: 1, vel: new THREE.Vector3(), pos: new THREE.Vector3(), color: new THREE.Color(), size: 1,
    }));
    this.cursor = 0;
    this.geo = geo;
    this._hideRest();
  }

  _hideRest() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -9999;
      this.colors[i * 3] = 0;
      this.colors[i * 3 + 1] = 0;
      this.colors[i * 3 + 2] = 0;
    }
  }

  emit(origin, opts = {}) {
    const {
      count = 26,
      color = 0x6ef3ff,
      speed = 2.6,
      spread = 1,
      life = 0.9,
      gravity = -3.2,
      up = 0.65,
    } = opts;
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      p.pos.copy(origin);
      p.vel.set(
        (Math.random() - 0.5) * speed * spread,
        Math.random() * speed * up + 0.4,
        (Math.random() - 0.5) * speed * spread
      );
      p.life = life * (0.7 + Math.random() * 0.6);
      p.maxLife = p.life;
      p.color.set(color);
      p.grav = gravity;
      p.size = 0.6 + Math.random() * 1.3;
    }
  }

  update(dt) {
    const pos = this.positions;
    const col = this.colors;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vel.y += p.grav * dt;
        p.vel.multiplyScalar(0.985);
        p.pos.addScaledVector(p.vel, dt);
        const k = Math.max(p.life / p.maxLife, 0);
        pos[i * 3] = p.pos.x;
        pos[i * 3 + 1] = p.pos.y;
        pos[i * 3 + 2] = p.pos.z;
        col[i * 3] = p.color.r * k;
        col[i * 3 + 1] = p.color.g * k;
        col[i * 3 + 2] = p.color.b * k;
      } else {
        pos[i * 3 + 1] = -9999;
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  /* пресеты */
  installBurst(pos) {
    this.emit(pos, { count: 42, color: 0x7df9ff, speed: 3.4, life: 0.85, gravity: -4.5 });
    this.emit(pos, { count: 18, color: 0xffffff, speed: 1.6, life: 0.5, gravity: -1.2 });
  }

  sparkBurst(pos) {
    this.emit(pos, { count: 30, color: 0xffc65a, speed: 3.8, life: 0.6, gravity: -7, spread: 1.4 });
  }

  dustPuff(pos) {
    this.emit(pos, { count: 22, color: 0xb9a382, speed: 1.4, life: 1.3, gravity: -0.4, up: 0.4 });
  }

  smokePuff(pos, dir = new THREE.Vector3(1, 0, 0)) {
    for (let i = 0; i < 8; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      p.pos.copy(pos);
      p.vel.set(
        dir.x * (2.6 + Math.random()) + (Math.random() - 0.5) * 0.5,
        0.5 + Math.random() * 0.7,
        (Math.random() - 0.5) * 0.9
      );
      p.life = 0.7 + Math.random() * 0.6;
      p.maxLife = p.life;
      p.color.set(0x9aa2a8);
      p.grav = 0.6;
    }
  }

  confetti(origin) {
    const palette = [0xff5c4d, 0xffd166, 0x77e78a, 0x67c7ff, 0xd58bff];
    for (let i = 0; i < 260; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      p.pos.copy(origin);
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * 6;
      p.vel.set(Math.cos(a) * s, 4 + Math.random() * 7, Math.sin(a) * s);
      p.life = 2.2 + Math.random() * 1.6;
      p.maxLife = p.life;
      p.grav = -4.2;
      p.color.set(palette[i % palette.length]);
    }
  }
}
