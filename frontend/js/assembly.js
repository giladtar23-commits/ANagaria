// "How it's built": the order the wardrobe is assembled in, and the timing of each step.
// It plays by itself from start to end (the customer can pause, replay or leave); each step is a short animation.
// Pure logic, kept apart from Three.js so it can be checked on its own.

export const STAGES = ["גוף הארון", "מחיצות", "מדפים ומוטות", "מגירות", "דלתות"];
export const TITLES = [
  "מרכיבים את הגב, הצדדים, הבסיס והתקרה",
  "מבריגים את המחיצות שמחלקות את הארון לתאים",
  "מניחים מדפים ותולים את מוטות התלייה",
  "מכניסים את המגירות על המסילות",
  "מתקינים צירים ותולים את הדלתות",
];
export const BODY = 0, DIVIDERS = 1, SHELVES = 2, DRAWERS = 3, DOORS = 4;
export const STEP_SECONDS = 0.6;   // one step's animation
export const STEP_GAP = 0.15;      // a breath between steps; five steps play in 3.75 s (the task: 2 to 4 seconds)

/** How long the whole automatic build takes for a given number of steps. */
export const buildSeconds = (steps) => steps * (STEP_SECONDS + STEP_GAP);

/** The stages that have parts in this wardrobe, in build order (a wardrobe without drawers skips that step). */
export function presentStages(counts) {
  return STAGES.map((_, s) => s).filter((s) => (counts[s] || 0) > 0);
}

/** Start and end time of each part within one step: they come in one after another; the last ends at `seconds`. */
export function stepPlan(count, seconds = STEP_SECONDS) {
  if (count <= 0) return [];
  const each = Math.min(seconds, Math.max(seconds / 2, seconds / count * 1.6));
  const gap = count > 1 ? (seconds - each) / (count - 1) : 0;
  return Array.from({ length: count }, (_, index) => ({ index, start: index * gap, end: index * gap + each }));
}

/** How far a part is at time t: 0 before it starts, 1 once it is in place. */
export function progress(part, t) {
  if (t <= part.start) return 0;
  if (t >= part.end) return 1;
  return (t - part.start) / (part.end - part.start);
}

/** Where a part sits when the wardrobe is exploded, as an offset in metres from its place. */
export function explodeOffset(stage, pos, size) {
  const { W, H, D } = size, k = 0.35;
  const side = pos.x < W * 0.25 ? -1 : pos.x > W * 0.75 ? 1 : 0;
  switch (stage) {
    case BODY:
      if (pos.z < 0.01) return { x: 0, y: 0, z: -k };                    // back panel
      if (Math.abs(pos.y - H / 2) < H * 0.3) return { x: side * k, y: 0, z: 0 };  // sides
      return { x: 0, y: pos.y > H / 2 ? k : -k * 0.4, z: 0 };            // top and base
    case DIVIDERS: return { x: 0, y: 0, z: k * 0.6 };
    case SHELVES: return { x: 0, y: 0, z: k * 1.1 };
    case DRAWERS: return { x: 0, y: 0, z: k * 1.6 };
    case DOORS: return { x: 0, y: 0, z: k * 2.4 };
    default: return { x: 0, y: 0, z: 0 };
  }
}
