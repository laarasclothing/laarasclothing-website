// "Give your outfit on rent" (canvas R21–R24). Lalit 30 Dec 2026: giving is open from the first day.
// Owners send details + photos (binds nobody). The Studio calls with a day, checks the outfit and
// makes an offer; the owner accepts the terms only then, with a fresh WhatsApp code.
// Server names and refusal codes come from the app thread (callable submitRentOffer and friends).
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, signInAnonymously, onAuthStateChanged,
  getFunctions, httpsCallable, getFirestore, collection, getDocs, query, where, getStorage, sref, uploadBytes, getDownloadURL,
} from '/book/fb.js';
import { firebaseConfig, REGION } from '/studio/config.js';
import { pinInfo, addressProblem } from '/addr-check.js';

export const RULES = { minPhotos: 3, maxPhotos: 8, minBill: 10000, maxAgeYears: 3, maxBytes: 5 * 1024 * 1024 };
// Bumped by the terms owner when the lawyer-checked text goes live; the server stores it with the acceptance.
export const TERMS_VERSION = 'draft-30-dec-2026'; // RENT_DEFAULTS.termsVersion in the app's shared/rentals.js
const TERMS_URL = '/rent/terms/';
const TYPES = [['lehenga', 'Lehenga', 'लहंगा'], ['gown', 'Gown', 'गाउन'], ['saree', 'Saree', 'साड़ी'], ['suit', 'Suit / Sharara', 'सूट / शरारा'], ['sherwani', 'Sherwani', 'शेरवानी'], ['other', 'Other', 'अन्य']];

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fns = getFunctions(fb, REGION);
const db = getFirestore(fb);
const storage = getStorage(fb);
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;
const $ = (id) => document.getElementById(id);
const hi = () => document.documentElement.lang === 'hi' || document.body.classList.contains('hi');
const tx = (en, h) => (hi() ? h : en);
const digits = (v, n) => String(v || '').replace(/\D/g, '').slice(0, n);
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let cities = null, type = 'lehenga', photos = [], proofPic = null, sent = null, recaptcha = null, busy = false;
onAuthStateChanged(auth, (u) => {
  if (!u) { signInAnonymously(auth).catch(() => {}); return; }
  if (!cities) loadCities();
  if (location.hash === '#mine') showMine();
});
async function loadCities() {
  try {
    const s = await getDocs(collection(db, 'cities'));
    cities = Object.fromEntries(s.docs.map((d) => { const c = d.data(); return [d.id, { ...c, id: d.id, serviceArea: (c.serviceArea || []).map((q) => [q.lat, q.lng]) }]; }));
  } catch (e) { /* static cities.js is used */ }
}
function cityNow() {
  const id = (window.LAARAS_CITY && window.LAARAS_CITY.id) || 'bhiwani';
  return { id, ...(window.LAARAS_CITIES || {})[id], ...((cities && cities[id]) || {}) };
}

/* ---------- sign-in (same WhatsApp code as /book/, SMS fallback) ---------- */
const myPhone = () => { const u = auth.currentUser; return u && !u.isAnonymous ? String(u.phoneNumber || '').slice(-10) || 'x' : ''; };
async function sendCode(phone) {
  const r = await call('waOtpSend', { phone }).catch(() => null);
  if (r && r.ok) { sent = { via: 'whatsapp', phone }; return 'whatsapp'; }
  if (!recaptcha) recaptcha = new RecaptchaVerifier(auth, 'recaptcha', { size: 'invisible' });
  const c = await signInWithPhoneNumber(auth, `+91${phone}`, recaptcha);
  sent = { via: 'sms', phone, confirm: (code) => c.confirm(code) }; return 'sms';
}
async function verify(code) {
  if (sent.via === 'whatsapp') await signInWithCustomToken(auth, (await call('waOtpVerify', { phone: sent.phone, code })).token);
  else await sent.confirm(code);
  try { localStorage.setItem('laaraSignedIn', JSON.stringify({ phone: sent.phone, name: ($('rgName') && $('rgName').value.trim()) || '' })); } catch (e) {}
  sent = null;
}
const sentLine = (via, phone) => (via === 'whatsapp' ? tx(`Code sent on WhatsApp to ${phone}.`, `${phone} पर WhatsApp पर कोड भेजा।`) : tx(`Code sent by SMS to ${phone}.`, `${phone} पर SMS से कोड भेजा।`));
const codeErr = (x) => (/code|otp|invalid-verification|wrong/i.test(String(x && (x.message || x.code))) ? tx('That code is not right. Try again.', 'कोड सही नहीं है। फिर कोशिश करें।') : tx('Could not send or check the code. Try again.', 'कोड भेजा या जाँचा नहीं जा सका। फिर कोशिश करें।'));

