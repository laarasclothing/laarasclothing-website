// Outfit on rent (Lalit, 29–30 Dec 2026). One page of rules: /mnt/project-files/app/rental/Outfit_rental_build_brief.md.
// Every number is a city setting (city.rent), so Admin can change it without an app update.
// Used by the app, the website and Cloud Functions.

export const RENT_DEFAULTS = {
  takeOpen: false,        // renting is "coming soon" until Lalit opens it; testers + staff can try it before
  giveOpen: true,         // owners can send their outfit's details from the first day
  testers: [],            // 10-digit numbers allowed to rent before it opens
  advancePct: 30,
  ownDepositX: 2,         // our own outfit: deposit = 2 × rent
  ownerDepositPct: 50,    // an owner's outfit: deposit = half its agreed value
  deliveryFee: 99,        // delivery + collection (whole city)
  homeTrialFee: 99,       // FitXprt home trial, up to 2 outfits; taken off the rent if booked
  homeTrialMaxOutfits: 2,
  trialCreditDays: 7,     // the trial fee comes off a booking made within this many days
  daysBefore: 1, daysAfter: 1, cleanDays: 3, // the customer keeps it D-1..D+1, then 3 days to check and clean = 6 days blocked
  freeCancelDays: 7,      // cancel or change the date up to 7 days before the event: full refund
  freeDateChanges: 1,
  lateFracDays: 3,        // late: 1/3 of the rent a day …
  lateMaxDays: 3,         // … for up to 3 days, then the agreed value is due
  holdMinutes: 30,        // dates are held this long while the advance is paid
  ownerSharePct: 30,      // the owner's share of (rent + late charge) after GST
  gstPct: 18,             // GST is inside every charge
  minBill: 10000,         // owners' outfits: bill ₹10,000 or more (or a price agreed together if there is no bill)
  maxBoughtYears: 3,
  agreedValueCap: 50000,
  agreedValueMaxPctOfBill: 50,
  ownerMonths: 6, noticeDays: 15,
  lossPayDays: 15,        // a lost or ruined owner's outfit: agreed value to the owner within 15 days
  termsVersion: 'draft-30-dec-2026',
  termsFinal: false, // Admin turns this on once the lawyer has checked the terms; until then only testers and staff can accept or rent
};
export const rentRules = (city) => ({ ...RENT_DEFAULTS, ...(city?.rent || {}) });

export const RENT_OUTFIT_TYPES = ['lehenga', 'gown', 'saree', 'suit', 'sherwani', 'other'];
export const RENT_MIN_PHOTOS = 3;
export const RENT_MAX_PHOTOS = 8;

// ---------- who may rent ----------
const ten = (p) => String(p || '').replace(/\D/g, '').slice(-10);
/** Renting is open, or this person is staff or on the testers list. */
export function canTakeOnRent(city, { phone, admin = false, managerOf = null } = {}) {
  const r = rentRules(city);
  if (r.takeOpen) return true;
  if (admin || (managerOf && managerOf === city?.id)) return true;
  const p = ten(phone);
  return !!p && (r.testers || []).map(ten).includes(p);
}

/** Staff or a tester: may try every step while renting is closed or the terms are still a draft. */
export function isRentTester(city, { phone, admin = false, managerOf = null } = {}) {
  if (admin || (managerOf && managerOf === city?.id)) return true;
  const p = ten(phone);
  return !!p && (rentRules(city).testers || []).map(ten).includes(p);
}
/** A real (public) acceptance of rent terms needs final terms (Lalit/lawyer); testers and staff may go through on the draft. */
export function canAcceptRentTerms(city, who = {}) {
  return rentRules(city).termsFinal === true || isRentTester(city, who);
}

// ---------- owners' offers ----------
/** Photo links the server accepts: our Storage, under partners/<uid>/rentOffers/ only. */
export function rentPhotoOk(url, uid) {
  const u = String(url || '');
  return !!uid && u.length < 1000 && u.startsWith('https://firebasestorage.googleapis.com/') && u.includes(encodeURIComponent(`partners/${uid}/rentOffers/`));
}
const money = (v) => v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 10000000;
const monthsBetween = (ym, nowMs) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  if (!m) return null;
  const d = new Date(nowMs);
  return (d.getUTCFullYear() - Number(m[1])) * 12 + (d.getUTCMonth() + 1 - Number(m[2]));
};

