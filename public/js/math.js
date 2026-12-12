// Shared terrain, shoreline, wave, pier, and interactive landmarks geometry helpers
// Used by both the Node.js multiplayer server and the Three.js browser client.

export const WORLD_BOUNDS = {
  minX: -62,
  maxX: 62,
  minZ: -48,
  maxZ: 46,
};

export const PIER_BOUNDS = {
  minX: -17.4,
  maxX: -12.6,
  rampStartZ: 9.0,
  deckStartZ: 4.0,
  deckEndZ: -20.0,
  deckY: 1.68,
};

export const COURT_BOUNDS = {
  centerX: 13.0,
  centerZ: 12.0,
  minX: 5.0,
  maxX: 21.0,
  minZ: 7.0,
  maxZ: 17.0,
  netX: 13.0,
  netHeight: 2.35,
  groundY: 1.05,
};

export const LANDMARKS = {
  spawn: { x: 0, z: 14.5 },
  volleyball: { x: 13, z: 12 },
  bonfire: { x: -4, z: 19.5 },
  tikiBar: { x: -19, z: 17.5 },
  pierEnd: { x: -15, z: -18.2 },
  lighthouse: { x: 45, z: -7 },
};

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Z-coordinate of the mean waterline (Y=0) for a given X.
 * Water is z < shoreZ(x), sandy beach is z > shoreZ(x).
 */
export function getShoreZ(x) {
  const cx = clamp(x, -65, 65);
  return 3.0 * Math.cos(cx * 0.042) - 0.0022 * cx * cx;
}

/**
 * Deterministic wave vertical displacement matching the GLSL ocean shader.
 */
export function getWaveHeight(x, z, time) {
  const w1 = Math.sin(x * 0.14 + z * 0.22 + time * 1.45) * 0.16;
  const w2 = Math.cos(x * 0.24 - z * 0.17 + time * 1.15) * 0.10;
  const w3 = Math.sin(z * 0.38 + time * 2.1) * 0.05;
  return w1 + w2 + w3;
}

/**
 * Ground terrain height (excluding wooden pier).
 */
export function getTerrainHeight(x, z) {
  const shoreZ = getShoreZ(x);
  const d = z - shoreZ;

  let h = 0;
  if (d >= 0) {
    // Gentle sandy beach slope rising inland
    h = Math.min(d, 22) * 0.088;
    // Soft sand undulations inland
    const duneMask = smoothstep(5, 20, d) * (1 - smoothstep(26, 40, d) * 0.5);
    h += (Math.sin(x * 0.11) * Math.cos(z * 0.13) * 0.28 + Math.sin(x * 0.05 + z * 0.08) * 0.22) * duneMask;
    // Coastal palm ridge in the far background (z >> shoreZ)
    if (d > 24) {
      h += smoothstep(24, 48, d) * 5.8;
    }
  } else {
    // Seabed gently shelving down into deeper turquoise water
    if (d > -12) {
      h = d * 0.165;
    } else {
      h = -1.98 + Math.max(d + 12, -26) * 0.11;
    }
  }

  // Right headland rocky hill for the Lighthouse
  const dxR = x - 45;
  const dzR = z + 7;
  const headR = 5.6 * Math.exp(-(dxR * dxR + dzR * dzR) / 92);
  h += headR;

  // Left scenic coastal rock formation
  const dxL = x + 46;
  const dzL = z + 4;
  const headL = 3.2 * Math.exp(-(dxL * dxL + dzL * dzL) / 76);
  h += headL;

  // Smooth level pad for the beach volleyball court
  const courtPadX = 1 - smoothstep(7.5, 11.5, Math.abs(x - COURT_BOUNDS.centerX));
  const courtPadZ = 1 - smoothstep(5.0, 8.5, Math.abs(z - COURT_BOUNDS.centerZ));
  const courtBlend = courtPadX * courtPadZ;
  if (courtBlend > 0) {
    h = lerp(h, COURT_BOUNDS.groundY, courtBlend);
  }

  // Smooth level pad around the bonfire camp
  const bonDist = Math.hypot(x - LANDMARKS.bonfire.x, z - LANDMARKS.bonfire.z);
  const bonBlend = 1 - smoothstep(3.5, 7.2, bonDist);
  if (bonBlend > 0) {
    h = lerp(h, 1.48, bonBlend);
  }

  // Smooth level pad around Tiki music bar
  const barDist = Math.hypot(x - LANDMARKS.tikiBar.x, z - LANDMARKS.tikiBar.z);
  const barBlend = 1 - smoothstep(4.2, 8.0, barDist);
  if (barBlend > 0) {
    h = lerp(h, 1.38, barBlend);
  }

  return h;
}

/**
 * Returns deck height if (x, z) is on the wooden pier or its access ramp, else null.
 */
export function getPierHeight(x, z) {
  if (x < PIER_BOUNDS.minX || x > PIER_BOUNDS.maxX) return null;
  if (z <= PIER_BOUNDS.deckStartZ && z >= PIER_BOUNDS.deckEndZ) {
    return PIER_BOUNDS.deckY;
  }
  if (z > PIER_BOUNDS.deckStartZ && z <= PIER_BOUNDS.rampStartZ) {
    const baseTerrain = getTerrainHeight(x, PIER_BOUNDS.rampStartZ);
    const t = (PIER_BOUNDS.rampStartZ - z) / (PIER_BOUNDS.rampStartZ - PIER_BOUNDS.deckStartZ);
    return lerp(baseTerrain, PIER_BOUNDS.deckY, clamp(t, 0, 1));
  }
  return null;
}

/**
 * Walkable surface height (terrain or wooden pier deck).
 */
export function getSurfaceHeight(x, z) {
  const terrain = getTerrainHeight(x, z);
  const pier = getPierHeight(x, z);
  if (pier !== null && pier > terrain - 0.15) {
    return pier;
  }
  return terrain;
}

/**
 * Generates interactive seats (loungers & bonfire logs) shared across world & client.
 */
export function getInteractiveSeats() {
  const seats = [];
  // 6 wooden logs circling the bonfire
  const logCount = 6;
  for (let i = 0; i < logCount; i++) {
    const angle = (i / logCount) * Math.PI * 2 + 0.35;
    const r = 3.25;
    const x = LANDMARKS.bonfire.x + Math.cos(angle) * r;
    const z = LANDMARKS.bonfire.z + Math.sin(angle) * r;
    const rotY = Math.atan2(LANDMARKS.bonfire.x - x, LANDMARKS.bonfire.z - z);
    seats.push({
      id: `log-${i}`,
      kind: 'log',
      label: '坐在篝火圆木上',
      x,
      z,
      y: getTerrainHeight(x, z) + 0.36,
      rotY,
    });
  }

  // 4 striped beach loungers facing the sea
  const loungerCoords = [
    { id: 'lounger-1', x: -7.5, z: 9.2, rotY: Math.PI },
    { id: 'lounger-2', x: -4.8, z: 9.6, rotY: Math.PI - 0.08 },
    { id: 'lounger-3', x: 1.8, z: 9.4, rotY: Math.PI + 0.06 },
    { id: 'lounger-4', x: 24.5, z: 10.5, rotY: Math.PI + 0.18 },
  ];
  for (const lc of loungerCoords) {
    seats.push({
      id: lc.id,
      kind: 'lounger',
      label: '躺在沙滩椅上晒太阳',
      x: lc.x,
      z: lc.z,
      y: getTerrainHeight(lc.x, lc.z) + 0.42,
      rotY: lc.rotY,
    });
  }

  return seats;
}
