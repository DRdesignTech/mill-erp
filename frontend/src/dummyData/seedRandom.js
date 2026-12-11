// Deterministic seeded PRNG (Mulberry32) so every reload produces identical demo data
export function createSeededRng(seed = 20261204) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

export function seededPick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function dateDaysAgo(daysAgo, baseIso = '2026-12-04') {
  const base = new Date(`${baseIso}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() - daysAgo);
  return base.toISOString().slice(0, 10);
}
