// What Google Maps shares, read into a destination. A port of ShareParser.kt.

const LAT_LNG = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
const PLACE_PIN = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g;
const ROUTE_PIN = /!1d(-?\d+(?:\.\d+)?)!2d(-?\d+(?:\.\d+)?)/g;

const clean = (s) => String(s ?? "").replace(/[​-‏‪-‮⁦-⁩]/g, "").trim();
const unescape = (s) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
};

/** "Joe's Pizza\n1435 Broadway\nhttps://maps.app.goo.gl/abc" -> its link and name. */
export function readShare(text) {
  const lines = String(text ?? "").slice(0, 4000).split("\n").map(clean).filter(Boolean);
  const url = lines.map((l) => l.match(/https?:\/\/\S+/)?.[0]).find(Boolean)?.replace(/[.,)]+$/, "") ?? null;
  const words = lines.map((l) => l.replace(/https?:\/\/\S+/, "").trim()).filter(Boolean);
  return { url, name: words[0] ?? null, words };
}

export function isShortLink(url) {
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  return host === "goo.gl" || host.endsWith(".goo.gl") || host === "g.co" || host === "share.google";
}

export function isGoogleLink(url) {
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  return isShortLink(url) || /^(www|maps|consent)\.google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);
}

const point = (lat, lng, name) => ({ lat: Number(lat), lng: Number(lng), name: name ?? null });

function pointOrAddress(value, name) {
  const m = value.match(LAT_LNG);
  if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) return point(m[1], m[2], name);
  return { address: value, name: name ?? value };
}

/** {lat, lng, name}, {placeId, name} or {address, name}; null when the link names no place. */
export function destination(url, name = null) {
  if (!URL.canParse(url)) return null;
  const uri = new URL(url);
  const path = uri.pathname;
  const parts = path.split("/").filter(Boolean).map(unescape);
  const query = uri.searchParams;
  const dir = parts.indexOf("dir");
  const stops = dir < 0 ? [] : parts.slice(dir + 1).filter((s) => !/^(@|data=|am=)/.test(s));
  // A directions link's last stop names the destination, unless it's coordinates.
  const stop = stops.at(-1);
  const label = stop && !LAT_LNG.test(stop) ? stop : name;
  const place = parts[parts.indexOf("place") + 1];
  const placeName = parts.includes("place") && place && !/^(@|data=)/.test(place) ? place : null;

  const pin = [...path.matchAll(PLACE_PIN)].at(-1);
  if (pin) return point(pin[1], pin[2], label ?? placeName);
  if (query.get("query_place_id")) return { placeId: query.get("query_place_id"), name: name ?? query.get("query") };
  if (query.get("destination_place_id")) return { placeId: query.get("destination_place_id"), name: name ?? query.get("destination") };
  for (const key of ["destination", "daddr", "q", "query", "ll"]) {
    const value = query.get(key)?.trim();
    if (value) return pointOrAddress(value, name);
  }
  if (dir >= 0) {
    const last = [...path.matchAll(ROUTE_PIN)].at(-1);
    if (last) return point(last[2], last[1], label);
    if (stop) return pointOrAddress(stop, label);
  }
  for (const marker of ["search", "place"]) {
    const value = parts[parts.indexOf(marker) + 1];
    if (parts.includes(marker) && value && !/^(@|data=)/.test(value)) return pointOrAddress(value, name);
  }
  return null;
}
