// Pickup details for custom and designer orders (26 Dec 2026). The customer gives the address, day, slot and how we
// measure before paying the advance, exactly as in a normal booking, so the rider always knows where and when to go.
import { MEASURE_METHODS } from './booking.js';
import { addressProblems } from './customer.js';
import { needsFitExpert } from './designers.js';
import { visitHours, slotInHours } from './safety.js';
import { istDay, slotStartIst } from './trial.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
/** Days a customer may choose for the first visit: today and the next 7. */
export const QUOTE_PICKUP_DAYS = 8;

/** A design card stitched by a named tailor always needs our FitXprt; otherwise the customer chooses. */
export const quoteMethod = (q, method) => (needsFitExpert(q?.card) ? 'fitExpert' : method);

/** What is missing or wrong (empty = fine). `leadH`: hours between now and the start of the slot. */
export function quotePickupProblems(q, p, city, now = Date.now(), leadH = 2) {
  const out = addressProblems(p?.address).map((k) => `address.${k}`);
  const method = quoteMethod(q, p?.method);
  if (!MEASURE_METHODS.includes(method)) out.push('measureMethod');
  if (method === 'saved' && !p?.measurementProfileId) out.push('measurementProfile');
  const day = Number(p?.day);
  if (p?.day == null || !Number.isFinite(day)) out.push('day');
  if (!(city?.pickupSlots || []).includes(p?.slot)) out.push('slot');
  if (out.includes('day') || out.includes('slot')) return out;
  const start = slotStartIst(istDay(day), p.slot);
  if (start - now < leadH * HOUR || istDay(day) > istDay(now) + (QUOTE_PICKUP_DAYS - 1) * DAY) out.push('slotPast');
  if (method === 'fitExpert' && !slotInHours(p.slot, visitHours(city, day))) out.push('visitHours');
  return out;
}

/** Ready date of a quote order: the quoted days, counted from the pickup day once it is chosen, 6 pm Indian time. */
export const quoteReadyMs = (days, pickupDay = null, now = Date.now()) => istDay(Math.max(now, Number(pickupDay) || 0)) + (Number(days) || 14) * DAY + 18 * HOUR;
