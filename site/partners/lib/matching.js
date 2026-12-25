// Who gets rung for a request, offer limits, ready date and ranking
// (claude/Lara_Request_Matching_Rules.md; checks MT-01..MT-11, TR-01..TR-09).

const R = 6371;
export function distanceKm(a0, b0) {
  const a1 = Array.isArray(a0) ? a0 : [a0?.lat, a0?.lng]; // a pin saved as { lat, lng } (16 Dec 2026) still measures
  const b1 = Array.isArray(b0) ? b0 : [b0?.lat, b0?.lng];
  const [lat1, lng1] = a1;
  const [lat2, lng2] = b1;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Max order value a tailor may take, or null for no limit. */
export function valueLimit(tailor, limits) {
  if (tailor.premium && limits.shop.premium) return limits.shop.premium.max ?? null; // Laara's Premium Partner
  if (tailor.tailorType === 'shop') return limits.shop[tailor.level]?.max ?? limits.shop.basic.max;
  return limits[tailor.tailorType].max;
}

/** Why a tailor can't take a request (empty array = can take it). TR-01, TR-02, TR-09. */
export function typeLimitProblems(tailor, request, limits) {
  const problems = [];
  const value = request.orderValue;
  if (tailor.tailorType === 'street') {
    if (!request.isAlteration) problems.push('alterationsOnly');
    if (value < limits.street.min) problems.push('belowMin');
  }
  const max = valueLimit(tailor, limits);
  if (max != null && value > max) problems.push('aboveLimit');
  return problems;
}

/** Free slots for a garment today = capacity − (orders in hand today + open interests). TR-03. */
export function freeSlots(tailor, garment) {
  const cap = tailor.dailyCapacity?.[garment] ?? 0;
  const used = (tailor.inHandToday?.[garment] ?? 0) + (tailor.openInterests ?? 0);
  return Math.max(0, cap - used);
}

export function openInterestLimit(tailor, city) {
  return city.openInterestLimits[tailor.premium ? 'premium' : tailor.level] ?? 1;
}

/**
 * Tailors to ring for a request (MT-01). Each tailor gets its own price for the request
 * (base price for the garment + add-ons) because limits apply to the tailor's own price.
 */
export function eligibleTailors(request, tailors, city) {
  return tailors
    .filter((t) => t.cityId === request.cityId && t.online && t.status === 'approved')
    .filter((t) => !request.targetTailorUid || t.uid === request.targetTailorUid)
    .map((t) => ({ t, price: priceFor(t, request), km: distanceKm(t.geo, request.geo) }))
    .filter(({ km }) => km <= city.radiusKm)
    .filter(({ t }) => (t.skills || []).includes(request.garment))
    .filter(({ t, price }) => price != null && typeLimitProblems(t, { ...request, orderValue: price }, city.tailorLimits).length === 0)
    .filter(({ t }) => freeSlots(t, request.garment) >= 1)
    .filter(({ t }) => (t.openInterests ?? 0) < openInterestLimit(t, city))
    .map(({ t, price, km }) => ({ uid: t.uid, price, km: Math.round(km * 10) / 10 }));
}

/** Tailor's price for a request: garment base price × qty + add-on prices. null if the tailor doesn't price it. */
export function priceFor(tailor, request) {
  const base = tailor.priceList?.[request.garment];
  if (base == null) return null;
  const addOns = (request.addOns || []).reduce((s, a) => s + (tailor.addOnPrices?.[a] ?? 0), 0);
  return (base + addOns) * (request.qty || 1);
}

/**
 * Ready date assuming every open interest is won (MT-03): days needed = ceil((work in hand + this) / capacity)
 * + the tailor's usual days for the garment. The tailor may move it later, never earlier.
 */
export function readyDate(tailor, garment, from = new Date()) {
  const cap = Math.max(1, tailor.dailyCapacity?.[garment] ?? 1);
  const queue = (tailor.inHandTotal?.[garment] ?? 0) + (tailor.openInterests ?? 0) + 1;
  const days = Math.ceil(queue / cap) + (tailor.usualDays?.[garment] ?? 2);
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  d.setHours(18, 0, 0, 0);
  return d;
}

/** Rank score: rating, distance, ready date, on-time, level — never who tapped first. Higher is better. */
export function rankScore(offer) {
  const levelPts = offer.premium ? 2 : ({ basic: 0, verified: 1 }[offer.level] ?? 0);
  const days = Math.max(0, (new Date(offer.readyDate) - Date.now()) / 86400000);
  return (offer.rating ?? 4) * 20 + (offer.onTimePct ?? 80) * 0.3 + levelPts * 6 - (offer.km ?? 0) * 2 - days * 3;
}

/** Back-outs: 2 in a month drops the tailor one level (TR-05). */
export function levelAfterBackOut(level, backOutsThisMonth) {
  if (backOutsThisMonth < 2) return level;
  return { verified: 'basic', basic: 'basic' }[level] ?? 'basic';
}
