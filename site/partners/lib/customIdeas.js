// Ideas for "Your own design or bridal" (21 Dec 2026, Lalit "Go"): customers browse by occasion and level, pick an
// idea, and the custom request opens with that design filled in. Prices come from the catalogue (plain stitching,
// "from"); quote-only styles show "price after a free talk". Handwork is always priced by the Studio on the quote.
import { findStyle } from './catalogue.js';

export const IDEA_OCCASIONS = ['wedding', 'haldi', 'sangeet', 'reception', 'karwa', 'festive'];
export const IDEA_LEVELS = ['basic', 'designer', 'bridal'];
export const HANDWORK = ['zardozi', 'sequins', 'mirror', 'gota', 'pearls', 'resham'];

const W = 'wedding'; const H = 'haldi'; const S = 'sangeet'; const R = 'reception'; const K = 'karwa'; const F = 'festive';
const b = 'basic'; const d = 'designer'; const br = 'bridal';
// [style id, request garment, occasions, levels]
const LIST = [
  ['skirt-lehenga-bridal', 'lehenga', [W, R], [br]],
  ['blouse-designer-blouse', 'blouse', [W, R, S, K, F], [d, br]],
  ['skirt-mermaid-skirt', 'lehenga', [R, S], [d, br]],
  ['blouse-princess-cut-blouse', 'blouse', [W, R], [d, br]],
  ['suit-gharara-suit', 'kurti', [W, H, S], [d, br]],
  ['suit-sharara-suit', 'kurti', [S, H, W], [d]],
  ['skirt-circle-skirt', 'lehenga', [S, H, F], [b, d]],
  ['skirt-tiered-skirt', 'lehenga', [H, S, F], [b, d]],
  ['skirt-knife-pleated-skirt', 'lehenga', [S, R], [d]],
  ['blouse-jacket-blouse', 'blouse', [S, F], [d]],
  ['blouse-padded-blouse', 'blouse', [W, R, K], [b, d]],
  ['blouse-katori-blouse', 'blouse', [K, F, W], [b, d]],
  ['suit-anarkali-suit', 'kurti', [W, F, K, S], [b, d]],
  ['suit-pakistani-suit', 'kurti', [F, R, K], [b, d]],
  ['suit-palazzo-suit', 'kurti', [H, F], [b]],
  ['men-sherwani-coat', 'mensTop', [W, R], [d, br]],
  ['men-nehru-jacket', 'mensTop', [S, R, F], [d]],
  ['men-kurta-pajama-set', 'mensTop', [H, S, F, W], [b, d]],
  ['men-pathani-suit', 'mensTop', [F], [b]],
  ['kids-lehenga-choli', 'kids', [W, F, S], [b, d]],
  ['kids-boys-kurta-pajama', 'kids', [W, F, H], [b]],
];
export const IDEAS = LIST.map(([styleId, garment, occasions, levels]) => ({ styleId, garment, occasions, levels })).filter((i) => findStyle(i.styleId));
const BY_STYLE = Object.fromEntries(IDEAS.map((i) => [i.styleId, i]));
export const findIdea = (styleId) => BY_STYLE[styleId] || null;

/** Ideas for an occasion and level, in list order (best first). */
export const ideasFor = (occasion, level) => IDEAS.filter((i) => (!occasion || i.occasions.includes(occasion)) && (!level || i.levels.includes(level)));

/** Catalogue "from" price of an idea (plain stitching), or null when the Studio quotes it. */
export function ideaFromPrice(styleId) {
  const s = findStyle(styleId);
  return s && !s.quote && s.price ? s.price : null;
}

/** Keep only known values on a custom request (server and app). */
export function cleanIdeaFields(d = {}) {
  return {
    styleId: findIdea(d.styleId) ? d.styleId : null,
    occasion: IDEA_OCCASIONS.includes(d.occasion) ? d.occasion : null,
    level: IDEA_LEVELS.includes(d.level) ? d.level : null,
    handwork: [...new Set((Array.isArray(d.handwork) ? d.handwork : []).filter((h) => HANDWORK.includes(h)))],
  };
}

const DAY = 86400000;
/** Event-date check: ready 7 days before (bufferDays); 'tight' when that leaves under 7 working days from today. */
export function eventCheck(eventDate, now = Date.now(), bufferDays = 7) {
  if (!eventDate) return null;
  const readyBy = eventDate - bufferDays * DAY;
  const daysLeft = Math.floor((readyBy - now) / DAY);
  return { readyBy, daysLeft, tight: daysLeft < 7 };
}
