// The workshop the wardrobe is assembled in ("how it's built", task 4), and the hardware used on the way.
// Props and hardware are modelled in Blender (tools/blender/workshop.py) and loaded as GLB; floor, walls and
// light are made here so they fit any wardrobe size.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { floorTexture, plasterTexture, woodTextures } from "./materials3d.js";

// Textures are drawn once and shared by every visit to the workshop.
let tex = null;
const textures = () => (tex ??= {
  floor: floorTexture(), plaster: plasterTexture(),
  bench: woodTextures("#b8824a", "#6e4422", 512), dark: woodTextures("#6e4422", "#3e2412", 512),
  ply: woodTextures("#d9b382", "#a07848", 512),
});

/** The Blender models come with flat colours: give their wood real grain, and let everything cast shadows. */
function dress(root) {
  const t = textures();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const m = o.material, wood = { wood_bench: t.bench, wood_dark: t.dark, plywood: t.ply }[m?.name];
    if (wood && !m.map) {
      m.map = wood.map; m.bumpMap = wood.bump; m.bumpScale = 1.5;
      m.color.set(0xffffff);
      m.needsUpdate = true;
    }
  });
}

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

/**
 * The workshop around a wardrobe whose bounding box is `box` (THREE.Box3, metres, floor at y = 0).
 * Returns a Group with floor, walls, props, warm light and a little sawdust.
 */
export function buildWorkshop(models, box) {
  const g = new THREE.Group();
  g.name = "workshop";
  const min = box.min, max = box.max, cx = (min.x + max.x) / 2;
  const t = textures();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), new THREE.MeshStandardMaterial({ map: t.floor, roughness: 0.82 }));
  floor.receiveShadow = true;
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0.001, 3);
  g.add(floor);
  const plaster = new THREE.MeshStandardMaterial({ map: t.plaster, roughness: 0.95 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.4), plaster);
  back.position.set(cx, 1.7, min.z - 0.06);
  back.receiveShadow = true;
  g.add(back);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(12, 3.4), plaster);
  side.rotation.y = Math.PI / 2;
  side.position.set(min.x - 2.6, 1.7, 3);
  g.add(side);
  // A wooden skirting and a beam give the walls the feel of a real shop.
  const trim = new THREE.MeshStandardMaterial({ map: t.dark.map, bumpMap: t.dark.bump, roughness: 0.8 });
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
    dress(o);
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
  // The lamp over the wardrobe also throws a soft cone of light and shadow onto the floor.
  const spot = new THREE.SpotLight(0xffd29a, 14, 9, Math.PI / 4.2, 0.6, 1.4);
  spot.position.set(cx, lampY - 0.25, max.z * 0.5 + 0.4);
  spot.target.position.set(cx, 0, (min.z + max.z) / 2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.bias = -0.0005;
  spot.shadow.radius = 5;
  g.add(spot, spot.target);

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
