// City resolution (CT-02, CT-03) and go-live check (CT-05).

/** Ray-casting point-in-polygon. point = [lat, lng]; polygon = [[lat, lng], ...]. */
// A point may be [lat, lng] or { lat, lng }: Firestore can't hold nested arrays, so cities read straight from the
// database (admin screens, Cloud Functions) have their serviceArea as { lat, lng } objects (16 Dec 2026 crash).
export const asLatLng = (p) => (Array.isArray(p) ? p : p && Number.isFinite(p.lat) ? [p.lat, p.lng] : p && Number.isFinite(p.latitude) ? [p.latitude, p.longitude] : null);

export function pointInPolygon(point, polygon) {
  const pt = asLatLng(point);
  const poly = (polygon || []).map(asLatLng).filter(Boolean);
  if (!pt || poly.length < 3) return false;
  const [lat, lng] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    const crosses = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Returns {city, status}: status 'live' | 'soon' | 'none'. Only a live city lets customers order. */
export function resolveCity(point, cities) {
  for (const city of Object.values(cities)) {
    if (city.status !== 'off' && city.serviceArea && pointInPolygon(point, city.serviceArea)) {
      return { city, status: city.status === 'live' ? 'live' : 'soon' };
    }
  }
  return { city: null, status: 'none' };
}

/** CT-05: a city may go live only with a Studio, ≥10 tailors, ≥2 active riders incl. a Fit Expert, and a payout float. */
export function goLiveProblems(city, { approvedTailors, activeRiders, activeFitExperts, payoutFloat }, min = { tailors: 10, riders: 2 }) {
  const problems = [];
  if (!city.studio) problems.push('noStudio');
  if (approvedTailors < min.tailors) problems.push('tooFewTailors');
  if (activeRiders < min.riders) problems.push('tooFewRiders');
  if (activeFitExperts < 1) problems.push('noFitExpert');
  if (!payoutFloat || payoutFloat <= 0) problems.push('noPayoutFloat');
  return problems;
}

/** Pickup slot id '08-10' → '8–10 am' style label. */
export function slotLabel(id) {
  const [a, b] = id.split('-').map(Number);
  const h = (x) => (x > 12 ? x - 12 : x);
  const ap = (x) => (x < 12 ? 'am' : 'pm');
  return ap(a) === ap(b) ? `${h(a)}–${h(b)} ${ap(b)}` : `${h(a)} ${ap(a)}–${h(b)} ${ap(b)}`;
}

/** A point to use when the customer picks a city by hand: the city's centre, else its Studio, else the middle of its area. */
export function cityCentre(city) {
  if (Array.isArray(city.centre)) return city.centre;
  if (Array.isArray(city.studio?.geo)) return city.studio.geo;
  const pts = (city.serviceArea || []).map(asLatLng).filter(Boolean);
  if (!pts.length) return null;
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

/** Cities a customer may pick by hand: live first, then coming soon (shown but not selectable). */
export function pickableCities(cities) {
  const list = Object.values(cities).filter((c) => c.status === 'live' || c.status === 'soon');
  return list.sort((a, b) => (a.status === b.status ? 0 : a.status === 'live' ? -1 : 1));
}

/** A partner's pin must sit inside the city they chose (16 Dec 2026): matching measures distance from it. */
export function pinOutsideCity(geo, city) {
  const g = asLatLng(geo);
  if (!g || !city?.serviceArea?.length) return false;
  return !pointInPolygon(g, city.serviceArea);
}

/**
 * Pincodes a city serves (23 Dec 2026, after a Gurugram address was booked in Bhiwani on WhatsApp):
 * the city's own list `pincodes` (exact pincodes or prefixes, set by admin), else the first 4 digits of the Studio's pincode.
 */
export function cityPincodes(city) {
  if (Array.isArray(city?.pincodes) && city.pincodes.length) return city.pincodes.map(String);
  const pin = (String(city?.studio?.address || '').match(/\b(\d{6})\b/) || [])[1];
  return pin ? [pin.slice(0, 4)] : [];
}

/** True when a pickup address is outside the city: its map pin is outside the service area, or its pincode is not the city's. */
export function addressOutsideCity(city, { pincode, geo } = {}) {
  if (geo && pinOutsideCity(geo, city)) return true;
  const pin = String(pincode || '').replace(/\D/g, '');
  const ok = cityPincodes(city);
  return !!(pin && ok.length && !ok.some((p) => pin.startsWith(p)));
}
