// Designer collections (11 Dec 2026). A designer lists their own designs, with their name, in the Laara's
// catalogue and sets a design fee per piece. The customer pays: stitching price + design fee + the usual
// pickup-and-delivery fee, in one order. The design fee is the designer's own service: the customer gets a
// design-fee receipt issued by Laara's on the designer's behalf (no GST from an unregistered designer),
// attached to Laara's invoice. Only Laara's Studio and the city's Premium Partners (1–3 per city) stitch
// these designs. The designer is paid the fee (less designFeeCommissionPct, 0% since 29 Dec 2026) once the order is delivered.
import { findStyle, occasionOf } from './catalogue.js';

export const MAX_DESIGN_PHOTOS = 6;

/** Problems in a design a designer wants to list (empty = ready). */
export function designProblems(d, city) {
  const p = [];
  if (!d || String(d.title || '').trim().length < 3) p.push('title');
  const style = findStyle(d?.styleId);
  if (!style || style.quote || style.addOn || style.group === 'alteration') p.push('style');
  const fee = Number(d?.fee);
  if (!(Number.isInteger(fee) && fee >= (city?.designFeeMin ?? 50) && fee <= (city?.designFeeMax ?? 5000))) p.push('fee');
  const photos = Array.isArray(d?.photos) ? d.photos.filter(Boolean) : [];
  if (photos.length < 1 || photos.length > MAX_DESIGN_PHOTOS) p.push('photos');
  if (String(d?.details || '').length > 600) p.push('details');
  // Lalit 29 Dec 2026 ("take consent while onboarding"): the designer confirms rights to the design + photos and allows ads use, on every save.
  if (d?.rightsOk !== true) p.push('rights');
  return p;
}

/** Why the admin hid a designer's design (Lalit 25 Dec 2026: admin may hide any design, telling the designer why). */
export const DESIGN_HIDE_REASONS = ['photos', 'copy', 'wrongInfo', 'fee', 'quality', 'policy', 'other'];
export function designHideProblem(reason, note) {
  if (!DESIGN_HIDE_REASONS.includes(reason)) return 'reason';
  if (reason === 'other' && String(note || '').trim().length < 5) return 'note';
  if (String(note || '').length > 300) return 'note';
  return null;
}

/** The stored design: only known fields, trimmed. */
export function cleanDesign(d, designer, cityId) {
  return {
    title: String(d.title).trim().slice(0, 60),
    details: String(d.details || '').trim().slice(0, 600),
    styleId: d.styleId,
    fee: Number(d.fee),
    photos: d.photos.filter(Boolean).slice(0, MAX_DESIGN_PHOTOS),
    designerUid: designer.uid,
    designerName: designer.name || '',
    cityId,
    listed: d.listed !== false,
  };
}

// Lalit 25 Dec 2026: a designer's change to a live design (title, details, style, fee, photos) waits for the admin's OK;
// the design keeps its old version until then. Hiding or showing their own design stays instant.
export const DESIGN_EDIT_KEYS = ['title', 'details', 'styleId', 'fee', 'photos'];
/** The changed fields of an edit (empty = nothing that needs approval). */
export function designEditChanges(old, clean) {
  return DESIGN_EDIT_KEYS.filter((k) => JSON.stringify(old?.[k] ?? null) !== JSON.stringify(clean?.[k] ?? null));
}

