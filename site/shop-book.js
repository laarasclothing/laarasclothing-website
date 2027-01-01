// Shop cart → real app orders (25 Dec 2026, Lalit: "book like the app"). The cart on shop.html keeps its look;
// "Book pickup" signs the customer in with a WhatsApp code (SMS if WhatsApp isn't possible) and books every cart
// line with Laara's Studio through the app's bookOrder, so the orders appear in My orders, in the app and in Admin.
// Rules come from the app (partners/lib, copied by scripts/sync-from-app.mjs); the server prices every order again.
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, signInAnonymously, onAuthStateChanged,
  getFunctions, httpsCallable, getFirestore, doc, setDoc, collection, getDocs,
} from '/book/fb.js';
import { firebaseConfig, REGION } from '/studio/config.js';
import { findStyle, addOnsFor, priceSelection, studioPrice } from '/partners/lib/catalogue.js';
import { studioOption } from '/partners/lib/booking.js';
import { pickupFeeFor } from '/partners/lib/pricing.js';
import { visitHours, slotInHours } from '/partners/lib/safety.js';
import { pinInfo, addressProblem, locate, words } from '/addr-check.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fns = getFunctions(fb, REGION);
const db = getFirestore(fb);
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;

let cities = null;
let sent = null; // {via:'whatsapp'} | {via:'sms', confirm}
let recaptcha = null;
const phone10 = (u) => String((u && u.phoneNumber) || '').replace(/\D/g, '').slice(-10);
let lastPhone = '';

// Keeps the header's "Hi NAME · My account" (site/ui.js) in step with sign-in on this page.
function markSignedIn(u, name) {
  try {
    if (u && !u.isAnonymous) {
      const old = JSON.parse(localStorage.getItem('laaraSignedIn') || 'null') || {};
      localStorage.setItem('laaraSignedIn', JSON.stringify({ name: name || old.name || '', phone: u.phoneNumber || old.phone || '' }));
    } else localStorage.removeItem('laaraSignedIn');
    window.dispatchEvent(new Event('laaras:user'));
  } catch (e) { /* private mode */ }
}
onAuthStateChanged(auth, (u) => { markSignedIn(u); if (!u) signInAnonymously(auth).catch(() => {}); else if (!cities) loadCities(); });
async function loadCities() {
  try {
    const s = await getDocs(collection(db, 'cities'));
    cities = Object.fromEntries(s.docs.map((d) => { const c = d.data(); return [d.id, { ...c, id: d.id, serviceArea: (c.serviceArea || []).map((q) => [q.lat, q.lng]) }]; }));
  } catch (e) { /* booking will say so */ }
  window.dispatchEvent(new Event('laaras:book-ready'));
}
function cityNow() {
  const id = (window.LAARAS_CITY && window.LAARAS_CITY.id) || 'bhiwani';
  return cities && cities[id] ? { ...(window.LAARAS_CITIES || {})[id], ...cities[id] } : null;
}
/** Signed in with this mobile number already? */
function signedInAs(phone) {
  const u = auth.currentUser;
  return !!(u && !u.isAnonymous && (phone10(u) === phone || (!phone10(u) && lastPhone === phone)));
}
async function sendCode(phone, sms) {
  if (!sms) {
    const r = await call('waOtpSend', { phone }).catch((e) => (/tooSoon|tooMany/.test(String(e.message)) ? Promise.reject(e) : { useSms: true }));
    if (r && r.ok) { sent = { via: 'whatsapp' }; return 'whatsapp'; }
  }
  if (!recaptcha) recaptcha = new RecaptchaVerifier(auth, 'recaptcha', { size: 'invisible' });
  try {
    const c = await signInWithPhoneNumber(auth, `+91${phone}`, recaptcha);
    sent = { via: 'sms', confirm: (code) => c.confirm(code) };
    return 'sms';
  } catch (e) { try { recaptcha.clear(); } catch (x) { /* ignore */ } recaptcha = null; throw e; }
}
async function verify(phone, code) {
  if (!sent) throw new Error('noCode');
  if (sent.via === 'whatsapp') await signInWithCustomToken(auth, (await call('waOtpVerify', { phone, code })).token);
  else await sent.confirm(code);
  lastPhone = phone;
}

/**
 * Turns cart lines into app selections. Add-ons (lace, padding, latkans) join the first garment that may take them.
 * @returns {{sels: object[], problems: string[]}}
 */