/* ---------- form ---------- */
function chips() {
  $('rgType').innerHTML = TYPES.map(([k, en, h]) => `<button type="button" role="radio" aria-checked="${k === type}" data-t="${k}" class="${k === type ? 'on' : ''}">${hi() ? h : en}</button>`).join('');
}
$('rgType').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { type = b.dataset.t; chips(); } });

function shrink(file) {
  return new Promise((resolve) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob((b) => { URL.revokeObjectURL(url); resolve(b || file); }, 'image/jpeg', 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); }; img.src = url;
  });
}
const fig = (p, i, key) => `<figure><img src="${p.url}" alt=""><button type="button" data-rm="${i}" data-k="${key}" aria-label="Remove">×</button></figure>`;
function drawPhotos() {
  $('rgPhotos').innerHTML = photos.map((p, i) => fig(p, i, 'p')).join('');
  $('rgProofPic').innerHTML = proofPic ? fig(proofPic, 0, 'proof') : '';
}
$('rgFile').addEventListener('change', (e) => {
  for (const f of [...e.target.files]) if (photos.length < RULES.maxPhotos && /^image\//.test(f.type)) photos.push({ file: f, url: URL.createObjectURL(f) });
  e.target.value = ''; drawPhotos();
});
$('rgProofFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (f && /^image\//.test(f.type)) proofPic = { file: f, url: URL.createObjectURL(f) }; e.target.value = ''; drawPhotos(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rm]'); if (!b) return;
  if (b.dataset.k === 'proof') proofPic = null; else photos.splice(+b.dataset.rm, 1);
  drawPhotos();
});

const proofKind = () => (document.querySelector('input[name=rgProof]:checked') || {}).value || 'bill';
function proofShow() {
  const bill = proofKind() === 'bill';
  $('rgBillBox').hidden = !bill;
  $('rgProofHint').textContent = bill ? tx('Add a photo of the bill.', 'बिल की फ़ोटो जोड़ें।') : tx('Add a photo of you wearing it (from the event is fine).', 'इसे पहने हुए आपकी एक फ़ोटो जोड़ें (उसी मौक़े की चलेगी)।');
}
document.querySelectorAll('input[name=rgProof]').forEach((r) => r.addEventListener('change', proofShow));

function bringDays() {
  const o = [`<option value="">${tx('Any day the Studio suggests', 'स्टूडियो जो दिन बताए')}</option>`];
  const d = new Date(); d.setHours(11, 0, 0, 0);
  for (let i = 1; o.length < 8 && i < 12; i++) {
    const x = new Date(d.getTime() + i * 864e5);
    o.push(`<option value="${x.getTime()}">${x.toLocaleDateString(hi() ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, 11 am – 7 pm</option>`);
  }
  const v = $('rgBring').value; $('rgBring').innerHTML = o.join(''); $('rgBring').value = v;
}
const now = new Date();
$('rgMonth').max = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
$('rgMonth').min = `${now.getFullYear() - RULES.maxAgeYears}-${String(now.getMonth() + 1).padStart(2, '0')}`;

async function pinShow() {
  const pin = digits($('rgPin').value, 6); const m = $('rgPinMsg'); m.className = 'note';
  if (pin.length < 6) { m.textContent = ''; return; }
  const c = cityNow();
  if (addressProblem(c, { pincode: pin })) { m.className = 'note rg-pin-bad'; m.textContent = tx('We take outfits only from owners living in Bhiwani for now.', 'अभी हम केवल भिवानी में रहने वाले मालिकों से ड्रेस लेते हैं।'); return; }
  try { const p = await pinInfo(pin); m.className = 'note rg-pin-ok'; m.textContent = p && p.district ? `✓ ${p.district}, ${p.state}` : '✓'; } catch (e) { m.textContent = ''; }
}
$('rgPin').addEventListener('input', pinShow);

