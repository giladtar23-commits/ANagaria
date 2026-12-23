// "How it gets to you": the designed wardrobe is taken apart into flat panels, packed in a carton on a pallet,
// loaded onto the workshop's truck and driven to the customer's door. A visual preview only: it sends nothing.
// The truck, pallet, house and trees are modelled in Blender (tools/blender/shipping.py); the rest is made here.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { cardboardTexture, grassTexture, labelTexture, roadTexture } from "./materials3d.js";

export const JOURNEY = ["פירוק ללוחות", "אריזה", "העמסה", "בדרך אליכם", "מסירה"];
export const JOURNEY_TITLES = [
  "מפרקים את הארון ללוחות שטוחים ומסדרים אותם על משטח",
  "אורזים את הלוחות והפרזול בקרטון סגור ומסומן",
  "המשאית של הנגריה נכנסת לאחור, והקרטון עולה עליה",
  "המשאית בדרך אליכם",
  "הקרטון מגיע עד הדלת. ההרכבה אצלכם בבית",
];
// When each stage starts, in seconds; the last number is the end.
export const JOURNEY_TIMES = [0, 3, 5.2, 7.8, 11.3, 13.6];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);  // in and out
/** Which stage is playing at time t (the last stage once it is over). */
export const stageAt = (t) => Math.max(0, JOURNEY_TIMES.findLastIndex((s, i) => i < JOURNEY.length && t >= s));

/**
 * How a panel of local size [w, h, d] lies flat on the pallet: the thinnest side up, the longest along x.
 * Returns the rotation (a quaternion) and the flat size { x, y, z }.
 */
export function flatPose([w, h, d]) {
  const axes = [0, 1, 2].sort((a, b) => [w, h, d][b] - [w, h, d][a]);  // longest first
  const [long, mid, thin] = axes, size = [w, h, d];
  const col = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  col[long].set(1, 0, 0);
  col[thin].set(0, 1, 0);
  col[mid].set(0, 0, 1);
  const m = new THREE.Matrix4().makeBasis(col[0], col[1], col[2]);
  if (m.determinant() < 0) { col[mid].set(0, 0, -1); m.makeBasis(col[0], col[1], col[2]); }
  return { q: new THREE.Quaternion().setFromRotationMatrix(m), size: { x: size[long], y: size[thin], z: size[mid] } };
}

let loading = null;
export function loadShipping() {
  loading ??= new GLTFLoader().loadAsync("models/shipping.glb").then((gltf) => Object.fromEntries(
    ["Truck", "Pallet", "House", "Tree"].map((n) => {
      const o = gltf.scene.getObjectByName(n);
      o.position.set(0, 0, 0);
      o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
      return [n, o];
    })));
  return loading;
}

const shared = (o) => { o.traverse((n) => { n.userData.shared = true; }); return o; };

export class Journey {
  /** v: the Viewer (scene, root, camera, controls, sun, hemi); box: the wardrobe's bounding box in the workshop. */
  constructor(v, box, models, onChange) {
    Object.assign(this, { v, box, models, onChange, t: 0, paused: false, done: false, index: -1 });
    this.group = new THREE.Group();
    this.group.name = "journey";
    v.scene.add(this.group);
    this.sunSaved = { pos: v.sun.position.clone(), target: v.sun.target.position.clone() };
    v.controls.autoRotate = false;
    this._collectParts();
    this._buildCarton();
    this._buildTruck();
    this._buildOutside();
    // Start looking at the pallet from the front and a little above.
    const c = this.palletPos;
    v.controls.target.set(c.x, 0.9, c.z - 0.6);
    v.camera.position.set(c.x + 2.8, 2.6, c.z + 5.2);
    v.controls.update();
    this._frame(0);
  }

  // ---------- setup ----------

