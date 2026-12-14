// Three.js lab room: renderer, camera, controls, lighting, bench and click picking.
// The owner drives rendering by calling frame(dt).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function gradientTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#FBF8F3'); gr.addColorStop(1, '#ECE4D6');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class Lab3D {
  constructor(container) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = gradientTexture();
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 800);
    this.camera.position.set(14, 50, 92);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(6, 32, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 200;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.addEventListener('start', () => (this._tween = null));
    this.controls.update();

    this.tooltip = document.createElement('div');
    this.tooltip.className = 'tooltip3d';
    container.appendChild(this.tooltip);

    this.clickables = [];
    this._tween = null;
    this._ray = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._addLights();
    this._addRoom();
    this._bindPointer();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
  }

  addClickable(object, label, onClick) {
    this.clickables.push({ object, label, onClick });
  }

  flyTo(pos, target, dur = 0.9) {
    this._tween = {
      p0: this.camera.position.clone(), t0: this.controls.target.clone(),
      p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...target), t: 0, dur,
    };
  }

  frame(dt) {
    const tw = this._tween;
    if (tw) {
      tw.t += dt / tw.dur;
      const k = tw.t >= 1 ? 1 : ease(tw.t);
      this.camera.position.lerpVectors(tw.p0, tw.p1, k);
      this.controls.target.lerpVectors(tw.t0, tw.t1, k);
      if (tw.t >= 1) this._tween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this._ro.disconnect();
    this.controls.dispose();
    this.scene.traverse(o => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.tooltip.remove();
  }

  _pick(ev) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this._ndc.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    this._ray.setFromCamera(this._ndc, this.camera);
    const hits = this._ray.intersectObjects(this.clickables.map(c => c.object), true);
    for (const hit of hits) {
      for (let o = hit.object; o; o = o.parent) {
        const c = this.clickables.find(c => c.object === o);
        if (c) return c;
      }
    }
    return null;
  }

  _bindPointer() {
    const dom = this.renderer.domElement;
    let down = null;
    dom.addEventListener('pointerdown', e => (down = { x: e.clientX, y: e.clientY }));
    dom.addEventListener('pointerup', e => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved < 6) this._pick(e)?.onClick();
    });
    dom.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const c = this._pick(e);
      dom.style.cursor = c ? 'pointer' : '';
      if (c) {
        const rect = this.container.getBoundingClientRect();
        this.tooltip.textContent = c.label;
        this.tooltip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 12}px)`;
        this.tooltip.classList.add('on');
      } else this.tooltip.classList.remove('on');
    });
    dom.addEventListener('pointerleave', () => this.tooltip.classList.remove('on'));
  }

  _addLights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 0.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(40, 110, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -40, near: 1, far: 300 });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    // purple rim light from behind-left, for depth against the dark wall
    const rim = new THREE.PointLight(0xfff4e6, 0.8, 260, 1.2);
    rim.position.set(-50, 70, -20);
    this.scene.add(rim);
  }

  _addRoom() {
    const s = this.scene;
    const top = new THREE.Mesh(new THREE.BoxGeometry(220, 3, 70), new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.55, envMapIntensity: 0.4 }));
    top.position.set(0, -1.5, -5);
    top.receiveShadow = true;
    s.add(top);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(216, 80, 64), new THREE.MeshStandardMaterial({ color: 0xd3c6b0, roughness: 0.8 }));
    cab.position.set(0, -43, -6);
    s.add(cab);
    for (let x = -90; x <= 90; x += 45) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 76, 0.4), new THREE.MeshStandardMaterial({ color: 0xb9aa91 }));
      seam.position.set(x, -43, 26.2);
      s.add(seam);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 1), new THREE.MeshStandardMaterial({ color: 0x7b878f, metalness: 0.7, roughness: 0.3 }));
      handle.position.set(x + 22, -10, 26.6);
      s.add(handle);
    }

    // Back wall: purple → black gradient with faint tile joints. Unlit, so the colours stay exact.
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 640;
    const g = c.getContext('2d');
    // The camera sees roughly the band from 40% to 85% of the wall height, so the purple sits there.
    const gr = g.createLinearGradient(0, 0, c.width * 0.15, c.height);
    gr.addColorStop(0, '#FBF8F3'); gr.addColorStop(1, '#F1EADF');
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = 'rgba(36,27,53,0.07)'; g.lineWidth = 2;
    const step = (c.width * 15) / 400;
    for (let x = 0; x <= c.width; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke(); }
    for (let y = 0; y <= c.height; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(400, 250), new THREE.MeshBasicMaterial({ map: tex }));
    wall.position.set(0, 80, -40);
    wall.receiveShadow = true;
    s.add(wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0xcfc4b3 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -83;
    s.add(floor);

    // Wall shelf with a few reagent bottles
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(120, 1.5, 14), new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.6 }));
    shelf.position.set(-20, 95, -32);
    shelf.castShadow = true;
    s.add(shelf);
    const amber = new THREE.MeshPhysicalMaterial({ color: 0x7a3f0c, roughness: 0.15, transparent: true, opacity: 0.85 });
    const clear = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.3 });
    [-70, -58, -46, -30, -18, 0, 14, 28].forEach((x, i) => {
      const hgt = 9 + (i % 3) * 3;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, hgt, 20), i % 2 ? amber : clear);
      b.position.set(x, 95.75 + hgt / 2, -32);
      b.castShadow = true;
      s.add(b);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.6, 16), new THREE.MeshStandardMaterial({ color: 0x1f2a36 }));
      cap.position.set(x, 95.75 + hgt + 0.8, -32);
      s.add(cap);
    });
  }
}
