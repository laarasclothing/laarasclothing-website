// Women FitXprt safety (19 Dec 2026, Lalit). Home visits only inside safe hours (winter 8:15 am–5:30 pm,
// summer 8 am–6 pm, admin-editable per city), "Are you OK?" 15 minutes after she reaches the door and then
// every 10 minutes, an alert when a check goes unanswered, and a customer watchlist (never a block).

export const DEFAULT_VISIT_HOURS = { winter: ['08:15', '17:30'], summer: ['08:00', '18:00'], winterMonths: [10, 11, 12, 1, 2, 3] };
export const FIRST_CHECK_MIN = 15;
export const EVERY_CHECK_MIN = 10;
export const ANSWER_GRACE_MIN = 5;
const IST_MS = 330 * 60000;

const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const okTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s));

/** The city's visit hours (falls back to the defaults), cleaned. */
export function cityVisitHours(city) {
  const v = city?.visitHours || {};
  const pair = (p, d) => (Array.isArray(p) && p.length === 2 && okTime(p[0]) && okTime(p[1]) && toMin(p[0]) < toMin(p[1]) ? p : d);
  const months = Array.isArray(v.winterMonths) && v.winterMonths.every((m) => Number.isInteger(m) && m >= 1 && m <= 12) ? v.winterMonths : DEFAULT_VISIT_HOURS.winterMonths;
  return { winter: pair(v.winter, DEFAULT_VISIT_HOURS.winter), summer: pair(v.summer, DEFAULT_VISIT_HOURS.summer), winterMonths: months };
}

/** Problems with a visit-hours setting from the admin (empty = fine). */
export function visitHoursProblems(v) {
  const p = [];
  for (const k of ['winter', 'summer']) {
    const x = v?.[k];
    if (!Array.isArray(x) || x.length !== 2 || !okTime(x[0]) || !okTime(x[1]) || toMin(x[0]) >= toMin(x[1])) p.push(k);
  }
  return p;
}

/** Visit hours on a day (ms) as minutes after midnight, India time: { from, to, season }. */
export function visitHours(city, dayMs) {
  const h = cityVisitHours(city);
  const month = new Date(Number(dayMs) + IST_MS).getUTCMonth() + 1;
  const season = h.winterMonths.includes(month) ? 'winter' : 'summer';
  return { from: toMin(h[season][0]), to: toMin(h[season][1]), season };
}

const slotMin = (slot) => String(slot).split('-').map((x) => Number(x) * 60);

/** Can a home visit happen in this slot? At least 30 minutes of the slot must be inside the visit hours. */
export function slotInHours(slot, hours) {
  const [a, b] = slotMin(slot);
  return Math.min(b, hours.to) - Math.max(a, hours.from) >= 30;
}

const clock = (min) => {
  const h = Math.floor(min / 60), m = min % 60, h12 = h > 12 ? h - 12 : h;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
};
/** Slot label cut to the visit hours: '08-10' in winter → '8:15–10 am', '16-18' → '4–5:30 pm'. */
export function visitSlotLabel(slot, hours) {
  const [a, b] = slotMin(slot);
  const s = Math.max(a, hours.from), e = Math.min(b, hours.to);
  const ap = (x) => (x < 720 ? 'am' : 'pm');
  return ap(s) === ap(e) ? `${clock(s)}–${clock(e)} ${ap(e)}` : `${clock(s)} ${ap(s)}–${clock(e)} ${ap(e)}`;
}

/** Is this time (ms) inside the visit hours of its own day? */
export function insideHours(city, ms) {
  const h = visitHours(city, ms);
  const d = new Date(Number(ms) + IST_MS);
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= h.from && m <= h.to;
}

/** When the next "Are you OK?" is due (ms), for a visit { reachedAt, lastOkAt }. */
export function nextCheckAt(visit) {
  if (!visit?.reachedAt) return null;
  return visit.lastOkAt ? visit.lastOkAt + EVERY_CHECK_MIN * 60000 : visit.reachedAt + FIRST_CHECK_MIN * 60000;
}

/** Has a check gone unanswered (due + grace passed)? Returns the missed check's due time, or null. */
export function missedCheck(visit, now = Date.now()) {
  if (!visit?.active) return null;
  const due = nextCheckAt(visit);
  return due && now >= due + ANSWER_GRACE_MIN * 60000 ? due : null;
}

/** Google Maps link for a point (shared in alerts). */
export const mapLink = (g) => (g && Number.isFinite(g.lat) && Number.isFinite(g.lng) ? `https://maps.google.com/?q=${g.lat.toFixed(6)},${g.lng.toFixed(6)}` : '');

/** [lat, lng] from a point saved either way ([lat, lng] or { lat, lng }), or null. */
export function toPoint(g) {
  const p = Array.isArray(g) ? { lat: g[0], lng: g[1] } : g;
  const c = p?.lat != null && p?.lng != null ? cleanGeo(p) : null;
  return c ? [c.lat, c.lng] : null;
}

/** A geo point from the phone, cleaned (or null). */
export function cleanGeo(g) {
  const lat = Number(g?.lat), lng = Number(g?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const acc = Number(g?.acc);
  return { lat, lng, ...(Number.isFinite(acc) && acc >= 0 ? { acc: Math.round(acc) } : {}) };
}
