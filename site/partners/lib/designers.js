// Fashion designers in phase 1 (decided 28 Nov 2026; badges shared with tailors).
// Customers find designers on Explore (whole city, not the 5 km tailor radius), ask for a quote,
// and the designer answers with a Design Approval Card: design, fabric, trials, price and ready date.
// Accepting the card and paying the city's advance confirms the order.

/** How a designer works (shown on the profile). Craft partners are not shown to customers. */
export const DESIGNER_TYPES = ['studio', 'home', 'consultant'];

/** Status badges, the same ladder for tailors and designers: New → Verified → Laara Star. */
export const BADGES = ['new', 'verified', 'star'];

/** Laara Star (proposal of 28 Nov 2026), measured over the last 90 days. */
export const STAR_RULES = { minOrders: 10, minRating: 4.6, minOnTimePct: 90, minReplyPct: 90, maxComplaintPct: 5 };

/** Delivery must be at least this many days before the customer's event. */
export const EVENT_BUFFER_DAYS = 7;

const DAY = 86400000;

/** Does a partner's record meet every Laara Star rule? Missing numbers count as not met. */
export function starEligible(p, rules = STAR_RULES) {
  if (!p) return false;
  return (p.orders || 0) >= rules.minOrders
    && (p.rating || 0) >= rules.minRating
    && (p.onTimePct ?? 0) >= rules.minOnTimePct
    && (p.replyPct ?? 100) >= rules.minReplyPct
    && (p.complaintPct ?? 0) < rules.maxComplaintPct;
}

/** Badge for a tailor or designer card. The old "certified" level is shown as Verified (tier dropped 28 Nov). */
export function badgeFor(p) {
  if (!p) return 'new';
  if (p.level === 'verified' || p.level === 'certified') return starEligible(p) ? 'star' : 'verified';
  return 'new';
}

/** Designers listed on Explore for a city: approved and listed only; Star first, then Verified, then by rating. */
export function designerListing(cards, cityId) {
  const rank = { star: 0, verified: 1, new: 2 };
  return (cards || [])
    .filter((c) => c.kind === 'designer' && c.listed !== false && c.status !== 'rejected') // open to all of India (25 Dec 2026): cityId no longer filters
    .map((c) => ({ ...c, badge: badgeFor(c) }))
    .sort((a, b) => rank[a.badge] - rank[b.badge] || (b.rating || 0) - (a.rating || 0) || (b.orders || 0) - (a.orders || 0));
}

/** "DD/MM/YYYY" (or D/M/YYYY) → midnight IST in ms; null if empty; NaN if not a real date. */
export function parseEventDate(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return NaN;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d) - 5.5 * 3600000;
  const back = new Date(ms + 5.5 * 3600000);
  if (back.getUTCDate() !== d || back.getUTCMonth() !== mo - 1) return NaN;
  return ms;
}

/** Problems in a quote request to a designer (screen 9 with a designer chosen). */
export function designerQuoteProblems(q, now = Date.now()) {
  const p = [];
  if (!q.designerUid) p.push('designer');
  if (!q.garment) p.push('garment');
  if (!q.description || q.description.trim().length < 10) p.push('description');
  if (!(Number(q.budget) > 0)) p.push('budget');
  if (q.eventDate != null && (Number.isNaN(q.eventDate) || q.eventDate < now)) p.push('eventDate');
  return p;
}

/**
 * Problems in a Design Approval Card (designer's reply). card: {design, fabric, trials, price, days, stitchBy, tailorUid}.
 * stitchBy 'tailor' (10 Dec 2026): the designer does not stitch, names a Laara's tailor, and a Fit Expert is booked.
 * eventDate (ms) is the customer's event, if they gave one.
 */
export function designCardProblems(card, eventDate = null, now = Date.now()) {
  const p = [];
  if (!card.design || String(card.design).trim().length < 10) p.push('design');
  if (!card.fabric || !String(card.fabric).trim()) p.push('fabric');
  const trials = Number(card.trials);
  if (!(Number.isInteger(trials) && trials >= 1 && trials <= 3)) p.push('trials');
  if (!(Number(card.price) > 0)) p.push('price');
  const days = Number(card.days);
  if (!(Number.isInteger(days) && days >= 1 && days <= 120)) p.push('days');
  else if (eventDate && now + days * DAY > eventDate - EVENT_BUFFER_DAYS * DAY) p.push('tooCloseToEvent');
  if (card.stitchBy === 'tailor' && !card.tailorUid) p.push('tailor');
  return p;
}

/** Latest ready-in-days that still leaves the event buffer; 0 if the event is too close for any order. */
export function maxDaysForEvent(eventDate, now = Date.now()) {
  if (!eventDate) return null;
  return Math.max(0, Math.floor((eventDate - EVENT_BUFFER_DAYS * DAY - now) / DAY));
}

/** Clean the card for saving (trimmed text, whole numbers). */
export function cleanDesignCard(card) {
  return {
    design: String(card.design || '').trim().slice(0, 800),
    fabric: String(card.fabric || '').trim().slice(0, 300),
    work: String(card.work || '').trim().slice(0, 300),
    trials: Math.round(Number(card.trials) || 1),
    price: Math.round(Number(card.price) || 0),
    days: Math.round(Number(card.days) || 0),
    stitchBy: card.stitchBy === 'tailor' ? 'tailor' : 'self',
    tailorUid: card.stitchBy === 'tailor' ? String(card.tailorUid || '') : null,
    tailorName: card.stitchBy === 'tailor' ? String(card.tailorName || '').slice(0, 80) : null,
  };
}

/** A designer order where a tailor stitches always gets a Fit Expert measuring visit (10 Dec 2026). */
export const needsFitExpert = (card) => card?.stitchBy === 'tailor';

/** Tailors a designer may hand stitching to: approved, listed tailors in the same city. */
export const stitchingTailors = (cards, cityId) => (cards || []).filter((c) => c.kind !== 'designer' && c.listed !== false && c.cityId === cityId && c.tailorType !== 'street');
