// Catalogue rules (8 Dec 2026 flow): find a style, its design choices and the price of one
// garment = style price + design extras + lining + add-ons, × quantity, + express.
// Laara's Studio uses the catalogue price; a tailor's own price replaces the style price only.
import { SECTIONS, NECKS, SLEEVES, BACKS, LINING } from './data/catalogue.js';

export { SECTIONS, NECKS, SLEEVES, BACKS, LINING };

const ALL = SECTIONS.flatMap((s) => s.items.map((it) => ({ ...it, section: s.id, group: s.group })));
const BY_ID = Object.fromEntries(ALL.map((it) => [it.id, it]));
// Men's kurta, kurta-pajama and Pathani (20 Dec 2026, Lalit): only men's necks and sleeves (designs 'NS'),
// taken from the same lists at the same prices.
export const MEN_NECKS = ['round-neck', 'v-neck', 'placket-neck', 'mandarin-collar', 'shirt-collar', 'potli-button-neck'].map((k) => NECKS.find((d) => d.id === `neck-${k}`)).filter(Boolean);
export const MEN_SLEEVES = ['full-sleeve', 'three-quarter', 'elbow-sleeve', 'cuff-sleeve', 'button-sleeve'].map((k) => SLEEVES.find((d) => d.id === `sleeve-${k}`)).filter(Boolean);
const MEN_PIC = new Set([...MEN_NECKS, ...MEN_SLEEVES].map((d) => d.id));
/** Picture id of a design on a style: men's styles show men's kurta pictures (20 Dec 2026, Lalit). */
export function designPicId(style, id) {
  return /[NS]/.test(String(style?.designs || '')) && MEN_PIC.has(id) ? `men-${id}` : id;
}
const DESIGN_LISTS = { n: NECKS, s: SLEEVES, b: BACKS, N: MEN_NECKS, S: MEN_SLEEVES };
const DESIGN_KIND = { n: 'neck', s: 'sleeve', b: 'back', N: 'neck', S: 'sleeve' };
const DESIGN_BY_ID = Object.fromEntries([...NECKS, ...SLEEVES, ...BACKS].map((d) => [d.id, d]));

/** Every style a customer can order (no add-ons, no quote-only items). */
export const orderableStyles = (sectionId) => ALL.filter((it) => (!sectionId || it.section === sectionId) && !it.addOn && !it.quote);
export const findStyle = (id) => BY_ID[id] || null;
export const findDesign = (id) => DESIGN_BY_ID[id] || null;
export const sectionOf = (id) => SECTIONS.find((s) => s.id === id) || null;
/** Add-ons that go with new stitching (lace, padding, latkans). */
export const ADD_ONS = ALL.filter((it) => it.addOn);

/** Lowest price in a section, for "from ₹…" tiles. */
export function fromPrice(sectionId) {
  const prices = orderableStyles(sectionId).map((it) => it.price).filter((p) => p != null);
  return prices.length ? Math.min(...prices) : null;
}

/** Which design pickers a style shows: neck, sleeve, back. */
export function designPickers(style) {
  return String(style?.designs || '').split('').filter((k) => DESIGN_LISTS[k]).map((k) => ({ kind: DESIGN_KIND[k], options: DESIGN_LISTS[k] }));
}

// Add-ons by garment (20 Dec 2026, Lalit): padding only with blouses; lace and latkans with women's and girls'
// wear; none for men's or boys' wear.
const WOMEN_SECTIONS = ['suit', 'blouse', 'kurti', 'bottoms', 'skirts'];
const GIRLS_ITEMS = ['kids-frock', 'kids-girls-suit', 'kids-lehenga-choli'];
/** The add-ons a style may take. */
export function addOnsFor(style) {
  if (!style || style.addOn || style.quote) return [];
  const women = WOMEN_SECTIONS.includes(style.section) || GIRLS_ITEMS.includes(style.id);
  if (!women) return [];
  return ADD_ONS.filter((a) => a.id !== 'alter-padding-cups' || style.section === 'blouse');
}

/** Lining choices for a style: [] (none), or the keys from LINING it may take. */
export function liningChoices(style) {
  if (!style?.lining) return [];
  return style.lining === 'suit' ? ['kurti', 'full'] : [style.lining];
}

// Studio prices (13 Dec 2026): the Studio Manager (or admin) may change a style's Studio price or hide it for her
// city: city.studioPrices = {styleId: ₹}, city.studioHidden = [styleId]. New orders only; other tailors keep their own.
/** The Studio's price for a style in this city. */
export const studioPrice = (style, city) => (style ? (city?.studioPrices?.[style.id] ?? style.price) : null);
/** Is this style switched off for the Studio in this city? */
export const studioHides = (id, city) => (city?.studioHidden || []).includes(id);
/** Lowest Studio price in a section, after the city's changes; hidden styles left out. */
export function studioFromPrice(sectionId, city) {
  const prices = orderableStyles(sectionId).filter((it) => !studioHides(it.id, city)).map((it) => studioPrice(it, city)).filter((p) => p != null);
  return prices.length ? Math.min(...prices) : null;
}
const MAX_PRICE = 100000;
export function studioPriceProblems(prices, hidden) {
  const out = [];
  if (!prices || typeof prices !== 'object' || Array.isArray(prices)) out.push('prices');
  else for (const [id, p] of Object.entries(prices)) {
    if (!BY_ID[id] || BY_ID[id].quote) { out.push('unknownStyle'); break; }
    if (!Number.isInteger(p) || p < 0 || p > MAX_PRICE) { out.push('price'); break; }
  }
  if (hidden != null && (!Array.isArray(hidden) || hidden.some((id) => !BY_ID[id]))) out.push('hidden');
  return out;
}
export const cleanStudioPrices = (prices) => Object.fromEntries(Object.entries(prices || {}).filter(([id, p]) => BY_ID[id] && Number.isInteger(p) && p >= 0 && p <= MAX_PRICE));
export const cleanHidden = (hidden) => [...new Set((hidden || []).filter((id) => BY_ID[id]))].slice(0, 500);