function selections(lines, express) {
  const garments = [];
  const addOns = [];
  const problems = [];
  for (const l of lines) {
    const st = findStyle(l.styleId);
    if (!st) { problems.push(`unknown:${l.name}`); continue; }
    if (st.quote || st.price == null) { problems.push(`quote:${l.name}`); continue; }
    if (st.addOn) { addOns.push(l); continue; }
    garments.push({ name: l.name, sel: { styleId: st.id, designs: l.designs || {}, lining: l.lining || null, addOns: [], qty: l.qty || 1, express: !!express } });
  }
  for (const a of addOns) {
    const g = garments.find((x) => addOnsFor(findStyle(x.sel.styleId)).some((o) => o.id === a.styleId) && !x.sel.addOns.includes(a.styleId));
    if (g) g.sel.addOns.push(a.styleId); else problems.push(`addOnAlone:${a.name}`);
  }
  return { garments, problems };
}

/** Problems to show before asking for a code: quote items, add-ons with no garment, Studio not taking an item. */
function check(lines, express) {
  const { garments, problems } = selections(lines, express);
  const c = cityNow();
  if (c) for (const g of garments) if (!studioOption(g.sel, c)) problems.push(`studio:${g.name}`);
  return problems;
}

// Duplicate-order guard (app PR 162): one bookKey per garment for this booking. A retry or double tap of the same
// booking reuses the keys (the server returns the first order again); a successful booking clears them.
const KEYS = 'laaraBookKeys';
const newKey = () => `s${(crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9]/g, '').slice(0, 30)}`;
function keysFor(sig, n) {
  let k = null;
  try { k = JSON.parse(sessionStorage.getItem(KEYS) || 'null'); } catch (e) { k = null; }
  if (!k || k.sig !== sig || !Array.isArray(k.keys) || k.keys.length !== n) k = { sig, keys: Array.from({ length: n }, newKey) };
  try { sessionStorage.setItem(KEYS, JSON.stringify(k)); } catch (e) { /* private mode */ }
  return k.keys;
}
const clearKeys = () => { try { sessionStorage.removeItem(KEYS); } catch (e) { /* ignore */ } };
let booking = null; // the booking still being sent, so a second tap waits for it instead of sending again

const refArgs = () => { try { const r = JSON.parse(localStorage.getItem('laarasRefDesigner') || 'null'); if (r && r.u && Date.now() - r.at < 30 * 864e5) return { refDesigner: r.u, refDesignerAt: r.at }; } catch (e) {} return {}; };
/** Books every garment with Laara's Studio. Returns [{id, name}] and the lines that failed. */
function book(b) {
  if (!booking) booking = bookNow(b).finally(() => { booking = null; });
  return booking;
}
async function bookNow(b) {
  const c = cityNow() || (await loadCities(), cityNow());
  if (!c) throw new Error('city');
  if (b.measureMethod === 'fitExpert' && !slotInHours(b.pickupSlot, visitHours(c, b.pickupDay))) throw new Error('visitHours');
  const u = auth.currentUser;
  await setDoc(doc(db, 'users', u.uid), { name: b.address.name, address: b.address.line1, landmark: '', area: b.address.area || '', pincode: b.address.pincode, cityId: c.id, language: b.lang === 'en' ? 'en' : 'hi', ...(b.waOptIn ? { waOptIn: true, waOptInAt: Date.now(), waOptInSource: 'shop' } : {}) }, { merge: true }).catch(() => {});
  markSignedIn(u, String(b.address.name || '').trim().split(/\s+/)[0].slice(0, 20));
  const { garments } = selections(b.lines, b.express);
  const keys = keysFor(JSON.stringify([garments.map((g) => g.sel), b.address, b.pickupDay, b.pickupSlot, b.measureMethod]), garments.length);
  const done = [];
  const failed = [];
  for (const [i, g] of garments.entries()) {
    const option = studioOption(g.sel, c);
    if (!option || !priceSelection(g.sel, c)) { failed.push({ name: g.name, why: 'studio' }); continue; }
    try {
      const r = await call('bookOrder', { ...refArgs(),
        waConsent: typeof b.waConsent === 'boolean' ? b.waConsent : undefined, waConsentSource: 'shop',
        address: b.address, sel: g.sel, option, measureMethod: b.measureMethod, pickupDay: b.pickupDay, pickupSlot: b.pickupSlot,
        measurementProfileId: null, trialWanted: b.trialWanted, autoMoveOk: true,
        geo: b.geo || null, geoExact: !!b.geo, fabric: b.note ? { note: b.note.slice(0, 200) } : null, needBy: b.needBy || null, bookKey: keys[i],
      });
      done.push({ id: r.orderId, no: r.no, name: g.name });
    } catch (e) { failed.push({ name: g.name, why: String((e && e.message) || 'error') }); }
  }
  if (!failed.length) clearKeys();
  return { done, failed };
}

