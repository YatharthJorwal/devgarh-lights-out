// The floor plan: the single source of truth for walls, doors, windows and gameplay anchors.
// Units are metres. +x is east, +z is south, y is up, the floor is y=0. One storey.
export const WALL_T = 0.2;            // wall thickness, centred on the grid line
export const DOOR_H = 2.1;

// rect = [x0, z0, x1, z1] on wall centre lines; h = ceiling height
export const rooms = {
  corridorN:  { name: 'North corridor',     rect: [8, 8, 36, 11],   h: 3.1, corridor: true },
  corridorS:  { name: 'South corridor',     rect: [8, 20, 36, 23],  h: 3.1, corridor: true },
  corridorW:  { name: 'West corridor',      rect: [8, 11, 11, 20],  h: 3.1, corridor: true },
  corridorE:  { name: 'East corridor',      rect: [33, 11, 36, 20], h: 3.1, corridor: true },
  lobby:      { name: 'Entrance hall',      rect: [17, 23, 27, 31], h: 4.2 },
  reception:  { name: 'Reception',          rect: [11, 23, 17, 29], h: 3.1 },
  pharmacy:   { name: 'Dispensary',         rect: [27, 23, 33, 29], h: 3.1 },
  wardA:      { name: 'Ward A',             rect: [0, 6, 8, 20],    h: 3.6 },
  washroom:   { name: 'Washroom',           rect: [0, 20, 8, 26],   h: 3.0 },
  childrens:  { name: "Children's ward",    rect: [36, 6, 44, 16],  h: 3.6 },
  xray:       { name: 'X-ray room',         rect: [36, 16, 44, 23], h: 3.1 },
  generator:  { name: 'Generator room',     rect: [8, 0, 16, 8],    h: 3.4 },
  laundry:    { name: 'Laundry',            rect: [16, 0, 24, 8],   h: 3.2 },
  office:     { name: "Matron's office",    rect: [24, 0, 29, 8],   h: 3.1 },
  morgue:     { name: 'Mortuary',           rect: [29, 0, 36, 8],   h: 3.0 },
  theatre:    { name: 'Operating theatre',  rect: [11, 11, 19, 20], h: 3.6 },
  records:    { name: 'Records room',       rect: [19, 11, 25, 20], h: 3.1 },
  hydro:      { name: 'Hydrotherapy',       rect: [25, 11, 33, 20], h: 3.4 },
};