/** Express: +pct of the stitching total, at least min (both from the city settings). */
export const expressCharge = (subtotal, city) => Math.max(city.expressMin ?? 0, Math.round((subtotal * (city.expressPct ?? 0)) / 100));

/**
 * Price of a selection.
 * @param {object} sel {styleId, designs: {neck, sleeve, back}, lining: null|'blouse'|'kurti'|'full', addOns: [ids], qty, express}
 * @param {number} [base] the tailor's own price for the style (default: catalogue price)
 * @param {object} city   for express pct/min
 * @returns {{lines: {key, id?, amount}[], each: number, subtotal: number, total: number}} each = one garment; total includes qty and express
 */
export function priceSelection(sel, city, base) {
  const style = findStyle(sel.styleId);
  if (!style || style.quote) return null;
  const stylePrice = base ?? style.price;
  if (stylePrice == null) return null;
  const lines = [{ key: 'style', id: style.id, amount: stylePrice }];
  const allowed = new Set(designPickers(style).flatMap((p) => p.options.map((o) => o.id)));
  for (const id of Object.values(sel.designs || {})) {
    if (!allowed.has(id)) continue;
    const d = findDesign(id);
    if (d && d.price > 0) lines.push({ key: 'design', id, amount: d.price });
  }
  if (sel.lining && liningChoices(style).includes(sel.lining)) lines.push({ key: 'lining', id: sel.lining, amount: LINING[sel.lining] });
  const okAddOns = addOnsFor(style).map((a) => a.id);
  for (const id of new Set(sel.addOns || [])) {
    const a = findStyle(id);
    if (a?.addOn && okAddOns.includes(id)) lines.push({ key: 'addOn', id, amount: a.price });
  }
  const each = lines.reduce((s, l) => s + l.amount, 0);
  const qty = Math.max(1, Math.min(20, Number(sel.qty) || 1));
  const subtotal = each * qty;
  const express = sel.express ? expressCharge(subtotal, city) : 0;
  if (express) lines.push({ key: 'express', amount: express });
  return { lines, each, qty, subtotal, total: subtotal + express };
}

// Catalogue v5 (18 Dec 2026, Lalit "Price will remain the same"): display order, lehenga first,
// saree fall-pico also shown with blouses, and occasion chips. Prices and ids are unchanged.
export const SECTION_ORDER = ['suit', 'kurti', 'blouse', 'bottoms', 'skirts', 'men', 'kids', 'alter'];
/** Sections in the order the app shows them. */
export const displaySections = () => SECTION_ORDER.map(sectionOf).filter(Boolean);
const FIRST = { skirts: ['skirt-lehenga-bridal'] };
const ALSO = { blouse: ['alter-saree-fall-pico'] };
/** Styles shown on a section page: its own (lead styles first) plus styles also listed there. */
export function sectionItems(sectionId) {
  const s = sectionOf(sectionId);
  if (!s) return [];
  const lead = FIRST[s.id] || [];
  const own = [...s.items.filter((it) => lead.includes(it.id)), ...s.items.filter((it) => !lead.includes(it.id))];
  return [...own, ...(ALSO[s.id] || []).map((id) => BY_ID[id]).filter(Boolean)];
}

export const OCCASIONS = ['wedding', 'festival', 'daily'];
const WEDDING = ['suit-anarkali-suit', 'suit-sharara-suit', 'suit-gharara-suit', 'suit-pakistani-suit',
  'blouse-designer-blouse', 'blouse-padded-blouse', 'blouse-katori-blouse', 'blouse-jacket-blouse', 'blouse-princess-cut-blouse', 'blouse-off-shoulder-blouse',
  'skirt-lehenga-bridal', 'skirt-mermaid-skirt', 'skirt-circle-skirt', 'skirt-flared-skirt', 'bottom-sharara', 'bottom-gharara',
  'men-sherwani-coat', 'men-kurta-pajama-set', 'men-nehru-jacket', 'men-pathani-suit',
  'kids-lehenga-choli', 'kids-girls-suit', 'kids-boys-kurta-pajama'];
const FESTIVAL = ['suit-patiala-suit', 'suit-palazzo-suit', 'suit-churidar-suit', 'suit-dhoti-suit',
  'kurti-angrakha-kurti', 'kurti-cape-kurti', 'kurti-jacket-kurti', 'kurti-anarkali-kurti', 'kurti-tiered-kurti', 'kurti-flared-kurti',
  'blouse-halter-blouse', 'skirt-gathered-skirt', 'skirt-tiered-skirt', 'skirt-pleated-skirt', 'skirt-knife-pleated-skirt', 'skirt-high-low-skirt',
  'bottom-patiala-salwar', 'bottom-dhoti-pant', 'men-kurta', 'kids-frock'];
/** Occasion of a style: 'wedding', 'festival' or 'daily' (everything else). */
export const occasionOf = (id) => (WEDDING.includes(id) ? 'wedding' : FESTIVAL.includes(id) ? 'festival' : 'daily');

// Stitch page section 2 tabs (Lalit 21 Dec 2026): Women · Men · Kids · Alteration, each with its own categories.
export const SECTION_GROUPS = { women: ['suit', 'kurti', 'blouse', 'bottoms', 'skirts'], men: ['men'], kids: ['kids'], alter: ['alter'] };
export const groupOfSection = (id) => Object.keys(SECTION_GROUPS).find((g) => SECTION_GROUPS[g].includes(id)) || 'women';