function read() {
  return {
    title: $('rgTitle').value.trim(), pieces: +$('rgPieces').value, size: $('rgSize').value,
    colour: $('rgColour').value.trim(), occasion: $('rgOccasion').value.trim(), boughtMonth: $('rgMonth').value,
    wornTimes: +digits($('rgWorn').value, 2) || 0, rentIdea: +digits($('rgRentIdea').value, 6) || null,
    proof: proofKind(), billAmount: proofKind() === 'bill' ? +digits($('rgBill').value, 7) || 0 : null,
    marks: $('rgMarks').value.trim(), name: $('rgName').value.trim(), line: $('rgLine').value.trim(),
    pin: digits($('rgPin').value, 6), phone: digits($('rgPhone').value, 10), bringAt: +$('rgBring').value || null, waOptIn: $('rgWa').checked,
  };
}
function problem(v) {
  const c = cityNow();
  if (v.title.length < 3) return tx('Write what the outfit is.', 'लिखें कि ड्रेस क्या है।');
  if (!/^\d{4}-\d{2}$/.test(v.boughtMonth)) return tx('Choose the month you bought it.', 'ख़रीद का महीना चुनें।');
  if (v.boughtMonth < $('rgMonth').min) return tx('We take outfits bought in the last 3 years.', 'हम पिछले 3 साल में ख़रीदी ड्रेस लेते हैं।');
  if (v.proof === 'bill' && v.billAmount < RULES.minBill) return tx('The bill must be ₹10,000 or more. No bill? Choose "No bill".', 'बिल ₹10,000 या ज़्यादा का होना चाहिए। बिल नहीं है? "बिल नहीं" चुनें।');
  if (!proofPic) return v.proof === 'bill' ? tx('Add a photo of the bill.', 'बिल की फ़ोटो जोड़ें।') : tx('Add a photo of you wearing it.', 'इसे पहने हुए अपनी फ़ोटो जोड़ें।');
  if (!v.marks) return tx('Tell us about any marks, or write "none".', 'कोई निशान हो तो लिखें, या "none" लिखें।');
  if (photos.length < RULES.minPhotos) return tx('Add at least 3 photos of the outfit.', 'ड्रेस की कम से कम 3 फ़ोटो जोड़ें।');
  if (v.name.length < 2 || v.line.length < 5) return tx('Fill in your name and address.', 'अपना नाम और पता भरें।');
  if (v.pin.length !== 6 || addressProblem(c, { pincode: v.pin })) return tx('We take outfits only from owners living in Bhiwani for now.', 'अभी हम केवल भिवानी में रहने वाले मालिकों से ड्रेस लेते हैं।');
  if (v.phone.length !== 10) return tx('Enter your 10-digit WhatsApp number.', '10 अंकों का WhatsApp नंबर डालें।');
  return null;
}
const SERVER_WORDS = {
  outsideCity: ['We take outfits only from owners living in Bhiwani for now.', 'अभी हम केवल भिवानी में रहने वाले मालिकों से ड्रेस लेते हैं।'],
  tooOld: ['We take outfits bought in the last 3 years.', 'हम पिछले 3 साल में ख़रीदी ड्रेस लेते हैं।'],
  lowBill: ['The bill must be ₹10,000 or more.', 'बिल ₹10,000 या ज़्यादा का होना चाहिए।'],
  photos: ['Add 3 to 8 photos of the outfit.', 'ड्रेस की 3 से 8 फ़ोटो जोड़ें।'],
  proofPhoto: ['Add the bill photo or a photo of you wearing it.', 'बिल की फ़ोटो या पहने हुए फ़ोटो जोड़ें।'],
  tooMany: ['You have sent many outfits today. Please WhatsApp us for more.', 'आज आपने कई ड्रेस भेजी हैं। और के लिए हमें WhatsApp करें।'],
  signIn: ['Please sign in with the WhatsApp code again.', 'WhatsApp कोड से फिर साइन इन करें।'],
  otpAgain: ['Please get a new code and try again.', 'नया कोड लेकर फिर कोशिश करें।'],
  termsDraft: ['Our rent terms are still being checked. You can accept once they are final; we will message you.', 'हमारी किराए की शर्तें अभी जाँची जा रही हैं। फ़ाइनल होने पर आप स्वीकार कर सकेंगे; हम आपको मैसेज करेंगे।'],
};
function serverWords(x) {
  const m = String(x && (x.message || x.code) || '');
  for (const k of Object.keys(SERVER_WORDS)) if (m.includes(k)) return tx(...SERVER_WORDS[k]);
  if (/not-found|unimplemented/i.test(m)) return tx('Sending opens very soon. Please WhatsApp us meanwhile.', 'भेजना जल्द शुरू होगा। तब तक हमें WhatsApp करें।');
  if (/invalid-argument/i.test(m)) return tx('Please check the details and try again.', 'जानकारी जाँचकर फिर कोशिश करें।');
  return tx('Could not send right now. Please try again or WhatsApp us.', 'अभी भेजा नहीं जा सका। फिर कोशिश करें या हमें WhatsApp करें।');
}

