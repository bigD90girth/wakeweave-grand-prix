// cups.js — the catalogue: 4 cups (50/100/150/200cc), 16 drivers, 12 circuits with
// 8 named corners each. Pure data, no DOM, so tests and menus read the same truth.

export const CUPS = [
  { id: 'lantern', name: 'Lantern Cup', cc: 50,  aiSpeed: 0.80, aiDrift: 0.25, aiItem: 0.25, topKmh: 132, colour: '#ffd23f', blurb: 'Gentle pack. Learn the wake.' },
  { id: 'harbour', name: 'Harbour Cup', cc: 100, aiSpeed: 0.88, aiDrift: 0.5,  aiItem: 0.5,  topKmh: 152, colour: '#39c2d7', blurb: 'Rivals drift and defend lines.' },
  { id: 'ember',   name: 'Ember Cup',   cc: 150, aiSpeed: 0.95, aiDrift: 0.8,  aiItem: 0.8,  topKmh: 172, colour: '#ff7a3c', blurb: 'Fast pack, items fly early.' },
  { id: 'comet',   name: 'Comet Cup',   cc: 200, aiSpeed: 1.02, aiDrift: 1.0,  aiItem: 1.0,  topKmh: 196, colour: '#ff4fd8', blurb: 'Everything at full tilt.' },
];

// 16 drivers: one strong colour + one silhouette each (spoiler / fin / antenna /
// canopy / twin-stack), so the pack reads apart at a glance.
export const DRIVERS = [
  { name: 'You',      body: '#ffcf3f', trim: '#1d4ed8', helmet: '#ffcf3f', suit: '#1d4ed8', shape: 'spoiler', skill: 1 },
  { name: 'Mira',     body: '#e63946', trim: '#ffffff', helmet: '#ffffff', suit: '#e63946', shape: 'fin',     skill: 0.99 },
  { name: 'Tobin',    body: '#2a9d8f', trim: '#f4f1de', helmet: '#f4f1de', suit: '#264653', shape: 'antenna', skill: 0.97 },
  { name: 'Sable',    body: '#3a0ca3', trim: '#4cc9f0', helmet: '#4cc9f0', suit: '#3a0ca3', shape: 'canopy',  skill: 0.98 },
  { name: 'Pico',     body: '#f77f00', trim: '#003049', helmet: '#fcbf49', suit: '#003049', shape: 'stacks',  skill: 0.95 },
  { name: 'Wren',     body: '#80b918', trim: '#ffff3f', helmet: '#ffff3f', suit: '#2b9348', shape: 'spoiler', skill: 0.94 },
  { name: 'Odo',      body: '#9d4edd', trim: '#ffea00', helmet: '#ffea00', suit: '#5a189a', shape: 'fin',     skill: 0.96 },
  { name: 'Fern',     body: '#06d6a0', trim: '#073b4c', helmet: '#073b4c', suit: '#06d6a0', shape: 'antenna', skill: 0.93 },
  { name: 'Kaito',    body: '#118ab2', trim: '#ffd166', helmet: '#ffd166', suit: '#073b4c', shape: 'canopy',  skill: 0.97 },
  { name: 'Bibi',     body: '#ef476f', trim: '#ffffff', helmet: '#ffffff', suit: '#ef476f', shape: 'spoiler', skill: 0.92 },
  { name: 'Rocco',    body: '#6a4c93', trim: '#f9c74f', helmet: '#f9c74f', suit: '#22223b', shape: 'stacks',  skill: 0.95 },
  { name: 'Alba',     body: '#f1fa8c', trim: '#e63946', helmet: '#e63946', suit: '#f4f1de', shape: 'fin',     skill: 0.91 },
  { name: 'Nils',     body: '#457b9d', trim: '#f1faee', helmet: '#f1faee', suit: '#1d3557', shape: 'antenna', skill: 0.94 },
  { name: 'Zola',     body: '#bc4749', trim: '#386641', helmet: '#a7c957', suit: '#386641', shape: 'canopy',  skill: 0.93 },
  { name: 'Emrys',    body: '#00b4d8', trim: '#03045e', helmet: '#caf0f8', suit: '#0077b6', shape: 'spoiler', skill: 0.96 },
  { name: 'Tova',     body: '#fb8500', trim: '#023047', helmet: '#ffb703', suit: '#023047', shape: 'stacks',  skill: 0.90 },
];