/** For the cart's bill: how many orders the cart makes (each has its own pickup + delivery fee, as in the app) and the express total. */
function estimate(lines, express) {
  const c = cityNow() || window.LAARAS_CITY;
  if (!c) return null;
  const { garments } = selections(lines, express);
  let ex = 0;
  for (const g of garments) {
    const bill = priceSelection(g.sel, c, studioPrice(findStyle(g.sel.styleId), c) ?? undefined);
    ex += (bill && (bill.lines.find((l) => l.key === 'express') || {}).amount) || 0;
  }
  return { count: garments.length, express: ex };
}
const visitOk = (dayMs, slot) => { const c = cityNow() || (window.LAARAS_CITY || null); return !c || slotInHours(slot, visitHours(c, dayMs)); };
// ---- pickup address checks, same as the app (PIN hint, city PIN, location inside the service area) ----
let geo = null;
const $ = (id) => document.getElementById(id);
const escH = (x) => String(x).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const cityAny = () => cityNow() || window.LAARAS_CITY || null;
async function pinShow() {
  const pin = $('cPin'), hint = $('pinHint'), areas = $('pinAreas'), area = $('cArea');
  if (!pin) return;
  const v = pin.value.replace(/\D/g, '').slice(0, 6);
  if (pin.value !== v) pin.value = v;
  hint.textContent = ''; hint.classList.remove('bad'); areas.innerHTML = '';
  if ($('err')) $('err').textContent = '';
  if (v.length < 6) return;
  const c = cityAny();
  if (addressProblem(c, { pincode: v })) { hint.textContent = words('pinOutside', c, { pin: v }); hint.classList.add('bad'); return; }
  const info = await pinInfo(v);
  if (pin.value !== v || !info) return;
  if (info.none) { hint.textContent = words('pinNotFound'); hint.classList.add('bad'); return; }
  hint.textContent = `${info.district}, ${info.state}`;
  if (info.areas.length > 1 || (info.areas[0] && info.areas[0] !== area.value)) {
    areas.innerHTML = `<span>${escH(words('pickArea'))}</span>${info.areas.map((a) => `<button type="button" data-area="${escH(a)}" class="${a === area.value ? 'on' : ''}">${escH(a)}</button>`).join('')}`;
  }
}
function locShow(msg, bad) {
  const m = $('locMsg');
  if (!m) return;
  m.textContent = msg || ''; m.classList.toggle('bad', !!bad);
  $('locRm').hidden = !geo;
  $('locBtn').querySelector('span').textContent = words('useLoc');
  $('locRm').textContent = words('locRemove');
}
function wireAddress() {
  if (!$('cPin')) return;
  $('cPin').addEventListener('input', pinShow);
  $('pinAreas').addEventListener('click', (e) => { const b = e.target.closest('[data-area]'); if (b) { $('cArea').value = b.dataset.area; pinShow(); } });
  $('locBtn').addEventListener('click', async () => {
    locShow(words('locBusy'));
    if ($('err')) $('err').textContent = '';
    try {
      geo = await locate();
      const c = cityAny();
      const bad = addressProblem(c, { geo }) === 'geoOutside';
      locShow(bad ? words('geoOutside', c) : words('locOk'), bad);
      if (typeof window.render === 'function') window.render();
    } catch (e) { geo = null; locShow(words('locNo'), true); }
  });
  $('locRm').addEventListener('click', () => { geo = null; locShow(''); if (typeof window.render === 'function') window.render(); });
  window.addEventListener('laaras:city', () => { pinShow(); if (geo) $('locBtn').click(); });
  locShow('');
  pinShow();
}
wireAddress();
/** A message when this pickup address can't be served in the chosen city, else ''. */
function addrCheck(pincode) {
  const c = cityAny();
  const p = addressProblem(c, { pincode, geo });
  return p ? words(p, c, { pin: pincode }) : '';
}

window.LaarasBook = { pickupFee: () => { const c = cityNow(); return pickupFeeFor(c && c.fees ? c : (window.LAARAS_CITY || { fees: {} }), geo); }, signedInAs, sendCode, verify, check, book, visitOk, estimate, addrCheck, geo: () => geo, city: cityNow, ready: () => !!cityNow() };
window.dispatchEvent(new Event('laaras:book-ready'));
