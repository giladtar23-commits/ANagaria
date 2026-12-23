// The workshop the wardrobe is assembled in ("how it's built", task 4), and the hardware used on the way.
// Props and hardware are modelled in Blender (tools/blender/workshop.py) and loaded as GLB; floor, walls and
// light are made here so they fit any wardrobe size.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

let loading = null;

/** Loads both model files once. Resolves to { props, hardware } maps of name -> Object3D template. */
export function loadModels() {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    const [shop, hw] = await Promise.all([loader.loadAsync("models/workshop.glb"), loader.loadAsync("models/hardware.glb")]);
    const pick = (scene, names) => Object.fromEntries(names.map((n) => {
      const o = scene.getObjectByName(n);
      o.position.set(0, 0, 0);  // spread out in Blender; placed here
      return [n, o];
    }));
    return { props: pick(shop.scene, ["Workbench", "ToolWall", "LumberStack", "Sawhorse", "Lamp"]),
             hardware: pick(hw.scene, ["Drill", "Hinge", "Screw", "Handle"]) };
  })();
  return loading;
}

function planks() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 512;
  const g = c.getContext("2d");
  for (let i = 0; i < 8; i++) {
    g.fillStyle = ["#8a5a32", "#94623a", "#7f522d", "#9a6a40"][i % 4];
    g.fillRect(0, i * 64, 512, 64);
    g.fillStyle = "rgba(40,20,8,.55)";
    g.fillRect(0, i * 64, 512, 2);
    g.fillRect(((i * 197) % 400) + 60, i * 64, 2, 64);
    g.strokeStyle = "rgba(60,30,10,.18)";
    for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(0, i * 64 + 8 + k * 9); g.bezierCurveTo(170, i * 64 + 4 + k * 9, 340, i * 64 + 14 + k * 9, 512, i * 64 + 7 + k * 9); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  return t;
}

/**
 * The workshop around a wardrobe whose bounding box is `box` (THREE.Box3, metres, floor at y = 0).
 * Returns a Group with floor, walls, props, warm light and a little sawdust.
 */
export function buildWorkshop(models, box) {
  const g = new THREE.Group();
  g.name = "workshop";
  const min = box.min, max = box.max, cx = (min.x + max.x) / 2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), new THREE.MeshStandardMaterial({ map: planks(), roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0.001, 3);
  g.add(floor);
  const plaster = new THREE.MeshStandardMaterial({ color: 0xcdb79a, roughness: 1 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.4), plaster);
  back.position.set(cx, 1.7, min.z - 0.06);
  g.add(back);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(12, 3.4), plaster);
  side.rotation.y = Math.PI / 2;
  side.position.set(min.x - 2.6, 1.7, 3);
  g.add(side);
  // A wooden skirting and a beam give the walls the feel of a real shop.
  const trim = new THREE.MeshStandardMaterial({ color: 0x6e4422, roughness: 0.85 });
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(16, 0.12, 0.03), trim);
  skirt.position.set(cx, 0.06, min.z - 0.045);
  g.add(skirt);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(16, 0.22, 0.22), trim);
  beam.position.set(cx, 3.2, min.z + 0.05);
  g.add(beam);

  const put = (name, x, z, rotY = 0) => {
    const o = models.props[name].clone();
    o.userData.shared = true;  // geometry belongs to the loaded template: never dispose it
    o.position.set(x, 0, z);
    o.rotation.y = rotY;
    g.add(o);
    return o;
  };
  const right = max.x + 1.5;
  put("ToolWall", right, min.z - 0.02);
  put("Workbench", right, min.z + 0.42);
  put("LumberStack", min.x - 1.3, min.z + 0.25);
  put("Sawhorse", min.x - 1.1, max.z + 1.3, 0.5);
  const lampY = Math.max(max.y + 0.9, 2.5);
  [[cx, max.z * 0.5 + 0.4], [right, min.z + 0.45]].forEach(([x, z]) => {
    const lamp = put("Lamp", x, z);
    lamp.position.y = lampY;
    const light = new THREE.PointLight(0xffc27a, 6, 7, 1.6);
    light.position.set(x, lampY - 0.2, z);
    g.add(light);
  });

  // Sawdust: a few hundred flat flecks on the floor around the work area.
  const dust = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.012, 0.008),
    new THREE.MeshStandardMaterial({ color: 0xe7c99a, roughness: 1, side: THREE.DoubleSide }), 400);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 400; i++) {
    const r = 0.3 + rnd() * 1.4, a = rnd() * Math.PI * 2;
    p.set(cx + Math.cos(a) * r * 1.6, 0.003, max.z + 0.3 + Math.sin(a) * r * 0.7);
    q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, rnd() * Math.PI));
    m.compose(p, q, s.setScalar(0.6 + rnd() * 1.2));
    dust.setMatrixAt(i, m);
  }
  g.add(dust);
  return g;
}

/** Frees what buildWorkshop made itself (floor, walls, dust), not the shared model templates. */
export function disposeWorkshop(group) {
  group.children.forEach((o) => {
    if (o.userData.shared) return;
    o.geometry?.dispose();
    o.material?.map?.dispose();
    o.material?.dispose?.();
  });
}
