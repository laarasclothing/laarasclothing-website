// Outfit on rent, the renter's part on the website (canvas W2, R19, R2, R3, R20, R4–R8). Lalit 30 Dec 2026:
// "Make all flows.. implement all screens". Same server, rules and wording as the app (app PR 210):
// rentAccess gates renting (coming soon for everyone except testers and staff until Admin opens it),
// rentOutfits / rentDays for the catalogue and dates, bookRent / rentPayLink / cancelRent / changeRentDate,
// home trial requestRentTrial / rentTrialPayLink (app PR 213). termsDraft errors show rent.err.termsDraft.
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, signInAnonymously, onAuthStateChanged,
  getFunctions, httpsCallable, getFirestore, collection, doc, getDoc, getDocs, query, where,
} from '/book/fb.js';
import { firebaseConfig, REGION } from '/studio/config.js';
import { addressProblem } from '/addr-check.js';
import * as RENT from '/partners/lib/rentals.js';
import { STRINGS } from '/rent/strings.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fns = getFunctions(fb, REGION);
const db = getFirestore(fb);
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;
const $ = (id) => document.getElementById(id);
const root = $('rt');
const lang = () => (document.documentElement.lang === 'hi' || document.body.classList.contains('hi') ? 'hi' : 'en');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const digits = (v, n) => String(v || '').replace(/\D/g, '').slice(0, n);
/** The app's wording: t('rent.bookPay', { amount }) */
function t(key, vars = {}) {
  const get = (l) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), STRINGS[l]);
  let s = get(lang()) ?? get('en') ?? key;
  if (typeof s !== 'string') return key;
  return s.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ''));
}
const dayLabel = (key) => (key ? new Date(RENT.dayMs(key)).toLocaleDateString(lang() === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '');
const errWords = (e) => String(e?.message || e?.code || 'generic').replace(/^.*\//, '').split(',')
  .map((c) => { const k = `rent.err.${c.trim()}`; const w = t(k); return w === k ? t('rent.err.generic') : w; }).join(' ');

/* ---------- state ---------- */
let cities = null, access = null, outfits = null, eventDay = null, type = 'all';
const cityId = () => (window.LAARAS_CITY && window.LAARAS_CITY.id) || 'bhiwani';
const city = () => ({ id: cityId(), ...(window.LAARAS_CITIES || {})[cityId()], ...((cities && cities[cityId()]) || {}) });
const rules = () => (access && access.rules) || RENT.rentRules(city());
const signedIn = () => { const u = auth.currentUser; return !!(u && !u.isAnonymous); };

async function loadCities() {
  try {
    const s = await getDocs(collection(db, 'cities'));
    cities = Object.fromEntries(s.docs.map((d) => { const c = d.data(); return [d.id, { ...c, id: d.id, serviceArea: (c.serviceArea || []).map((q) => [q.lat, q.lng]) }]; }));
  } catch (e) { /* static cities.js */ }
}
async function loadAccess() { try { access = await call('rentAccess', { cityId: cityId() }); } catch (e) { access = { canTake: false, rules: RENT.rentRules(city()) }; } }
async function loadOutfits() {
  try {
    const s = await getDocs(query(collection(db, 'rentOutfits'), where('cityId', '==', cityId())));
    outfits = s.docs.map((d) => ({ id: d.id, ...d.data() })).filter(RENT.outfitBookable).sort((a, b) => a.rentPrice - b.rentPrice);
  } catch (e) { outfits = []; }
}
async function takenDays(outfitId, from, to) {
  try {
    const s = await getDocs(query(collection(db, 'rentDays'), where('outfitId', '==', outfitId), where('day', '>=', from), where('day', '<=', to)));
    return s.docs.map((d) => d.data().day);
  } catch (e) { return []; }
}

/* ---------- sign-in box (WhatsApp code, SMS fallback) ---------- */
let sent = null, recaptcha = null;
function signInBox(why) {
  return `<div class="rt-card" id="si"><b>${esc(why)}</b>
    <label class="field">${lang() === 'hi' ? 'WhatsApp नंबर' : 'WhatsApp number'}<input id="siPhone" inputmode="numeric" maxlength="10" autocomplete="tel-national"></label>
    <label class="field" id="siCodeBox" hidden>${lang() === 'hi' ? '6 अंकों का कोड' : '6-digit code'}<input id="siCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>
    <p class="note" id="siNote"></p><p class="err" id="siErr"></p><div id="recaptcha"></div>
    <button class="rt-btn" id="siGo" type="button">${lang() === 'hi' ? 'कोड पाएँ' : 'Get code'}</button></div>`;
}
function wireSignIn(after) {
  const go = $('siGo'); if (!go) return;
  go.addEventListener('click', async () => {
    const err = $('siErr'); err.textContent = ''; go.disabled = true;
    try {
      if (!sent) {
        const phone = digits($('siPhone').value, 10);
        if (phone.length !== 10) { err.textContent = lang() === 'hi' ? '10 अंकों का नंबर डालें।' : 'Enter your 10-digit number.'; return; }
        const r = await call('waOtpSend', { phone }).catch(() => null);
        if (r && r.ok) sent = { via: 'whatsapp', phone };
        else {
          if (!recaptcha) recaptcha = new RecaptchaVerifier(auth, 'recaptcha', { size: 'invisible' });
          const c = await signInWithPhoneNumber(auth, `+91${phone}`, recaptcha); sent = { via: 'sms', phone, confirm: (x) => c.confirm(x) };
        }
        $('siCodeBox').hidden = false; $('siNote').textContent = (lang() === 'hi' ? `${phone} पर कोड भेजा।` : `Code sent to ${phone}.`);
        go.textContent = lang() === 'hi' ? 'साइन इन' : 'Sign in'; $('siCode').focus(); return;
      }
      const code = digits($('siCode').value, 6);
      if (code.length !== 6) { err.textContent = lang() === 'hi' ? '6 अंकों का कोड डालें।' : 'Enter the 6-digit code.'; return; }
      if (sent.via === 'whatsapp') await signInWithCustomToken(auth, (await call('waOtpVerify', { phone: sent.phone, code })).token);
      else await sent.confirm(code);
      try { localStorage.setItem('laaraSignedIn', JSON.stringify({ phone: sent.phone, name: '' })); } catch (e) {}
      sent = null; access = null; await after();
    } catch (e) { err.textContent = /code|otp|invalid/i.test(String(e?.message || e?.code)) ? (lang() === 'hi' ? 'कोड सही नहीं है।' : 'That code is not right.') : t('rent.err.generic'); } finally { go.disabled = false; }
  });
}

/* ---------- pages ---------- */
const tabs = (on) => `<nav class="rt-tabs"><a href="#/" class="${on === 'home' ? 'on' : ''}">${esc(t('rent.takeTitle'))}</a><a href="#/mine" class="${on === 'mine' ? 'on' : ''}">${esc(t('rent.myRentals'))}</a><a href="/rent/give/">${esc(t('rent.giveTitle'))}</a></nav>`;
const today = () => RENT.dayKey(Date.now());

async function pageHome() {
  if (!access) await loadAccess();
  const r = rules();
  const days = r.daysBefore + 1 + r.daysAfter;
  const head = `<section class="rt-hero"><div><small>${lang() === 'hi' ? `केवल ${esc(city().name?.hi || 'भिवानी')}` : `${esc((city().name?.en || 'Bhiwani').toUpperCase())} ONLY`}</small>
      <h1>${esc(t('rent.takeTitle'))}</h1><p>${esc(t('rent.takeSub', { days }))}</p></div>
      ${access.canTake ? `<div class="rt-when"><b>${esc(t('rent.pickDay'))}</b><input type="date" id="evDay" min="${RENT.addDays(today(), 2)}" max="${RENT.addDays(today(), 180)}" value="${eventDay || ''}"><small class="note">${esc(t('rent.pickDaySub', { before: r.daysBefore, after: r.daysAfter }))}</small></div>` : ''}</section>`;
  const how = `<h2>${esc(t('rent.howTitle'))}</h2><div class="rt-how">
    <div><b>1. ${lang() === 'hi' ? 'तारीख़ चुनें' : 'Pick your date'}</b>${lang() === 'hi' ? 'केवल ख़ाली पोशाकें दिखेंगी' : 'See only outfits that are free'}</div>
    <div><b>2. ${lang() === 'hi' ? 'रोकें' : 'Hold it'}</b>${lang() === 'hi' ? `किराए का ${r.advancePct}% दें` : `Pay ${r.advancePct}% of the rent`}</div>
    <div><b>3. ${lang() === 'hi' ? 'ट्रायल' : 'Try it'}</b>${lang() === 'hi' ? 'फ़िटिंग हम ठीक करेंगे' : 'We adjust the fit'}</div>
    <div><b>4. ${lang() === 'hi' ? 'पहनें' : 'Wear it'}</b>${lang() === 'hi' ? `स्टूडियो से लें, या ${rs(r.deliveryFee)} में घर तक` : `Collect it, or delivery and collection for ${rs(r.deliveryFee)}`}</div>
    <div><b>5. ${lang() === 'hi' ? 'लौटाएँ' : 'Return it'}</b>${lang() === 'hi' ? 'जाँच के बाद डिपॉज़िट वापस' : 'Deposit back after our check'}</div></div>`;
  if (!access.canTake) {
    root.innerHTML = tabs('home') + head + `<div class="rt-card"><p><b>${esc(t('rent.takeSoon'))}</b></p>
      <p class="note">${lang() === 'hi' ? 'तब तक अपनी ड्रेस किराए पर देकर कमाएँ।' : 'Meanwhile, you can earn from your own outfit.'}</p>
      <a class="rt-btn" href="/rent/give/">${esc(t('rent.giveCta'))}</a></div>`
      + (signedIn() ? '' : signInBox(lang() === 'hi' ? 'टेस्ट खाता है? साइन इन करें' : 'Have a test account? Sign in'));
    // 1 Jan 2027: rental rules are being revised (Version 3.1 awaits advocate + CA), so the public view states no rules.
    wireSignIn(route); return;
  }
  if (!outfits) { root.innerHTML = tabs('home') + head + `<p class="note">${esc(t('common.loading'))}</p>`; await loadOutfits(); }
  let shown = outfits.filter((o) => type === 'all' || o.outfitType === type);
  if (eventDay) {
    const b = RENT.rentBlock(eventDay, city());
    const busy = await Promise.all(shown.map(async (o) => {
      if (RENT.rentDateProblems(eventDay, { untilMs: o.untilMs }, city()).length) return true;
      const taken = await takenDays(o.id, b.start, b.end); return taken.length > 0;
    }));
    shown = shown.filter((_, i) => !busy[i]);
  }
  root.innerHTML = tabs('home') + head
    + (!r.takeOpen ? `<p class="note">🧪 ${esc(t('rent.testerNote'))}</p>` : '')
    + `<div class="rt-chips" id="types">${['all', ...RENT.RENT_OUTFIT_TYPES].map((k) => `<button data-ty="${k}" class="${k === type ? 'on' : ''}">${esc(k === 'all' ? t('rent.all') : t(`rent.type.${k}`))}</button>`).join('')}</div>`
    + `<h2>${eventDay ? esc(lang() === 'hi' ? `${dayLabel(eventDay)} को ख़ाली` : `Free on ${dayLabel(eventDay)}`) : esc(t('rent.browse'))} <span class="rt-pill">${shown.length}</span></h2>`
    + (shown.length ? `<div class="rt-grid">${shown.map((o) => `<a class="rt-tile" href="#/o/${encodeURIComponent(o.id)}">${o.photos && o.photos[0] ? `<img src="${esc(o.photos[0])}" alt="" loading="lazy">` : '<img alt="">'}
        <span class="rt-pill ${o.source === 'owner' ? 'gold' : ''}">${esc(o.source === 'owner' ? t('rent.fromOwner') : t('rent.laarasOwn'))}</span>
        <b>${esc(o.title)}</b><span>${esc(t('rent.rentFromTo', { rent: rs(o.rentPrice), size: o.size || '—' }))}</span></a>`).join('')}</div>` : `<p class="note">${esc(t('rent.noOutfits'))}</p>`)
    + how;
  const ev = $('evDay'); if (ev) ev.addEventListener('change', () => { eventDay = ev.value || null; pageHome(); });
  $('types').addEventListener('click', (e) => { const b = e.target.closest('[data-ty]'); if (b) { type = b.dataset.ty; pageHome(); } });
}

async function pageOutfit(id) {
  if (!access) await loadAccess();
  if (!access.canTake) { location.hash = '#/'; return; }
  root.innerHTML = `<p class="note">${esc(t('common.loading'))}</p>`;
  let o = (outfits || []).find((x) => x.id === id) || null;
  if (!o) { const s = await getDoc(doc(db, 'rentOutfits', id)).catch(() => null); o = s && s.exists() ? { id: s.id, ...s.data() } : null; }
  if (!o) { root.innerHTML = tabs('home') + `<p>${esc(t('rent.notFound'))}</p>`; return; }
  const r = rules(); const c = city();
  const from = RENT.addDays(today(), 2), to = RENT.addDays(today(), 59);
  const taken = await takenDays(o.id, today(), RENT.addDays(today(), 70));
  const free = (d) => { const b = RENT.rentBlock(d, c); return !RENT.dayList(b.start, b.end).some((k) => taken.includes(k)) && !RENT.rentDateProblems(d, { untilMs: o.untilMs }, c).length; };
  const days = RENT.dayList(from, to);
  let day = eventDay && free(eventDay) ? eventDay : null, delivery = 'studio', busy = false;
  const bookKey = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const draw = () => {
    const bill = RENT.rentBill({ rentPrice: o.rentPrice, deposit: o.deposit ?? RENT.rentDeposit(o, c), delivery }, c);
    const block = day ? RENT.rentBlock(day, c) : null;
    root.innerHTML = tabs('home') + `<div class="rt-pics">${(o.photos || []).map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div>
      <h2 style="margin-top:12px">${esc(o.title)}</h2>
      <p class="note">${esc([t(`rent.type.${o.outfitType}`), o.size, t('rent.piecesN', { count: o.pieces || 1 }), o.colour].filter(Boolean).join(' · '))}</p>
      ${o.source === 'owner' ? `<span class="rt-pill gold">${esc(t('rent.fromOwner'))}</span>` : ''}${o.marks ? `<p class="note">${esc(t('rent.oldMarks', { marks: o.marks }))}</p>` : ''}
      <h2>${esc(t('rent.pickDay'))}</h2><p class="note">${esc(t('rent.pickDaySub', { before: r.daysBefore, after: r.daysAfter }))}</p>
      <div class="rt-chips" id="days">${days.map((d) => `<button data-d="${d}" class="${d === day ? 'on' : ''}" ${free(d) ? '' : 'disabled'}>${esc(dayLabel(d))}</button>`).join('')}</div>
      ${block ? `<p class="note">${esc(t('rent.youKeep', { from: dayLabel(block.start), to: dayLabel(block.returnBy) }))}</p>` : ''}
      <h2>${lang() === 'hi' ? 'कैसे लेंगे' : 'How you get it'}</h2>
      <label class="radio"><input type="radio" name="dl" value="studio" ${delivery === 'studio' ? 'checked' : ''}><span><b>${esc(t('rent.atStudioPick'))}</b></span></label>
      <label class="radio"><input type="radio" name="dl" value="home" ${delivery === 'home' ? 'checked' : ''}><span><b>${esc(t('rent.toHome', { fee: rs(r.deliveryFee) }))}</b><br><span class="note">${esc(t('rent.toHomeSub'))}</span></span></label>
      <div id="addr" ${delivery === 'home' ? '' : 'hidden'}><label class="field">${esc(t('rent.f.address'))}<input id="aLine" maxlength="200"></label><label class="field">${esc(t('rent.f.pincode'))}<input id="aPin" inputmode="numeric" maxlength="6"></label></div>
      <div class="rt-card"><b>${esc(t('rent.trialTitle'))}</b><p class="note">${esc(t('rent.trialSub', { max: r.homeTrialMaxOutfits, fee: rs(r.homeTrialFee), days: r.trialCreditDays }))}</p>
        <a class="rt-btn ghost" href="#/try/${encodeURIComponent(o.id)}">${esc(t('rent.tryHome', { fee: rs(r.homeTrialFee) }))}</a></div>
      <h2>${esc(t('rent.bill'))}</h2><div class="rt-card">
        <div class="rt-row"><span>${esc(t('rent.rentLine'))}</span><span>${rs(bill.rent)}</span></div>
        <div class="rt-row b"><span>${esc(t('rent.advanceNow', { pct: r.advancePct }))}</span><span>${rs(bill.advance)}</span></div>
        <div class="rt-row m"><span>${esc(t('rent.restRent'))}</span><span>${rs(bill.restRent)}</span></div>
        ${bill.deliveryFee ? `<div class="rt-row m"><span>${esc(t('rent.deliveryLine'))}</span><span>${rs(bill.deliveryFee)}</span></div>` : ''}
        <div class="rt-row m"><span>${esc(t('rent.depositLine'))}</span><span>${rs(bill.deposit)}</span></div>
        <div class="rt-row"><span>${esc(t('rent.beforeHandover'))}</span><span>${rs(bill.beforeHandover)}</span></div>
        <p class="note">${esc(t('rent.billNote', { days: r.freeCancelDays, late: rs(Math.ceil(bill.rent / r.lateFracDays)) }))} ${esc(t('rent.gstInside', { pct: r.gstPct }))}</p></div>
      <label class="radio"><input type="checkbox" id="tick"><span>${esc(t('rent.renterTick'))} <a href="/rent/terms/" target="_blank" rel="noopener">${esc(t('rent.readTerms'))}</a><br><span class="note">${esc(t('rent.termsDraft'))}</span></span></label>
      ${signedIn() ? '' : signInBox(lang() === 'hi' ? 'बुक करने के लिए साइन इन करें' : 'Sign in to book')}
      <p class="err" id="bErr"></p><button class="rt-btn" id="book" ${signedIn() ? '' : 'disabled'}>${esc(t('rent.bookPay', { amount: rs(bill.advance) }))}</button>
      <p class="note">${esc(t('rent.heldNote', { min: r.holdMinutes }))}</p>`;
    $('days').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b && !b.disabled) { day = b.dataset.d; draw(); } });
    document.querySelectorAll('input[name=dl]').forEach((x) => x.addEventListener('change', () => { delivery = x.value; draw(); }));
    wireSignIn(async () => { await loadAccess(); draw(); });
    $('book').addEventListener('click', async () => {
      const err = $('bErr'); err.textContent = ''; if (busy) return;
      if (!day) { err.textContent = t('rent.err.date'); return; }
      if (!$('tick').checked) { err.textContent = t('rent.err.tick'); return; }
      const address = delivery === 'home' ? { line: ($('aLine').value || '').trim(), pincode: digits($('aPin').value, 6) } : null;
      if (address && (address.line.length < 5 || address.pincode.length !== 6)) { err.textContent = t('rent.err.address'); return; }
      if (address && addressProblem(c, { pincode: address.pincode })) { err.textContent = t('rent.err.outsideCity'); return; }
      busy = true; $('book').disabled = true;
      try {
        const name = (JSON.parse(localStorage.getItem('laaraSignedIn') || '{}').name) || '';
        const res = await call('bookRent', { outfitId: o.id, eventDay: day, delivery, address, geo: null, name, tick: true, bookKey });
        const pay = await call('rentPayLink', { bookingId: res.bookingId, part: 'advance' }).catch(() => null);
        if (pay && pay.url) { location.hash = `#/b/${res.bookingId}`; window.location.href = pay.url; return; }
        location.hash = `#/b/${res.bookingId}`;
      } catch (e) { err.textContent = errWords(e); } finally { busy = false; const b = $('book'); if (b) b.disabled = false; }
    });
  };
  draw();
}