// A circuit layout is a list of sections: [segments, curve, hill]. Curve sign picks
// the turn direction; hill is the total rise over the section. track.js eases in and
// out of every section, so the same spec drives both directions of travel.
const L = (rows) => rows;
export const CIRCUITS = [
  { id: 'lantern-bay', name: 'Lantern Bay', cup: 0, scenery: 'palms', sun: 'day',
    sky: ['#2f7fe0', '#bfe8ff'], hills: '#3d7a52', ground: ['#57b25e', '#4aa854'], road: ['#5a5f6e', '#535866'], kerb: ['#e63946', '#f8f9fa'], fog: '#bfe8ff', accent: '#ffd23f',
    layout: L([[26,0,0],[22,2,300],[18,0,0],[24,-3,600],[20,0,-400],[26,4,0],[18,0,200],[22,-2,-300],[24,0,0],[20,5,500],[22,0,-500],[26,-4,0],[20,0,0],[18,3,300],[24,0,-300],[22,-5,0],[20,0,0],[26,2,-200]]) },
  { id: 'pinewood', name: 'Pinewood Descent', cup: 0, scenery: 'pines', sun: 'day',
    sky: ['#3a86c8', '#d6f0e8'], hills: '#2d5a3d', ground: ['#3f7d4a', '#36703f'], road: ['#565a66', '#4e525e'], kerb: ['#e63946', '#f8f9fa'], fog: '#d6f0e8', accent: '#80b918',
    layout: L([[24,0,600],[20,3,-800],[18,-4,0],[22,0,-600],[20,5,400],[18,0,0],[24,-5,-400],[20,2,600],[18,0,0],[22,-3,-700],[20,4,0],[18,0,500],[24,-2,-500],[20,0,0],[22,6,300],[18,-6,-300],[24,0,0],[20,1,200]]) },
  { id: 'dune-market', name: 'Dune Market', cup: 0, scenery: 'cactus', sun: 'day',
    sky: ['#3d9be9', '#ffe9c4'], hills: '#d9a05b', ground: ['#e8c07a', '#dfb56a'], road: ['#6e6259', '#655a51'], kerb: ['#2a9d8f', '#f8f9fa'], fog: '#ffe9c4', accent: '#f77f00',
    layout: L([[28,0,0],[20,2,500],[24,-2,0],[18,0,-300],[22,4,700],[20,0,0],[18,-5,-500],[24,0,300],[20,3,0],[22,0,-600],[18,-3,400],[24,5,0],[20,0,0],[22,-4,600],[18,0,-400],[26,2,0],[20,-2,200],[22,0,-200]]) },
  { id: 'harbour-lights', name: 'Harbour Lights', cup: 1, scenery: 'lamps', sun: 'dusk',
    sky: ['#35507e', '#ffb37a'], hills: '#2c4460', ground: ['#3e6b5e', '#366052'], road: ['#4a4f63', '#43485a'], kerb: ['#ffd23f', '#22223b'], fog: '#f7b98a', accent: '#39c2d7',
    layout: L([[24,0,0],[22,-3,400],[18,0,0],[20,4,-200],[24,0,600],[18,-5,0],[22,0,-600],[20,3,300],[18,0,0],[24,-4,500],[20,0,-500],[22,5,0],[18,0,200],[24,-2,-200],[20,0,0],[22,6,400],[18,-6,-400],[24,0,0]]) },
  { id: 'bamboo-cut', name: 'Bamboo Cut', cup: 1, scenery: 'bamboo', sun: 'day',
    sky: ['#4aa3df', '#e2f7d9'], hills: '#3f7a44', ground: ['#5da85c', '#519a50'], road: ['#5d5a52', '#545149'], kerb: ['#e63946', '#f8f9fa'], fog: '#e2f7d9', accent: '#06d6a0',
    layout: L([[22,0,300],[18,5,0],[20,-5,500],[18,0,-800],[22,4,0],[18,-4,600],[20,0,0],[22,6,-400],[18,0,400],[20,-6,0],[22,3,-300],[18,0,300],[20,-3,0],[22,5,500],[18,0,-500],[20,-2,0],[22,0,200],[20,2,-200]]) },
  { id: 'cinder-ridge', name: 'Cinder Ridge', cup: 1, scenery: 'rocks', sun: 'dusk',
    sky: ['#5b3a6e', '#ff9e6e'], hills: '#4a3049', ground: ['#7a5a4a', '#6e5142'], road: ['#4c4653', '#443f4b'], kerb: ['#ff7a3c', '#f8f9fa'], fog: '#e88a6e', accent: '#ff7a3c',
    layout: L([[24,0,800],[20,3,0],[18,-3,-600],[22,0,400],[20,6,0],[18,0,-800],[24,-4,600],[20,0,0],[18,4,-400],[22,-6,400],[20,0,0],[18,5,-600],[24,0,800],[20,-5,0],[18,0,-400],[22,2,400],[20,0,0],[24,-2,-200]]) },
  { id: 'frostbite-falls', name: 'Frostbite Falls', cup: 2, scenery: 'snowpines', sun: 'day',
    sky: ['#7db8e8', '#eef7ff'], hills: '#a8c8e0', ground: ['#e8f2fa', '#dbeaf6'], road: ['#5a6474', '#525c6a'], kerb: ['#118ab2', '#f8f9fa'], fog: '#eef7ff', accent: '#4cc9f0',
    layout: L([[24,0,500],[20,-4,0],[18,4,-500],[22,0,700],[20,5,0],[18,0,-700],[24,-6,300],[20,0,0],[18,3,-300],[22,-3,600],[20,0,-600],[18,6,0],[24,0,400],[20,-5,-400],[18,0,0],[22,2,500],[20,-2,-500],[24,0,0]]) },
  { id: 'neon-alley', name: 'Neon Alley GP', cup: 2, scenery: 'signs', sun: 'night',
    sky: ['#141033', '#3d2b6e'], hills: '#241a4a', ground: ['#2c2450', '#262040'], road: ['#3c3f55', '#35384c'], kerb: ['#ff4fd8', '#4cc9f0'], fog: '#3d2b6e', accent: '#ff4fd8',
    layout: L([[22,0,0],[18,6,300],[20,-6,0],[18,0,-300],[22,4,500],[18,-4,0],[20,0,-500],[22,7,0],[18,0,400],[20,-7,-400],[22,3,0],[18,0,300],[20,-3,-300],[22,5,0],[18,0,0],[20,-5,400],[22,0,-400],[20,2,0]]) },
  { id: 'cloudstep', name: 'Cloudstep Causeway', cup: 2, scenery: 'balloons', sun: 'day',
    sky: ['#4f9be0', '#ffe3f2'], hills: '#7aa8d8', ground: ['#8fd0a8', '#7fc498'], road: ['#62677a', '#585d6e'], kerb: ['#ff4fd8', '#f8f9fa'], fog: '#ffe3f2', accent: '#ff8fab',
    layout: L([[26,0,900],[20,2,0],[18,-2,-600],[24,0,600],[20,4,0],[18,0,-900],[24,-4,900],[20,0,0],[18,5,-500],[22,-5,500],[20,0,0],[18,3,700],[24,0,-700],[20,-3,0],[18,0,500],[22,6,-500],[20,0,0],[24,-1,300]]) },
  { id: 'ember-crucible', name: 'Ember Crucible', cup: 3, scenery: 'rocks', sun: 'night',
    sky: ['#2b0f1e', '#8a2b3a'], hills: '#3a1626', ground: ['#4a2c30', '#40262a'], road: ['#40383e', '#383136'], kerb: ['#ff7a3c', '#ffd23f'], fog: '#6e2434', accent: '#ffd23f',
    layout: L([[22,0,600],[18,6,0],[20,-6,-600],[18,0,600],[22,5,0],[18,-5,-600],[20,0,800],[22,7,0],[18,0,-800],[20,-7,400],[22,4,0],[18,0,-400],[20,-4,600],[22,6,0],[18,0,-600],[20,-3,0],[22,0,400],[20,3,-400]]) },
  { id: 'starlight-reef', name: 'Starlight Reef', cup: 3, scenery: 'palms', sun: 'night',
    sky: ['#0d1b4c', '#2b5ea8'], hills: '#16305e', ground: ['#1e5a6e', '#1a4f60'], road: ['#454a63', '#3e4358'], kerb: ['#4cc9f0', '#f8f9fa'], fog: '#2b5ea8', accent: '#4cc9f0',
    layout: L([[24,0,0],[20,-3,500],[18,3,0],[22,0,-500],[20,6,700],[18,0,0],[24,-6,-700],[20,2,300],[18,0,-300],[22,-4,0],[20,0,600],[18,5,-600],[24,0,0],[20,-5,500],[18,0,-500],[22,4,0],[20,0,200],[24,-2,-200]]) },
  { id: 'comet-summit', name: 'Comet Summit', cup: 3, scenery: 'snowpines', sun: 'dusk',
    sky: ['#3a2b6e', '#ff8fab'], hills: '#4a3a7a', ground: ['#c8d8ee', '#b8cce4'], road: ['#4e5468', '#464c5e'], kerb: ['#ff4fd8', '#f8f9fa'], fog: '#c86e9e', accent: '#ff4fd8',
    layout: L([[24,0,1000],[18,4,0],[20,-4,-700],[18,0,700],[22,6,0],[18,-6,-700],[20,0,900],[22,7,0],[18,0,-900],[20,-7,500],[22,5,0],[18,0,-500],[20,-5,800],[22,3,0],[18,0,-800],[20,-3,400],[22,0,0],[24,1,-300]]) },
];

