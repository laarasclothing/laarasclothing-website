// Stitching quotes for designer designs (Lalit 25 Dec 2026): a designer's outfit needs special work, so Laara's can't
// stitch it at the catalogue rate. Laara's Studio and every Premium Partner in a city quote a stitching RANGE for each
// design; the customer sees all of them (or "not quoted yet" + "Get price"), picks one and sends the order; that
// stitcher gives the final price inside the range within 2 Studio hours; the customer accepts and pays the advance.
import { findStyle } from './catalogue.js';

const DAY = 86400000;
export const QUOTE_VALID_DAYS = 60;      // a range quote stays on the design this long, then must be renewed
export const RANGE_MAX_RATIO = 1.5;      // top of a range ≤ 1.5 × bottom, so it isn't vague
export const FINAL_REPLY_HOURS = 2;      // final price due within 2 Studio hours (Lalit 26 Dec 2026)

/** The lowest stitching price allowed: the style's normal catalogue rate (Laara's never quotes below it). */
export const stitchFloor = (design) => findStyle(design?.styleId)?.price ?? 0;

/** What is wrong with a range quote (keys for dquote.problem.*). */
export function rangeProblems(design, q) {
  const p = [];
  const min = Number(q?.min); const max = Number(q?.max); const days = Number(q?.days);
  if (!(min > 0)) p.push('min');
  else if (min < stitchFloor(design)) p.push('belowFloor');
  if (!(max >= min)) p.push('max');
  else if (max > Math.round(min * RANGE_MAX_RATIO)) p.push('tooWide');
  if (!(Number.isInteger(days) && days >= 1 && days <= 120)) p.push('days');
  return p;
}

/** Still-valid range quotes for a design in a city, cheapest first. key 'studio' = Laara's Studio, else the partner's uid. */
export function designQuotes(design, cityId, now = Date.now()) {
  const all = design?.stitchQuotes?.[cityId] || {};
  return Object.entries(all)
    .filter(([, q]) => q && q.min > 0 && now - (q.at || 0) < QUOTE_VALID_DAYS * DAY)
    .map(([key, q]) => ({ key, isStudio: key === 'studio', name: q.name || '', min: q.min, max: q.max, days: q.days, at: q.at }))
    .sort((a, b) => a.min - b.min || (a.isStudio ? -1 : 1));
}

/** "From" price a customer sees for a design in a city: cheapest quote + design fee; null = not quoted yet. */
export function designFromQuote(design, cityId, now = Date.now()) {
  const q = designQuotes(design, cityId, now)[0];
  return q ? q.min + (Number(design?.fee) || 0) : null;
}

/** What is wrong with the stitcher's final price for one order (keys for dquote.problem.*). */
export function finalPriceProblems(range, price, reason = '') {
  const p = [];
  const v = Number(price);
  if (!(v > 0)) p.push('price');
  else if (v < range.min) p.push('belowRange');
  else if (v > range.max && String(reason || '').trim().length < 5) p.push('aboveRangeReason');
  return p;
}

const IST = 5.5 * 3600000;
/** When a reply is due: `hours` counted only inside Studio hours ("10:00-20:00", India time). */
export function dueAt(startMs, hours = FINAL_REPLY_HOURS, studioHours = '10:00-20:00') {
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(String(studioHours || ''));
  const open = m ? (+m[1] * 60 + +m[2]) * 60000 : 10 * 3600000;
  const close = m ? (+m[3] * 60 + +m[4]) * 60000 : 20 * 3600000;
  let left = hours * 3600000;
  let t = startMs;
  for (let i = 0; i < 30 && left > 0; i++) {
    const dayStart = Math.floor((t + IST) / DAY) * DAY - IST; // midnight India time
    const o = dayStart + open; const c = dayStart + close;
    if (t < o) t = o;
    if (t >= c) { t = dayStart + DAY + open; continue; }
    const use = Math.min(left, c - t);
    t += use; left -= use;
    if (left > 0) t = dayStart + DAY + open;
  }
  return t;
}
