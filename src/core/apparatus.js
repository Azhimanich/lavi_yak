// 3D glassware and equipment built from primitives (no external model files).
// Units: cm. Each factory returns { group, ...controls }.
import * as THREE from 'three';
import { FLASK_OUTER, FLASK_LIP, FLOOR, innerRadius, heightForVolume, BURET, buretLevelY } from '../lab/flaskProfile.js';

export function glassMaterial(extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2,
    side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6, ...extra,
  });
}

export function liquidMaterial(color = 0xdceefa, opacity = 0.35) {
  return new THREE.MeshPhysicalMaterial({ color, transparent: true, opacity, roughness: 0.08, depthWrite: false, envMapIntensity: 0.8 });
}

function canvasTexture(canvas, renderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (renderer) t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

function mesh(geo, mat, { y = 0, ro = 0, shadow = false } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  m.renderOrder = ro;
  m.castShadow = shadow;
  return m;
}

/* ------------------------------------------------------------------ */
/* Buret (50 mL, class A)                                              */
/* ------------------------------------------------------------------ */
function buretScaleTexture(renderer, R, thetaLen, vMin, vMax) {
  const W = 512, Hc = 4096;
  const c = document.createElement('canvas');
  c.width = W; c.height = Hc;
  const g = c.getContext('2d');
  const heightCm = (vMax - vMin) * BURET.cmPerMl;
  const sx = W / (R * thetaLen) / (Hc / heightCm); // horizontal stretch compensation for text
  const Y = v => ((v - vMin) / (vMax - vMin)) * Hc;
  g.fillStyle = '#241B35';
  for (let i = 0; i <= 500; i++) {
    const y = Y(i / 10);
    const len = i % 10 === 0 ? W * 0.5 : i % 5 === 0 ? W * 0.32 : W * 0.2;
    g.fillRect(0, y - 1.2, len, 2.4);
    if (i % 10 === 0) {
      g.save();
      g.translate(W * 0.54, y - 3);
      g.scale(sx, 1);
      g.font = 'bold 30px system-ui, sans-serif';
      g.textBaseline = 'alphabetic';
      g.fillText(String(i / 10), 0, 0);
      g.restore();
    }
  }
  return canvasTexture(c, renderer);
}

export function createBuret(renderer) {
  const group = new THREE.Group();
  const { radius: R, yTube, yTop } = BURET;
  const RL = R * 0.9;
  const glass = glassMaterial();

  group.add(mesh(new THREE.CylinderGeometry(R, R, yTop - yTube, 40, 1, true), glass, { y: (yTop + yTube) / 2, ro: 2 }));
  group.add(mesh(new THREE.CylinderGeometry(R, 0.4, 1, 24, 1, true), glass, { y: yTube - 0.5, ro: 2 }));
  group.add(mesh(new THREE.CylinderGeometry(0.4, 0.4, 4, 20, 1, true), glass, { y: 6, ro: 2 }));
  group.add(mesh(new THREE.CylinderGeometry(0.4, 0.12, 4, 20, 1, true), glass, { y: 2, ro: 2 }));
  const rim = mesh(new THREE.TorusGeometry(R + 0.04, 0.07, 8, 40), glass, { y: yTop, ro: 2 });
  rim.rotation.x = Math.PI / 2;
  group.add(rim);

  // Stopcock: glass barrel, PTFE key, blue handle that rotates around the key axis (z).
  const barrel = mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.6, 24), glass, { y: 5.5, ro: 2 });
  barrel.rotation.x = Math.PI / 2;
  group.add(barrel);
  const key = mesh(new THREE.CylinderGeometry(0.5, 0.5, 3.2, 20), new THREE.MeshStandardMaterial({ color: 0xf1f3f4, roughness: 0.5 }), { y: 5.5 });
  key.rotation.x = Math.PI / 2;
  group.add(key);
  const blue = new THREE.MeshStandardMaterial({ color: 0x2f6fb5, roughness: 0.45 });
  const handle = new THREE.Group();
  handle.position.set(0, 5.5, 1.75);
  handle.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.7, 0.5), blue));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.6, 20), blue);
  hub.rotation.x = Math.PI / 2;
  handle.add(hub);
  group.add(handle);
  const nut = mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.5, 6), blue, { y: 5.5 });
  nut.rotation.x = Math.PI / 2;
  nut.position.z = -1.6;
  group.add(nut);

  // Graduations on the front half of the tube
  const vMin = -1, vMax = 51, thetaLen = 1.5;
  const scaleH = (vMax - vMin) * BURET.cmPerMl;
  const scale = mesh(
    new THREE.CylinderGeometry(R * 1.006, R * 1.006, scaleH, 48, 1, true, -thetaLen / 2, thetaLen),
    new THREE.MeshBasicMaterial({ map: buretScaleTexture(renderer, R, thetaLen, vMin, vMax), transparent: true, depthWrite: false }),
    { y: buretLevelY(vMin) - scaleH / 2, ro: 3 },
  );
  group.add(scale);

  // Liquid
  const liq = liquidMaterial();
  const column = mesh(new THREE.CylinderGeometry(RL, RL, 1, 32), liq, { y: yTube, ro: 1 });
  column.geometry.translate(0, 0.5, 0);
  const lower = new THREE.Group();
  lower.add(mesh(new THREE.CylinderGeometry(RL, 0.34, 1, 24), liq, { y: yTube - 0.5, ro: 1 }));
  lower.add(mesh(new THREE.CylinderGeometry(0.34, 0.34, 4, 16), liq, { y: 6, ro: 1 }));
  lower.add(mesh(new THREE.CylinderGeometry(0.34, 0.08, 3.6, 16), liq, { y: 2.1, ro: 1 }));
  const meniscus = mesh(new THREE.CylinderGeometry(RL * 1.01, RL * 1.01, 0.28, 32, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x1b2a33, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }), { ro: 1 });
  group.add(column, lower, meniscus);

  return {
    group, handle,
    setReading(reading) {
      const has = reading != null;
      column.visible = lower.visible = meniscus.visible = has;
      if (!has) return;
      const y = buretLevelY(reading);
      column.scale.y = Math.max(0.001, y - yTube);
      meniscus.position.y = y + 0.14;
    },
    setLiquid(rgb, opacity) {
      liq.color.setRGB(...rgb, THREE.SRGBColorSpace);
      liq.opacity = opacity;
      meniscus.material.opacity = opacity > 0.8 ? 0.15 : 0.6;
    },
    setValve(angle) { handle.rotation.z = angle; },
    valveAngle: () => handle.rotation.z,
  };
}

