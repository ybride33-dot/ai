// IRONVEIL arena — "DEPOT 07". Geometry is authored once and shared by the
// authoritative server (collision / line of sight) and the browser (meshes).

const colliders = [];
const decor = [];
const lights = [];

function B(x, yBottom, z, w, h, d, mat = 'concrete', opts = {}) {
  colliders.push({
    x, y: yBottom + h / 2, z, w, h, d, mat,
    solid: opts.solid !== false,
    minX: x - w / 2, maxX: x + w / 2,
    minY: yBottom, maxY: yBottom + h,
    minZ: z - d / 2, maxZ: z + d / 2,
    ...opts.extra,
  });
}

function D(type, x, y, z, sx, sy, sz, opts = {}) {
  decor.push({ type, x, y, z, sx, sy, sz, ...opts });
}

function L(x, y, z, color, intensity = 1, distance = 18) {
  lights.push({ x, y, z, color, intensity, distance });
}

// ---------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------
const HALF = 23;          // playable half-size
const WALL_H = 6;
const T = 1.2;

// Outer perimeter walls
B(0, 0, -(HALF + T / 2), HALF * 2 + T * 2, WALL_H, T, 'wall');
B(0, 0, (HALF + T / 2), HALF * 2 + T * 2, WALL_H, T, 'wall');
B(-(HALF + T / 2), 0, 0, T, WALL_H, HALF * 2, 'wall');
B((HALF + T / 2), 0, 0, T, WALL_H, HALF * 2, 'wall');

// ---------------------------------------------------------------------------
// Central raised platform (2m) with parapet + twin staircases
// ---------------------------------------------------------------------------
B(0, 0, 0, 14, 2.0, 14, 'concrete');
// parapet segments (gap for the north / south stairs)
B(-4.5, 2.0, -6.78, 5.0, 0.95, 0.44, 'concrete');
B(4.5, 2.0, -6.78, 5.0, 0.95, 0.44, 'concrete');
B(-4.5, 2.0, 6.78, 5.0, 0.95, 0.44, 'concrete');
B(4.5, 2.0, 6.78, 5.0, 0.95, 0.44, 'concrete');
B(-6.78, 2.0, 0, 0.44, 0.95, 13.5, 'concrete');
B(6.78, 2.0, 0, 0.44, 0.95, 13.5, 'concrete');

// stairs (north / south)
for (let i = 0; i < 4; i++) {
  const top = 1.6 - i * 0.4;
  B(0, 0, -(7.4 + i * 0.8), 4.0, top, 0.8, 'metal');
  B(0, 0, (7.4 + i * 0.8), 4.0, top, 0.8, 'metal');
}
// platform pillars + neon
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  B(sx * 5.9, 2.0, sz * 5.9, 1.1, 3.4, 1.1, 'panel');
  D('neon', sx * 5.9, 4.35, sz * 5.9, 0.16, 1.9, 0.16, { color: 0x38e6ff });
}
// centre holo-beacon
D('beacon', 0, 2.0, 0, 0.9, 3.6, 0.9);
L(0, 4.4, 0, 0x39d6ff, 3.2, 16);

// neon rim on platform top edge
D('neon', 0, 2.02, -6.98, 13.6, 0.05, 0.09, { color: 0x2cd8ff });
D('neon', 0, 2.02, 6.98, 13.6, 0.05, 0.09, { color: 0x2cd8ff });

// cover crates on top of the platform
addCrate(4.3, 2.0, 4.1, 1.5);
addCrate(4.3, 3.5, 4.1, 1.1);
addCrate(-4.6, 2.0, -4.4, 1.4);

