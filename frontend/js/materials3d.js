// Procedural textures for a more natural look: wood with real-looking grain, knots and pores, a matching bump
// map, workshop plaster and floor planks. Drawn once on canvases (no image files to download).
import * as THREE from "three";

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function finish(canvas, { srgb = true, repeat = [1, 1] } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

/** Fine per-pixel grain and colour noise, so surfaces never look flat-filled. */
function grain(g, w, h, amount) {
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let y = 0; y < h; y++) {
    const row = (Math.sin(y * 0.37 + Math.sin(y * 0.05) * 3) + Math.sin(y * 0.13 + 1.3)) * amount * 0.15;  // fibres run along x
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, n = (rnd() - 0.5) * amount + row;
      d[i] += n; d[i + 1] += n * 0.92; d[i + 2] += n * 0.8;
    }
  }
  g.putImageData(img, 0, 0);
}

/**
 * Wood veneer in the given colour: wavy growth lines, darker latewood, a knot or two and fine pores.
 * Returns { map, bump }: the bump map is a grey copy, so the grain catches the light.
 */
export function woodTextures(color, edge, size = 512) {
  seed = parseInt(color.replace("#", ""), 16) % 100000 + 7;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const [r, gg, b] = hexToRgb(color), [er, eg, eb] = hexToRgb(edge);
  // Base with soft lengthwise colour bands (boards are never one colour).
  for (let y = 0; y < size; y += 4) {
    const k = 0.5 + 0.5 * Math.sin(y / size * Math.PI * 3 + 1.7) * Math.sin(y / size * 11);
    g.fillStyle = `rgb(${r - 10 * k},${gg - 9 * k},${b - 7 * k})`;
    g.fillRect(0, y, size, 4);
  }
  const knots = Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => ({ x: rnd() * size, y: rnd() * size, s: 14 + rnd() * 20 }));
  // Growth lines: many thin wavy strokes that bend around the knots.
  for (let i = 0; i < 150; i++) {
    const y0 = rnd() * size, amp = 3 + rnd() * 10, freq = 0.002 + rnd() * 0.004, ph = rnd() * 6;
    g.lineWidth = 0.6 + rnd() * (i % 9 === 0 ? 3 : 1.4);
    g.strokeStyle = `rgba(${er},${eg},${eb},${0.06 + rnd() * 0.16})`;
    g.beginPath();
    for (let x = 0; x <= size; x += 8) {
      let y = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 3.1) * amp * 0.25;
      for (const k of knots) {
        const dx = x - k.x, dy = y - k.y, dist = Math.hypot(dx, dy);
        if (dist < k.s * 4) y += (dy >= 0 ? 1 : -1) * (k.s * 4 - dist) * 0.35;
      }
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
  for (const k of knots) {  // the knot itself: dark centre and rings
    for (let ring = 6; ring >= 0; ring--) {
      g.strokeStyle = `rgba(${er * 0.7},${eg * 0.6},${eb * 0.5},${0.12 + (6 - ring) * 0.06})`;
      g.lineWidth = 1.5;
      g.beginPath();
      g.ellipse(k.x, k.y, k.s * (0.3 + ring * 0.22) * 1.7, k.s * (0.3 + ring * 0.22) * 0.75, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = `rgba(${er * 0.55},${eg * 0.45},${eb * 0.4},0.75)`;
    g.beginPath(); g.ellipse(k.x, k.y, k.s * 0.45, k.s * 0.22, 0, 0, Math.PI * 2); g.fill();
  }
  // Pores: short dark dashes along the fibres.
  for (let i = 0; i < size * 3; i++) {
    g.fillStyle = `rgba(${er},${eg},${eb},${0.08 + rnd() * 0.12})`;
    g.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 6, 0.8);
  }
  grain(g, size, size, 10);

  // Bump: the same pattern in grey, contrast raised so the grain reads in raking light.
  const bc = document.createElement("canvas");
  bc.width = bc.height = size / 2;
  const bg = bc.getContext("2d");
  bg.filter = "grayscale(1) contrast(1.8)";
  bg.drawImage(c, 0, 0, size / 2, size / 2);
  // Fibres run along the length of a tall panel (sides, doors, dividers), as in real veneer.
  const map = finish(c), bump = finish(bc, { srgb: false });
  [map, bump].forEach((t) => { t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; });
  return { map, bump };
}

/** Old workshop plaster: warm, uneven, with faint stains. */
export function plasterTexture() {
  seed = 4242;
  const s = 512, c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  g.fillStyle = "#cbb79c";
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * s, y = rnd() * s, r = 20 + rnd() * 90;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = rnd() < 0.5;
    gr.addColorStop(0, dark ? "rgba(120,95,70,0.10)" : "rgba(240,226,205,0.12)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  grain(g, s, s, 14);
  return finish(c, { repeat: [4, 1.2] });
}

/** Worn floor planks with seams, end joints and sawdust-dulled patches. */
export function floorTexture() {
  seed = 99;
  const s = 1024, c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  const rows = 8, rh = s / rows;
  for (let i = 0; i < rows; i++) {
    const tone = [[138, 92, 54], [148, 101, 61], [128, 84, 48], [154, 108, 66]][i % 4];
    g.fillStyle = `rgb(${tone})`;
    g.fillRect(0, i * rh, s, rh);
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = `rgba(60,32,14,${0.05 + rnd() * 0.12})`;
      g.lineWidth = 0.6 + rnd() * 1.2;
      const y0 = i * rh + rnd() * rh, a = 1 + rnd() * 4;
      g.beginPath();
      for (let x = 0; x <= s; x += 16) { const y = y0 + Math.sin(x * 0.006 + k) * a; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.fillStyle = "rgba(35,18,8,.65)";
    g.fillRect(0, i * rh, s, 3);
    g.fillRect(((i * 397) % (s - 200)) + 100, i * rh, 3, rh);
  }
  for (let i = 0; i < 30; i++) {  // dusty, worn patches
    const x = rnd() * s, y = rnd() * s, r = 30 + rnd() * 120;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(220,190,150,0.10)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  grain(g, s, s, 12);
  return finish(c, { repeat: [9, 7] });  // planks about 20 cm wide
}