// axis 'x': the wall runs along x at z=at. axis 'z': the wall runs along z at x=at. c = centre along the wall, w = width.
// kind: 'single' | 'double' | 'arch' (no door leaf) | 'front' (double, the exit, sealed until the power is back)
export const doors = [
  { id: 'front',       a: 'lobby',     b: null,        axis: 'x', at: 31, c: 22,   w: 2.0, kind: 'front' },
  { id: 'lobby_arch',  a: 'lobby',     b: 'corridorS', axis: 'x', at: 23, c: 22,   w: 3.0, kind: 'arch', h: 2.7 },
  { id: 'recep_lobby', a: 'reception', b: 'lobby',     axis: 'z', at: 17, c: 26,   w: 1.0, kind: 'single' },
  { id: 'recep_hall',  a: 'reception', b: 'corridorS', axis: 'x', at: 23, c: 13,   w: 1.0, kind: 'single' },
  { id: 'pharmacy',    a: 'pharmacy',  b: 'corridorS', axis: 'x', at: 23, c: 30,   w: 1.0, kind: 'single', key: 'dispensary_key' },
  { id: 'wardA_n',     a: 'wardA',     b: 'corridorN', axis: 'z', at: 8,  c: 9.5,  w: 1.5, kind: 'double' },
  { id: 'wardA_s',     a: 'wardA',     b: 'corridorW', axis: 'z', at: 8,  c: 18,   w: 1.0, kind: 'single' },
  { id: 'wash_hall',   a: 'washroom',  b: 'corridorS', axis: 'z', at: 8,  c: 21.5, w: 1.0, kind: 'single' },
  { id: 'wash_ward',   a: 'washroom',  b: 'wardA',     axis: 'x', at: 20, c: 4,    w: 1.0, kind: 'single' },
  { id: 'child_n',     a: 'childrens', b: 'corridorN', axis: 'z', at: 36, c: 9.5,  w: 1.5, kind: 'double' },
  { id: 'child_s',     a: 'childrens', b: 'corridorE', axis: 'z', at: 36, c: 14,   w: 1.0, kind: 'single' },
  { id: 'xray_e',      a: 'xray',      b: 'corridorE', axis: 'z', at: 36, c: 18,   w: 1.0, kind: 'single' },
  { id: 'xray_s',      a: 'xray',      b: 'corridorS', axis: 'z', at: 36, c: 21.5, w: 1.0, kind: 'single' },
  { id: 'gen_hall',    a: 'generator', b: 'corridorN', axis: 'x', at: 8,  c: 12,   w: 1.0, kind: 'single' },
  { id: 'gen_laundry', a: 'generator', b: 'laundry',   axis: 'z', at: 16, c: 4,    w: 1.0, kind: 'single' },
  { id: 'laundry',     a: 'laundry',   b: 'corridorN', axis: 'x', at: 8,  c: 20,   w: 1.0, kind: 'single' },
  { id: 'office',      a: 'office',    b: 'corridorN', axis: 'x', at: 8,  c: 26.5, w: 1.0, kind: 'single' },
  { id: 'morgue',      a: 'morgue',    b: 'corridorN', axis: 'x', at: 8,  c: 32.5, w: 1.5, kind: 'double' },
  { id: 'theatre_w',   a: 'theatre',   b: 'corridorW', axis: 'z', at: 11, c: 15.5, w: 1.5, kind: 'double' },
  { id: 'theatre_s',   a: 'theatre',   b: 'corridorS', axis: 'x', at: 20, c: 15,   w: 1.0, kind: 'single' },
  { id: 'records_n',   a: 'records',   b: 'corridorN', axis: 'x', at: 11, c: 22,   w: 1.0, kind: 'single' },
  { id: 'records_s',   a: 'records',   b: 'corridorS', axis: 'x', at: 20, c: 22,   w: 1.0, kind: 'single' },
  { id: 'hydro_e',     a: 'hydro',     b: 'corridorE', axis: 'z', at: 33, c: 15.5, w: 1.0, kind: 'single' },
  { id: 'hydro_n',     a: 'hydro',     b: 'corridorN', axis: 'x', at: 11, c: 29,   w: 1.0, kind: 'single' },
];

// sill = bottom height, h = glass height. Nobody can pass. Rain and lightning show through these.
export const windows = [
  ...[8, 11, 14, 17].map((c, i) => ({ id: 'wA' + i, room: 'wardA', axis: 'z', at: 0, c, w: 1.3, sill: 0.95, h: 1.7 })),
  { id: 'wWash', room: 'washroom', axis: 'z', at: 0, c: 23, w: 1.0, sill: 1.6, h: 0.8 },
  ...[8, 11, 14].map((c, i) => ({ id: 'wC' + i, room: 'childrens', axis: 'z', at: 44, c, w: 1.3, sill: 0.95, h: 1.7 })),
  { id: 'wGen', room: 'generator', axis: 'x', at: 0, c: 12, w: 1.6, sill: 1.9, h: 0.7 },
  ...[18, 22].map((c, i) => ({ id: 'wL' + i, room: 'laundry', axis: 'x', at: 0, c, w: 1.2, sill: 1.1, h: 1.3 })),
  { id: 'wOffice', room: 'office', axis: 'x', at: 0, c: 26.5, w: 1.4, sill: 0.9, h: 1.5 },
  ...[18.7, 25.3].map((c, i) => ({ id: 'wF' + i, room: 'lobby', axis: 'x', at: 31, c, w: 1.2, sill: 0.9, h: 2.2 })),
  { id: 'wRecep', room: 'reception', axis: 'x', at: 29, c: 14, w: 1.4, sill: 0.95, h: 1.4 },
];