const STEPS = ['booked', 'ready', 'out', 'checked', 'closed'];
async function pageBooking(id) {
  if (!signedIn()) { root.innerHTML = tabs('mine') + signInBox(lang() === 'hi' ? 'अपना किराया देखने के लिए साइन इन करें' : 'Sign in to see your rental'); wireSignIn(route); return; }
  root.innerHTML = `<p class="note">${esc(t('common.loading'))}</p>`;
  const s = await getDoc(doc(db, 'rentBookings', id)).catch(() => null);
  const b = s && s.exists() ? { id: s.id, ...s.data() } : null;
  if (!b) { root.innerHTML = tabs('mine') + `<p>${esc(t('rent.notFound'))}</p>`; return; }
  const r = rules(); const c = city(); const paid = b.paid || {};
  const daysBefore = RENT.daysBetween(today(), b.eventDay);
  const cm = RENT.rentCancelRefund({ paid, rent: b.rent, daysBefore }, c);
  const at = STEPS.indexOf(b.status);
  const bad = ['cancelled', 'lost'].includes(b.status);
  let html = tabs('mine') + `<div class="rt-card" style="display:flex;gap:12px;align-items:center">${b.outfitPhoto ? `<img src="${esc(b.outfitPhoto)}" alt="" style="width:64px;height:80px;object-fit:cover;border-radius:10px">` : ''}
    <div><b style="font-size:17px">${esc(b.outfitTitle)}</b><br><span class="note">${esc(t('rent.forDay', { day: dayLabel(b.eventDay) }))}</span><br><span class="rt-pill ${bad ? 'red' : 'ok'}">${esc(t(`rent.bStatus.${b.status}`))}</span></div></div>`;
  if (at >= 0) html += `<div class="rt-card"><ul class="rt-steps">${STEPS.map((k, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${esc(t(`rent.bStatus.${k}`))}</li>`).join('')}</ul></div>`;
  if (b.status === 'held') html += `<div class="rt-card"><p>${esc(t('rent.heldNote', { min: r.holdMinutes }))}</p><button class="rt-btn" data-pay="advance">${esc(t('rent.payAdvance', { amount: rs((b.advance || 0) - (paid.advance || 0)) }))}</button></div>`;
  if (b.status === 'booked') html += `<div class="rt-card"><p>${esc(t('rent.payRestNote'))}</p>
    <div class="rt-row"><span>${esc(t('rent.restRent'))}</span><span>${rs(b.restRent)}</span></div>${b.deliveryFee ? `<div class="rt-row"><span>${esc(t('rent.deliveryLine'))}</span><span>${rs(b.deliveryFee)}</span></div>` : ''}
    <div class="rt-row"><span>${esc(t('rent.depositLine'))}</span><span>${rs(b.deposit)}</span></div>
    <button class="rt-btn" data-pay="rest">${esc(t('rent.payRest', { amount: rs((b.beforeHandover || 0) - (paid.rest || 0)) }))}</button></div>`;
  if (b.status === 'ready') html += `<div class="rt-card"><span class="note">${esc(t('rent.codeTitle'))}</span><div class="rt-code">${esc(b.handoverCode || '')}</div></div>`;
  if (b.status === 'out') html += `<div class="rt-card"><p>${esc(t('rent.returnBy', { day: dayLabel(b.returnBy), late: rs(Math.ceil((b.rent || 0) / r.lateFracDays)) }))}</p></div>`;
  if (b.status === 'checked' || b.status === 'closed') html += `<div class="rt-card"><b>${esc(t('rent.depositTitle'))}</b>
    <div class="rt-row"><span>${esc(t('rent.depositLine'))}</span><span>${rs(b.deposit)}</span></div>
    ${b.lateCharge ? `<div class="rt-row"><span>${esc(t('rent.lateLine', { count: b.daysLate || '' }))}</span><span>−${rs(b.lateCharge)}</span></div>` : ''}
    ${b.repair ? `<div class="rt-row"><span>${esc(t('rent.repairLine'))}</span><span>−${rs(b.repair)}</span></div>` : ''}
    <div class="rt-row b"><span>${esc(t('rent.depositBack'))}</span><span>${rs(b.refundAmount || 0)}</span></div>
    <p class="note">${esc(t('rent.depositOwnReceipt'))}</p>${b.status === 'closed' ? `<p>${esc(t('rent.closed'))}</p>` : ''}</div>`;
  if ((b.balanceDue || 0) > (paid.balance || 0)) html += `<div class="rt-card"><p>${esc(t('rent.balanceNote', { amount: rs(b.balanceDue - (paid.balance || 0)) }))}</p><button class="rt-btn" data-pay="balance">${esc(t('rent.payBalance'))}</button></div>`;
  if (b.status === 'cancelled' && b.cancelMoney) html += `<div class="rt-card"><p>${esc(t('rent.cancelledMoney', { refund: rs(b.cancelMoney.refund), kept: rs(b.cancelMoney.kept) }))}</p></div>`;
  html += `<h2>${esc(t('rent.bill'))}</h2><div class="rt-card"><div class="rt-row"><span>${esc(t('rent.rentLine'))}</span><span>${rs(b.rent)}</span></div>
    <div class="rt-row"><span>${esc(t('rent.advancePaid'))}</span><span>${rs(paid.advance || 0)}</span></div><div class="rt-row"><span>${esc(t('rent.restPaid'))}</span><span>${rs(paid.rest || 0)}</span></div></div>
    <p class="err" id="bkErr"></p>`;
  const canChange = ['booked', 'ready'].includes(b.status) && (b.dateChanges || 0) < r.freeDateChanges && daysBefore >= r.freeCancelDays;
  if (canChange) html += `<div id="chg"><button class="rt-btn ghost" id="chgOpen">${esc(t('rent.changeDate'))}</button></div>`;
  if (['held', 'booked', 'ready'].includes(b.status)) html += `<div id="cx"><button class="rt-btn ghost" id="cxOpen">${esc(t('rent.cancel'))}</button></div>`;
  root.innerHTML = html;
  const fail = (e) => { $('bkErr').textContent = errWords(e); };
  root.querySelectorAll('[data-pay]').forEach((x) => x.addEventListener('click', async () => {
    x.disabled = true; try { const p = await call('rentPayLink', { bookingId: b.id, part: x.dataset.pay }); window.location.href = p.url; } catch (e) { fail(e); x.disabled = false; }
  }));
  if (canChange) $('chgOpen').addEventListener('click', () => {
    const days = RENT.dayList(RENT.addDays(today(), 2), RENT.addDays(today(), 59)); let nd = null;
    $('chg').innerHTML = `<div class="rt-chips" id="nd">${days.map((d) => `<button data-d="${d}">${esc(dayLabel(d))}</button>`).join('')}</div><button class="rt-btn" id="chgGo">${esc(t('rent.changeDate'))}</button>`;
    $('nd').addEventListener('click', (e) => { const x = e.target.closest('[data-d]'); if (!x) return; nd = x.dataset.d; $('nd').querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === x)); $('chgGo').textContent = t('rent.changeTo', { day: dayLabel(nd) }); });
    $('chgGo').addEventListener('click', async () => { if (!nd) { $('bkErr').textContent = t('rent.err.date'); return; } try { await call('changeRentDate', { bookingId: b.id, eventDay: nd }); pageBooking(id); } catch (e) { fail(e); } });
  });
  if ($('cxOpen')) $('cxOpen').addEventListener('click', () => {
    $('cx').innerHTML = `<div class="rt-card"><p>${esc(t('rent.cancelSure', { refund: rs(cm.refund), kept: rs(cm.kept) }))}</p><button class="rt-btn ghost" id="cxYes">${esc(t('rent.cancelYes'))}</button></div>`;
    $('cxYes').addEventListener('click', async () => { try { await call('cancelRent', { bookingId: b.id }); pageBooking(id); } catch (e) { fail(e); } });
  });
}

// Home trial (app PR 213): FitXprt brings 1–2 outfits on a day from tomorrow up to 14 days ahead.
async function pageTrial(firstId) {
  if (!access) await loadAccess();
  if (!access.canTake) { location.hash = '#/'; return; }
  if (!outfits) await loadOutfits();
  const r = rules(); const c = city();
  const max = r.homeTrialMaxOutfits || 2;
  let picked = (outfits || []).some((o) => o.id === firstId) ? [firstId] : [];
  let day = null, busy = false;
  const days = RENT.dayList(RENT.addDays(today(), 1), RENT.addDays(today(), 14));
  const draw = () => {
    root.innerHTML = tabs('home') + `<h2>${esc(t('rent.trialTitle'))}</h2>
      <p class="note">${esc(t('rent.trialSub', { max, fee: rs(r.homeTrialFee), days: r.trialCreditDays }))}</p>
      <h2>${esc(t('rent.trialPick', { max }))}</h2>
      <div class="rt-grid" id="tp">${(outfits || []).map((o) => `<button class="rt-card rt-pick ${picked.includes(o.id) ? 'on' : ''}" data-o="${esc(o.id)}" style="text-align:left;cursor:pointer;${picked.includes(o.id) ? 'outline:2px solid var(--plum)' : ''}">
        ${o.photos && o.photos[0] ? `<img src="${esc(o.photos[0])}" alt="" style="width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:10px">` : ''}<b>${esc(o.title)}</b><br><span class="note">${rs(o.rentPrice)}</span></button>`).join('')}</div>
      <h2>${esc(t('rent.trialDay'))}</h2>
      <div class="rt-chips" id="td">${days.map((d) => `<button data-d="${d}" class="${d === day ? 'on' : ''}">${esc(dayLabel(d))}</button>`).join('')}</div>
      <label class="field">${esc(t('rent.f.address'))}<input id="tLine" maxlength="200"></label>
      <label class="field">${esc(t('rent.f.pincode'))}<input id="tPin" inputmode="numeric" maxlength="6"></label>
      ${signedIn() ? '' : signInBox(lang() === 'hi' ? 'बुक करने के लिए साइन इन करें' : 'Sign in to book')}
      <p class="err" id="tErr"></p><button class="rt-btn" id="tGo" ${signedIn() ? '' : 'disabled'}>${esc(t('rent.trialPay', { fee: rs(r.homeTrialFee) }))}</button>`;
    const keep = { line: draw.line || '', pin: draw.pin || '' }; $('tLine').value = keep.line; $('tPin').value = keep.pin;
    const save = () => { draw.line = $('tLine').value; draw.pin = $('tPin').value; };
    $('tLine').addEventListener('input', save); $('tPin').addEventListener('input', save);
    $('tp').addEventListener('click', (e) => { const b = e.target.closest('[data-o]'); if (!b) return; const id = b.dataset.o;
      picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id].slice(-max); draw(); });
    $('td').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) { day = b.dataset.d; draw(); } });
    wireSignIn(async () => { await loadAccess(); draw(); });
    $('tGo').addEventListener('click', async () => {
      const err = $('tErr'); err.textContent = ''; if (busy) return;
      if (!picked.length || picked.length > max) { err.textContent = t('rent.err.trialOutfits'); return; }
      if (!day) { err.textContent = t('rent.err.date'); return; }
      const address = { line: ($('tLine').value || '').trim(), pincode: digits($('tPin').value, 6), area: '' };
      if (address.line.length < 5) { err.textContent = t('rent.err.address'); return; }
      if (address.pincode.length !== 6) { err.textContent = t('rent.err.pincode'); return; }
      if (addressProblem(c, { pincode: address.pincode })) { err.textContent = t('rent.err.outsideCity'); return; }
      busy = true; $('tGo').disabled = true;
      try {
        const res = await call('requestRentTrial', { cityId: cityId(), outfitIds: picked, day, address, geo: null });
        const pay = await call('rentTrialPayLink', { trialId: res.trialId }).catch(() => null);
        location.hash = '#/mine';
        if (pay && pay.url) window.location.href = pay.url;
      } catch (e) { err.textContent = errWords(e); } finally { busy = false; const b = $('tGo'); if (b) b.disabled = false; }
    });
  };
  draw();
}

async function pageMine() {
  if (!signedIn()) { root.innerHTML = tabs('mine') + signInBox(lang() === 'hi' ? 'अपने किराए देखने के लिए साइन इन करें' : 'Sign in to see your rentals'); wireSignIn(route); return; }
  root.innerHTML = tabs('mine') + `<p class="note">${esc(t('common.loading'))}</p>`;
  let list = [];
  try { const s = await getDocs(query(collection(db, 'rentBookings'), where('renterUid', '==', auth.currentUser.uid))); list = s.docs.map((d) => ({ id: d.id, ...d.data() })); } catch (e) { /* none */ }
  list.sort((a, b) => (b.eventDay || '').localeCompare(a.eventDay || ''));
  let trials = [];
  try { const s = await getDocs(query(collection(db, 'rentTrials'), where('renterUid', '==', auth.currentUser.uid))); trials = s.docs.map((d) => ({ id: d.id, ...d.data() })); } catch (e) { /* none */ }
  trials.sort((a, b) => (b.day || '').localeCompare(a.day || ''));
  const trialHtml = trials.length ? `<h2>${esc(t('rent.trialTitle'))}</h2>` + trials.map((x) => `<div class="rt-card"><div style="display:flex;justify-content:space-between;gap:10px"><span><b>${esc((x.outfitTitles || []).join(', '))}</b><br><span class="note">${esc(dayLabel(x.day))}</span></span><span class="rt-pill ${x.status === 'notHome' ? 'red' : 'ok'}">${esc(t(`rent.trialStatus.${x.status}`))}</span></div>
    ${x.status === 'held' ? `<button class="rt-btn" data-trial="${esc(x.id)}">${esc(t('rent.payTrial', { amount: rs(x.fee) }))}</button>` : ''}</div>`).join('') + '<p class="err" id="mErr"></p>' : '';
  root.innerHTML = tabs('mine') + trialHtml + (list.length ? list.map((b) => `<a class="rt-card" style="display:flex;justify-content:space-between;gap:10px;text-decoration:none;color:inherit" href="#/b/${encodeURIComponent(b.id)}"><span><b>${esc(b.outfitTitle)}</b><br><span class="note">${esc(dayLabel(b.eventDay))}</span></span><span class="rt-pill ${['cancelled', 'lost'].includes(b.status) ? 'red' : 'ok'}">${esc(t(`rent.bStatus.${b.status}`))}</span></a>`).join('')
    : `<p class="note">${esc(t('rent.noRentals'))}</p>`) + `<a class="rt-btn ghost" href="#/">${esc(t('rent.browse'))}</a>`;
  root.querySelectorAll('[data-trial]').forEach((x) => x.addEventListener('click', async () => {
    x.disabled = true; try { const p = await call('rentTrialPayLink', { trialId: x.dataset.trial }); window.location.href = p.url; } catch (e) { $('mErr').textContent = errWords(e); x.disabled = false; }
  }));
}

/* ---------- router ---------- */
let ready = false;
async function route() {
  if (!ready) return;
  const h = location.hash.replace(/^#\/?/, '');
  const [p, id] = h.split('/');
  try {
    if (p === 'o' && id) await pageOutfit(decodeURIComponent(id));
    else if (p === 'b' && id) await pageBooking(decodeURIComponent(id));
    else if (p === 'try') await pageTrial(decodeURIComponent(id || ''));
    else if (p === 'mine') await pageMine();
    else await pageHome();
  } catch (e) { root.innerHTML = `<p class="err">${esc(t('rent.err.generic'))}</p>`; }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
new MutationObserver(() => route()).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
onAuthStateChanged(auth, async (u) => {
  if (!u) { signInAnonymously(auth).catch(() => { ready = true; route(); }); return; }
  if (!cities) await loadCities();
  access = null; ready = true; route();
});
// For checking the pages before the server is live: LaarasRent.preview({ canTake, outfits }).
window.LaarasRent = { preview: async ({ canTake = true, outfits: list = [] } = {}) => {
  access = { canTake, rules: RENT.rentRules(city()) }; outfits = list.filter(RENT.outfitBookable);
  ready = true; await route();
} };