/* ------------------------------------------------------------------ */
/* Erlenmeyer 250 mL                                                   */
/* ------------------------------------------------------------------ */
export function createErlenmeyer() {
  const group = new THREE.Group();
  const pts = [[0, 0], ...FLASK_OUTER, ...FLASK_LIP].map(([r, y]) => new THREE.Vector2(r, y));
  const glass = mesh(new THREE.LatheGeometry(pts, 64), glassMaterial(), { ro: 2 });
  group.add(glass);

  const liqMat = liquidMaterial();
  const liquid = mesh(new THREE.BufferGeometry(), liqMat, { ro: 1 });
  liquid.visible = false;
  group.add(liquid);
  let lastH = -1;

  function rebuild(h) {
    const p = [new THREE.Vector2(0, FLOOR)];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const y = FLOOR + ((h - FLOOR) * i) / n;
      p.push(new THREE.Vector2(innerRadius(y), y));
    }
    p.push(new THREE.Vector2(0, h));
    liquid.geometry.dispose();
    liquid.geometry = new THREE.LatheGeometry(p, 48);
  }

  return {
    group,
    setVolume(v) {
      liquid.visible = v > 0.05;
      if (!liquid.visible) { lastH = -1; return; }
      const h = heightForVolume(v);
      if (Math.abs(h - lastH) > 0.003) { lastH = h; rebuild(h); }
    },
    setLiquid(rgb, opacity) {
      liqMat.color.setRGB(...rgb, THREE.SRGBColorSpace);
      liqMat.opacity = opacity;
    },
    surfaceY: () => (lastH < 0 ? FLOOR : lastH),
  };
}

/* ------------------------------------------------------------------ */
/* Retort stand with two buret clamps and a white tile                 */
/* ------------------------------------------------------------------ */
export function createStand(clampYs = [24.5, 75]) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0x34404a, roughness: 0.6 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xc3cad0, metalness: 0.9, roughness: 0.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.7 });
  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(22, 1.2, 20), paint, 0, 0.6, -1);
  add(new THREE.CylinderGeometry(0.55, 0.55, 81, 20), metal, 0, 1.2 + 40.5, -9);
  for (const y of clampYs) {
    add(new THREE.BoxGeometry(2.4, 2.6, 2.4), paint, 0, y, -9);
    add(new THREE.BoxGeometry(0.8, 0.8, 8.1), metal, 0, y, -4.95);
    add(new THREE.BoxGeometry(2.6, 0.5, 0.6), metal, 0, y, -1.1);
    add(new THREE.BoxGeometry(0.5, 1.6, 1.8), rubber, 0.95, y, 0);
    add(new THREE.BoxGeometry(0.5, 1.6, 1.8), rubber, -0.95, y, 0);
  }
  const tile = add(new THREE.BoxGeometry(14, 0.4, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }), 0, 1.4, 0);
  tile.castShadow = false;
  return { group };
}

