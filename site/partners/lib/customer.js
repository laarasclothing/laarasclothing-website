import { designPicCharges } from './designPics.js';
// Customer extras (screens 9, 35, 39–43, 51–52): custom quotes, advance, what is still due,
// ratings and the quality watch, chat window, Fit Expert visit booking.

/** Custom / bridal work goes to Laara's Studio for a quote; budget must reach the city's minimum. */
export function customQuoteProblems(q, minBudget) {
  const p = [];
  if (!q.garment) p.push('garment');
  if (!q.description || q.description.trim().length < 10) p.push('description');
  if (!(Number(q.budget) >= minBudget)) p.push('budget');
  return p;
}

/** Advance on an accepted quote (43), rounded to the rupee. */
// Advance on custom work and designer designs (Lalit, 13 Dec 2026): pct of the price or a minimum (₹1,000), whichever is
// higher, never more than the price itself.
export const advanceFor = (price, pct, min = 0) => Math.min(price, Math.max(Math.round((price * pct) / 100), min || 0));

/** Money already received for an order: online, the advance, and cash the rider took at the door (cashPaid, 26 Dec 2026). */
export const paidSoFar = (order) => (order?.paidOnline || 0) + (order?.advancePaid || 0) + (order?.cashPaid || 0);

/** The part of it Laara's holds and would have to give back on a cancelled order. */
export const paidOnlineTotal = (order) => (order?.paidOnline || 0) + (order?.advancePaid || 0);

/** What the customer still owes on an order: total (+ charged repeat trials) − everything received. */
export function amountDue(order) {
  // Orders delivered for cash before cashPaid was recorded: the rider took the full amount.
  if (order.status === 'delivered' && order.paidBy === 'cash' && order.cashPaid == null) return 0;
  const repeat = (order.repeatTrials || []).reduce((s, r) => s + (r.customerCharge || 0), 0);
  const paid = paidSoFar(order);
  return Math.max(0, (order.total || 0) + repeat + designPicCharges(order) - paid);
}

/** Paise for Razorpay (integer). */
export const toPaise = (rupees) => Math.round(rupees * 100);

/** Designer-design orders (30a, 13 Dec 2026) carry an advance (10% or ₹1,000, whichever is higher) paid right after booking. */
export const advanceUnpaid = (order) => order?.status !== 'delivered' && (order?.advanceDue || 0) > paidSoFar(order);

/** Can the customer pay in the app now? The advance any time after booking; otherwise from pickup until delivered, while something is due. */
export const canPayNow = (order) => order.status !== 'cancelled' && (advanceUnpaid(order) || (!BEFORE_PICKUP.includes(order.status) && amountDue(order) > 0));

/** What the Pay button asks for: the rest of the advance first, then the balance. */
export const payNowAmount = (order) => (advanceUnpaid(order) ? order.advanceDue - paidSoFar(order) : amountDue(order));

/** Rating update (40): new average over count + 1, one decimal. */
export function ratingAfter(avg, count, stars) {
  if (!(stars >= 1 && stars <= 5)) throw new Error('stars');
  const n = (count || 0) + 1;
  return { rating: Math.round((((avg || 0) * (count || 0) + stars) / n) * 10) / 10, count: n };
}

/** Quality watch: average below 4.0 over the last 10 rated orders → drop one level until reviewed. */
export function qualityDrop(lastStars, min = 4.0) {
  const last = lastStars.slice(-10);
  if (last.length < 10) return false;
  return last.reduce((s, x) => s + x, 0) / last.length < min;
}

/** Chat (35) is open after confirmation and up to 7 days after delivery. */
export function chatOpen(order, now = Date.now()) {
  if (order.status === 'cancelled') return false;
  if (order.status !== 'delivered') return true;
  const at = typeof order.deliveredAt === 'number' ? order.deliveredAt : Date.parse(order.deliveredAt);
  return !at || now - at <= 7 * 86400000;
}

/** Messages: no phone numbers or links before a chat is allowed (MT-04); trims and caps length. */
export function cleanMessage(text) {
  const t = String(text || '').trim().slice(0, 500);
  return t.replace(/(\+?91[\s-]?)?[6-9]\d{9}/g, '••••••••••');
}

/** Fit Expert re-measure visit (42): needs who, garment(s), a day within 14 days and a slot. */
export function visitProblems(v, slots, now = Date.now()) {
  const p = [];
  if (!v.person?.name) p.push('person');
  if (!v.garments?.length) p.push('garments');
  const day = Number(v.day);
  if (!(day > now - 86400000 && day < now + 14 * 86400000)) p.push('day');
  if (!slots.includes(v.slot)) p.push('slot');
  return p;
}

// ----- Customer walk-through fixes (11 Dec 2026) -----
const HOUR_MS = 3600000;
const BEFORE_PICKUP = ['awaiting_tailor', 'needs_new_tailor', 'confirmed'];

/** Pickup address at booking: who to ask for, house/street, landmark (optional), 6-digit pincode. */
export function addressProblems(a = {}) {
  const p = [];
  if (String(a.name || '').trim().length < 2) p.push('name');
  if (String(a.line1 || '').trim().length < 5) p.push('line1');
  if (!/^\d{6}$/.test(String(a.pincode || '').trim())) p.push('pincode');
  return p;
}

/** Keeps only the address fields we store, trimmed and capped. */
export function cleanAddress(a = {}) {
  const s = (v, n) => String(v || '').trim().slice(0, n);
  return { name: s(a.name, 60), line1: s(a.line1, 120), landmark: s(a.landmark, 80), area: s(a.area, 60), pincode: s(a.pincode, 6) };
}

/** The customer may move the pickup or cancel for free until `lockHours` before the pickup slot starts. */
export function canChangeBeforePickup(order, pickupStartMs, now = Date.now(), lockHours = 1) {
  if (!BEFORE_PICKUP.includes(order.status)) return false;
  return now < pickupStartMs - lockHours * HOUR_MS;
}

/** Fit-fix / complaint window: up to `days` after delivery, one open report at a time. */
export const ISSUE_KINDS = ['fit', 'stitching', 'damage', 'late', 'other'];
export function issueProblems(order, issue, now = Date.now(), days = 7) {
  const p = [];
  if (order.status !== 'delivered') p.push('notDelivered');
  else {
    const at = typeof order.deliveredAt === 'number' ? order.deliveredAt : Date.parse(order.deliveredAt);
    if (at && now - at > days * 86400000) p.push('tooLate');
  }
  if (order.issue && order.issue.state === 'open') p.push('alreadyOpen');
  if (!ISSUE_KINDS.includes(issue?.kind)) p.push('kind');
  if (String(issue?.text || '').trim().length < 10) p.push('text');
  return p;
}
