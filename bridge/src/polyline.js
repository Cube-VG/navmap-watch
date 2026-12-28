// Lines are flat arrays of whole numbers, [lat*1e5, lon*1e5, ...], as on the watch.

const DEG_M = 1.1132; // metres in 1e-5 degrees of latitude

export function decode(text, out = []) {
  let lat = 0;
  let lon = 0;
  let v = 0;
  let shift = 0;
  let isLon = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i) - 63;
    v |= (c & 31) << shift;
    shift += 5;
    if (c < 32) {
      const d = v & 1 ? ~(v >> 1) : v >> 1;
      if (isLon) out.push((lon += d));
      else out.push((lat += d));
      isLon = !isLon;
      v = 0;
      shift = 0;
    }
  }
  return out;
}

/** The text the watch reads back, the same as route_encode in tools/navcodec.py. */
export function encode(flat) {
  const out = [];
  let lat = 0;
  let lon = 0;
  const put = (d) => {
    let z = d < 0 ? ~(d << 1) : d << 1;
    while (z >= 32) {
      out.push((32 | (z & 31)) + 63);
      z >>= 5;
    }
    out.push(z + 63);
  };
  for (let i = 0; i + 1 < flat.length; i += 2) {
    put(flat[i] - lat);
    put(flat[i + 1] - lon);
    lat = flat[i];
    lon = flat[i + 1];
  }
  return String.fromCharCode(...out);
}

/** Metres along the line to each point. */
export function lengths(flat) {
  const along = new Array(flat.length / 2);
  if (along.length === 0) return along;
  along[0] = 0;
  for (let i = 1; i < along.length; i++) {
    const c = Math.cos((flat[2 * i] / 1e5) * (Math.PI / 180));
    const dy = flat[2 * i] - flat[2 * i - 2];
    const dx = (flat[2 * i + 1] - flat[2 * i - 1]) * c;
    along[i] = along[i - 1] + Math.sqrt(dx * dx + dy * dy) * DEG_M;
  }
  return along;
}

/** The place on the line closest to a position: the point its segment starts at, metres along, metres off. */
export function nearest(flat, along, lat5, lon5) {
  const c = Math.cos((lat5 / 1e5) * (Math.PI / 180));
  let best = { index: 0, along: 0, off: Infinity };
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const ax = (flat[i + 1] - lon5) * c;
    const ay = flat[i] - lat5;
    const dx = (flat[i + 3] - flat[i + 1]) * c;
    const dy = flat[i + 2] - flat[i];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy) * DEG_M;
    if (off < best.off) {
      const k = i / 2;
      best = { index: k, along: along[k] + t * (along[k + 1] - along[k]), off };
    }
  }
  return best;
}

/** The points of first..last to keep so the line moves by less than tolM. Douglas-Peucker, without recursion. */
export function thin(flat, first, last, tolM, keep) {
  keep.add(first);
  keep.add(last);
  const tol = tolM / DEG_M;
  const todo = [first, last];
  while (todo.length) {
    const b = todo.pop();
    const a = todo.pop();
    if (b - a < 2) continue;
    const c = Math.cos((flat[2 * a] / 1e5) * (Math.PI / 180));
    const dx = (flat[2 * b + 1] - flat[2 * a + 1]) * c;
    const dy = flat[2 * b] - flat[2 * a];
    const len2 = dx * dx + dy * dy;
    let worst = tol * tol;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (flat[2 * i + 1] - flat[2 * a + 1]) * c;
      const py = flat[2 * i] - flat[2 * a];
      const t = len2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / len2)) : 0;
      const ex = px - t * dx;
      const ey = py - t * dy;
      const d2 = ex * ex + ey * ey;
      if (d2 > worst) {
        worst = d2;
        at = i;
      }
    }
    if (at >= 0) {
      keep.add(at);
      todo.push(a, at, at, b);
    }
  }
}