// ---------------------------------------------------------------------------
// East elevated walkway (3m) with staircase, railing and sniper cover
// ---------------------------------------------------------------------------
B(18.2, 0, -5, 4.6, 3.0, 20, 'concrete');   // z: -15 .. 5
// stairs from the south face, climbing north
for (let i = 0; i < 6; i++) {
  const top = 0.5 * (i + 1);
  B(18.2, 0, 5.4 + (5 - i) * 0.8, 3.2, top, 0.8, 'metal');
}
// walkway cover
addCrate(18.6, 3.0, -11.5, 1.4, 'metalcrate');
addCrate(18.0, 3.0, -1.2, 1.5, 'metalcrate');
B(16.2, 3.0, -5, 0.28, 1.05, 19.2, 'panel'); // inner low wall
// railing posts (visual)
for (let z = -14.5; z <= 4.5; z += 2.4) D('rail', 16.2, 4.05, z, 0.07, 1.05, 0.07);
D('railtop', 16.2, 4.62, -5, 0.09, 0.09, 19.2);
// neon under-glow + accent
D('neon', 16.02, 2.86, -5, 0.05, 0.09, 19.4, { color: 0xff8a2b });
D('neon', 16.02, 1.4, -14.7, 0.05, 2.4, 0.1, { color: 0xff8a2b });
L(15.4, 3.7, -2, 0xff7a2a, 1.6, 12);
L(15.4, 3.7, -11, 0xff7a2a, 1.6, 12);

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------
addContainer(-16.6, 0, -14.2, 7.2, 2.75, 2.9, 'orange');
addContainer(-16.6, 2.75, -14.2, 7.2, 2.75, 2.9, 'teal');
addContainer(-16.4, 0, 10.2, 2.9, 2.75, 7.0, 'teal');
addContainer(-9.6, 0, 16.6, 6.0, 2.6, 2.6, 'rust');
addContainer(11.2, 0, -17.6, 7.0, 2.75, 2.9, 'orange');
addContainer(7.6, 0, 16.4, 2.9, 2.75, 6.4, 'teal');
// container accents
L(-16.6, 5.8, -14.2, 0x35d8ff, 1.4, 13);
L(-16.4, 3.2, 7.2, 0x3ad9ff, 1.2, 11);
L(11.2, 3.2, -15.9, 0xff7c2a, 1.2, 11);

// ---------------------------------------------------------------------------
// Crates / cover / mid walls
// ---------------------------------------------------------------------------
addCrate(-3.6, 0, -12.9, 1.5);
addCrate(-3.6, 1.5, -12.9, 1.5);
addCrate(-2.0, 0, -13.9, 1.4);
addCrate(4.4, 0, -14.6, 1.5);
addCrate(5.9, 0, -15.4, 1.3);
addCrate(4.4, 1.5, -14.6, 1.2);
addCrate(11.4, 0, 9.4, 1.5);
addCrate(12.8, 0, 10.2, 1.4);
addCrate(11.4, 1.5, 9.4, 1.3);
addCrate(-10.6, 0, 3.2, 1.5);
addCrate(-11.9, 0, 4.4, 1.4);
addCrate(2.4, 0, 12.4, 1.5);
addCrate(3.8, 0, 13.0, 1.4);
addCrate(2.4, 1.5, 12.4, 1.2);
addCrate(-13.4, 0, -6.4, 1.4, 'metalcrate');
addCrate(15.4, 0, 9.6, 1.4, 'metalcrate');

// concrete jersey barriers
for (const [x, z, w, d] of [
  [0, -15.2, 4.2, 0.5], [0, 15.2, 4.2, 0.5],
  [-9.6, -1.5, 0.5, 4.2], [9.6, -3.5, 0.5, 4.2],
  [13.4, -10.6, 3.2, 0.5], [-13.6, 9.6, 3.4, 0.5],
  [-6.2, 11.6, 0.5, 3.2], [7.2, -10.2, 0.5, 3.1],
  [21.2, 9.4, 2.6, 0.5], [-20.1, -2.2, 0.5, 3.0],
]) B(x, 0, z, w, 1.05, d, 'barrier');

// taller mid walls forming lanes
B(-12.6, 0, -3.0, 0.55, 3.4, 6.4, 'panel');
B(11.8, 0, 2.6, 0.55, 3.2, 5.2, 'panel');
B(-6.0, 0, 13.2, 6.2, 3.4, 0.55, 'panel');
B(5.4, 0, -13.0, 5.4, 3.2, 0.55, 'panel');
// wall neon accents
D('neon', -12.6, 2.1, -3.0, 0.62, 0.06, 6.2, { color: 0xff5f2e });
D('neon', 11.8, 1.9, 2.6, 0.62, 0.06, 5.0, { color: 0x2cd8ff });
D('neon', -6.0, 2.0, 13.2, 6.0, 0.06, 0.62, { color: 0x2cd8ff });
D('neon', 5.4, 1.8, -13.0, 5.2, 0.06, 0.62, { color: 0xff5f2e });

