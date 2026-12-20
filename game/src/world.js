// DAWNLIGHT COURIER — valley world data: 8 villages, 24 sorties, 18 upgrades.
// Every count the HUD and README quote is computed from these tables.
const DCWorld = (() => {
  // The river bends through the valley; villages sit on its banks.
  const riverX = (y) => 2000 + 620 * Math.sin(y / 720) + 180 * Math.sin(y / 310);

  const VILLAGES = [
    { name: 'Emberford',  x: 1660, y: 1050, hue: '#e2703a', houses: 14 },
    { name: 'Ternwick',   x: 2480, y: 1380, hue: '#d95f43', houses: 12 },
    { name: 'Millow',     x: 1420, y: 1830, hue: '#e08a3c', houses: 16 },
    { name: 'Saffronby',  x: 2620, y: 2140, hue: '#c94f38', houses: 13 },
    { name: 'Larkspur',   x: 1580, y: 2560, hue: '#e2703a', houses: 15 },
    { name: 'Bellmarsh',  x: 2520, y: 2920, hue: '#d95f43', houses: 12 },
    { name: 'Quillhaven', x: 1720, y: 3310, hue: '#e08a3c', houses: 17 },
    { name: 'Dawnspire',  x: 2380, y: 3660, hue: '#c94f38', houses: 18 },
  ];

  const MISSION_TYPES = [
    { id: 'rings',   label: 'Ring Run',     verb: 'Thread every sky-ring' },
    { id: 'mail',    label: 'Mail Drop',    verb: 'Drop the mail sack on the beacon' },
    { id: 'landing', label: 'Dawn Landing', verb: 'Thread 3 rings, then land soft' },
  ];

  // 8 villages x 3 mission types = 24 sorties, unlocked in order.
  const SORTIES = [];
  VILLAGES.forEach((v, vi) => {
    MISSION_TYPES.forEach((m, mi) => {
      SORTIES.push({
        index: vi * 3 + mi, village: vi, type: m.id,
        title: `${v.name} ${m.label}`, objective: `${m.verb} over ${v.name}`,
        ringCount: m.id === 'rings' ? 6 + vi : m.id === 'landing' ? 3 : 2,
        par: 75 + vi * 12 + mi * 15,
      });
    });
  });

  // 6 parts x 3 tiers = 18 upgrades; each tier changes a real flight number.
  const PARTS = [
    { id: 'engine', label: 'Engine',  tiers: ['Copper Kettle', 'Brass Comet', 'Sunspindle'] },
    { id: 'wing',   label: 'Wings',   tiers: ['Canvas Duo', 'Spruce Span', 'Albatross Set'] },
    { id: 'tank',   label: 'Fuel Tank', tiers: ['Jerry Can', 'Belly Tank', 'Dawn Reservoir'] },
    { id: 'armor',  label: 'Hull',    tiers: ['Plywood Skin', 'Tin Plating', 'Riveted Shell'] },
    { id: 'rudder', label: 'Rudder',  tiers: ['Barn Door', 'Twin Fins', 'Weather Vane'] },
    { id: 'lamp',   label: 'Lamp',    tiers: ['Oil Lantern', 'Carbide Beam', 'Sunlamp'] },
  ];
  const UPGRADES = [];
  PARTS.forEach((p) => p.tiers.forEach((t, tier) => {
    UPGRADES.push({ part: p.id, partLabel: p.label, tier: tier + 1, name: t, cost: 120 * (tier + 1) });
  }));

  // Deterministic pseudo-random so a sortie's ring course is the same
  // every time it is flown (and identical in the screenshots).
  function seeded(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // Ring course for a sortie: an arc of rings sweeping toward the village,
  // alternating heights so throttle and pitch discipline both matter.
  function ringCourse(sortie) {
    const v = VILLAGES[sortie.village];
    const rnd = seeded(1234 + sortie.index * 977);
    const rings = [];
    const startX = 2000, startY = 820; // just past the home runway
    for (let i = 0; i < sortie.ringCount; i++) {
      const t = (i + 1) / (sortie.ringCount + 0.6);
      const sway = Math.sin(t * Math.PI * (1.6 + sortie.village * 0.22)) * (260 + rnd() * 140);
      rings.push({
        x: startX + (v.x - startX) * t + sway,
        y: startY + (v.y - startY) * t,
        alt: 70 + Math.sin(i * 1.7 + sortie.index) * 34 + rnd() * 18,
        r: 24, lit: false,
      });
    }
    return rings;
  }

  // Houses, trees and landmarks scattered once, deterministically.
  // Houses cluster in two rings around each clock tower (a dense core
  // plus farmsteads), every one with its own size, wall and roof seed
  // so no two villages — and no two houses — read as copies.
  function buildScenery() {
    const rnd = seeded(424242);
    const houses = [], trees = [];
    VILLAGES.forEach((v, vi) => {
      for (let i = 0; i < v.houses; i++) {
        const core = i < v.houses * 0.62;
        const a = rnd() * Math.PI * 2;
        const d = core ? 34 + rnd() * 82 : 120 + rnd() * 130;
        houses.push({ x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d * 0.8,
          w: (core ? 21 : 25) + rnd() * 15, h: 14 + rnd() * 11,
          roof: v.hue, village: vi, seed: rnd(), seed2: rnd() });
      }
      // a ring of garden trees inside each village
      for (let i = 0; i < 7; i++) {
        const a = rnd() * Math.PI * 2, d = 46 + rnd() * 130;
        trees.push({ x: v.x + Math.cos(a) * d, y: v.y + Math.sin(a) * d * 0.8,
          s: 0.8 + rnd() * 0.8, seed: rnd() });
      }
    });
    for (let i = 0; i < 560; i++) {
      const x = 250 + rnd() * 3500, y = 250 + rnd() * 3600;
      if (Math.abs(x - riverX(y)) < 78) continue;
      if (Math.abs(x - 2000) < 105 && y > 300 && y < 1000) continue; // keep runway clear
      trees.push({ x, y, s: 0.65 + rnd() * 1.05, seed: rnd() });
    }
    // poplar avenues along the river banks
    for (let y = 420; y < 3850; y += 95) {
      for (const side of [-1, 1]) {
        if (rnd() < 0.3) continue;
        trees.push({ x: riverX(y) + side * (96 + rnd() * 26), y: y + rnd() * 40,
          s: 0.9 + rnd() * 0.5, seed: 0.72 + rnd() * 0.12 }); // poplar band
      }
    }
    const clouds = [];
    for (let i = 0; i < 30; i++) clouds.push({ x: rnd() * 4000, y: rnd() * 4000, alt: 250 + rnd() * 170, s: 55 + rnd() * 95 });
    return { houses, trees, clouds };
  }

  const RUNWAY = { x: 2000, y0: 380, y1: 920, halfWidth: 26, heading: 0 };
  const WORLD = { size: 4000 };

  return { VILLAGES, MISSION_TYPES, SORTIES, PARTS, UPGRADES, RUNWAY, WORLD,
           riverX, ringCourse, buildScenery, seeded,
           counts: { villages: VILLAGES.length, sorties: SORTIES.length, upgrades: UPGRADES.length } };
})();
if (typeof module !== 'undefined') module.exports = DCWorld;