async function upload(p) {
  if (p.file.size > 40 * RULES.maxBytes) throw new Error('photos');
  let blob = await shrink(p.file);
  if (blob.size > RULES.maxBytes) throw new Error('photos');
  const r = sref(storage, `partners/${auth.currentUser.uid}/rentOffers/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`);
  await uploadBytes(r, blob, { contentType: 'image/jpeg' });
  return getDownloadURL(r);
}
async function submit(v) {
  const urls = [];
  for (const p of photos) urls.push(await upload(p));
  const proofUrl = await upload(proofPic);
  return call('submitRentOffer', {
    outfitType: type, title: v.title, pieces: v.pieces, size: v.size, colour: v.colour, occasion: v.occasion,
    billAmount: v.billAmount, boughtMonth: v.boughtMonth, wornTimes: v.wornTimes, rentIdea: v.rentIdea,
    proof: v.proof, proofPhoto: proofUrl, marks: v.marks, photos: urls, name: v.name,
    address: { line: v.line, pincode: v.pin }, geo: null, bringAt: v.bringAt, waOptIn: v.waOptIn, source: 'website',
  });
}

$('rg').addEventListener('submit', async (e) => {
  e.preventDefault(); if (busy) return; const err = $('rgErr'); err.textContent = '';
  const v = read(); const bad = problem(v); if (bad) { err.textContent = bad; return; }
  busy = true; $('rgGo').disabled = true;
  try {
    if (myPhone() !== v.phone) {
      if (!sent || sent.phone !== v.phone) {
        const via = await sendCode(v.phone); $('rgOtp').hidden = false; $('rgOtpSent').textContent = sentLine(via, v.phone); $('rgCode').focus(); return;
      }
      const code = digits($('rgCode').value, 6);
      if (code.length !== 6) { err.textContent = tx('Enter the 6-digit code.', '6 अंकों का कोड डालें।'); return; }
      try { await verify(code); } catch (x) { err.textContent = codeErr(x); return; }
    }
    await submit(v);
    $('rg').hidden = true; $('rgDone').hidden = false; window.scrollTo(0, 0);
  } catch (x) { err.textContent = serverWords(x); } finally { busy = false; $('rgGo').disabled = false; }
});
$('rgAgain').addEventListener('click', (e) => {
  e.preventDefault(); photos = []; proofPic = null; drawPhotos();
  ['rgTitle', 'rgColour', 'rgOccasion', 'rgMonth', 'rgBill', 'rgMarks', 'rgRentIdea'].forEach((id) => { $(id).value = ''; });
  $('rgDone').hidden = true; $('rg').hidden = false; window.scrollTo(0, 0);
});