// structural pillars around the arena
for (const [px, pz] of [[-9.8, -9.8], [9.8, -9.8], [-9.8, 9.8], [9.8, 9.8]]) {
  B(px, 0, pz, 1.25, 5.2, 1.25, 'panel');
  D('neon', px, 4.4, pz, 1.3, 0.08, 1.3, { color: 0x2cd8ff });
}

// low side ledges near the west wall
B(-21.0, 0, -7.0, 3.4, 1.5, 3.4, 'metal');
B(-21.0, 0, 4.0, 3.0, 1.2, 2.6, 'metal');

// ---------------------------------------------------------------------------
// Decor: lamps, poles, cables, floor markings, signage
// ---------------------------------------------------------------------------
for (const [lx, lz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) {
  D('lightpole', lx, 0, lz, 0.22, 6.2, 0.22);
  D('lamphead', lx, 6.05, lz, 1.2, 0.28, 0.7, { color: 0xffb066 });
  L(lx, 5.5, lz, 0xff9a4d, 1.5, 17);
}
// wall flood lights
for (const z of [-16, 0, 16]) {
  D('walllight', -22.86, 4.6, z, 0.16, 0.5, 1.4, { color: 0xbfe9ff });
}
for (const z of [-8, 10]) {
  D('walllight', 22.86, 4.6, z, 0.16, 0.5, 1.4, { color: 0xbfe9ff });
}
L(-21.2, 4.3, -16, 0x9fd8ff, 1.2, 14);
L(-21.2, 4.3, 16, 0x9fd8ff, 1.2, 14);

// ground lane paint
D('paint', 0, 0.012, -17.0, 0.16, 0.001, 10, { color: 0xffb02e });
D('paint', 0, 0.012, 17.0, 0.16, 0.001, 10, { color: 0xffb02e });
D('paint', -17.5, 0.012, 0, 7.5, 0.001, 0.16, { color: 0xffb02e });
D('paint', 17.8, 0.012, 13.4, 6.0, 0.001, 0.16, { color: 0xffb02e });
D('hazard', 0, 0.016, -11.0, 4.6, 0.001, 1.2);
D('hazard', 0, 0.016, 11.0, 4.6, 0.001, 1.2);
// wall signage
D('sign', -22.9, 3.6, -4, 0.06, 1.6, 3.2, { color: 0x2cd8ff });
D('sign', 22.9, 3.4, 3, 0.06, 1.4, 2.8, { color: 0xff6a2a });
D('sign', 0, 3.4, 22.9, 3.4, 1.5, 0.06, { color: 0x2cd8ff });

// overhead cables
for (const [x1, z1, x2, z2] of [
  [-12, -12, 12, -12], [12, -12, 12, 12], [-12, 12, 12, 12], [-12, -12, -12, 12],
]) D('cable', (x1 + x2) / 2, 5.6, (z1 + z2) / 2, Math.abs(x2 - x1), 0.03, Math.abs(z2 - z1));
// pipes on walls
D('pipe', -22.74, 2.7, 9, 0.2, 0.2, 26);
D('pipe', 22.74, 2.1, -5, 0.2, 0.2, 18);
D('pipe', -22.74, 2.1, -1, 0.2, 0.2, 20);

// far skyline silhouettes (visual only)
for (let i = 0; i < 34; i++) {
  const ang = (i / 34) * Math.PI * 2;
  const r = 95 + ((i * 37) % 45);
  const h = 9 + ((i * 13) % 30);
  D('skyline', Math.cos(ang) * r, 0, Math.sin(ang) * r, 10 + (i % 5) * 4, h, 10 + (i % 3) * 5);
}

// ---------------------------------------------------------------------------
// Spawns
// ---------------------------------------------------------------------------
const rawSpawns = [
  [-9.0, -14.0], [-16.0, 3.0], [14.0, 16.0], [-2.0, -18.0],
  [1.0, 17.0], [-15.0, -9.0], [-14.0, 16.0], [11.0, -14.0],
  [4.0, -20.0], [15.0, 7.0], [-4.0, 21.0], [14.0, -8.0],
];
const spawns = rawSpawns
  .map(([x, z]) => ({ x, y: groundHeightAt(colliders, x, z), z }))
  .filter((s) => isSpawnClear(colliders, s.x, s.y, s.z))
  .map((s) => ({ ...s, yaw: findSpawnYaw(colliders, s.x, s.y, s.z) }));

function groundHeightAt(list, x, z) {
  let h = 0;
  for (const c of list) {
    if (!c.solid) continue;
    if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ && c.maxY < 4.5) {
      h = Math.max(h, c.maxY);
    }
  }
  return h;
}

