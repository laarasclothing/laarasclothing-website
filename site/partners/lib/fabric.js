// Fabric for custom work and designer designs (canvas 9a and 30a, 13 Dec 2026). After booking, Laara's Studio (or the
// stitching partner) sends fabric options as photos; the customer ticks up to 3; a Fit Expert brings them home, the
// customer chooses there and is measured in the same visit. 1st fabric visit free, each later one costs fees.fabricVisit.
// The fabric price is set after the choice; it is added to the balance due on delivery.
export const FABRIC_PICK_MAX = 3;
export const FABRIC_OPTIONS_MAX = 8;
export const FABRIC_SOURCES = ['laaras', 'own'];

/** A new consultation record for an order whose fabric Laara's sources. */
export const newConsult = () => ({ status: 'selecting', options: [], picked: [], visits: 0, visit: null, final: null });

export function cleanFabricOptions(list) {
  return (list || []).slice(0, FABRIC_OPTIONS_MAX).map((o, i) => ({
    id: String(o.id || `f${i + 1}`).slice(0, 20),
    name: String(o.name || '').trim().slice(0, 60),
    pricePerM: Math.round(Number(o.pricePerM) || 0),
    metres: Math.round((Number(o.metres) || 0) * 10) / 10,
    photoUrl: typeof o.photoUrl === 'string' ? o.photoUrl : null,
  }));
}
export function fabricOptionsProblems(list) {
  const p = [];
  if (!list?.length) p.push('none');
  if ((list || []).some((o) => !String(o.name || '').trim())) p.push('name');
  if ((list || []).some((o) => !(Number(o.pricePerM) > 0) || !(Number(o.metres) > 0))) p.push('price');
  return p;
}

/** The customer's ticks: known option ids only, at most FABRIC_PICK_MAX. */
export function pickProblems(consult, ids) {
  const known = new Set((consult?.options || []).map((o) => o.id));
  if (!Array.isArray(ids) || !ids.length) return ['none'];
  if (ids.length > FABRIC_PICK_MAX) return ['tooMany'];
  if (ids.some((id) => !known.has(id))) return ['unknown'];
  return [];
}

/** Fee for the next fabric visit: free the first time. */
export const fabricVisitFee = (consult, fees) => ((consult?.visits || 0) >= 1 ? Number(fees?.fabricVisit || 0) : 0);

/** Price of an option for the metres needed (whole rupees). */
export const optionCost = (o) => Math.round((Number(o?.pricePerM) || 0) * (Number(o?.metres) || 0));
