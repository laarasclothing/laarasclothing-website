// Instant booking (decided 8 Dec 2026; claude/Laara_Final_Flow_Code_Handoff.md).
// Each tailor sets once: own price per style, orders per week, auto-accept, taking orders on/off.
// The customer sees up to 3 instant-book tailors + Laara's Studio (+ up to 2 that confirm within 2 hours)
// and books one. Nobody bids, nobody watches a screen.
import { distanceKm, typeLimitProblems, rankScore } from './matching.js';
import { findStyle, priceSelection, studioPrice, studioHides } from './catalogue.js';
import { istDay, slotStartIst } from './trial.js';

export const MEASURE_METHODS = ['saved', 'fitExpert', 'sampleGarment']; // no self-measuring (8 Dec)
export const ORDER_STATUSES = ['awaiting_tailor', 'needs_new_tailor', 'confirmed', 'picked_up', 'received_at_boutique', 'cutting', 'trial_ready', 'stitching', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'];

/** Orders the tailor can still take this week. */
export const weeklyFree = (t) => Math.max(0, (t.weeklyLimit ?? 0) - (t.weekCount ?? 0));

/** Tailor's own price for a style: their price list, else the catalogue price (adjusted by their % if set). null if they don't make it. */
export function tailorBase(t, style) {
  if (!style || !(t.skills || []).includes(style.group)) return null;
  if (t.stylePrices?.[style.id] > 0) return t.stylePrices[style.id];
  if (style.price == null) return null;
  return Math.round(style.price * (1 + (t.priceAdjustPct || 0) / 100));
}

/** Ready date: the tailor's usual days for the group + one day per full day of work already booked this week. */
export function readyDateFor(t, group, from = new Date()) {
  const perDay = Math.max(1, Math.ceil((t.weeklyLimit || 6) / 6));
  const days = (t.usualDays?.[group] ?? 3) + Math.floor((t.weekCount || 0) / perDay);
  return new Date(istDay(new Date(from).getTime() + days * 86400000) + 18 * 3600000); // 6 pm Indian time
}

/**
 * Tailors who can take this selection, priced for it, best first.
 * @returns {{instant: object[], checking: object[]}} instant: auto-accept tailors with space (max 3); checking: confirm within the window (max 2)
 */
export function matchTailors(sel, tailors, city, geo, now = new Date()) {
  const style = findStyle(sel.styleId);
  if (!style) return { instant: [], checking: [] };
  const cards = tailors
    .filter((t) => t.cityId === city.id && t.status === 'approved' && t.online !== false)
    .filter((t) => weeklyFree(t) >= 1)
    .filter((t) => !sel.designId || t.premium === true) // a designer's design: Premium Partners only (+ the Studio)
    .map((t) => {
      const base = tailorBase(t, style);
      const bill = base == null ? null : priceSelection(sel, city, base);
      const km = Array.isArray(t.geo) && Array.isArray(geo) ? distanceKm(t.geo, geo) : 0;
      return { t, bill, km };
    })
    .filter(({ bill, km }) => bill && km <= city.radiusKm)
    .filter(({ t, bill }) => typeLimitProblems(t, { orderValue: bill.total, isAlteration: style.group === 'alteration' }, city.tailorLimits).length === 0)
    .map(({ t, bill, km }) => ({
      tailorUid: t.uid, name: t.name, area: t.area, tailorType: t.tailorType, level: t.level, premium: !!t.premium, rating: t.rating ?? null, orders: t.orders ?? 0,
      onTimePct: t.onTimePct ?? null, km: Math.round(km * 10) / 10, price: bill.total, lines: bill.lines, qty: bill.qty, readyDate: readyDateFor(t, style.group, now).toISOString(),
      instant: !!t.autoAccept, workPhotos: t.workPhotoUrls || [],
    }))
    .sort((a, b) => rankScore(b) - rankScore(a));
  return { instant: cards.filter((c) => c.instant).slice(0, 3), checking: cards.filter((c) => !c.instant).slice(0, 2) };
}

/** Laara's Studio card: catalogue price, always available, confirmed instantly. */
export function studioOption(sel, city, now = new Date()) {
  if (!city.studio || studioHides(sel.styleId, city)) return null;
  const bill = priceSelection(sel, city, studioPrice(findStyle(sel.styleId), city) ?? undefined);
  if (!bill) return null;
  const d = new Date(istDay(new Date(now).getTime() + (city.studioReadyDays ?? 4) * 86400000) + 18 * 3600000); // 6 pm Indian time
  return { tailorUid: city.studio.uid, name: city.studio.name, isStudio: true, instant: true, price: bill.total, lines: bill.lines, qty: bill.qty, readyDate: d.toISOString() };
}

/** Start of a pickup slot like '10-12' on a day (ms). Always Indian time: the server runs in UTC (26 Dec 2026). */
export const slotStartMs = (dayMs, slot) => slotStartIst(istDay(Number(dayMs)), slot);

/** A tailor who checks each order must answer by: min(now + window, pickup − 1 hour). */
export function confirmDeadline(createdMs, pickupStartMs, city) {
  return Math.min(createdMs + (city.confirmWindowMin ?? 120) * 60000, pickupStartMs - 60 * 60000);
}

/** Problems before a booking can be made (empty = fine). */
export function bookingProblems(b, city) {
  const p = [];
  if (!findStyle(b.styleId) || findStyle(b.styleId).quote) p.push('style');
  if (!b.tailorUid) p.push('tailor');
  if (!MEASURE_METHODS.includes(b.measureMethod)) p.push('measureMethod');
  if (!city.pickupSlots.includes(b.pickupSlot)) p.push('slot');
  if (!Number.isFinite(b.pickupDay)) p.push('day');
  return p;
}

/** First status of a new order: confirmed at once for the Studio or an auto-accept tailor with space. */
export function initialStatus(option, tailor) {
  if (option.isStudio) return 'confirmed';
  return tailor && tailor.autoAccept && weeklyFree(tailor) >= 1 ? 'confirmed' : 'awaiting_tailor';
}

/** May the order move to this tailor without asking? Only if the customer allowed it and it is not worse. */
export function canAutoMove(order, option) {
  if (!order.autoMoveOk || !option) return false;
  return option.price <= order.orderValue && new Date(option.readyDate) <= new Date(order.readyDate);
}

/** Choices when the tailor can't take it: other matches (never one who already said no) + the Studio. */
export function reassignChoices(order, matches, studio) {
  const tried = new Set([order.tailorUid, ...(order.history || []).map((h) => h.tailorUid)]);
  const others = [...matches.instant, ...matches.checking].filter((m) => !tried.has(m.tailorUid));
  return studio ? [...others, studio] : others;
}

// "Need it by" (19 Dec 2026): the customer's function date. An option is late when it is not ready at least a
// day before (time for the trial and delivery). Dates are YYYY-MM-DD in India.
export function cleanNeedBy(s, now = new Date()) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00+05:30`);
  const days = (d - now) / 86400000;
  return Number.isFinite(days) && days > -1 && days <= 120 ? s : null;
}
export function lateForNeedBy(readyDate, needBy) {
  if (!needBy || !readyDate) return false;
  const lastOk = new Date(`${needBy}T00:00:00+05:30`).getTime() - 86400000 + 86399999; // end of the day before
  return new Date(readyDate).getTime() > lastOk;
}
// Next n days as YYYY-MM-DD in India, starting tomorrow.
export function nextDays(n, now = new Date()) {
  const out = [];
  const ist = new Date(now.getTime() + 5.5 * 3600000);
  for (let i = 1; i <= n; i++) out.push(new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + i)).toISOString().slice(0, 10));
  return out;
}