/** Problem codes for an owner's first message (R22). It binds nobody, so no terms are asked here. */
export function rentOfferProblems(d = {}, uid = null, city = null, nowMs = Date.now()) {
  const r = rentRules(city);
  const p = [];
  if (!RENT_OUTFIT_TYPES.includes(d.outfitType)) p.push('outfitType');
  if (!String(d.title || '').trim()) p.push('title');
  if (!(Number(d.pieces) >= 1 && Number(d.pieces) <= 6)) p.push('pieces');
  if (!String(d.size || '').trim()) p.push('size');
  if (!String(d.name || '').trim()) p.push('name');
  if (!String(d.address?.line || '').trim()) p.push('address');
  if (!/^\d{6}$/.test(String(d.address?.pincode || ''))) p.push('pincode');
  if (d.billAmount != null && d.billAmount !== '') {
    if (!money(d.billAmount)) p.push('billAmount');
    else if (Number(d.billAmount) < r.minBill) p.push('lowBill');
  }
  const age = monthsBetween(d.boughtMonth, nowMs);
  if (age == null || age < 0) p.push('boughtMonth');
  else if (age > r.maxBoughtYears * 12) p.push('tooOld');
  if (!['bill', 'photo'].includes(d.proof)) p.push('proof');
  else if (!rentPhotoOk(d.proofPhoto, uid)) p.push('proofPhoto');
  if (d.rentIdea != null && d.rentIdea !== '' && !money(d.rentIdea)) p.push('rentIdea');
  const photos = (Array.isArray(d.photos) ? d.photos : []).filter((u) => rentPhotoOk(u, uid));
  if (photos.length < RENT_MIN_PHOTOS) p.push('photos');
  return p;
}

/** The stored copy of an owner's message: trimmed text, numbers, only our own photo links. */
export function cleanRentOffer(d = {}, uid = null) {
  const s = (v, n) => String(v ?? '').trim().slice(0, n);
  const n = (v) => (money(v) ? Math.round(Number(v)) : null);
  return {
    outfitType: d.outfitType, title: s(d.title, 80), pieces: Math.round(Number(d.pieces)) || 1, size: s(d.size, 30), colour: s(d.colour, 40), occasion: s(d.occasion, 60),
    billAmount: n(d.billAmount), boughtMonth: s(d.boughtMonth, 7), wornTimes: Number.isFinite(Number(d.wornTimes)) ? Math.max(0, Math.min(99, Math.round(Number(d.wornTimes)))) : null,
    rentIdea: n(d.rentIdea), proof: d.proof, proofPhoto: rentPhotoOk(d.proofPhoto, uid) ? d.proofPhoto : null, marks: s(d.marks, 300),
    photos: (Array.isArray(d.photos) ? d.photos : []).filter((u) => rentPhotoOk(u, uid)).slice(0, RENT_MAX_PHOTOS),
    name: s(d.name, 60), address: { line: s(d.address?.line, 200), pincode: s(d.address?.pincode, 6) },
    bringAt: Number(d.bringAt) > 0 ? Number(d.bringAt) : null, waOptIn: d.waOptIn === true,
  };
}

// R26: the fixed checklist. All 12 must be Yes before the Studio Manager can set the offer.
export const RENT_CHECKLIST = {
  owner: ['idSeen', 'mobileOtp', 'proofMatches'],
  outfit: ['boughtRecent', 'clean', 'noTears', 'embroideryFirm', 'piecesCounted', 'fitAdjustable'],
  record: ['sizeCm', 'photos8', 'marksWritten'],
};
export const RENT_CHECK_KEYS = Object.values(RENT_CHECKLIST).flat();
export const checklistDone = (answers = {}) => RENT_CHECK_KEYS.filter((k) => answers[k] === true).length;
export const checklistComplete = (answers = {}) => checklistDone(answers) === RENT_CHECK_KEYS.length;

/** R27: problems with the Studio Manager's offer (rent and agreed value). */
export function rentOfferTermsProblems({ rentPrice, agreedValue, billAmount } = {}, city = null) {
  const r = rentRules(city);
  const p = [];
  if (!(Number(rentPrice) >= 100 && Number(rentPrice) <= 100000)) p.push('rentPrice');
  const v = Number(agreedValue);
  if (!(v >= 1000)) p.push('agreedValue');
  else if (v > r.agreedValueCap) p.push('overCap');
  else if (Number(billAmount) > 0 && v > Math.round(Number(billAmount) * r.agreedValueMaxPctOfBill / 100)) p.push('overHalfBill');
  return p;
}

// ---------- money ----------
const round = (x) => Math.round(Number(x) || 0);
/** Owner's outfit: half its agreed value. Our own: 2 × rent. */
export function rentDeposit(outfit = {}, city = null) {
  const r = rentRules(city);
  return outfit.source === 'owner' ? round((Number(outfit.agreedValue) || 0) * r.ownerDepositPct / 100) : round((Number(outfit.rentPrice) || 0) * r.ownDepositX);
}
/** The agreed value if lost: an owner's outfit has its own; our own outfit counts as 3 × rent (2 × rent deposit + rent, as in the brief's example). */
export const rentAgreedValue = (outfit = {}) => (outfit.source === 'owner' ? round(outfit.agreedValue) : round(outfit.agreedValue || (Number(outfit.rentPrice) || 0) * 3));

