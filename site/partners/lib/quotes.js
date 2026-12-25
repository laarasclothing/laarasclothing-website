// Custom work quotes (canvas 9, 13 Dec 2026): quoted by Laara's Studio and the city's Premium Partner tailors, all
// within quoteReplyHours. The customer accepts one. If a Premium Partner doesn't reply in time, the Studio's quote
// stands (it is the one confirmed for the customer).
const HOUR = 3600000;

/** Has the partners' reply window closed? */
export const partnerWindowOpen = (q, city, now = Date.now()) => now <= (q?.askedAt ?? q?.createdAt ?? 0) + (Number(city?.quoteReplyHours) || 2) * HOUR;

/** What is wrong with a Premium Partner's offer (keys for pquote.problem.*). */
export function offerProblems(q, partnerUid, offer, city, now = Date.now()) {
  const p = [];
  if (!q || !['asked', 'quoted'].includes(q.status)) p.push('closed');
  else if (!(q.partnerUids || []).includes(partnerUid)) p.push('notAsked');
  else if (!partnerWindowOpen(q, city, now)) p.push('late');
  if (!(Number(offer?.price) > 0)) p.push('price');
  const d = Number(offer?.days);
  if (!(Number.isInteger(d) && d >= 1 && d <= 120)) p.push('days');
  return p;
}

/** Every quote the customer can accept: the Studio's (once sent) and each partner offer. */
export function quoteOptions(q) {
  const out = [];
  if (q?.status === 'quoted' && q.price > 0) out.push({ key: 'studio', offerUid: null, name: null, isStudio: true, price: q.price, days: q.readyDays || 14, notes: q.notes || '' });
  if (['asked', 'quoted'].includes(q?.status)) {
    for (const o of Object.values(q.offers || {})) out.push({ key: o.uid, offerUid: o.uid, name: o.name, isStudio: false, price: o.price, days: o.days, notes: o.notes || '' });
  }
  return out;
}

/** The accepted choice (null when it no longer exists). */
export const quoteChoice = (q, offerUid = null) => quoteOptions(q).find((o) => (offerUid ? o.offerUid === offerUid : o.isStudio)) || null;

/** The customer may edit the request until the first quote arrives (Lalit 14 Dec 2026). */
export const canEditQuote = (q) => q?.status === 'asked' && !(q.price > 0) && !Object.keys(q.offers || {}).length && !q.designBy;