/** Designs a customer sees in a city: listed, from a listed designer, newest first. */
export function listedDesigns(designs, cityId, listedDesigners = null) {
  return (designs || [])
    // Lalit 25 Dec 2026: fashion designers are open to all of India, so every design shows in every Studio city.
    .filter((d) => d.listed !== false && !d.underReview && !d.adminHidden && (!listedDesigners || listedDesigners.has(d.designerUid))) // under review (28a): new orders pause
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/** "Starting from" price of a design: the Studio's catalogue price for its base style + the design fee. */
export function designFromPrice(d) {
  const style = findStyle(d?.styleId);
  if (!style || style.price == null) return null;
  return style.price + (Number(d.fee) || 0);
}

/** Who may stitch a design: Laara's Studio or a Premium Partner. */
export const canStitchDesign = (option) => !!option && (option.isStudio === true || option.premium === true);

const p2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Split of a design fee (Lalit, 11 Dec 2026; 0% from 29 Dec 2026, so the designer keeps it all): Laara's keeps designFeeCommissionPct of the fee plus GST
 * (designFeeGstPct, 18%) on that commission; the designer gets the rest. ₹1,000 → commission ₹175, GST ₹31.50,
 * designer ₹793.50. laaras = commission + GST (what is held back from the designer).
 */
export function designFeeSplit(fee, city, onlineShare = 1) {
  const f = p2(Number(fee) || 0);
  const commission = p2(f * (city?.designFeeCommissionPct ?? 0) / 100);
  const gst = p2(commission * (city?.designFeeGstPct ?? 18) / 100);
  // Lalit 30 Dec 2026: the designer bears the payment gateway charge (+ GST on it) on the part of the fee paid online.
  const share = Math.min(1, Math.max(0, Number(onlineShare) || 0));
  const gateway = p2(f * share * (city?.designFeeGatewayPct ?? 0) / 100);
  const gatewayGst = p2(gateway * (city?.designFeeGatewayGstPct ?? 18) / 100);
  const laaras = p2(commission + gst);
  return { fee: f, commission, gst, gateway, gatewayGst, laaras, designer: p2(Math.max(0, f - laaras - gateway - gatewayGst)) };
}

/** Designer's payments screen (11 Dec 2026): money due and paid, and one row per month for the statement. */
export function designerSummary(fees = []) {
  const sum = (list, k) => p2(list.reduce((s, f) => s + (Number(f[k]) || 0), 0));
  const due = fees.filter((f) => f.state === 'due');
  const paid = fees.filter((f) => f.state === 'paid');
  const byMonth = {};
  for (const f of fees) {
    const m = f.month || (f.deliveredAt || f.createdAt ? new Date(f.deliveredAt || f.createdAt).toISOString().slice(0, 7) : 'unknown');
    (byMonth[m] = byMonth[m] || []).push(f);
  }
  const months = Object.keys(byMonth).sort().reverse().map((month) => {
    const l = byMonth[month];
    return { month, orders: l.length, fee: sum(l, 'fee'), commission: sum(l, 'commission'), gst: sum(l, 'gst'), gateway: p2(sum(l, 'gateway') + sum(l, 'gatewayGst')), amount: sum(l, 'amount'), paid: sum(l.filter((f) => f.state === 'paid'), 'amount') };
  });
  return { due: sum(due, 'amount'), paid: sum(paid, 'amount'), orders: fees.length, months };
}

// Step 4 (21 Dec 2026, Lalit): designers' designs shown on the stitch page, filtered by garment and occasion.
// Garment section and occasion come from the design's base style, so designers fill in nothing extra.
export const NEW_DESIGN_DAYS = 14;
export const designSection = (d) => findStyle(d?.styleId)?.section || null;
export const designOccasion = (d) => (d?.styleId ? occasionOf(d.styleId) : null);
const ms = (v) => (typeof v === 'number' ? v : v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v instanceof Date ? v.getTime() : 0);
export const isNewDesign = (d, now = Date.now(), days = NEW_DESIGN_DAYS) => { const t = ms(d?.createdAt); return !!t && now - t <= days * 86400000; };

/** Designs matching the chosen garment section, occasion and designer ('all' or empty = any). */
export function filterDesigns(designs, { section = 'all', occasion = 'all', designer = '' } = {}) {
  return (designs || []).filter((d) => (section === 'all' || designSection(d) === section)
    && (occasion === 'all' || designOccasion(d) === occasion)
    && (!designer || d.designerUid === designer));
}

/** Garment sections that have at least one design, in catalogue order. */
export function designSections(designs, order = []) {
  const have = new Set((designs || []).map(designSection).filter(Boolean));
  return order.filter((s) => have.has(s));
}

/** Designers with their number of designs, most designs first. */
export function designersOf(designs) {
  const m = new Map();
  for (const d of designs || []) {
    if (!d.designerUid) continue;
    const e = m.get(d.designerUid) || { uid: d.designerUid, name: d.designerName || '', count: 0 };
    e.count += 1; m.set(d.designerUid, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
