import { distanceKm } from './matching.js';
// Pricing and payouts (decided 26 Nov 2026). Every rupee value comes from the city
// document (cities/{id}.fees and .commissionPct) — never typed into a screen (PY-12).

/** Round to the nearest rupee. */
export const rupees = (n) => Math.round(n);

/**
 * What the customer pays for an order.
 * @param {object} p
 * @param {number} p.orderValue   stitching + add-ons (tailor's price)
 * @param {object} p.fees         city fees {pickupDelivery, trial, repeatTrial}
 * The Fit Expert visit is free (8 Dec 2026): one ₹59 covers pickup, delivery and measuring.
 * @param {number} [p.repeatTrialsCharged] repeat trials the customer pays for
 * @param {number} [p.discount]   launch-offer or coupon amount (positive number)
 */
export function customerTotal({ orderValue, fees, repeatTrialsCharged = 0, discount = 0, designFee = 0 }) {
  const lines = [
    { key: 'orderValue', amount: orderValue },
    ...(designFee > 0 ? [{ key: 'designFee', amount: designFee }] : []), // designer collections (11 Dec 2026)
    { key: 'pickupDelivery', amount: fees.pickupDelivery },
    { key: 'trial', amount: fees.trial ?? 0 },
  ];
  if (repeatTrialsCharged > 0) lines.push({ key: 'repeatTrial', amount: fees.repeatTrial * repeatTrialsCharged });
  if (discount > 0) lines.push({ key: 'discount', amount: -discount });
  const total = Math.max(0, lines.reduce((s, l) => s + l.amount, 0));
  return { lines, total };
}

/** Tailor payout: order value less the commission (GST included in the commission). ₹900 at 15% → ₹765. */
export function tailorPayout(orderValue, commissionPct, deductions = 0) {
  const commission = rupees((orderValue * commissionPct) / 100);
  return { commission, payout: Math.max(0, orderValue - commission - deductions), deductions };
}

/** GST inside a GST-inclusive amount (18% default). */
export function gstInside(amount, ratePct = 18) {
  return Math.round((amount * ratePct) / (100 + ratePct) * 100) / 100;
}

/**
 * Who pays for a repeat trial (DL-03).
 * cause: 'tailor' | 'fitExpert' | 'customer' | 'skipped'
 * Returns {customerCharge, tailorDeduction, laarasCost}. tripCost = rider pay for the trip.
 */
export function repeatTrialCharge(cause, fees, tripCost) {
  switch (cause) {
    case 'tailor': return { customerCharge: 0, tailorDeduction: tripCost, laarasCost: 0 };
    case 'fitExpert': return { customerCharge: 0, tailorDeduction: 0, laarasCost: tripCost };
    case 'customer':
    case 'skipped': return { customerCharge: fees.repeatTrial, tailorDeduction: 0, laarasCost: Math.max(0, tripCost - fees.repeatTrial) };
    default: throw new Error(`Unknown repeat-trial cause: ${cause}`);
  }
}

/** Delivery task kind for an order (OR-07): stitching with trial, alteration fit check, or plain. */
export function deliveryKind({ isAlteration, trialWanted }) {
  if (isAlteration) return 'fitCheckDelivery';
  return trialWanted ? 'trialDelivery' : 'delivery';
}

/** Snapshot of the city's money settings, copied onto each order so later changes never alter it (D2). */
/**
 * Pickup + delivery for an address (Lalit 30 Dec 2026): fees.pickupDelivery (₹59) up to fees.farKm (5 km) from the
 * Studio pin, fees.pickupDeliveryFar (₹89) beyond it. Straight-line distance; no location known = the near price.
 */
export function pickupFeeFor(city, geo) {
  const f = city?.fees || {};
  const centre = city?.studio?.geo || city?.centre;
  const g = Array.isArray(geo) ? geo : geo && geo.lat != null ? [geo.lat, geo.lng] : null;
  if (f.pickupDeliveryFar == null || !g || !centre) return f.pickupDelivery;
  return distanceKm(centre, g) > (f.farKm ?? 5) ? f.pickupDeliveryFar : f.pickupDelivery;
}

export function orderMoneySnapshot(city, geo = null) {
  return { fees: { ...city.fees, pickupDelivery: pickupFeeFor(city, geo) }, commissionPct: city.commissionPct };
}
