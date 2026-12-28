// The two things asked of Google: where a short link leads, and the route.

import { isGoogleLink, isShortLink } from "./share.js";

const ROUTES = "https://routes.googleapis.com/directions/v2:computeRoutes";
const FIELDS = ["duration", "distanceMeters", ...["navigationInstruction", "staticDuration", "polyline.encodedPolyline"].map((f) => `legs.steps.${f}`)]
  .map((f) => `routes.${f}`)
  .join(",");
export const MODES = { car: "DRIVE", motorbike: "TWO_WHEELER", cycle: "BICYCLE", walk: "WALK" };

/** A problem the rider can read, on the watch or the phone. */
export class Trouble extends Error {}

/** Follows maps.app.goo.gl to the full link without loading the page. Only Google's own addresses are ever asked. */
export async function resolveLink(url) {
  let at = url;
  for (let i = 0; i < 5 && isShortLink(at); i++) {
    const res = await fetch(at.replace(/^http:/, "https:"), {
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" },
      signal: AbortSignal.timeout(6000),
    });
    const next = res.headers.get("Location");
    if (!next) throw new Trouble("Google didn't open that link");
    at = new URL(next, at).toString();
  }
  // In the EU the link can go to a cookie page that carries the real one.
  if (new URL(at).hostname.startsWith("consent.")) at = new URL(at).searchParams.get("continue") ?? at;
  if (!isGoogleLink(at)) throw new Trouble("That isn't a Google Maps link");
  return at;
}

export async function computeRoute(key, from, to, mode, language = "en") {
  const travelMode = MODES[mode] ?? MODES.car;
  try {
    return await ask(key, from, to, travelMode, language);
  } catch (e) {
    // Google routes motorbikes only in some countries.
    if (travelMode === MODES.motorbike && !e.keyRefused) return ask(key, from, to, MODES.car, language);
    throw e;
  }
}

async function ask(key, from, to, travelMode, languageCode) {
  const motor = travelMode === "DRIVE" || travelMode === "TWO_WHEELER";
  const origin = { location: { latLng: { latitude: from.lat, longitude: from.lng } } };
  // Which way the rider is already going, so a new route doesn't start with a U-turn.
  if (motor && from.heading != null) origin.location.heading = from.heading;
  const target = to.placeId ? { placeId: to.placeId } : to.address ? { address: to.address } : { location: { latLng: { latitude: to.lat, longitude: to.lng } } };
  const res = await fetch(ROUTES, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify({
      origin,
      destination: target,
      travelMode,
      languageCode,
      polylineQuality: "HIGH_QUALITY",
      ...(motor && { routingPreference: "TRAFFIC_AWARE" }),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const refused = res.status === 401 || res.status === 403 || /api key/i.test(body.error?.message ?? "");
    const e = new Trouble(refused ? "Google refused the Maps key" : res.status === 429 ? "Google's daily limit is used up" : "Google found no route");
    e.keyRefused = refused;
    e.detail = body.error?.message;
    throw e;
  }
  if (!body.routes?.length) throw new Trouble("Google found no route");
  return body.routes[0];
}

/** Whether a key works for both things NavMap needs: routes and map pictures. Two of the month's free requests. */
export async function checkKey(key) {
  const [route, map] = await Promise.allSettled([
    ask(key, { lat: 51.5007, lng: -0.1246 }, { lat: 51.5014, lng: -0.1419 }, "WALK", "en"),
    fetch(`https://maps.googleapis.com/maps/api/staticmap?center=0,0&zoom=1&size=16x16&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(10_000) }),
  ]);
  if (route.status === "rejected") {
    throw new Trouble(`Google Routes: ${route.reason.detail ?? route.reason.message}`);
  }
  if (map.status === "rejected" || !map.value.ok) {
    throw new Trouble("The key works for routes, but not for map pictures: turn on the Maps Static API for it.");
  }
}