// Gameplay anchors. 'surface' = props MUST put a solid surface whose top is at that height under the point (so the item rests on it).
export const anchors = {
  playerStart: { pos: [22, 0, 28.6], yaw: 0 },          // yaw 0 looks towards -z (north, into the building)
  respawn:     { pos: [2.6, 0, 12.5], yaw: -Math.PI / 2 }, // beside bed 13 in Ward A, facing east
  fuseBox:     { room: 'generator', pos: [15.86, 1.45, 1.6], normal: [-1, 0, 0] }, // wall panel on the east wall
  generator:   { room: 'generator', pos: [11, 0, 3.2] },  // the big machine, footprint about 2.4 x 1.2 m
  exit:        { room: 'lobby', pos: [22, 1.2, 30.8] },
  fuses: [
    { id: 'fuse_wardA',     room: 'wardA',     pos: [0.75, 0.62, 18.9], surface: 0.60 }, // bedside locker, south-west corner
    { id: 'fuse_childrens', room: 'childrens', pos: [42.9, 0.52, 7.1],  surface: 0.50 }, // toy chest, north-east corner
    { id: 'fuse_morgue',    room: 'morgue',    pos: [34.4, 0.92, 1.6],  surface: 0.90 }, // on the far slab, beside a covered body
    { id: 'fuse_pharmacy',  room: 'pharmacy',  pos: [31.9, 1.02, 27.8], surface: 1.00 }, // dispensing counter
  ],
  keys: [{ id: 'dispensary_key', room: 'office', pos: [26.6, 0.80, 2.5], surface: 0.78 }], // on the matron's desk
  notes: [                                                                 // text lives in src/story.js
    { id: 'register',  room: 'lobby',     pos: [19.2, 1.08, 26.4], surface: 1.06 }, // admissions register on the front counter
    { id: 'switchlog', room: 'reception', pos: [13.6, 0.79, 27.6], surface: 0.77 }, // telephone log, by the phone
    { id: 'rules',     room: 'corridorS', pos: [16.9, 1.5, 22.88], wall: [0, 0, -1] }, // framed "ward rules" on the south wall
    { id: 'casefile',  room: 'records',   pos: [21.2, 0.79, 15.4], surface: 0.77 },
    { id: 'drawing',   room: 'childrens', pos: [38.2, 0.56, 11.6], surface: 0.54 }, // on a small child's desk
    { id: 'theatre',   room: 'theatre',   pos: [17.6, 0.90, 13.2], surface: 0.88 }, // instrument trolley
    { id: 'diary',     room: 'office',    pos: [25.9, 0.80, 2.4],  surface: 0.78 }, // matron's desk, next to the key
    { id: 'toetag',    room: 'morgue',    pos: [30.6, 0.92, 3.0],  surface: 0.90 },
  ],
  batteries: [
    { id: 'bat1', room: 'reception', pos: [16.2, 0.79, 24.0], surface: 0.77 }, { id: 'bat2', room: 'records', pos: [24.2, 1.02, 18.6], surface: 1.0 },
    { id: 'bat3', room: 'laundry', pos: [23.0, 0.87, 5.6], surface: 0.85 },    { id: 'bat4', room: 'xray', pos: [42.9, 0.79, 21.8], surface: 0.77 },
    { id: 'bat5', room: 'hydro', pos: [26.0, 0.62, 12.2], surface: 0.60 },     { id: 'bat6', room: 'washroom', pos: [1.0, 0.87, 25.2], surface: 0.85 },
    { id: 'bat7', room: 'theatre', pos: [12.0, 0.92, 19.0], surface: 0.90 },   { id: 'bat8', room: 'generator', pos: [9.0, 0.87, 7.2], surface: 0.85 },
  ],
  // Tall steel lockers / cupboards the player can hide in. pos = floor centre against a wall, yaw = direction its door faces (same convention as the player).
  hides: [
    { id: 'hideWardA', room: 'wardA', pos: [7.55, 0, 14.6], yaw: Math.PI / 2 },   { id: 'hideWash', room: 'washroom', pos: [6.4, 0, 25.55], yaw: 0 },
    { id: 'hideGen', room: 'generator', pos: [14.6, 0, 7.55], yaw: 0 },           { id: 'hideLaundry', room: 'laundry', pos: [16.45, 0, 1.4], yaw: -Math.PI / 2 },
    { id: 'hideOffice', room: 'office', pos: [28.55, 0, 5.6], yaw: Math.PI / 2 }, { id: 'hideChild', room: 'childrens', pos: [43.55, 0, 12.5], yaw: Math.PI / 2 },
    { id: 'hideXray', room: 'xray', pos: [40, 0, 16.45], yaw: Math.PI },          { id: 'hideHydro', room: 'hydro', pos: [32.55, 0, 18.8], yaw: Math.PI / 2 },
    { id: 'hideTheatre', room: 'theatre', pos: [18.55, 0, 16.5], yaw: Math.PI / 2 }, { id: 'hideRecords', room: 'records', pos: [19.45, 0, 12.4], yaw: -Math.PI / 2 },
    { id: 'hideRecep', room: 'reception', pos: [11.45, 0, 25.4], yaw: -Math.PI / 2 }, { id: 'hideMorgue', room: 'morgue', pos: [29.45, 0, 6.6], yaw: -Math.PI / 2 },
  ],
  // Points the creature walks between when it has no target.
  patrol: [[9.5, 9.5], [16, 9.5], [22, 9.5], [29, 9.5], [34.5, 9.5], [34.5, 15.5], [34.5, 21.5], [28, 21.5], [22, 21.5], [15, 21.5], [9.5, 21.5], [9.5, 15.5],
    [4, 13], [4, 23], [40, 11], [40, 19.5], [13.5, 5.8], [20, 5], [27, 5.8], [32.5, 5.5], [15, 17.6], [22, 17.8], [29.5, 18.6], [22, 26], [14.5, 25]],
};