  _collectParts() {
    const { root } = this.v;
    root.updateMatrixWorld(true);
    const panels = [], small = [];
    root.traverse((o) => {
      if (o.isCSS2DObject || o.isLine) o.visible = false;  // size labels and lines stay with the design
    });
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.userData.solid || o.parent.isMesh || !o.material.visible) { o.visible = false; return; }
      const size = o.userData.size, dims = size ? [...size].sort((a, b) => a - b) : null;
      (dims && dims[0] <= 0.04 && dims[1] >= 0.15 ? panels : small).push(o);
    });
    root.traverse((o) => { if (o.isMesh && o.parent.isMesh) o.visible = false; });  // handles go in the hardware kit
    // Largest panels at the bottom of the stack.
    panels.sort((a, b) => b.userData.size.reduce((x, y) => x * y, 1) / Math.min(...b.userData.size)
                         - a.userData.size.reduce((x, y) => x * y, 1) / Math.min(...a.userData.size));
    const poses = panels.map((p) => flatPose(p.userData.size));
    const Lx = Math.max(1.2, ...poses.map((p) => p.size.x)) + 0.08, Lz = Math.max(0.8, ...poses.map((p) => p.size.z)) + 0.08;
    const { min, max } = this.box;
    this.palletPos = new THREE.Vector3((min.x + max.x) / 2, 0, max.z + 0.9 + Lz / 2);
    this.L = { x: Lx, z: Lz };
    const top = 0.144;  // pallet deck height
    let y = top;
    this.parts = panels.map((obj, i) => {
      const start = { p: obj.getWorldPosition(new THREE.Vector3()), q: obj.getWorldQuaternion(new THREE.Quaternion()) };
      this.v.scene.attach(obj);
      const pose = poses[i], to = new THREE.Vector3(this.palletPos.x, y + pose.size.y / 2, this.palletPos.z);
      y += pose.size.y + 0.002;
      return { obj, start, to, q: pose.q, at: (i / Math.max(1, panels.length)) * 1.7 };
    });
    this.stackTop = y;
    this.small = small.map((obj) => {
      const start = obj.getWorldPosition(new THREE.Vector3());
      this.v.scene.attach(obj);
      return { obj, start, scale: obj.scale.clone() };
    });
    // The hardware kit: a small carton on top of the stack that the handles, rails and drawers' small parts go into.
    this.kit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.24), new THREE.MeshStandardMaterial({ map: cardboardTexture(), roughness: 0.9 }));
    this.kit.position.set(this.palletPos.x + Lx * 0.25, this.stackTop + 0.06, this.palletPos.z);
    this.kit.castShadow = true;
    this.kit.visible = false;
    this.v.scene.add(this.kit);
    this.cargo = [...this.parts.map((p) => p.obj), this.kit];  // what goes in the carton
  }

  _buildCarton() {
    const { x: Lx, z: Lz } = this.L, H = this.stackTop - 0.144 + 0.12 + 0.06;  // panels, the kit and a little air
    this.H = H;
    const board = new THREE.MeshStandardMaterial({ map: cardboardTexture(), roughness: 0.9 });
    const c = new THREE.Group();
    c.position.copy(this.palletPos);
    const pallet = shared(this.models.Pallet.clone());
    pallet.scale.set((Lx + 0.06) / 1.2, 1, (Lz + 0.06) / 1.0);
    c.add(pallet);
    const wall = (w, d, x, z) => {  // a side that rises from the deck: geometry sits on its base
      const g = new THREE.BoxGeometry(w, H, d);
      g.translate(0, H / 2, 0);
      const m = new THREE.Mesh(g, board);
      m.position.set(x, 0.144, z);
      m.castShadow = m.receiveShadow = true;
      c.add(m);
      return m;
    };
    const t = 0.008;
    this.walls = [wall(Lx + 2 * t, t, 0, Lz / 2 + t / 2), wall(Lx + 2 * t, t, 0, -Lz / 2 - t / 2),
                  wall(t, Lz, Lx / 2 + t / 2, 0), wall(t, Lz, -Lx / 2 - t / 2, 0)];
    this.flaps = [1, -1].map((s) => {  // two lid flaps hinged on the long edges
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.144 + H, s * Lz / 2);
      const g = new THREE.BoxGeometry(Lx, t, Lz / 2);
      g.translate(0, 0, -s * Lz / 4);
      const flap = new THREE.Mesh(g, board);
      flap.castShadow = true;
      pivot.add(flap);
      c.add(pivot);
      return { pivot, s };
    });
    const tape = new THREE.Mesh(new THREE.BoxGeometry(Lx + 0.02, 0.004, 0.07),
      new THREE.MeshStandardMaterial({ color: 0xb98a4e, roughness: 0.35 }));
    tape.position.set(0, 0.144 + H + t, 0);
    c.add(tape);
    this.tape = tape;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.9, Lx * 0.45), Math.min(0.45, H * 0.7)),
      new THREE.MeshStandardMaterial({ map: labelTexture(["הנגריה", "ארון בעיצוב אישי", "לוחות, פרזול והוראות הרכבה"]), roughness: 0.7 }));
    label.position.set(-Lx * 0.18, 0.144 + H / 2, Lz / 2 + t + 0.002);
    c.add(label);
    this.label = label;
    this.carton = c;
    this.group.add(c);
  }

  _buildTruck() {
    const { x: Lx, z: Lz } = this.L;
    // Uniform scale so the carton fits the cargo box (2.0 wide, 3.2 long, 2.0 high inside).
    this.ts = Math.max(1, Lx / 1.85, Lz / 3.0, (this.H + 0.35) / 1.95);
    const truck = shared(this.models.Truck.clone());
    truck.scale.setScalar(this.ts);
    this.doorsL = truck.getObjectByName("DoorPivotL");
    this.doorsR = truck.getObjectByName("DoorPivotR");
    this.wheels = [1, 2, 3, 4].map((i) => truck.getObjectByName(`Wheel${i}`));
    // The brand on both sides of the cargo box.
    const brand = labelTexture(["הנגריה", "רהיטים בעיצוב אישי · משלוח עד הבית"], { w: 1024, h: 256, bg: "#2f5d50", ink: "#ffffff", accent: "#f2f1ec" });
    for (const s of [1, -1]) {
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshStandardMaterial({ map: brand, roughness: 0.5 }));
      decal.position.set(-0.5, 1.95, s * 1.012);
      if (s < 0) decal.rotation.y = Math.PI;
      truck.add(decal);
    }
    // Parked: rear toward the pallet (the truck's nose points +z).
    this.parkZ = this.palletPos.z + Lz / 2 + 0.7 + 2.1 * this.ts;
    truck.rotation.y = -Math.PI / 2;
    this.truck = truck;
    this.group.add(truck);
  }

  _buildOutside() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(this.palletPos.x + 20, -0.01, this.palletPos.z + 20);
    ground.receiveShadow = true;
    this.group.add(ground);
    this.roadZ = this.parkZ + 7;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(80, 4.5), new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.95 }));
    road.rotation.x = -Math.PI / 2;
    road.position.set(this.palletPos.x + 25, 0.004, this.roadZ);
    road.receiveShadow = true;
    this.group.add(road);
    const floorEnd = 9;  // the workshop floor ends here (workshop.js): the drive starts at its edge
    const drive = new THREE.Mesh(new THREE.PlaneGeometry(3.6, this.roadZ - floorEnd),
      new THREE.MeshStandardMaterial({ color: 0x6a6b6d, roughness: 0.95 }));
    drive.rotation.x = -Math.PI / 2;
    drive.position.set(this.palletPos.x, 0.003, (this.roadZ + floorEnd) / 2);
    drive.receiveShadow = true;
    this.group.add(drive);
    // The customer's house on the far side of the road, its front toward it.
    this.houseX = this.palletPos.x + 26;
    const house = shared(this.models.House.clone());
    house.rotation.y = Math.PI;
    house.position.set(this.houseX, 0, this.roadZ + 2.25 + 6.7);
    this.group.add(house);
    this.frontDoor = house.getObjectByName("DoorPivot");
    this.doorstep = new THREE.Vector3(this.houseX, 0.3, this.roadZ + 2.25 + 6.7 - 3.4);
    // Trees along the road and around the house (fixed spots, so every visit looks the same).
    [[6, 4], [11, -3.5], [15, 4.5], [20, -4], [32, 4], [36, -3.5], [21, 9], [31, 10], [24, 14], [9, 9]].forEach(([dx, dz], i) => {
      const tree = shared(this.models.Tree.clone());
      tree.position.set(this.palletPos.x + dx, 0, this.roadZ + dz);
      tree.scale.setScalar(0.9 + (i % 3) * 0.2);
      tree.rotation.y = i;
      this.group.add(tree);
    });
    // The drive: out of the workshop, a turn onto the road, along it to the house.
    const x0 = this.palletPos.x, z0 = this.parkZ, zr = this.roadZ - 0.9;
    this.route = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x0, 0, zr - 3), new THREE.Vector3(x0 + 1.5, 0, zr - 0.4),
      new THREE.Vector3(x0 + 5, 0, zr), new THREE.Vector3(this.houseX - 8, 0, zr), new THREE.Vector3(this.houseX + 2.2, 0, zr),
    ], false, "centripetal");
  }

  // ---------- playing ----------

  step(dt) {
    if (this.paused || this.done) return;
    this.t = Math.min(this.t + dt, JOURNEY_TIMES.at(-1));
    this._frame(dt);
    if (this.t >= JOURNEY_TIMES.at(-1)) { this.done = true; this.v.controls.enabled = true; this._report(); }
  }

  pause() { if (!this.done) { this.paused = true; this._report(); } }
  resume() { if (!this.done) { this.paused = false; this._report(); } }

  _report() {
    const i = stageAt(this.t);
    this.index = i;
    this.onChange({ index: i, count: JOURNEY.length, name: JOURNEY[i], title: JOURNEY_TITLES[i], names: JOURNEY,
                    done: this.done, paused: this.paused, kind: "journey" });
  }

  _frame(dt) {
    const t = this.t, [, T1, T2, T3, T4] = JOURNEY_TIMES, v = this.v;
    if (stageAt(t) !== this.index) this._report();

    // 1. Flat: each panel lifts, turns and lands on the stack; small parts shrink into the kit.
    this.parts.forEach((p) => {
      const k = ease(seg(t, p.at, p.at + 1.2));
      p.obj.position.lerpVectors(p.start.p, p.to, k);
      p.obj.position.y += Math.sin(Math.PI * k) * 0.6;
      p.obj.quaternion.slerpQuaternions(p.start.q, p.q, k);
    });
    const kitK = seg(t, 1.6, 2.6);
    this.small.forEach((s) => {
      s.obj.position.lerpVectors(s.start, this.kit.position, ease(kitK));
      s.obj.scale.copy(s.scale).multiplyScalar(1 - ease(kitK));
      s.obj.visible = kitK < 1;
    });
    this.kit.visible = kitK > 0.5;

    // 2. Pack: the sides rise around the stack, the flaps close, the tape runs over, the label shows.
    const rise = ease(seg(t, T1, T1 + 1.0));
    this.walls.forEach((w) => { w.scale.y = Math.max(0.001, rise); });
    this.walls.forEach((w) => { w.visible = rise > 0; });
    const close = ease(seg(t, T1 + 1.0, T1 + 1.7));
    this.flaps.forEach(({ pivot, s }) => { pivot.rotation.x = s * (1 - close) * (Math.PI / 2 + 0.5); pivot.visible = rise >= 1; });
    const tapeK = seg(t, T1 + 1.7, T2 - 0.1);
    this.tape.scale.x = Math.max(0.001, tapeK);
    this.tape.visible = tapeK > 0;
    this.label.visible = tapeK > 0.6;
    this.cargo.forEach((o) => { o.visible = t < T1 + 1.6; });  // shut inside once the lid closes

    // 3. Load: the truck backs in, opens up, the carton goes on, the doors close.
    const back = ease(seg(t, T2, T2 + 1.3));
    const truck = this.truck;
    if (t < T3) {
      truck.position.set(this.palletPos.x, 0, this.parkZ + (1 - back) * 9);
      truck.rotation.y = -Math.PI / 2;
      this._spin(dt * (back > 0 && back < 1 ? -3 : 0));
    }
    truck.visible = t >= T2;
    const doorsOpen = ease(seg(t, T2 + 1.3, T2 + 1.6)) - ease(seg(t, T3 - 0.25, T3));
    const doorsOpen2 = ease(seg(t, T4, T4 + 0.3));
    this._rearDoors(t < T4 ? doorsOpen : doorsOpen2);
    const lift = ease(seg(t, T2 + 1.6, T2 + 2.0)), slide = ease(seg(t, T2 + 2.0, T3 - 0.3));
    if (t < T3) {
      const floor = 0.84 * this.ts, inZ = this.parkZ - 0.5 * this.ts;
      this.carton.position.set(this.palletPos.x, floor * lift, this.palletPos.z + (inZ - this.palletPos.z) * slide);
      this.carton.rotation.set(0, 0, 0);
    }

    // 4. Drive: along the route, the carton riding inside, the camera following; outside it is daytime.
    const drive = seg(t, T3, T4);
    if (t >= T3 && t < T4 + 2.4) {
      const u = ease(drive), p = this.route.getPointAt(u), tan = this.route.getTangentAt(Math.min(u, 0.999));
      truck.position.copy(p);
      truck.rotation.y = Math.atan2(-tan.z, tan.x);
      this._spin(dt * (drive < 1 ? 6 : 0));
      if (t < T4) {  // the carton rides in the cargo box
        const local = new THREE.Vector3(-0.5, 0.84, 0).multiplyScalar(this.ts);
        this.carton.position.copy(local.applyEuler(truck.rotation).add(truck.position));
        this.carton.rotation.y = truck.rotation.y + Math.PI / 2;
      }
    }
    this._daylight(ease(seg(t, T3, T3 + 1.2)));

    // 5. Deliver: out of the back, down to the ground and along the path to the door, which opens.
    if (t >= T4) {
      const out = ease(seg(t, T4 + 0.3, T4 + 0.9)), walk = ease(seg(t, T4 + 0.9, T4 + 1.8));
      const rear = new THREE.Vector3(-2.1 * this.ts - 0.8, 0, 0).applyEuler(truck.rotation).add(truck.position);
      const inside = new THREE.Vector3(-0.5, 0.84, 0).multiplyScalar(this.ts).applyEuler(truck.rotation).add(truck.position);
      const p = inside.clone().lerp(rear, out);
      p.y = inside.y * (1 - out);
      p.lerp(new THREE.Vector3(this.doorstep.x, 0, this.doorstep.z), walk);
      this.carton.position.copy(p);
      this.carton.rotation.y = truck.rotation.y + Math.PI / 2;
    }
    if (this.frontDoor) this.frontDoor.rotation.y = -ease(seg(t, T4 + 1.6, T4 + 2.2)) * 1.4;

    this._camera(dt, t);
  }

  _spin(da) { this.wheels.forEach((w) => { if (w) w.rotation.y += da; }); }

  _rearDoors(k) {
    if (this.doorsL) this.doorsL.rotation.y = k * 1.9;
    if (this.doorsR) this.doorsR.rotation.y = -k * 1.9;
  }

  _daylight(k) {
    const v = this.v, shop = new THREE.Color(0x2a1d13), sky = new THREE.Color(0xbcd4e2);
    v.scene.background = shop.clone().lerp(sky, k);
    if (v.scene.fog) {
      v.scene.fog.color.copy(v.scene.background);
      v.scene.fog.near = 7 + k * 28;
      v.scene.fog.far = 16 + k * 70;
    }
    v.hemi.intensity = 0.3 + k * 0.9;
    // The sun follows the truck outside, so it still casts a shadow.
    const at = k > 0 ? this.truck.position : this.palletPos;
    v.sun.target.position.copy(at);
    v.sun.position.copy(at).add(new THREE.Vector3(-4, 9, 7));
    const cam = v.sun.shadow.camera, half = 5 + this.ts * 2;
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: 30 });
    cam.updateProjectionMatrix();
  }

  _camera(dt, t) {
    const v = this.v, [, , , T3] = JOURNEY_TIMES;
    if (t < JOURNEY_TIMES[2] + 0.2) { v.controls.enabled = true; return; }
    if (t < T3) {  // loading: from the side, so the truck does not hide the carton
      const k = dt ? 1 - Math.exp(-dt * 2) : 1, c = this.palletPos;
      v.camera.position.lerp(new THREE.Vector3(c.x + 6.5 * this.ts, 2.8 * this.ts, c.z + 2.2), k);
      v.controls.target.lerp(new THREE.Vector3(c.x, 1, c.z + 1.4), k);
      v.camera.lookAt(v.controls.target);
      return;
    }
    // Outside: trailing the truck from the side of the shop's open front, the house ahead; then the house.
    v.controls.enabled = false;
    const tr = this.truck;
    const want = tr.position.clone().add(new THREE.Vector3(-11 * this.ts, 6.5 * this.ts, 10 * this.ts));
    const look = tr.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    if (t > JOURNEY_TIMES[4]) {
      want.set(this.houseX - 7, 4.5, this.roadZ - 5.5);
      look.set(this.houseX, 1.2, this.doorstep.z);
    }
    const k = dt ? 1 - Math.exp(-dt * 3) : 1;
    v.camera.position.lerp(want, k);
    v.controls.target.lerp(look, k);
    v.camera.lookAt(v.controls.target);
  }

  /** Removes everything the journey added; the viewer rebuilds the wardrobe afterwards. */
  dispose() {
    const v = this.v;
    [...this.parts.map((p) => p.obj), ...this.small.map((s) => s.obj), this.kit].forEach((o) => {
      o.removeFromParent();
      o.traverse((n) => { if (!n.userData.shared) n.geometry?.dispose(); });
    });
    this.group.traverse((n) => {
      if (n.userData.shared) return;
      n.geometry?.dispose();
      if (n.material?.map) n.material.map.dispose();
    });
    this.group.removeFromParent();
    v.sun.position.copy(this.sunSaved.pos);
    v.sun.target.position.copy(this.sunSaved.target);
    v.controls.enabled = true;
  }
}