/** The whole bill for one booking: advance now, the rest (rent + delivery + deposit) online before handover. */
export function rentBill({ rentPrice, deposit, delivery = 'studio', trialCredit = 0 } = {}, city = null) {
  const r = rentRules(city);
  const rent = round(rentPrice);
  const advance = round(rent * r.advancePct / 100);
  const deliveryFee = delivery === 'home' ? r.deliveryFee : 0;
  const credit = Math.min(round(trialCredit), rent - advance);
  const restRent = rent - advance - credit;
  const dep = round(deposit);
  return { rent, advance, trialCredit: credit, restRent, deliveryFee, deposit: dep, beforeHandover: restRent + deliveryFee + dep, total: advance + restRent + deliveryFee + dep };
}

/** GST inside an amount. */
export const gstInside = (amount, pct = 18) => round(amount - amount / (1 + pct / 100));
/** The owner's share of one rental: 30% of (rent + late charge) after GST. 5,000 → 4,237 after GST → 1,271. */
export function ownerShare(rentPlusLate, city = null) {
  const r = rentRules(city);
  const after = round(rentPlusLate / (1 + r.gstPct / 100));
  return round(after * r.ownerSharePct / 100);
}

/** Late charge: 1/3 of the rent a day up to 3 days; past that the agreed value is due (Admin decides). */
export function rentLate(rentPrice, daysLate, city = null) {
  const r = rentRules(city);
  const d = Math.max(0, Math.floor(Number(daysLate) || 0));
  if (d > r.lateMaxDays) return { days: d, amount: null, agreedValueDue: true };
  return { days: d, amount: round(Math.ceil(Number(rentPrice) / r.lateFracDays) * d), agreedValueDue: false };
}

/** What is given back when a booking is cancelled. paid = { advance, rest } actually received. */
export function rentCancelRefund({ paid = {}, rent = 0, daysBefore, byUs = false } = {}, city = null) {
  const r = rentRules(city);
  const adv = round(paid.advance); const rest = round(paid.rest);
  if (byUs) return { refund: adv + rest + (daysBefore < r.freeCancelDays ? adv : 0), kept: 0, extra: daysBefore < r.freeCancelDays ? adv : 0 };
  if (daysBefore >= r.freeCancelDays) return { refund: adv + rest, kept: 0, extra: 0 };
  return { refund: rest, kept: adv, extra: 0 };
}

/** After the return check: what comes off the deposit, and what is given back or still owed. */
export function rentSettle({ deposit = 0, lateAmount = 0, repair = 0 } = {}) {
  const off = round(lateAmount) + round(repair);
  const back = round(deposit) - off;
  return back >= 0 ? { refund: back, due: 0, kept: off } : { refund: 0, due: -back, kept: round(deposit) };
}

// ---------- dates (days as 'YYYY-MM-DD', Indian time) ----------
const DAY = 86400000;
export const dayKey = (ms) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
export const dayMs = (key) => Date.parse(`${key}T00:00:00+05:30`);
export const addDays = (key, n) => dayKey(dayMs(key) + n * DAY);
export const daysBetween = (a, b) => Math.round((dayMs(b) - dayMs(a)) / DAY);
/** Days a booking blocks: D-1 .. D+1 with the customer, then cleaning days. */
export function rentBlock(eventDay, city = null) {
  const r = rentRules(city);
  return { start: addDays(eventDay, -r.daysBefore), end: addDays(eventDay, r.daysAfter + r.cleanDays), returnBy: addDays(eventDay, r.daysAfter) };
}
export function dayList(start, end) {
  const out = [];
  for (let k = start; k <= end && out.length < 60; k = addDays(k, 1)) out.push(k);
  return out;
}
/** Problems with a chosen event day: too soon, too far, or beyond the owner's stay. */
export function rentDateProblems(eventDay, { nowMs = Date.now(), untilMs = null } = {}, city = null) {
  const p = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(eventDay || ''))) return ['date'];
  const b = rentBlock(eventDay, city);
  if (b.start < addDays(dayKey(nowMs), 1)) p.push('tooSoon'); // the outfit must be ready the day before it goes out
  if (daysBetween(dayKey(nowMs), eventDay) > 180) p.push('tooFar');
  if (untilMs && dayMs(b.end) > untilMs) p.push('ownerTakesBack');
  return p;
}

// ---------- statuses ----------
export const OFFER_STATUSES = ['sent', 'called', 'checking', 'offered', 'accepted', 'refused', 'withdrawn', 'declinedByOwner'];
export const OUTFIT_STATUSES = ['pendingAdmin', 'free', 'hidden', 'cleaning', 'repair', 'returnAsked', 'withOwner', 'lost'];
export const BOOKING_STATUSES = ['held', 'booked', 'ready', 'out', 'returned', 'checked', 'closed', 'cancelled', 'lost'];
/** Outfits a renter can see and book. */
export const outfitBookable = (o) => o && (o.status === 'free' || o.status === 'cleaning');