/* ---------- My outfits (R24) ---------- */
const STATUS = {
  sent: ['Sent · Studio will call', 'भेजी गई · स्टूडियो कॉल करेगा'],
  called: ['Bring it to the Studio', 'स्टूडियो लाएँ'],
  checking: ['Being checked · offer coming', 'जाँच हो रही है · ऑफ़र आ रहा है'],
  offered: ['Offer for you', 'आपके लिए ऑफ़र'],
  accepted: ['On rent with Laara\'s', 'Laara\'s के पास किराये पर'],
  refused: ['Not taken', 'नहीं ली गई'],
  withdrawn: ['Withdrawn', 'वापस ली गई'],
  declinedByOwner: ['You declined', 'आपने मना किया'],
};
const when = (ms) => new Date(ms).toLocaleString(hi() ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
let offers = [], accepting = null;

function setTab(mine) {
  $('tabMine').classList.toggle('on', mine); $('tabNew').classList.toggle('on', !mine);
  $('rgMine').hidden = !mine; $('rg').hidden = mine || !$('rgDone').hidden; if (mine) $('rgDone').hidden = true;
}
window.addEventListener('hashchange', () => (location.hash === '#mine' ? showMine() : setTab(false)));
$('tabNew').addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', location.pathname); setTab(false); });

async function showMine() {
  setTab(true);
  const u = auth.currentUser;
  if (!u || u.isAnonymous) { $('rgMineLogin').hidden = false; $('rgList').innerHTML = ''; return; }
  $('rgMineLogin').hidden = true; $('rgList').innerHTML = `<p class="note">${tx('Loading…', 'लोड हो रहा है…')}</p>`;
  try {
    const s = await getDocs(query(collection(db, 'rentOffers'), where('uid', '==', u.uid)));
    offers = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.toMillis?.() || b.createdAt || 0) - (a.createdAt?.toMillis?.() || a.createdAt || 0));
    drawMine();
  } catch (x) { $('rgList').innerHTML = `<p class="err">${tx('Could not load your outfits. Try again.', 'आपकी ड्रेस लोड नहीं हो सकीं। फिर कोशिश करें।')}</p>`; }
}
function card(o) {
  const st = STATUS[o.status] || [o.status, o.status];
  const cls = o.status === 'accepted' ? 'live' : /refused|withdrawn|declined/.test(o.status) ? 'bad' : '';
  const rows = [];
  if (o.status === 'called' && o.visitAt) rows.push([tx('Bring it on', 'लाने का दिन'), when(o.visitAt)]);
  if (o.status === 'refused' && o.reason) rows.push([tx('Reason', 'कारण'), esc(o.reason)]);
  if (o.status === 'offered' || o.status === 'accepted') {
    if (o.rentPrice) rows.push([tx('Rent per booking', 'हर बुकिंग का किराया'), rs(o.rentPrice)]);
    if (o.ownerShareEach) rows.push([tx('You get each time', 'हर बार आपको'), rs(o.ownerShareEach)]);
    if (o.agreedValue) rows.push([tx('Agreed value', 'तय क़ीमत'), rs(o.agreedValue)]);
    if (o.deposit) rows.push([tx('Renter\'s deposit', 'किरायेदार की जमा राशि'), rs(o.deposit)]);
    if (o.untilMs) rows.push([tx('With us until', 'हमारे पास तक'), new Date(o.untilMs).toLocaleDateString(hi() ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' })]);
  }
  const acts = [];
  if (o.status === 'offered') acts.push(`<button class="btn rv-btn rv-gold" data-act="accept" data-id="${o.id}">${tx('Accept offer', 'ऑफ़र मानें')}</button>`, `<button class="btn rv-btn rv-ghost" data-act="decline" data-id="${o.id}">${tx('Decline', 'मना करें')}</button>`);
  if (o.status === 'accepted' && o.outfitId) acts.push(o.backBy ? `<span class="note">${tx('Coming back to you by', 'आपको वापस मिलेगी')} ${new Date(o.backBy).toLocaleDateString(hi() ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' })}</span>` : `<button class="btn rv-btn rv-ghost" data-act="back" data-id="${o.id}">${tx('Ask for it back', 'वापस माँगें')}</button>`);
  if (['sent', 'called', 'checking'].includes(o.status)) acts.push(`<button class="btn rv-btn rv-ghost" data-act="withdraw" data-id="${o.id}">${tx('Withdraw', 'वापस लें')}</button>`);
  const acc = accepting === o.id ? `
    <div class="rg-accept">
      <label class="radio"><input type="checkbox" id="aTick"> <span>${tx(`I have read and accept the <a href="${TERMS_URL}" target="_blank" rel="noopener">owner terms</a> and this outfit slip.`, `मैंने <a href="${TERMS_URL}" target="_blank" rel="noopener">मालिक की शर्तें</a> और यह आउटफ़िट स्लिप पढ़ ली है और मानता/मानती हूँ।`)}</span></label>
      <label class="field">${tx('UPI ID for your 30%', 'आपके 30% के लिए UPI ID')}<input id="aUpi" maxlength="60" placeholder="name@bank" autocomplete="off"></label>
      <label class="field" id="aCodeBox" hidden>${tx('6-digit code', '6 अंकों का कोड')}<input id="aCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>
      <p class="note" id="aSent"></p><p class="err" id="aErr" role="alert"></p>
      <button class="btn rv-btn rv-gold rg-go" data-act="acceptGo" data-id="${o.id}">${tx('Get code to accept', 'मानने के लिए कोड पाएँ')}</button>
    </div>` : '';
  return `<div class="rg-card rg-offer">${o.photos && o.photos[0] ? `<img src="${esc(o.photos[0])}" alt="">` : '<img alt="">'}
    <div><span class="rg-st ${cls}">${tx(...st)}</span><h2 style="margin:6px 0 0">${esc(o.title)}</h2>
    ${rows.length ? `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}
    ${acts.length ? `<div class="rg-acts">${acts.join('')}</div>` : ''}${acc}</div></div>`;
}
function drawMine() {
  $('rgList').innerHTML = offers.length ? offers.map(card).join('')
    : `<div class="rg-card"><p>${tx('No outfits yet.', 'अभी कोई ड्रेस नहीं।')}</p><a class="btn rv-btn rv-gold" href="#" id="mFirst">${tx('Register an outfit', 'ड्रेस रजिस्टर करें')}</a></div>`;
  const f = $('mFirst'); if (f) f.addEventListener('click', (e) => { e.preventDefault(); $('tabNew').click(); });
}
$('rgList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b || busy) return;
  const id = b.dataset.id, act = b.dataset.act;
  if (act === 'accept') { accepting = id; drawMine(); return; }
  busy = true; b.disabled = true;
  try {
    if (act === 'withdraw' || act === 'decline') {
      const ask = act === 'withdraw' ? tx('Withdraw this outfit?', 'यह ड्रेस वापस लें?') : tx('Decline this offer?', 'यह ऑफ़र मना करें?');
      if (!window.confirm(ask)) return;
      await call('withdrawRentOffer', { offerId: id });
      await showMine(); return;
    }
    if (act === 'back') {
      const o = offers.find((x) => x.id === id);
      if (!window.confirm(tx('Ask for this outfit back? We need 15 days\' notice and finish any booking already made.', 'यह ड्रेस वापस माँगें? 15 दिन का नोटिस चाहिए, पहले से हुई बुकिंग पूरी की जाएगी।'))) return;
      const r = await call('askOutfitBack', { outfitId: o.outfitId }); o.backBy = r && r.backBy; drawMine(); return;
    }
    if (act === 'acceptGo') {
      const err = $('aErr'); err.textContent = '';
      if (!$('aTick').checked) { err.textContent = tx('Tick the box to accept.', 'मानने के लिए टिक लगाएँ।'); return; }
      const upi = $('aUpi').value.trim();
      if (!/^[\w.\-]{2,}@[a-zA-Z][\w.\-]*$/.test(upi)) { err.textContent = tx('Enter your UPI ID, like name@bank.', 'अपनी UPI ID डालें, जैसे name@bank।'); return; }
      const phone = myPhone();
      if (!sent) { const via = await sendCode(phone); $('aCodeBox').hidden = false; $('aSent').textContent = sentLine(via, phone); b.textContent = tx('Accept', 'मानें'); $('aCode').focus(); return; }
      const code = digits($('aCode').value, 6);
      if (code.length !== 6) { err.textContent = tx('Enter the 6-digit code.', '6 अंकों का कोड डालें।'); return; }
      try { await verify(code); } catch (x) { err.textContent = codeErr(x); return; }
      await call('acceptRentOffer', { offerId: id, termsVersion: TERMS_VERSION, tick: true, upi });
      accepting = null; await showMine();
    }
  } catch (x) { const err = $('aErr'); if (err) err.textContent = serverWords(x); else alert(serverWords(x)); } finally { busy = false; b.disabled = false; }
});
$('mGo').addEventListener('click', async () => {
  if (busy) return; const err = $('mErr'); err.textContent = ''; const phone = digits($('mPhone').value, 10);
  if (phone.length !== 10) { err.textContent = tx('Enter your 10-digit WhatsApp number.', '10 अंकों का WhatsApp नंबर डालें।'); return; }
  busy = true;
  try {
    if (!sent) { const via = await sendCode(phone); $('mCodeBox').hidden = false;  $('mGo').textContent = tx('Sign in', 'साइन इन'); $('mCode').focus(); $('mErr').textContent = sentLine(via, phone); $('mErr').style.color = '#17723a'; return; }
    const code = digits($('mCode').value, 6);
    if (code.length !== 6) { err.style.color = ''; err.textContent = tx('Enter the 6-digit code.', '6 अंकों का कोड डालें।'); return; }
    await verify(code); busy = false; await showMine();
  } catch (x) { err.style.color = ''; err.textContent = codeErr(x); } finally { busy = false; }
});

function relabel() { chips(); proofShow(); bringDays(); if (!$('rgMine').hidden && offers.length) drawMine(); }
relabel();
new MutationObserver(relabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
if (location.hash === '#mine') setTab(true);
window.LaarasRentGive = { read, problem, RULES, preview: (list) => { offers = list; setTab(true); $('rgMineLogin').hidden = true; drawMine(); } };
