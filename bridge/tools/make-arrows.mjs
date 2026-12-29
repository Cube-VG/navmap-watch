// Draws the turn arrows and writes src/arrows.js, in the watch's format (tools/navcodec.py, "A": 48x48 as runs of
// rows). Run it after changing a shape: node tools/make-arrows.mjs [--show]
import { writeFileSync } from "node:fs";

const SIZE = 48;
const HALF_W = 4; // half the stroke

// A path to stroke, and the way its head points at the end. Right-hand shapes; the left ones are mirrored.
const arc = (cx, cy, r, from, to, n = 24) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  });
const RIGHT = {
  STRAIGHT: { path: [[24, 45], [24, 16]] },
  TURN: { path: [[14, 45], [14, 22], [32, 22]] },
  SLIGHT: { path: [[17, 45], [17, 29], [31, 15]] },
  SHARP: { path: [[14, 45], [14, 12], [31, 29]] },
  UTURN: { path: [[12, 45], [12, 17], ...arc(22, 17, 10, -90, 90), [32, 31]] },
  FORK: { path: [[24, 45], [24, 31], [35, 15]], thin: [[24, 31], [13, 10]] },
  RAMP: { path: [[14, 45], [14, 34], [31, 17]], thin: [[14, 34], [14, 5]] },
  // Countries that drive on the right go round anticlockwise; ROUNDABOUT_LEFT is the mirror.
  ROUNDABOUT: { path: [[20, 46], [20, 36], ...arc(20, 24, 11, 180, 90), [35, 24]], thin: arc(20, 24, 11, 90, -180) },
  MERGE: { path: [[12, 45], [24, 30], [24, 16]], thin: [[36, 45], [24, 30]] },
};

const toSegment = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};
const near = (x, y, path, w) => path.some((p, i) => i > 0 && toSegment(x, y, path[i - 1], p) <= w);

function filled({ path, thin }, x, y) {
  if (near(x, y, path, HALF_W) || (thin && near(x, y, thin, 1.6))) return true;
  const [ax, ay] = path.at(-2);
  const [bx, by] = path.at(-1);
  const len = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  const along = (x - bx) * ux + (y - by) * uy;
  const across = Math.abs((x - bx) * uy - (y - by) * ux);
  return along >= -1 && along <= 13 && across <= (13 - along) * 0.95; // the head
}
const pin = (x, y) => {
  const r = Math.hypot(x - 24, y - 17);
  return r > 5 && (r <= 13 || (y > 20 && y < 45 && Math.abs(x - 24) < ((45 - y) * 12) / 25));
};
const ferry = (x, y) => (y > 28 && y < 38 && x > 6 + (y - 28) && x < 42 - (y - 28)) || (y > 14 && y <= 26 && x > 15 && x < 33) || (y > 41 && y < 45 && x > 6 && x < 42);

const shapes = { STRAIGHT: (x, y) => filled(RIGHT.STRAIGHT, x, y), MERGE: (x, y) => filled(RIGHT.MERGE, x, y), ARRIVE: pin, FERRY: ferry };
for (const name of ["TURN", "SLIGHT", "SHARP", "UTURN", "FORK", "RAMP", "ROUNDABOUT"]) {
  shapes[`${name}_RIGHT`] = (x, y) => filled(RIGHT[name], x, y);
  shapes[`${name}_LEFT`] = (x, y) => filled(RIGHT[name], SIZE - x, y);
}

function encode(shape) {
  const rows = [];
  for (let y = 0; y < SIZE; y++) {
    const runs = [];
    let start = -1;
    for (let x = 0; x <= SIZE; x++) {
      const on = x < SIZE && shape(x + 0.5, y + 0.5);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        runs.push(start, x);
        start = -1;
      }
    }
    rows.push(runs);
  }
  const out = [];
  for (let r = 0; r < SIZE; ) {
    let n = 1;
    while (r + n < SIZE && String(rows[r + n]) === String(rows[r])) n++;
    out.push(n, rows[r].length / 2, ...rows[r]);
    r += n;
  }
  return String.fromCharCode(...out.map((v) => v + 63));
}

const names = Object.keys(shapes).sort();
if (process.argv.includes("--show")) {
  for (const n of names) {
    console.log(n);
    for (let y = 0; y < SIZE; y += 2) console.log(Array.from({ length: SIZE }, (_, x) => (shapes[n](x + 0.5, y + 1) ? "#" : ".")).join(""));
  }
}
const table = names.map((n) => `  ${n}: ${JSON.stringify(encode(shapes[n]))},`).join("\n");
// The watch app has the same shapes built in, so they don't go over Bluetooth with every trip.
writeFileSync(new URL("../../watch/resources/arrows/arrows.json", import.meta.url), `${JSON.stringify(Object.fromEntries(names.map((n) => [n, encode(shapes[n])])), null, 1)}\n`);
writeFileSync(
  new URL("../src/arrows.js", import.meta.url),
  `// Made by tools/make-arrows.mjs; change the shapes there.

// Sent by a watch that has these shapes built in. Add one to it (and to NavLink's ARROW_SET) when they change: an older
// watch then gets them with the trip again.
export const ARROW_SET = 1;

export const ARROWS = {
${table}
};

/** The arrow for one of Google's maneuvers. */
export function arrowFor(maneuver) {
  const name = maneuver.replace(/^TURN_(SLIGHT|SHARP)_/, "$1_").replace("FERRY_TRAIN", "FERRY");
  return name in ARROWS ? name : "STRAIGHT";
}
`,
);
