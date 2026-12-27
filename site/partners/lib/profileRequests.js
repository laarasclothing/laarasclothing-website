// Edit / delete profile requests (Lalit, 15 Dec 2026): every role can ask to change its profile or delete it;
// nothing changes until Laara's admin approves. Shared by the app and Cloud Functions.

import { cleanVehicleNo, cleanDlNo } from './riders.js';

export const PROFILE_ROLES = ['customer', 'tailor', 'designer', 'rider'];
export const VEHICLES = ['bike', 'scooter']; // no cycle: every rider needs a vehicle number + licence (27 Dec 2026)

/** The fields each role may change, with the longest text kept. */
export const PROFILE_FIELDS = {
  customer: { name: 60, area: 60, address: 200 },
  // Partners (Lalit 16 Dec 2026): name, gender and KYC are locked; work/Studio location, mobile and UPI can change.
  // The partner also picks their city (16 Dec 2026); the server checks it is one of ours.
  tailor: { cityId: 30, area: 60, geo: 40, phone: 10, upi: 80 },
  designer: { cityId: 30, area: 60, geo: 40, phone: 10, upi: 80, label: 60, bio: 300, instagram: 60 },
  rider: { cityId: 30, phone: 10, zones: 120, vehicle: 10, vehicleNo: 16, dlNo: 20, upi: 80, emergencyName: 60, emergencyPhone: 10 },
};

const UPI = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const GEO = /^-?\d{1,2}\.\d+,-?\d{1,3}\.\d+$/;

/** A map pin as the text the edit form keeps ("lat,lng", 6 decimals). Pins are stored as [lat, lng] like at sign-up. */
export function geoText(g) {
  const [lat, lng] = Array.isArray(g) ? g : g ? [g.lat, g.lng] : [];
  return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(6)},${lng.toFixed(6)}` : '';
}
/** "lat,lng" back to a pin, or null. */
export function parseGeo(s) {
  if (!GEO.test(String(s || ''))) return null;
  const [lat, lng] = String(s).split(',').map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

/** Keep only allowed, non-empty, trimmed fields for the role. */
export function cleanChanges(role, changes = {}) {
  const fields = PROFILE_FIELDS[role] || {};
  const out = {};
  for (const [k, max] of Object.entries(fields)) {
    if (changes[k] == null) continue;
    const v = String(changes[k]).trim().slice(0, max);
    if (v) out[k] = v;
  }
  return out;
}

/** Problems with an edit request: [] when it can go to the admin. */
export function changeProblems(role, changes = {}) {
  if (!PROFILE_ROLES.includes(role)) return ['role'];
  const c = cleanChanges(role, changes);
  const p = [];
  if (!Object.keys(c).length) p.push('nothing');
  if (c.name != null && c.name.length < 2) p.push('name');
  if (c.phone != null && !/^\d{10}$/.test(c.phone)) p.push('phone');
  if (c.emergencyPhone != null && !/^\d{10}$/.test(c.emergencyPhone)) p.push('emergencyPhone');
  if (c.upi != null && !UPI.test(c.upi)) p.push('upi');
  if (c.geo != null && !parseGeo(c.geo)) p.push('geo');
  if (c.vehicle != null && !VEHICLES.includes(c.vehicle)) p.push('vehicle');
  if (c.vehicleNo != null && !cleanVehicleNo(c.vehicleNo)) p.push('vehicleNo');
  if (c.dlNo != null && !cleanDlNo(c.dlNo)) p.push('dlNo');
  return p;
}

/** Firestore patch for the approved edit: which collection and which fields. */
export function applyPatch(role, changes) {
  const c = cleanChanges(role, changes);
  if (role === 'customer') return { col: 'users', patch: c, pub: null };
  if (role === 'rider') {
    const patch = {};
    if (c.name) patch.name = c.name;
    if (c.phone) patch.phone = c.phone;
    if (c.cityId) patch.cityId = c.cityId;
    if (c.zones) patch.zones = c.zones.split(',').map((z) => z.trim()).filter(Boolean).slice(0, 10);
    if (c.vehicle) patch.vehicle = c.vehicle;
    if (c.vehicleNo) patch.vehicleNo = cleanVehicleNo(c.vehicleNo);
    if (c.dlNo) patch['documents.dlNo'] = cleanDlNo(c.dlNo);
    if (c.upi) patch['payout.upi'] = c.upi;
    if (c.emergencyName) patch['emergencyContact.name'] = c.emergencyName;
    if (c.emergencyPhone) patch['emergencyContact.phone'] = c.emergencyPhone;
    return { col: 'riders', patch, pub: null };
  }
  const patch = {};
  const pub = {};
  if (c.name) { patch.name = c.name; patch.nameLower = c.name.toLowerCase(); pub.name = c.name; pub.nameLower = patch.nameLower; }
  if (c.area) { patch.area = c.area; pub.area = c.area; }
  if (c.phone) patch.phone = c.phone;
  if (c.upi) patch['payout.upi'] = c.upi;
  if (c.geo && parseGeo(c.geo)) patch.geo = parseGeo(c.geo);
  if (c.cityId) { patch.cityId = c.cityId; pub.cityId = c.cityId; }
  if (c.label) { patch['designer.label'] = c.label; pub.label = c.label; }
  if (c.bio) { patch['designer.bio'] = c.bio; pub.bio = c.bio; }
  if (c.instagram) { patch['designer.instagram'] = c.instagram; pub.instagram = c.instagram; }
  return { col: 'partners', patch, pub: Object.keys(pub).length ? pub : null };
}

/** Current values shown in the edit form, from the role's record. */
export function currentValues(role, rec = {}) {
  if (role === 'customer') return { name: rec.name || '', area: rec.area || '', address: rec.address || '' };
  if (role === 'rider') return { cityId: rec.cityId || '', phone: String(rec.phone || '').replace(/^\+?91(?=\d{10}$)/, ''), zones: (rec.zones || []).join(', '), vehicle: rec.vehicle || '', vehicleNo: rec.vehicleNo || '', dlNo: rec.documents?.dlNo || '', upi: rec.payout?.upi || '', emergencyName: rec.emergencyContact?.name || '', emergencyPhone: rec.emergencyContact?.phone || '' };
  const base = { cityId: rec.cityId || '', area: rec.area || '', geo: geoText(rec.geo), phone: String(rec.phone || '').replace(/^\+?91(?=\d{10}$)/, ''), upi: rec.payout?.upi || '' };
  if (role === 'designer') return { ...base, label: rec.designer?.label || rec.label || '', bio: rec.designer?.bio || rec.bio || '', instagram: rec.designer?.instagram || rec.instagram || '' };
  return base;
}

/** Only the fields that differ from the current record. */
export function diffChanges(role, current, edited) {
  const c = cleanChanges(role, edited);
  return Object.fromEntries(Object.entries(c).filter(([k, v]) => String(current?.[k] ?? '').trim() !== v));
}