/** Room id at a point, or null. */
export function roomAt(x, z) {
  for (const id in rooms) { const r = rooms[id].rect; if (x >= r[0] && x < r[2] && z >= r[1] && z < r[3]) return id; }
  return null;
}

/** Wall runs, computed from the rooms: [{axis, at, from, to, neg, pos, openings:[{type:'door'|'window', id, from, to, bottom, top}]}].
 *  neg/pos = room id (or null for outside) on the lower/higher side of the wall. Corridor-to-corridor joins have no wall. */
export function computeWalls() {
  const edges = new Map(), put = (axis, at, u, neg, pos) => {
    if (neg === pos || (neg && pos && rooms[neg].corridor && rooms[pos].corridor)) return;
    const k = [axis, at, neg, pos].join('|'); (edges.get(k) ?? edges.set(k, { axis, at, neg, pos, us: [] }).get(k)).us.push(u);
  };
  for (let x = 0; x <= 44; x++) for (let z = 0; z < 31; z++) put('z', x, z, roomAt(x - 0.5, z + 0.5), roomAt(x + 0.5, z + 0.5));
  for (let z = 0; z <= 31; z++) for (let x = 0; x < 44; x++) put('x', z, x, roomAt(x + 0.5, z - 0.5), roomAt(x + 0.5, z + 0.5));
  const out = [];
  for (const e of edges.values()) {
    e.us.sort((a, b) => a - b); let s = e.us[0], p = s;
    const push = (from, to) => out.push({ axis: e.axis, at: e.at, from, to, neg: e.neg, pos: e.pos, openings: [
      ...doors.filter(d => d.axis === e.axis && d.at === e.at && d.c > from && d.c < to).map(d => ({ type: 'door', id: d.id, from: d.c - d.w / 2, to: d.c + d.w / 2, bottom: 0, top: d.h ?? DOOR_H })),
      ...windows.filter(w => w.axis === e.axis && w.at === e.at && w.c > from && w.c < to).map(w => ({ type: 'window', id: w.id, from: w.c - w.w / 2, to: w.c + w.w / 2, bottom: w.sill, top: w.sill + w.h })),
    ].sort((a, b) => a.from - b.from) });
    for (const u of e.us.slice(1)) { if (u !== p + 1) { push(s, p + 1); s = u; } p = u; } push(s, p + 1);
  }
  return out;
}

/** Solid wall boxes for collision and sight, with door gaps left open: [{minx, minz, maxx, maxz, h}]. Door leaves add their own collider. */
export function wallColliders() {
  const T = WALL_T / 2, out = [];
  for (const w of computeWalls()) {
    let s = w.from - T; const add = (a, b) => { if (b - a > 0.01) out.push(w.axis === 'x' ? { minx: a, maxx: b, minz: w.at - T, maxz: w.at + T, h: 4 } : { minz: a, maxz: b, minx: w.at - T, maxx: w.at + T, h: 4 }); };
    for (const o of w.openings) if (o.type === 'door') { add(s, o.from); s = o.to; } add(s, w.to + T);
  }
  return out;
}
