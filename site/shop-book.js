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
import { visitHours, slotInHours } from '/partners/lib/safety.js';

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

onAuthStateChanged(auth, (u) => { if (!u) signInAnonymously(auth).catch(() => {}); else if (!cities) loadCities(); });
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

/** Books every garment with Laara's Studio. Returns [{id, name}] and the lines that failed. */
async function book(b) {
  const c = cityNow() || (await loadCities(), cityNow());
  if (!c) throw new Error('city');
  if (b.measureMethod === 'fitExpert' && !slotInHours(b.pickupSlot, visitHours(c, b.pickupDay))) throw new Error('visitHours');
  const u = auth.currentUser;
  await setDoc(doc(db, 'users', u.uid), { name: b.address.name, address: b.address.line1, landmark: '', area: b.address.area || '', pincode: b.address.pincode, cityId: c.id, language: b.lang === 'en' ? 'en' : 'hi', ...(b.waOptIn != null ? { waOptIn: !!b.waOptIn } : {}) }, { merge: true }).catch(() => {});
  const { garments } = selections(b.lines, b.express);
  const done = [];
  const failed = [];
  for (const g of garments) {
    const option = studioOption(g.sel, c);
    if (!option || !priceSelection(g.sel, c)) { failed.push({ name: g.name, why: 'studio' }); continue; }
    try {
      const r = await call('bookOrder', {
        address: b.address, sel: g.sel, option, measureMethod: b.measureMethod, pickupDay: b.pickupDay, pickupSlot: b.pickupSlot,
        measurementProfileId: null, trialWanted: b.trialWanted, autoMoveOk: true, geo: null,
        fabric: b.note ? { note: b.note.slice(0, 200) } : null, needBy: b.needBy || null,
      });
      done.push({ id: r.orderId, no: r.no, name: g.name });
    } catch (e) { failed.push({ name: g.name, why: String((e && e.message) || 'error') }); }
  }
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
window.LaarasBook = { signedInAs, sendCode, verify, check, book, visitOk, estimate, city: cityNow, ready: () => !!cityNow() };
window.dispatchEvent(new Event('laaras:book-ready'));