function isSpawnClear(list, x, y, z) {
  const r = 0.55;
  for (const c of list) {
    if (!c.solid) continue;
    if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r &&
      c.maxY > y + 0.2 && c.minY < y + 1.7) return false;
  }
  return true;
}

// Pick a facing direction that looks into open space (prefer the arena centre).
function findSpawnYaw(list, x, y, z) {
  const eyeY = y + 1.55;
  const test = (yaw) => {
    const dx = -Math.sin(yaw);
    const dz = -Math.cos(yaw);
    let best = 9;
    for (const c of list) {
      if (!c.solid) continue;
      const t = rayBoxLocal(x, eyeY, z, dx, 0, dz, c, best);
      if (t < best) best = t;
    }
    return best;
  };
  const toCenter = Math.atan2(-(0 - x), -(0 - z));
  if (test(toCenter) >= 7) return toCenter;
  let bestYaw = toCenter, bestDist = -1;
  for (let i = 0; i < 16; i++) {
    const yaw = (i / 16) * Math.PI * 2;
    const d = test(yaw);
    if (d > bestDist) { bestDist = d; bestYaw = yaw; }
  }
  return bestYaw;
}

function rayBoxLocal(ox, oy, oz, dx, dy, dz, b, maxT) {
  let tmin = 0, tmax = maxT;
  const axes = [[ox, dx, b.minX, b.maxX], [oy, dy, b.minY, b.maxY], [oz, dz, b.minZ, b.maxZ]];
  for (const [o, d, mn, mx] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < mn || o > mx) return Infinity;
    } else {
      const inv = 1 / d;
      let t1 = (mn - o) * inv, t2 = (mx - o) * inv;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin > 0 ? tmin : Infinity;
}

function addCrate(x, y, z, s, mat = 'crate') {
  B(x, y, z, s, s, s, mat);
  D('cratetrim', x, y + s, z, s * 0.92, 0.055, s * 0.92);
}

function addContainer(x, y, z, w, h, d, color) {
  B(x, y, z, w, h, d, 'container_' + color);
  // corner posts slightly wider than the body for a crisp silhouette
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    D('containerpost', x + sx * (w / 2 - 0.09), y + h / 2, z + sz * (d / 2 - 0.09), 0.2, h, 0.2, { color });
  }
  D('neon', x, y + 0.12, z + d / 2 + 0.02, w * 0.5, 0.05, 0.05, { color: color === 'orange' ? 0xff7a2a : 0x2cd8ff });
}

export const MAP = {
  name: 'DEPOT 07',
  half: HALF,
  wallHeight: WALL_H,
  colliders,
  decor,
  lights,
  spawns: spawns.length ? spawns : rawSpawns.map(([x, z]) => ({ x, y: 0, z })),
  ambient: {
    sky: 0x1a2335,
    ground: 0x0a0c12,
    fog: 0x0c1420,
    fogDensity: 0.021,
  },
};

export function spawnPointFor(index = 0) {
  const s = MAP.spawns[Math.abs(index) % MAP.spawns.length];
  return { x: s.x, y: s.y + 0.02, z: s.z, yaw: s.yaw ?? 0 };
}

export default MAP;
