// Lightweight navigation graph generated from the shared arena colliders.
// Ground, platform and walkway are stitched together through the staircases so
// bots can chase players across every level of the map.

import { MAP } from './map.js';

const STEP = 1.2;
const LINK = 1.85;
const AGENT_RADIUS = 0.33;
const MAX_SURFACE = 4.6;
const CLEAR_THRESHOLD = 0.56;

export function surfaceHeightAt(colliders, x, z) {
  let h = 0;
  for (const c of colliders) {
    if (!c.solid || c.maxY > MAX_SURFACE) continue;
    if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
      if (c.maxY > h) h = c.maxY;
    }
  }
  return h;
}

export function pointBlocked(colliders, x, y, z, radius = AGENT_RADIUS) {
  for (const c of colliders) {
    if (!c.solid) continue;
    if (x > c.minX - radius && x < c.maxX + radius &&
      z > c.minZ - radius && z < c.maxZ + radius &&
      c.minY < y + 1.5 && c.maxY > y + CLEAR_THRESHOLD) return true;
  }
  return false;
}

function clearPath(a, b, colliders) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(2, Math.ceil(dist / 0.3));
  const lo = Math.min(a.y, b.y) - 0.25;
  const hi = Math.max(a.y, b.y) + 0.75;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a.x + dx * t;
    const z = a.z + dz * t;
    const s = surfaceHeightAt(colliders, x, z);
    if (s < lo || s > hi) return false;
    if (pointBlocked(colliders, x, s, z, AGENT_RADIUS)) return false;
  }
  return true;
}

// Hand placed connectors for the three staircases (grid sampling is too coarse
// to pick up individual 40cm steps).
const STAIR_NODES = [
  // north stairs down from platform
  [0, 1.6, -7.4], [0, 1.2, -8.2], [0, 0.8, -9.0], [0, 0.4, -9.8], [0, 0, -10.9],
  // south stairs
  [0, 1.6, 7.4], [0, 1.2, 8.2], [0, 0.8, 9.0], [0, 0.4, 9.8], [0, 0, 10.9],
  // east walkway stairs
  [18.2, 3.0, 5.4], [18.2, 2.5, 6.2], [18.2, 2.0, 7.0], [18.2, 1.5, 7.8],
  [18.2, 1.0, 8.6], [18.2, 0.5, 9.4], [18.2, 0, 10.6],
];

function buildGraph() {
  const colliders = MAP.colliders;
  const nodes = [];
  const half = MAP.half - 1.6;
  for (let z = -half; z <= half; z += STEP) {
    for (let x = -half; x <= half; x += STEP) {
      const y = surfaceHeightAt(colliders, x, z);
      if (pointBlocked(colliders, x, y, z, AGENT_RADIUS + 0.06)) continue;
      nodes.push({ x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), nbrs: [] });
    }
  }
  for (const [x, y, z] of STAIR_NODES) {
    nodes.push({ x, y, z, nbrs: [] });
  }
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const dx = a.x - b.x, dz = a.z - b.z;
      if (Math.abs(dx) > LINK || Math.abs(dz) > LINK) continue;
      if (Math.hypot(dx, dz) > LINK) continue;
      if (Math.abs(a.y - b.y) > 0.62) continue;
      if (!clearPath(a, b, colliders)) continue;
      a.nbrs.push(j);
      b.nbrs.push(i);
    }
  }

  // Keep only the largest connected component — the actually playable space.
  const seen = new Uint8Array(nodes.length);
  let bestComp = [];
  for (let i = 0; i < nodes.length; i++) {
    if (seen[i]) continue;
    const comp = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const cur = stack.pop();
      comp.push(cur);
      for (const nb of nodes[cur].nbrs) {
        if (!seen[nb]) { seen[nb] = 1; stack.push(nb); }
      }
    }
    if (comp.length > bestComp.length) bestComp = comp;
  }
  const remap = new Map();
  bestComp.forEach((old, i) => remap.set(old, i));
  return bestComp.map((old, i) => {
    const n = nodes[old];
    return {
      id: i, x: n.x, y: n.y, z: n.z,
      nbrs: n.nbrs.filter((id) => remap.has(id)).map((id) => remap.get(id)),
    };
  });
}

export const NAV = buildGraph();
export const NAV_NODES = NAV;

export function nearestNode(p, maxY = Infinity) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < NAV.length; i++) {
    const n = NAV[i];
    if (Math.abs(n.y - (p.y ?? 0)) > maxY) continue;
    const dx = n.x - p.x, dz = n.z - p.z;
    const dy = (n.y - (p.y ?? 0)) * 1.8;
    const d = dx * dx + dz * dz + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

export function findPath(from, to) {
  if (from < 0 || to < 0) return [];
  if (from === to) return [NAV[to]];
  const open = [from];
  const gScore = new Float32Array(NAV.length).fill(Infinity);
  const fScore = new Float32Array(NAV.length).fill(Infinity);
  const came = new Int32Array(NAV.length).fill(-1);
  const inOpen = new Uint8Array(NAV.length);
  const closed = new Uint8Array(NAV.length);
  const goal = NAV[to];
  const h = (i) => Math.hypot(NAV[i].x - goal.x, NAV[i].z - goal.z, (NAV[i].y - goal.y) * 2);
  gScore[from] = 0;
  fScore[from] = h(from);
  inOpen[from] = 1;
  let guard = 0;
  while (open.length && guard++ < 6000) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[bi]]) bi = i;
    const cur = open.splice(bi, 1)[0];
    inOpen[cur] = 0;
    if (cur === to) {
      const path = [];
      let c = cur;
      while (c !== -1) { path.unshift(NAV[c]); c = came[c]; }
      return path;
    }
    closed[cur] = 1;
    for (const nb of NAV[cur].nbrs) {
      if (closed[nb]) continue;
      const step = Math.hypot(NAV[nb].x - NAV[cur].x, NAV[nb].z - NAV[cur].z) + Math.abs(NAV[nb].y - NAV[cur].y) * 2;
      const tentative = gScore[cur] + step;
      if (tentative < gScore[nb]) {
        came[nb] = cur;
        gScore[nb] = tentative;
        fScore[nb] = tentative + h(nb);
        if (!inOpen[nb]) { open.push(nb); inOpen[nb] = 1; }
      }
    }
  }
  return [];
}

export function randomNode(rand = Math.random) {
  return NAV[Math.floor(rand() * NAV.length)];
}