// 96 named corners: 8 per circuit, signposted in-world. Names are authored per
// circuit theme so a board reads like a place, not a number.
const CORNER_WORDS = [
  ['Lantern', 'Anchor', 'Gullwing', 'Tidepool', 'Harbourmaster', 'Sailcloth', 'Beacon', 'Saltmarsh'],
  ['Fallen Pine', 'Sap', 'Rootstep', 'Mossback', 'Squirrel', 'Timberline', 'Fern Gully', 'Old Stump'],
  ['Mirage', 'Caravan', 'Spice Stall', 'Dune Crest', 'Wellhead', 'Sandpiper', 'Clay Oven', 'Oasis'],
  ['Foghorn', 'Dry Dock', 'Lighthouse', 'Net Loft', 'Breakwater', 'Tidegate', 'Gantry', 'Mooring'],
  ['Bamboo Gate', 'Panda', 'Stream Crossing', 'Leaf Fall', 'Stone Lantern', 'Tea House', 'Koi Pond', 'Wind Chime'],
  ['Ashfall', 'Basalt', 'Ember Vent', 'Scoria', 'Lava Tube', 'Cinder Cone', 'Sulphur', 'Obsidian'],
  ['Icicle', 'Frozen Falls', 'Snowdrift', 'Aurora', 'Pine Shadow', 'Ice Bridge', 'Whiteout', 'Meltwater'],
  ['Ramen Alley', 'Arcade', 'Billboard', 'Subway Mouth', 'Rooftop', 'Vending Row', 'Crosswalk', 'Taxi Rank'],
  ['Cumulus', 'Rainbow', 'Kite String', 'Balloon', 'Updraft', 'Cloudbreak', 'Sunshower', 'Zephyr'],
  ['Crucible', 'Slag Heap', 'Forge Door', 'Bellows', 'Ingot', 'Quench', 'Anvil', 'Spark Shower'],
  ['Coral Head', 'Anemone', 'Moonrise', 'Starfish', 'Lagoon', 'Pearl', 'Breaker', 'Lighthouse'],
  ['Summit', 'Cornice', 'Avalanche', 'Icefall', 'Ridge Line', 'Base Camp', 'White Peak', 'Comet Tail'],
];
const CORNER_KINDS = ['Hairpin', 'Sweeper', 'Kink', 'Bend', 'Chicane', 'Curve', 'Elbow', 'Sweep'];
export const CORNERS = CIRCUITS.map((c, i) =>
  CORNER_WORDS[i].map((w, j) => `${w} ${CORNER_KINDS[(i + j) % CORNER_KINDS.length]}`));

// Honest counts, derived from the data above so the subtitle can never drift.
export const COUNTS = {
  circuits: CIRCUITS.length,
  layouts: CIRCUITS.length * 2,
  drivers: DRIVERS.length,
  corners: CORNERS.reduce((n, c) => n + c.length, 0),
  cups: CUPS.length,
  shortcuts: CIRCUITS.length * 3, // Gust Cut + Wake Gate + Rail Ledge each
  items: 12, // items.js ITEMS — a test pins the two together
};
