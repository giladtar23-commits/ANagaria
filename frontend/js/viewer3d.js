// Interactive 3D wardrobe (D06/FR-06). Geometry is rebuilt from the configuration state only.
// Visualization, not a manufacturing drawing.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { BODY, DIVIDERS, DOORS, DRAWERS, explodeOffset, presentStages, progress, SHELVES, STAGES, STEP_GAP, stepPlan, TITLES } from "./assembly.js";
import { cellWidth, doorCount, hasRail } from "./geometry.js";
import { woodTextures } from "./materials3d.js";

const M = (mm) => mm / 1000;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
// The device setting or the site's "stop animations" preference (js/prefs.js) turns motion off.
const REDUCED = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("a11y-calm");
// A warm light pool: bright under the LED strip, fading down and to the sides.
let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = 64; c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 0, 2, 32, 0, 128);
  grad.addColorStop(0, "rgba(255,206,140,0.9)");
  grad.addColorStop(0.5, "rgba(255,190,110,0.3)");
  grad.addColorStop(1, "rgba(255,180,100,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}
const ease = (t) => 1 - Math.pow(1 - t, 3); // close to cubic-bezier(.2,.7,.2,1)

export class Viewer {
  constructor(container, { onCellClick, onDoorsChange = () => {} }) {
    this.container = container;
    this.onCellClick = onCellClick;
    this.onDoorsChange = onDoorsChange;  // (anyOpen) after a door is clicked open or shut
    this.doorState = new Map();          // door key "wall:index" -> { t, target }: each door opens on its own
    this.materials = {};
    this.mode = "wood";
    this.structureKey = null;
    this.assembly = null;  // "how it's built": { steps, index, t, plan, ... } while the customer steps through
    this.models = null;    // Blender models (workshop props, hardware), loaded on first use
    this.explodeT = 0;
    this.explodeTarget = 0;
    this._stage = null;    // assembly stage given to the parts being built

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Film-like tone mapping and soft shadows: what makes wood and light read as real rather than flat.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    container.append(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
    container.append(this.labels.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.55;
    this.hemi = new THREE.HemisphereLight(0xfff4e6, 0x6b5a48, 0.55);
    this.scene.add(this.hemi);
    // Key light from the front-left, as from a window, casting soft shadows; a weaker cool fill from the right.
    this.sun = new THREE.DirectionalLight(0xfff1dc, 1.9);
    this.sun.position.set(-2.2, 4.2, 4.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 4;
    this.scene.add(this.sun, this.sun.target);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    fill.position.set(4, 2, 3);
    this.scene.add(fill);
    // A floor that shows only the wardrobe's shadow, so it stands on the ground instead of floating.
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.28 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this._loadExtras();
    this.grid = new THREE.GridHelper(12, 60, css("--ln"), css("--ln"));
    this.scene.add(this.grid);
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.lineMat = new THREE.LineBasicMaterial({ color: css("--ink") });
    this.dashMat = new THREE.LineDashedMaterial({ color: css("--ink"), dashSize: 0.03, gapSize: 0.02 });
    this.dimMat = new THREE.LineBasicMaterial({ color: css("--grt") });
    this.metal = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 0.9, roughness: 0.3 });
    this.black = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.5 });
    this.brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.8, roughness: 0.35 });
    this.mirror = new THREE.MeshStandardMaterial({ color: 0xdfe7ea, metalness: 1, roughness: 0.06 });
    this.hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    this.badMat = new THREE.MeshBasicMaterial({ color: css("--bad"), transparent: true, opacity: 0.22, depthWrite: false });
    this.selMat = new THREE.LineBasicMaterial({ color: css("--gr") });
    this.selFill = new THREE.MeshBasicMaterial({ color: css("--gr"), transparent: true, opacity: 0.22, depthWrite: false });
    this.badLine = new THREE.LineBasicMaterial({ color: css("--bad") });

    this._bindPointer();
    new ResizeObserver(() => this._resize()).observe(container);
    this._resize();
    this._loop();
  }

  setMaterials(list) {
    this.materialSpecs = Object.fromEntries(list.map((m) => [m.code, m]));
    this.materials = {};
  }

  /** The wood for a material, drawn the first time it is shown (drawing every finish up front slows the page). */
  _material(code) {
    const spec = this.materialSpecs?.[code] || Object.values(this.materialSpecs || {})[0];
    if (!spec) return undefined;
    if (!this.materials[spec.code]) {
      const { map, bump } = woodTextures(spec.color, spec.edge);
      const back = woodTextures(spec.edge, spec.edge, 256);
      this.materials[spec.code] = {
        body: new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.2, roughness: 0.6, envMapIntensity: 0.35 }),
        dark: new THREE.MeshStandardMaterial({ map: back.map, roughness: 0.8, envMapIntensity: 0.4 }),
      };
    }
    return this.materials[spec.code];
  }

  /**
   * Nicer-looking extras, loaded after the page is up so the designer never waits for them: an environment map
   * (soft reflections and bounce light) and rounded panel edges. The wardrobe is rebuilt once they arrive.
   */
  async _loadExtras() {
    try {
      const [{ RoomEnvironment }, { RoundedBoxGeometry }] = await Promise.all([
        import("three/addons/environments/RoomEnvironment.js"), import("three/addons/geometries/RoundedBoxGeometry.js")]);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.Rounded = RoundedBoxGeometry;
      if (this.data && !this.assembly) this.update(this.data, this.c, this.lastOpts);
    } catch { /* plain boxes and lights still look fine */ }
  }

  update(data, c, { selected = null, badCells = [], mode = this.mode, doorsOpen = true } = {}) {
    this.finishAssembly();  // a rebuild shows the finished wardrobe
    this.data = data;
    this.c = c;
    this.lastOpts = { selected, badCells, mode, doorsOpen };
    this.mode = mode;
    this.doorsDefault = doorsOpen;
    this._dispose();
    this.doors = [];
    this.hits = [];
    this.exploders = [];
    this.cabinetLights = [];
    const mat = this._material(data.material);
    data.walls.forEach((wall, wi) => this.root.add(this._wall(data, wall, wi, c, mat, selected, badCells)));
    this._dims(data);
    this._applyMode();
    const key = `${data.category}:${data.walls.length}`;
    if (key !== this.structureKey) { this.structureKey = key; this.fit(); }
    this._animateDoors(false);  // place rebuilt doors at the current animation point
    this._applyExplode();
  }

  // ---------- "how it's built" (task 4) ----------

  /**
   * Moves the wardrobe into the workshop and builds it by itself, step after step, while the camera turns slowly.
   * onChange({ index, count, name, title, done, paused }) reports each step and the end. pause / resume / replay
   * control it. Resolves to false when motion is reduced or the models cannot load (then nothing changes).
   */
  async startAssembly({ onChange = () => {} } = {}) {
    this.finishAssembly();
    if (REDUCED()) return false;
    try {
      // Loaded on first use, so the designer itself never waits for the model loader or the GLB files.
      this.shop ??= await import("./workshop.js");
      this.models ??= await this.shop.loadModels();
    } catch { return false; }
    this.update(this.data, this.c, this.lastOpts);  // rebuild once with the hinges from the models
    this.setExplode(false, true);
    const groups = [[], [], [], [], []];
    this.root.traverse((o) => {
      if (o.userData.stage != null && (o.isMesh || o.userData.pivot) && !o.parent.isMesh && !o.parent.userData.pivot) {
        groups[o.userData.stage].push(o);
      }
    });
    const steps = presentStages(groups.map((g) => g.length)).map((stage) => ({
      stage, parts: groups[stage].map((obj) => ({ obj, y: obj.position.y, scale: obj.scale.clone() })),
    }));
    if (!steps.length) return false;
    steps.forEach((st) => st.parts.forEach((p) => { p.obj.visible = false; }));
    this._enterShop(new THREE.Box3().setFromObject(this.root));
    this.drill = this.models.hardware.Drill.clone();
    this.drill.scale.setScalar(1.6);
    this.drill.visible = false;
    this.scene.add(this.drill);
    this.assembly = { steps, index: -1, playing: null, wait: 0, paused: false, done: false, onChange };
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.7;
    this.nextStep();
    return true;
  }

  /** The wardrobe moves into the workshop: the shop around it, darker light, the camera a little closer. */
  _enterShop(box) {
    this.workshop = this.shop.buildWorkshop(this.models, box);
    this.scene.add(this.workshop);
    this.savedView = { pos: this.camera.position.clone(), target: this.controls.target.clone(), bg: this.scene.background, grid: this.grid.visible };
    this.grid.visible = false;
    this.ground.visible = false;
    this.scene.background = new THREE.Color(0x2a1d13);
    this.scene.fog = new THREE.Fog(0x2a1d13, 7, 16);  // the far corners of the shop fade into the dark
    this.hemi.intensity = 0.3;
    this.camera.position.lerp(this.controls.target, 0.08);  // a little closer: the wardrobe leads, the shop frames it
    this.controls.update();
  }

  _leaveShop() {
    this.drill?.removeFromParent();
    this.controls.autoRotate = false;
    this.controls.enabled = true;
    this.scene.fog = null;
    this.hemi.intensity = 0.55;
    if (this.workshop) { this.shop.disposeWorkshop(this.workshop); this.workshop.removeFromParent(); this.workshop = null; }
    const v = this.savedView;
    this.camera.position.copy(v.pos);
    this.controls.target.copy(v.target);
    this.scene.background = v.bg;
    this.grid.visible = v.grid;
    this._applyMode();
    this.controls.update();
  }

  // ---------- "how it gets to you" ----------

  /**
   * Takes the wardrobe apart into flat panels, packs them, and drives them to the customer's house.
   * Same onChange contract as the assembly. Resolves to false when motion is reduced or the models cannot load.
   */
  async startJourney({ onChange = () => {} } = {}) {
    this.finishAssembly();
    if (REDUCED()) return false;
    try {
      this.shop ??= await import("./workshop.js");
      this.ship ??= await import("./shipping.js");
      this.models ??= await this.shop.loadModels();
      this.shipModels ??= await this.ship.loadShipping();
    } catch { return false; }
    this.update(this.data, this.c, this.lastOpts);
    this.setExplode(false, true);
    this.doorState.forEach((st) => { st.t = st.target = 0; });  // doors shut before it comes apart
    this._animateDoors(true);
    const box = new THREE.Box3().setFromObject(this.root);
    this._enterShop(box);
    this.journeyChange = onChange;
    this.journey = new this.ship.Journey(this, box, this.shipModels, onChange);
    return true;
  }

  get assembling() { return this.assembly !== null || Boolean(this.journey); }

  pause() {
    if (this.journey) return this.journey.pause();
    const a = this.assembly; if (!a || a.done) return; a.paused = true; this.controls.autoRotate = false; this._report();
  }

  resume() {
    if (this.journey) return this.journey.resume();
    const a = this.assembly; if (!a || a.done) return; a.paused = false; this.controls.autoRotate = true; this._report();
  }

  /** Takes the wardrobe apart and builds it again from the first step (or ships it again). */
  replay() {
    if (this.journey) {
      const onChange = this.journeyChange;
      this._endJourney(false);
      return this.startJourney({ onChange });
    }
    const a = this.assembly;
    if (!a) return;
    this._settle();
    a.steps.forEach((st) => st.parts.forEach((p) => { p.obj.visible = false; }));
    Object.assign(a, { index: -1, wait: 0, paused: false, done: false });
    this.controls.autoRotate = true;
    this.nextStep();
  }

  nextStep() {
    const a = this.assembly;
    if (!a || a.index >= a.steps.length - 1) return;
    this._settle();
    a.wait = 0;
    a.index += 1;
    const st = a.steps[a.index];
    a.playing = { st, plan: stepPlan(st.parts.length), t: 0 };
    this._report();
  }

  prevStep() {
    const a = this.assembly;
    if (!a || a.index <= 0) return;
    this._settle();
    a.steps[a.index].parts.forEach((p) => { p.obj.visible = false; });
    a.index -= 1;
    this._report();
  }

  /** Leaves the workshop with the whole wardrobe in place (also the "skip" action). */
  finishAssembly() {
    if (this.journey) return this._endJourney(true);
    const a = this.assembly;
    if (!a) return;
    this.assembly = null;
    a.steps.forEach((st) => st.parts.forEach((p) => this._placePart(p, 1)));
    this._leaveShop();
    a.onChange(null);
  }

  _endJourney(report) {
    const j = this.journey;
    this.journey = null;
    j.dispose();
    this._leaveShop();
    this.doorState.forEach((st) => { st.t = st.target = this.doorsDefault ? 1 : 0; });
    this.update(this.data, this.c, this.lastOpts);  // the wardrobe back in one piece
    if (report) j.onChange(null);
  }

  _report() {
    const a = this.assembly, st = a.steps[a.index];
    a.onChange({ index: a.index, count: a.steps.length, name: STAGES[st.stage], title: TITLES[st.stage], stage: st.stage,
                 names: a.steps.map((x) => STAGES[x.stage]), done: a.done, paused: a.paused });
  }

  _settle() {  // finish the step that is still playing
    const p = this.assembly?.playing;
    if (!p) return;
    p.st.parts.forEach((part) => this._placePart(part, 1));
    this.assembly.playing = null;
    this.drill.visible = false;
  }

  _placePart(p, k) {
    const e = ease(k);
    p.obj.visible = k > 0;
    p.obj.position.y = p.y + (1 - e) * 0.35;           // drops in from 35 cm above its place
    p.obj.scale.copy(p.scale).multiplyScalar(0.85 + 0.15 * e);
  }

  _stepAssembly(dt) {
    const a = this.assembly;
    if (a.paused || a.done) return;
    const p = a.playing;
    if (!p) {  // between steps: a short breath, then the next one, or the end
      a.wait += dt;
      if (a.wait < STEP_GAP) return;
      if (a.index < a.steps.length - 1) return this.nextStep();
      a.done = true;
      this.controls.autoRotate = false;
      return this._report();
    }
    p.t += dt;
    let active = null;
    p.plan.forEach((pl) => {
      const k = progress(pl, p.t);
      this._placePart(p.st.parts[pl.index], k);
      if (k > 0 && k < 1) active = p.st.parts[pl.index].obj;
    });
    // The drill follows the part being fastened, with a little buzz.
    if (active) {
      const w = active.getWorldPosition(new THREE.Vector3());
      this.drill.position.set(w.x + 0.12, w.y + 0.05, w.z + 0.35);
      this.drill.rotation.set(0, Math.PI / 2 + Math.sin(p.t * 60) * 0.04, 0);
      this.drill.visible = true;
    }
    if (p.t >= p.plan[p.plan.length - 1].end) this._settle();
  }

  // ---------- exploded view ----------

  /** Spreads the parts apart (or brings them back) so the inside of the wardrobe shows. */
  setExplode(on, instant = false) {
    this.explodeTarget = on ? 1 : 0;
    if (instant || REDUCED()) { this.explodeT = this.explodeTarget; this._applyExplode(); }
  }

  _applyExplode() {
    const e = ease(this.explodeT);
    (this.exploders || []).forEach(({ obj, base, v }) => {
      if (v.x) obj.position.x = base.x + v.x * e;
      if (v.y) obj.position.y = base.y + v.y * e;
      if (v.z) obj.position.z = base.z + v.z * e;
    });
  }

  /** All doors at once (the toolbar button). */
  setDoors(open) {
    this.doorsDefault = open;
    this.doorState.forEach((st) => { st.target = open ? 1 : 0; if (REDUCED()) st.t = st.target; });
    this._animateDoors(false);
  }

  /** One door, by clicking it. */
  toggleDoor(key) {
    const st = this.doorState.get(key);
    if (!st) return;
    st.target = st.target ? 0 : 1;
    if (REDUCED()) st.t = st.target;
    const anyOpen = [...this.doorState.values()].some((d) => d.target === 1);
    this.onDoorsChange(anyOpen, st.target === 1);
  }

  get anyDoorOpen() { return [...this.doorState.values()].some((d) => d.target === 1); }

  /** Keyboard alternative to dragging: rotate by angles (radians) around the target, and zoom by a factor. */
  nudge({ yaw = 0, pitch = 0, zoom = 1 } = {}) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(offset);
    s.theta += yaw;
    s.phi = THREE.MathUtils.clamp(s.phi + pitch, 0.15, this.controls.maxPolarAngle);
    s.radius = THREE.MathUtils.clamp(s.radius * zoom, 0.5, 40);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(s));
    this.controls.update();
  }

  setMode(mode) { this.mode = mode; this._applyMode(); }

  fit() {
    const box = new THREE.Box3().setFromObject(this.root);
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z);
    this.controls.target.copy(center);
    const walkin = this.data?.category === "walkin";
    // Distance that fits the largest side in the narrower field of view, plus margin for labels.
    const fov = THREE.MathUtils.degToRad(this.camera.fov) * Math.min(1, this.camera.aspect);
    const dist = (r / 2 / Math.tan(fov / 2)) * 1.9;
    const dir = new THREE.Vector3(walkin ? 0.45 : 0.2, 0.15, 1).normalize();
    this.camera.position.copy(center).addScaledVector(dir, dist);
    this.controls.update();
    // Shadow camera just around the wardrobe: sharper shadows from the same small map.
    const sc = this.sun.shadow.camera, half = r * 0.9 + 0.5;
    Object.assign(sc, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 20 });
    sc.updateProjectionMatrix();
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).add(new THREE.Vector3(-2.2, 4.2, 4.5));
    this.ground.position.set(center.x, 0, center.z);
  }

  // ---------- building ----------

  _box(w, h, d, material, x, y, z, parent, solid = true) {
    // Real panels have slightly eased edges that catch the light; hit boxes stay plain.
    const radius = Math.min(0.0025, Math.min(w, h, d) / 2.2);
    const geo = solid && this.Rounded && radius > 0.0005 ? new this.Rounded(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.userData.solid = solid;
    mesh.userData.size = [w, h, d];
    if (solid) { mesh.castShadow = true; mesh.receiveShadow = true; }
    if (solid && this._stage != null) mesh.userData.stage = this._stage;
    parent.add(mesh);
    return mesh;
  }

  _wall(data, wall, wi, c, mat, selected, badCells) {
    const g = new THREE.Group();
    const W = M(wall.width), H = M(data.height), D = M(data.depth), p = M(c.panel);
    const W0 = M(data.walls[0].width);
    if (wi === 1) { g.rotation.y = Math.PI / 2; g.position.set(0, 0, D + W); }
    if (wi === 2) { g.rotation.y = -Math.PI / 2; g.position.set(W0, 0, D); }

    this._stage = BODY;
    this._box(W, H, 0.006, mat.dark, W / 2, H / 2, 0.003, g);
    this._box(p, H, D, mat.body, p / 2, H / 2, D / 2, g);
    this._box(p, H, D, mat.body, W - p / 2, H / 2, D / 2, g);
    this._box(W, p, D, mat.body, W / 2, p / 2, D / 2, g);
    this._box(W, p, D, mat.body, W / 2, H - p / 2, D / 2, g);

    const cw = M(cellWidth(wall)), n = wall.cells.length;
    wall.cells.forEach((cell, ci) => {
      const x0 = ci * cw + (ci === 0 ? p : p / 2), x1 = (ci + 1) * cw - (ci === n - 1 ? p : p / 2);
      const iw = x1 - x0, cx = (x0 + x1) / 2, top = H - p;
      this._stage = DIVIDERS;
      if (ci) this._box(p, H - 2 * p, D - 0.006, mat.body, ci * cw, H / 2, D / 2 + 0.003, g);
      let y = p;
      this._stage = DRAWERS;
      for (let d = 0; d < cell.drawers; d++) {
        const dh = M(c.drawer_height);
        this._box(iw - 0.004, dh - 0.006, p, mat.body, cx, y + dh / 2, D - p / 2 - 0.02, g);
        this._box(iw * 0.3, 0.012, 0.012, this.black, cx, y + dh * 0.75, D - 0.02 + 0.004, g);
        y += dh;
      }
      this._stage = SHELVES;
      const shelfTop = hasRail(cell) ? top - M(c.hang_height) : top;
      for (let s = 1; s <= cell.shelves; s++) {
        const sy = y + ((shelfTop - y) * s) / (cell.shelves + 1);
        this._box(iw, p, D - 0.04, mat.body, cx, sy, D / 2, g);
      }
      if (hasRail(cell)) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, iw, 16), this.metal);
        rail.rotation.z = Math.PI / 2;
        rail.position.set(cx, top - 0.08, D / 2);
        rail.userData.solid = true;
        rail.castShadow = true;
        rail.userData.stage = SHELVES;
        g.add(rail);
      }
      this._stage = null;
      const bad = badCells.some((b) => b[0] === wi && b[1] === ci);
      const isSel = selected && selected.wall === wi && selected.cell === ci;
      const hit = this._box(iw, H - 2 * p, D, bad ? this.badMat : isSel ? this.selFill : this.hitMat, cx, H / 2, D / 2, g, false);
      hit.userData.cell = { wall: wi, cell: ci };
      this.hits.push(hit);
      if (bad || (selected && selected.wall === wi && selected.cell === ci)) {
        const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(iw - 0.01, H - 2 * p - 0.01, D)), bad ? this.badLine : this.selMat);
        outline.position.copy(hit.position);
        outline.userData.always = true;
        g.add(outline);
      }
    });
    this._stage = DOORS;
    this._wallIndex = wi;
    this._doors(data, wall, wi, c, mat, g, W, H, D, p);
    this._stage = null;
    this._cabinetLight(g, W, H, D, p, cw, n, data.doors);
    g.children.forEach((o) => {
      if (o.userData.stage == null) return;
      const v = explodeOffset(o.userData.stage, o.position, { W, H, D });
      this.exploders.push({ obj: o, base: o.position.clone(), v });
    });
    return g;
  }

  _doors(data, wall, wi, c, mat, g, W, H, D, p) {
    const count = doorCount(wall, data.doors, c);
    if (!count) return;
    const mirrorAt = data.mirror && wi === 0 ? Math.floor(count / 2) : -1;
    const addHandle = (door, x) => {
      if (data.handle === "bar") this._box(0.014, 0.32, 0.02, this.black, x, 0, p / 2 + 0.012, door);
      if (data.handle === "knob") {
        const k = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), this.brass);
        k.position.set(x, 0, p / 2 + 0.016);
        k.userData.solid = true;
        door.add(k);
      }
    };
    if (data.doors === "hinged") {
      const cw = W / count;
      for (let i = 0; i < count; i++) {
        const leftHinge = i % 2 === 0;
        const pivot = new THREE.Group();
        pivot.userData.pivot = true;
        pivot.userData.stage = DOORS;
        pivot.position.set(leftHinge ? i * cw : (i + 1) * cw, H / 2, D + p / 2);
        const door = this._box(cw - 0.003, H - 0.004, p, i === mirrorAt ? this.mirror : mat.body, (leftHinge ? 1 : -1) * cw / 2, 0, 0, pivot);
        door.userData.door = true;
        door.userData.doorKey = `${wi}:${i}`;
        addHandle(door, (leftHinge ? 1 : -1) * (cw / 2 - 0.05));
        if (this.models) {  // two cup hinges (Blender) on the inside of each door, near the hinge edge
          for (const y of [H / 2 - 0.12, -(H / 2 - 0.12)]) {
            const h = this.models.hardware.Hinge.clone();
            h.position.set((leftHinge ? 1 : -1) * 0.03, y, -p / 2 - 0.004);
            h.rotation.y = leftHinge ? Math.PI / 2 : -Math.PI / 2;
            pivot.add(h);
          }
        }
        g.add(pivot);
        this._addDoor(`${wi}:${i}`, wi, door, (t) => { pivot.rotation.y = (leftHinge ? -1 : 1) * t * THREE.MathUtils.degToRad(100); });
      }
    } else {
      const pw = W / count + 0.02;
      for (let i = 0; i < count; i++) {
        const front = i % 2 === 1, baseX = Math.min(Math.max(pw / 2, (i + 0.5) * (W / count)), W - pw / 2);
        const door = this._box(pw, H - 0.004, p, i === mirrorAt ? this.mirror : mat.body, baseX, H / 2, D + p * (front ? 1.7 : 0.5), g);
        door.userData.door = true;
        door.userData.doorKey = `${wi}:${i}`;
        addHandle(door, (i % 2 ? -1 : 1) * (pw / 2 - 0.04));
        const shift = front ? -(W / count) : 0;
        this._addDoor(`${wi}:${i}`, wi, door, (t) => { door.position.x = baseX + shift * t; });
      }
    }
  }

  _addDoor(key, wall, mesh, move) {
    if (!this.doorState.has(key)) { const t = this.doorsDefault ? 1 : 0; this.doorState.set(key, { t, target: t }); }
    this.doors.push({ key, wall, mesh, move });
  }

  /**
   * Warm LED strips under the top of each cell, and a soft glow on the back panel below them: they light up as the
   * doors open. No real light sources: those slow every frame on a laptop, and this reads the same.
   */
  _cabinetLight(g, W, H, D, p, cw, n, doors) {
    const strip = new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true });
    const glow = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending,
                                               depthWrite: false });
    for (let ci = 0; ci < n; ci++) {
      const x = (ci + 0.5) * cw;
      const led = new THREE.Mesh(new THREE.BoxGeometry(cw - p * 2, 0.008, 0.02), strip);
      led.position.set(x, H - p - 0.006, D * 0.82);
      led.userData.stage = BODY;  // goes up with the top panel, in the build and in the exploded view
      g.add(led);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(cw - p * 2, Math.min(0.9, H * 0.4)), glow);
      pool.position.set(x, H - p - Math.min(0.45, H * 0.2), 0.008);  // on the back panel, and moves with it
      pool.userData.stage = BODY;
      g.add(pool);
    }
    this.cabinetLights.push({ strip, glow, wall: this._wallIndex, always: doors === "none" });
  }

  _glow() {
    const lines = this.mode === "lines";
    (this.cabinetLights || []).forEach(({ strip, glow, wall, always }) => {
      // As bright as the most open door of that wall.
      const open = Math.max(0, ...(this.doors || []).filter((d) => d.wall === wall).map((d) => this.doorState.get(d.key).t));
      const on = always ? 1 : ease(open);
      strip.opacity = 0.15 + 0.85 * on;
      glow.opacity = 0.55 * on;
      strip.visible = glow.visible = !lines;
    });
  }

  _label(text, pos) {
    const el = document.createElement("div");
    el.textContent = text;
    Object.assign(el.style, { color: css("--grt"), font: "600 14px Heebo, sans-serif", background: css("--bg"), padding: "1px 6px", borderRadius: "10px",
      left: "0", top: "0", whiteSpace: "nowrap" });  // explicit left: in RTL the static position is the right edge
    const obj = new CSS2DObject(el);
    obj.position.copy(pos);
    obj.userData.always = true;
    this.root.add(obj);
  }

  _line(a, b) {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), this.dimMat);
    line.userData.always = true;
    this.root.add(line);
  }

  _dims(data) {
    const W = M(data.walls[0].width), H = M(data.height), D = M(data.depth), V = THREE.Vector3;
    this._line(new V(0, H + 0.08, D), new V(W, H + 0.08, D));
    this._label(`${data.walls[0].width / 10} ס״מ`, new V(W / 2, H + 0.13, D));
    this._line(new V(W + 0.08, 0, D), new V(W + 0.08, H, D));
    this._label(`${data.height / 10} ס״מ`, new V(W + 0.12, H / 2, D));
    this._line(new V(-0.06, 0.01, 0), new V(-0.06, 0.01, D));
    this._label(`עומק ${data.depth / 10}`, new V(-0.1, 0.05, D / 2));
    data.walls.slice(1).forEach((w, i) => {
      const x = i === 0 ? D + 0.05 : W - D - 0.05;
      this._label(`קיר ${i + 2}: ${w.width / 10} ס״מ`, new V(x, H + 0.13, D + M(w.width) / 2));
    });
  }

  _applyMode() {
    const lines = this.mode === "lines";
    this.scene.background = new THREE.Color(css(lines ? "--bg" : "--stage"));
    this.grid.visible = lines;
    this.ground.visible = !lines;
    this.root.traverse((o) => {
      if (o.userData.edges) o.visible = lines;
      if (!o.isMesh || !o.userData.solid) return;
      o.material.visible = !lines || o.material === this.hitMat;
      if (lines && !o.userData.hasEdges) {
        const plain = o.userData.size ? new THREE.BoxGeometry(...o.userData.size) : o.geometry;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(plain), o.userData.door ? this.dashMat : this.lineMat);
        if (o.userData.door) edges.computeLineDistances();
        edges.userData.edges = true;
        o.add(edges);
        o.userData.hasEdges = true;
      }
    });
    // Shared materials: restore visibility for the wood view.
    if (!lines) Object.values(this.materials).forEach((m) => { m.body.visible = m.dark.visible = true; });
    [this.metal, this.black, this.brass, this.mirror].forEach((m) => { m.visible = !lines; });
  }

  _dispose() {
    this.root.traverse((o) => {
      o.geometry?.dispose();
      if (o.isCSS2DObject) o.element.remove();
    });
    this.root.clear();
  }

  // ---------- interaction / loop ----------

  _bindPointer() {
    const el = this.renderer.domElement, ray = new THREE.Raycaster(), v = new THREE.Vector2();
    let down = null;
    el.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = el.getBoundingClientRect();
      v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(v, this.camera);
      // A click on a door opens or shuts that door; elsewhere it picks the cell behind.
      const doorHit = ray.intersectObjects((this.doors || []).map((d) => d.mesh), true)[0];
      const hit = ray.intersectObjects(this.hits || [], false)[0];
      if (doorHit && (!hit || doorHit.distance <= hit.distance + 0.01)) {
        let o = doorHit.object;
        while (o && !o.userData.doorKey) o = o.parent;
        if (o) return this.toggleDoor(o.userData.doorKey);
      }
      if (hit) this.onCellClick(hit.object.userData.cell);
    });
    // The pointer turns into a hand over a door, so it is clear the door can be clicked.
    el.addEventListener("pointermove", (e) => {
      if (e.buttons || !this.doors?.length) return;
      const r = el.getBoundingClientRect();
      v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(v, this.camera);
      el.style.cursor = ray.intersectObjects(this.doors.map((d) => d.mesh), true).length ? "pointer" : "";
    });
  }

  _animateDoors(instant) {
    (this.doors || []).forEach((d) => {
      const st = this.doorState.get(d.key);
      if (instant || REDUCED()) st.t = st.target;
      d.move(ease(st.t));
    });
    this._glow();
  }

  _stepDoors(dt) {
    let moved = false;
    this.doorState.forEach((st) => {
      if (st.t === st.target) return;
      st.t = st.target > st.t ? Math.min(1, st.t + dt / 0.7) : Math.max(0, st.t - dt / 0.7);
      moved = true;
    });
    if (moved) this._animateDoors(false);
  }

  _resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _loop() {
    let last = performance.now();
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      if (this.assembly) this._stepAssembly(Math.min(dt, 0.1));  // a background tab must not skip ahead
      if (this.journey) this.journey.step(Math.min(dt, 0.1));
      if (this.explodeT !== this.explodeTarget) {
        const step = dt / 0.6;
        this.explodeT = this.explodeTarget > this.explodeT ? Math.min(1, this.explodeT + step) : Math.max(0, this.explodeT - step);
        this._applyExplode();
      }
      this._stepDoors(dt);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.labels.render(this.scene, this.camera);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