/* ------------------------------------------------------------------ */
/* Reagent bottle with a canvas label                                  */
/* ------------------------------------------------------------------ */
function labelTexture(lines, w, h, renderer) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#7A3CC8'; g.lineWidth = 10; g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = '#13232b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const n = lines.length;
  lines.forEach((t, i) => {
    g.font = `${i === 0 ? 'bold ' : ''}${i === 0 ? 70 : 52}px system-ui, sans-serif`;
    g.fillText(t, c.width / 2, (c.height * (i + 1)) / (n + 1), c.width - 40);
  });
  return canvasTexture(c, renderer);
}

export function createBottle({ radius = 3, height = 12, amber = false, fill = 0.7, renderer, dropper = false }) {
  const group = new THREE.Group();
  const r = radius, h = height;
  const profile = [[0, 0], [r - 0.3, 0], [r, 0.3], [r, h * 0.75], [r * 0.45, h * 0.9], [r * 0.4, h * 0.92], [r * 0.4, h]];
  const mat = amber
    ? new THREE.MeshPhysicalMaterial({ color: 0x7a3f0c, roughness: 0.12, transparent: true, opacity: 0.78, clearcoat: 1 })
    : glassMaterial({ opacity: 0.22 });
  group.add(mesh(new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), 40), mat, { ro: 2 }));

  const liqMat = liquidMaterial(0xdceefa, 0.4);
  const fillH = h * 0.75 * fill;
  const liq = mesh(new THREE.CylinderGeometry(r - 0.15, r - 0.15, fillH, 32), liqMat, { y: fillH / 2 + 0.1, ro: 1 });
  group.add(liq);

  const capMat = new THREE.MeshStandardMaterial({ color: dropper ? 0x1c252b : 0x1f2a36, roughness: 0.6 });
  group.add(mesh(new THREE.CylinderGeometry(r * 0.48, r * 0.48, 1.6, 24), capMat, { y: h + 0.8, shadow: true }));
  if (dropper) {
    const bulb = mesh(new THREE.SphereGeometry(r * 0.42, 20, 14), capMat, { y: h + 2.4, shadow: true });
    bulb.scale.y = 1.5;
    group.add(bulb);
  }

  const thetaLen = 2.2, labelH = h * 0.36;
  const labelMat = new THREE.MeshStandardMaterial({ roughness: 0.7, transparent: false });
  const label = mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, labelH, 32, 1, true, -thetaLen / 2, thetaLen), labelMat, { y: h * 0.4, ro: 3 });
  group.add(label);

  group.traverse(o => (o.castShadow = o.castShadow || o === group));
  return {
    group,
    setLabel(lines) {
      labelMat.map?.dispose();
      labelMat.map = labelTexture(lines, r * thetaLen, labelH, renderer);
      labelMat.needsUpdate = true;
    },
    setLiquid(rgb, opacity = 0.45) {
      liqMat.color.setRGB(...rgb, THREE.SRGBColorSpace);
      liqMat.opacity = opacity;
    },
  };
}

/* Decorative items */
export function createWashBottle() {
  const group = new THREE.Group();
  const pe = new THREE.MeshPhysicalMaterial({ color: 0xf4f7f8, roughness: 0.35, transparent: true, opacity: 0.85 });
  const body = mesh(new THREE.CylinderGeometry(3, 3.2, 13, 28), pe, { y: 6.5, shadow: true });
  const cap = mesh(new THREE.CylinderGeometry(1.4, 1.6, 1.6, 20), new THREE.MeshStandardMaterial({ color: 0x2f6fb5 }), { y: 13.8 });
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 14.5, 0), new THREE.Vector3(0, 17, 0), new THREE.Vector3(2, 18.5, 0), new THREE.Vector3(5, 18, 0),
  ]), 20, 0.25, 8), pe);
  group.add(body, cap, tube);
  return { group };
}

export function createBeaker(volume = 40) {
  const group = new THREE.Group();
  const r = 3.4, h = 9.5;
  group.add(mesh(new THREE.CylinderGeometry(r, r, h, 40, 1, true), glassMaterial(), { y: h / 2, ro: 2 }));
  group.add(mesh(new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2), glassMaterial(), { y: 0.05, ro: 2 }));
  const lh = volume / (Math.PI * (r - 0.1) ** 2);
  group.add(mesh(new THREE.CylinderGeometry(r - 0.1, r - 0.1, lh, 32), liquidMaterial(0xdceefa, 0.3), { y: lh / 2 + 0.1, ro: 1 }));
  return { group };
}
