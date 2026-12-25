// Customer booking on the website: the app's stitching flow (screens 71–75), My orders (39) and order tracking,
// with the same wording (strings.js, copied from the app), rules (../partners/lib, copied from the app's shared/)
// and server calls (matchTailors, bookOrder). Built 25 Dec 2026: Lalit asked that the website match the app.
// - Guests browse with an anonymous Firebase session, like the app (no sign-in needed to see styles and tailors).
// - Booking asks for the mobile number (WhatsApp code first, SMS if WhatsApp isn't possible), then calls bookOrder.
// - Orders are the same orders the app shows, so a customer can later track them in the app with the same number.
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, signInAnonymously, onAuthStateChanged, signOut,
  getFunctions, httpsCallable, getFirestore, doc, getDoc, setDoc, collection, getDocs, query, where, orderBy, limit, onSnapshot,
} from './fb.js';
import { firebaseConfig, REGION } from '../studio/config.js';
import { STRINGS } from './strings.js';
import {
  findStyle, designPicId, designPickers, liningChoices, addOnsFor, LINING, priceSelection, studioPrice, studioHides,
  sectionItems, occasionOf, OCCASIONS, SECTION_GROUPS, groupOfSection, ADD_ONS,
} from '../partners/lib/catalogue.js';
import { studioOption, lateForNeedBy } from '../partners/lib/booking.js';
import { customerTotal } from '../partners/lib/pricing.js';
import { addressProblems, advanceFor, chatOpen } from '../partners/lib/customer.js';
import { slotLabel } from '../partners/lib/city.js';
import { visitHours, slotInHours } from '../partners/lib/safety.js';
import { COLOURS } from '../partners/lib/colours.js';
import { pinInfo, addressProblem, locate, words } from '../addr-check.js';
import { FIELDS, GARMENTS } from '../partners/lib/data/measurementTemplates.js';
import { currentValues, diffChanges, changeProblems } from '../partners/lib/profileRequests.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fns = getFunctions(fb, REGION);
const db = getFirestore(fb);
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;
const STATIC_CITIES = window.LAARAS_CITIES || {};
const root = document.getElementById('app');
const WA = 'https://wa.me/916280080140';

// ---------- wording ----------
const lang = () => (document.body.classList.contains('hi') ? 'hi' : 'en');
const dig = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function t(key, vars = {}) {
  let s = dig(STRINGS[lang()], key);
  if (typeof s !== 'string' && vars.count != null) s = dig(STRINGS[lang()], `${key}_${vars.count === 1 ? 'one' : 'other'}`);
  if (typeof s !== 'string') s = dig(STRINGS.en, key);
  if (typeof s !== 'string') s = vars.defaultValue != null ? vars.defaultValue : key;
  return s.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] != null ? vars[k] : ''));
}
const L = (en, hi) => (lang() === 'hi' ? hi : en); // website-only lines the app doesn't have
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const styleName = (it) => (it ? t(`sty.${it.id}`, { defaultValue: it.name }) : '');
const cityName = (c) => (c ? (c.name && (c.name[lang()] || c.name.en)) || c.id : '');
const toDate = (v) => (v == null ? null : typeof v === 'number' ? new Date(v) : v.toDate ? v.toDate() : new Date(v));
function fmtDate(v) {
  const d = toDate(v);
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(lang() === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}
const fmtYmd = (s) => (s ? fmtDate(new Date(`${s}T12:00:00`)) : '');

// ---------- state ----------
const DRAFT_KEY = 'laarasBook';
const S = {
  user: null, // {uid, phone} once signed in with a number; null for guests
  cities: null, // live city settings from Firestore (after the guest session starts)
  draft: loadDraft(),
  route: { page: 'styles', id: null },
  group: 'women', section: 'suit', occ: 'all',
  match: null, matchErr: '', sort: 'best',
  book: { method: null, day: null, slot: null, trial: true, autoMove: true, waOpt: true, addr: { name: '', line1: '', landmark: '', area: '', pincode: '' }, tried: false, err: '', busy: false, askSkip: false },
  profiles: [], profileLoaded: false,
  otp: { phone: '', sent: null, code: '', msg: '', busy: false },
  orders: null, order: null, code: null,
  me: null, req: null, meas: null, msgs: null, chatText: '', chatBusy: false,
  rate: { tailor: 0, fit: null, rider: 0, comment: '', busy: false, done: false, err: '' }, // signed-in customer's profile, pending change request, measurement profiles
  acct: { edit: false, form: null, problems: [], err: '', busy: false, askDelete: false, reason: '' },
};
function loadDraft() { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null') || {}; } catch (e) { return {}; } }
const saveDraft = () => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(S.draft)); } catch (e) { /* private mode */ } };
function cityNow() {
  const id = (window.LAARAS_CITY && window.LAARAS_CITY.id) || Object.keys(STATIC_CITIES)[0];
  const live = S.cities && S.cities[id];
  return live ? { ...STATIC_CITIES[id], ...live } : STATIC_CITIES[id] || null;
}

// ---------- small pieces of HTML ----------
const card = (inner, cls = '') => `<div class="jcard ${cls}">${inner}</div>`;
const label = (s) => `<div class="jlabel">${esc(String(s).toUpperCase())}</div>`;
const small = (s, cls = '') => (s ? `<p class="jsmall ${cls}">${esc(s)}</p>` : '');
const red = (s) => small(s, 'red');
const p = (s, cls = '') => `<p class="jp ${cls}">${esc(s)}</p>`;
const button = (title, act, o = {}) => `<button type="button" class="btn ${o.kind === 'secondary' ? 'btn-ghost' : 'btn-plum'} jbtn${o.small ? ' small' : ''}" data-act="${act}" ${o.data || ''} ${o.disabled ? 'disabled' : ''}>${esc(title)}</button>`;
const row = (left, right, cls = '') => `<div class="brow ${cls}"><span>${esc(left)}</span><b>${esc(right)}</b></div>`;
const chip = (on, act, val, text) => `<button type="button" class="jchip${on ? ' on' : ''}" aria-pressed="${on}" data-act="${act}" data-val="${esc(val)}">${esc(text)}</button>`;
const check = (on, act, title, body) => `<button type="button" class="jcheck${on ? ' on' : ''}" aria-pressed="${on}" data-act="${act}"><span class="box">${on ? '✓' : ''}</span><span><b>${esc(title)}</b>${body ? `<small>${esc(body)}</small>` : ''}</span></button>`;
const radio = (on, act, val, title, body) => `<button type="button" class="jradio${on ? ' on' : ''}" aria-pressed="${on}" data-act="${act}" data-val="${esc(val)}"><span class="dot"></span><span><b>${esc(title)}</b>${body ? `<small>${esc(body)}</small>` : ''}</span></button>`;
const pic = (id, alt = '', fallback = '') => `<img src="/img/styles/${esc(id)}.webp" alt="${esc(alt)}" loading="lazy" ${fallback ? `data-fallback="/img/styles/${esc(fallback)}.webp"` : ''}>`;
function steps(current) {
  const list = ['stitch.step1', 'stitch.step2', 'stitch.step3', 'stitch.step4'].map((k) => t(k));
  return `<ol class="jsteps">${list.map((s, i) => `<li class="${i < current ? 'done' : i === current ? 'now' : ''}"><span>${i + 1}</span>${esc(s)}</li>`).join('')}</ol>`;
}

// ---------- account bar and customer tabs (25 Dec 2026, Lalit: show who is logged in, Log out, and every customer option the app has) ----------
const myName = () => (S.me && S.me.name) || '';
function custTabs() {
  const pg = S.route.page;
  const on = { styles: 'book', design: 'book', tailors: 'book', book: 'book', booked: 'orders', orders: 'orders', order: 'orders', chat: 'orders', rate: 'orders', measures: 'measures', account: 'account' }[pg];
  const tab = (key, href, text) => `<a class="ctab${on === key ? ' on' : ''}" href="${href}">${esc(text)}</a>`;
  return `<nav class="ctabs" aria-label="${esc(L('My Laara’s', 'मेरा लारा’ज़'))}">${tab('book', '#/', L('Book', 'बुक करें'))}${tab('orders', '#/orders', t('tab.orders'))}${tab('measures', '#/measures', t('tab.measures'))}${tab('account', '#/account', t('tab.profile'))}</nav>`;
}
function acctBar() {
  if (!S.user) return '';
  const n = myName();
  return `<div class="acctbar"><span class="av">${esc((n || '👤').slice(0, 1).toUpperCase())}</span><div class="who"><b>${esc(n || L('Welcome', 'स्वागत है'))}</b><small>${esc(L('Signed in', 'साइन इन'))} · ${esc(S.user.phone)}</small></div>
    <a class="linkbtn" href="#/account">${esc(t('tab.profile'))}</a><button type="button" class="linkbtn" data-act="logout">${esc(t('common.logout'))}</button></div>`;
}
const signInFirst = (title, why) => `<h1>${esc(title)}</h1>${p(why)}${loginBox().replace(esc(t('mix.signInToBook')), esc(L('Sign in with your mobile number', 'अपने मोबाइल नंबर से साइन इन करें')))}`;

// ---------- pages ----------
function stylesPage() {
  const c = cityNow();
  if (c && c.status !== 'live') {
    return `<h1>${esc(t('stitch.title1'))}</h1>${card(`${p(L(`Laara's is coming soon to ${cityName(c)}. Choose Bhiwani in the city menu to book now, or WhatsApp us to hear when we open.`, `लारा'ज़ जल्द ही ${cityName(c)} में आ रहा है। अभी बुक करने के लिए शहर में भिवानी चुनें, या खुलने की खबर के लिए WhatsApp करें।`))}
      <a class="btn btn-wa jbtn" href="${WA}?text=${encodeURIComponent(`Hi Laara's, tell me when you open in ${cityName(c)}`)}">WhatsApp</a>`)}`;
  }
  const all = sectionItems(S.section).filter((it) => !it.addOn && !it.quote && !(c && studioHides(it.id, c) && false));
  const list = S.occ === 'all' ? all : all.filter((it) => occasionOf(it.id) === S.occ);
  const groups = Object.keys(SECTION_GROUPS);
  return `<div class="bhead"><h1>${esc(t('stitch.title1'))}</h1>${S.user ? `<a class="linkbtn" href="#/orders">${esc(t('myorders.title'))} ›</a>` : ''}</div>
    ${p(t('mix.sub'))}${small(t('mix.noLogin'))}
    ${steps(0)}
    <div class="jchips tabs">${groups.map((g) => chip(S.group === g, 'group', g, t(`s71.grp.${g}`))).join('')}</div>
    ${SECTION_GROUPS[S.group].length > 1 ? `<div class="jchips">${SECTION_GROUPS[S.group].map((id) => chip(S.section === id, 'section', id, t(`cat.${id}`))).join('')}</div>` : ''}
    ${S.section !== 'alter' ? `<div class="jchips">${['all', ...OCCASIONS].map((o) => chip(S.occ === o, 'occ', o, t(`occ.${o}`))).join('')}</div>` : ''}
    ${list.length ? '' : small(t('occ.none'))}
    <div class="bgrid">${list.map((it) => `<button type="button" class="btile" data-act="choose" data-val="${esc(it.id)}">${pic(it.id, styleName(it))}<b>${esc(styleName(it))}</b><span>${esc(t('stitch.fromPrice', { price: rs(c ? studioPrice(it, c) ?? it.price : it.price) }))}</span></button>`).join('')}</div>
    ${small(t('studio.samplePics', { defaultValue: '' }))}${small(t('stitch.priceNote'))}
    ${card(`<b>${esc(t('stitch.ownDesign'))}</b>${small(t('s71.sendPhotoSub'))}<a class="btn btn-wa jbtn small" href="${WA}?text=${encodeURIComponent("Hi Laara's, I want a quote for my own design (photo attached)")}">${esc(t('s71.sendPhoto'))}</a>`, 'gold')}`;
}

function selBill(c) {
  const sel = S.draft.sel;
  return sel && c ? priceSelection(sel, c, S.draft.studioOnly ? studioPrice(findStyle(sel.styleId), c) : undefined) : null;
}
function lineLabel(l, style) {
  if (l.key === 'style') return styleName(style);
  if (l.key === 'lining') return t(`stitch.lining.${l.id}`);
  if (l.key === 'express') return t('stitch.express');
  if (l.key === 'addOn') return styleName(ADD_ONS.find((a) => a.id === l.id));
  return t('stitch.designExtra');
}
function designPage() {
  const c = cityNow();
  const sel = S.draft.sel;
  const style = sel && findStyle(sel.styleId);
  if (!style || !c) return goHome();
  const bill = selBill(c);
  const isAlteration = style.group === 'alteration';
  const full = bill ? customerTotal({ orderValue: bill.total, fees: c.fees }) : null;
  const pickers = designPickers(style).map((pk) => `${label(t(`stitch.${pk.kind}`))}<div class="drow">${pk.options.map((d) => {
    const on = (sel.designs || {})[pk.kind] === d.id;
    const pid = designPicId(style, d.id);
    return `<button type="button" class="dtile${on ? ' on' : ''}" aria-pressed="${on}" data-act="design" data-kind="${pk.kind}" data-val="${esc(d.id)}">${pic(pid, d.name, pid !== d.id ? d.id : '')}<b>${esc(d.name)}</b><span class="${d.price ? '' : 'green'}">${d.price ? `+${rs(d.price)}` : esc(t('stitch.included'))}</span></button>`;
  }).join('')}</div>`).join('');
  const colours = !isAlteration ? `${label(t('dprev.pickColour'))}<div class="drow">${COLOURS.map((col) => `<button type="button" class="swatch${sel.colour === col.id ? ' on' : ''}" aria-pressed="${sel.colour === col.id}" data-act="colour" data-val="${col.id}"><span style="background:${col.hex}"></span><small>${esc(t(`colour.${col.id}`, { defaultValue: col.id }))}</small></button>`).join('')}</div>` : '';
  const extras = !isAlteration ? card(`${label(t('stitch.addOns'))}
    ${liningChoices(style).map((k) => check(sel.lining === k, 'lining', t(`stitch.lining.${k}`), `+${rs(LINING[k])}`).replace('data-act="lining"', `data-act="lining" data-val="${k}"`)).join('')}
    ${addOnsFor(style).map((a) => check((sel.addOns || []).includes(a.id), 'addon', styleName(a), `+${rs(a.price)}`).replace('data-act="addon"', `data-act="addon" data-val="${a.id}"`)).join('')}
    ${check(!!sel.express, 'express', t('stitch.express'), t('stitch.expressSub', { pct: c.expressPct, min: rs(c.expressMin) }))}`) : '';
  const fabric = !isAlteration ? card(`<label class="jfield"><span class="jflabel">${esc(t('stitch.fabricLabel'))}</span><input data-bind="fabric.note" maxlength="120" placeholder="${esc(t('stitch.fabricPlaceholder'))}" value="${esc((S.draft.fabric || {}).note || '')}"></label>
    <label class="jfield"><span class="jflabel">${esc(t('stitch.fabricLength'))}</span><input data-bind="fabric.lengthM" inputmode="decimal" value="${esc((S.draft.fabric || {}).lengthM || '')}">${small(t('stitch.fabricLengthHint'))}</label>`) : '';
  const lines = bill ? [...bill.lines.map((l) => row(lineLabel(l, style), rs(l.amount))), row(t('review.pickupDelivery'), rs(c.fees.pickupDelivery))].join('') : '';
  return `${backLink('#/')}${steps(1)}
    <div class="dhead">${pic(style.id, styleName(style))}<div><h1>${esc(styleName(style))}</h1><p class="price">${esc(t('stitch.fromPrice', { price: rs(studioPrice(style, c) ?? style.price) }))}</p>${small(isAlteration ? t('stitch.alterNote') : t('stitch.fabricNote'))}</div></div>
    ${pickers}${colours}${extras}${fabric}
    <div class="pbar"><details class="jcard pdet"><summary><span>${esc(t('pbar.total'))} <small>${esc(t('pbar.details'))} ▾</small></span><b>${full ? rs(full.total) : '—'}</b></summary>${lines}${small(t('pbar.tailorNote'))}</details>
    ${button(t('stitch.seeTailors'), 'toTailors', { disabled: !bill })}</div>`;
}

const SORTS = { best: null, price: (a, b) => a.price - b.price, fast: (a, b) => new Date(a.readyDate) - new Date(b.readyDate), near: (a, b) => (a.km || 0) - (b.km || 0) };
function tailorCard(o, top, c) {
  const full = customerTotal({ orderValue: o.price, fees: c.fees }).total;
  const late = lateForNeedBy(o.readyDate, S.draft.needBy);
  const tags = o.isStudio ? [t('tl.tagAlways'), t('tl.tagCatalogue')]
    : [o.rating ? `★ ${o.rating}` : null, t('tl.orders', { n: o.orders || 0 }), t(`type.${o.tailorType}`, { defaultValue: '' }), o.km != null ? `${o.km} km` : null].filter(Boolean);
  return `<div class="tcard${top ? ' top' : ''}"><div class="thead"><span class="tav${o.isStudio ? ' gold' : ''}">${esc((o.name || '?').slice(0, 1))}</span><div><b>${esc(o.name)}</b>${o.isStudio ? small(t('tl.studioShort')) : o.premium ? `<span class="pill">${esc(t('premium.badge', { defaultValue: 'Premium' }))}</span>` : ''}</div>
    <div class="tprice"><b>${rs(full)}</b><small>${esc(t('tl.allIn'))}</small></div></div>
    <div class="tline"><span class="${late ? 'red' : ''}">${esc(t('tl.ready', { date: fmtDate(o.readyDate) }))}</span><small>${esc(t('tl.pickupIncl'))}</small></div>
    ${late ? red(t('needby.late', { date: fmtYmd(S.draft.needBy) })) : ''}
    <div class="tags">${tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>
    ${button(o.instant ? t('tl.bookInstant') : t('tl.bookCheck'), 'pickTailor', { kind: top ? '' : 'secondary', small: true, data: `data-val="${esc(o.tailorUid)}"` })}</div>`;
}
function tailorsPage() {
  const c = cityNow();
  const style = S.draft.sel && findStyle(S.draft.sel.styleId);
  if (!style || !c) return goHome();
  if (!S.match) return `${backLink('#/design')}${steps(2)}${p(t('tl.finding'))}`;
  const m = S.match;
  const sorted = (l) => (SORTS[S.sort] ? [...l].sort(SORTS[S.sort]) : l);
  const none = !m.instant.length && !m.checking.length;
  return `${backLink('#/design')}${steps(2)}
    <div class="strip"><b>${esc(styleName(style))}</b><a href="#/design" class="linkbtn">${esc(t('tl.change'))}</a></div>
    <label class="jfield"><span class="jflabel">${esc(t('needby.title'))}</span><input type="date" data-bind="needBy" value="${esc(S.draft.needBy || '')}" min="${new Date().toISOString().slice(0, 10)}"></label>
    <div class="jchips">${Object.keys(SORTS).map((k) => chip(S.sort === k, 'sort', k, t(`tl.sort.${k}`))).join('')}</div>
    ${none ? small(`ⓘ ${t('tl.none')}`) : ''}
    ${m.instant.length ? label(t('tl.instant')) : ''}${sorted(m.instant).map((o, i) => tailorCard(o, i === 0, c)).join('')}
    ${m.studio ? tailorCard(m.studio, !m.instant.length, c) : ''}
    ${m.checking.length ? label(t('tl.checking')) : ''}${sorted(m.checking).map((o) => tailorCard(o, false, c)).join('')}
    ${S.matchErr ? red(t('tl.serverError', { code: S.matchErr })) : ''}${!m.studio ? red(t('tl.noStudio')) : ''}${small(t('tl.feeNote'))}`;
}

function loginBox() {
  const o = S.otp;
  if (!o.sent) {
    return card(`${label(t('mix.confirmTitle'))}<b>${esc(t('mix.signInToBook'))}</b>${small(t('mix.numberSafe'))}
      <label class="jfield"><span class="jflabel">${esc(t('login.mobile'))}</span><span class="jprefix"><b>+91</b><input id="otpPhone" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" value="${esc(o.phone)}"></span></label>
      ${o.msg ? red(o.msg) : ''}${button(t('mix.signInBtn'), 'sendOtp', { disabled: o.busy })}${small(t('login.terms'))}`, 'gold');
  }
  return card(`${p(t('login.otpTitle', { phone: `+91 ${o.phone}` }))}${small(o.sent.via === 'whatsapp' ? L('The code was sent on WhatsApp.', 'कोड WhatsApp पर भेजा गया है।') : t('login.otpSent'))}
    <label class="jfield"><span class="jflabel">${esc(t('login.enterOtp'))}</span><input id="otpCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${esc(o.code)}"></label>
    ${o.msg ? red(o.msg) : ''}${button(t('login.verifyContinue'), 'verifyOtp', { disabled: o.busy })}
    <div class="jrow">${button(t('login.change'), 'changePhone', { kind: 'secondary', small: true })}${o.sent.via === 'whatsapp' ? button(L('Send the code by SMS', 'SMS से कोड भेजें'), 'smsOtp', { kind: 'secondary', small: true, disabled: o.busy }) : ''}</div>`, 'gold');
}
function pickupDays() { return [0, 1, 2].map((n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); }); }
const slotOpen = (dayMs, slot) => { const d = new Date(dayMs); d.setHours(Number(slot.split('-')[0]), 0, 0, 0); return d.getTime() - Date.now() >= 2 * 3600000; };
function bookState(c) {
  const B = S.book;
  const days = pickupDays();
  const day = B.day || days[1];
  const method = B.method || (S.profiles.length ? 'saved' : 'fitExpert');
  const hrs = visitHours(c, day);
  const slots = (c.pickupSlots || []).filter((s) => slotOpen(day, s) && (method !== 'fitExpert' || slotInHours(s, hrs)));
  const slot = slots.includes(B.slot) ? B.slot : slots[0] || null;
  const addrBad = addressProblems(B.addr);
  const where = addrBad.includes('pincode') ? null : addressProblem(c, { pincode: B.addr.pincode, geo: S.draft.geo });
  const missing = [...addrBad.map((k) => t(`book.miss.${k}`)), ...(!slot ? [t('book.miss.slot')] : []), ...(where ? [words(where, c, { pin: B.addr.pincode })] : [])];
  return { days, day, method, slots, slot, addrBad, missing };
}
function bookPage() {
  const c = cityNow();
  const opt = S.draft.option;
  const style = S.draft.sel && findStyle(S.draft.sel.styleId);
  if (!opt || !style || !c) return goHome();
  const head = `${backLink('#/tailors')}${steps(3)}${card(`${label(t('mix.confirmTitle'))}${row(styleName(style), rs(opt.price))}${small(opt.name)}`)}`;
  if (!S.user) return head + loginBox();
  const B = S.book;
  const st = bookState(c);
  const isAlteration = style.group === 'alteration';
  const bill = customerTotal({ orderValue: opt.price, fees: c.fees });
  const f = (k, lbl, o = {}) => `<label class="jfield"><span class="jflabel">${esc(lbl)}</span><input data-bind="addr.${k}" value="${esc(B.addr[k] || '')}" ${o.inputmode ? `inputmode="${o.inputmode}"` : ''} maxlength="${o.max || 80}" ${o.ac ? `autocomplete="${o.ac}"` : ''}>${B.tried && o.err && st.addrBad.includes(k) ? red(o.err) : ''}</label>`;
  return `${head}
    ${card(`${label(t('book.measureTitle'))}
      ${radio(st.method === 'saved', 'method', 'saved', t('book.saved'), S.profiles.length ? t('book.savedSub', { n: S.profiles.length }) : t('book.savedNone'))}
      ${radio(st.method === 'fitExpert', 'method', 'fitExpert', t('book.fitExpert'), t('book.fitExpertSub'))}
      ${radio(st.method === 'sampleGarment', 'method', 'sampleGarment', t('book.sample'), t('book.sampleSub'))}
      ${st.method === 'sampleGarment' ? small(t('book.sampleHow')) : ''}${small(t('book.noSelf'))}`)}
    ${card(`${label(t('book.pickupTitle'))}
      <div class="jchips">${st.days.map((d, i) => chip(st.day === d, 'day', d, i === 0 ? t('book.today') : i === 1 ? t('book.tomorrow') : fmtDate(d))).join('')}</div>
      <div class="jchips">${st.slots.map((s) => chip(st.slot === s, 'slot', s, slotLabel(s))).join('')}</div>
      ${st.slots.length ? '' : small(t('book.noSlots'))}`)}
    ${card(`${label(t('book.addressTitle'))}
      ${f('name', t('book.addrName'), { max: 60, err: t('book.errName'), ac: 'name' })}${f('line1', t('book.addrLine1'), { max: 120, err: t('book.errLine1'), ac: 'street-address' })}
      ${f('landmark', t('book.addrLandmark'))}${f('area', t('book.addrArea'), { max: 60 })}${f('pincode', t('book.addrPin'), { inputmode: 'numeric', max: 6, err: t('book.errPin'), ac: 'postal-code' })}<div id="bkPin"></div>
      <div class="jrow">${button(words('useLoc'), 'useLoc', { kind: 'secondary', small: true })}${S.draft.geo ? button(words('locRemove'), 'locRemove', { kind: 'secondary', small: true }) : ''}</div>
      ${B.locMsg ? (B.locBad ? red(B.locMsg) : small(B.locMsg)) : ''}
      ${small(t('book.addrSaved'))}${small(t('waupd.bookLine'))}`)}
    ${card(`${label(t('book.bill'))}${row(styleName(style), rs(opt.price))}${row(t('review.pickupDelivery'), rs(c.fees.pickupDelivery))}
      ${!isAlteration ? check(B.trial, 'trial', t('book.trial'), t('book.trialSub')) : ''}
      ${st.method === 'fitExpert' ? row(t('book.fitExpertLine'), t('common.free')) : ''}
      <div class="brow total"><span>${esc(t('book.payAfter'))}</span><b>${rs(bill.total)}</b></div>${small(t('book.inclGst'))}
      ${small(`${t('book.readyBy', { date: fmtDate(opt.readyDate) })} · ${t('book.noAdvance')}`)}
      ${lateForNeedBy(opt.readyDate, S.draft.needBy) ? red(t('needby.lateBook', { date: fmtYmd(S.draft.needBy) })) : ''}`)}
    ${card(`${check(B.autoMove, 'autoMove', t('book.autoMove'), t('book.autoMoveSub'))}`)}
    ${B.askSkip ? card(`<b>${esc(t('skipTrial.title'))}</b>${p(t('skipTrial.body1'))}${p(t('skipTrial.body2', { fee: c.fees.repeatTrial || c.fees.pickupDelivery }))}<div class="jrow">${button(t('skipTrial.keep'), 'keepTrial', { small: true })}${button(t('skipTrial.skip'), 'skipTrial', { kind: 'secondary', small: true })}</div>`, 'gold') : ''}
    ${small(opt.instant ? t('book.instantNote', { name: opt.name }) : t('book.checkNote', { name: opt.name }), 'center')}
    ${B.tried && st.missing.length ? red(t('book.fillThese', { list: st.missing.join(', ') })) : ''}${B.err ? red(B.err) : ''}
    ${button(t('book.bookWith', { name: opt.name }), 'book', { disabled: B.busy })}
    <p class="jsmall center">${esc(L('Signed in as', 'साइन इन'))} ${esc(S.user.phone)} · <button type="button" class="linkbtn" data-act="logout">${esc(t('common.logout'))}</button></p>`;
}

function statusPill(s) { return `<span class="pill st-${esc(s)}">${esc(t(`order.status.${s}`, { defaultValue: s }))}</span>`; }
function bookedPage() {
  const o = S.order;
  if (!o) return p(t('common.loading'));
  const waiting = o.status === 'awaiting_tailor';
  return `<div class="bdone"><div class="tick${waiting ? ' wait' : ''}">${waiting ? '⏳' : '✓'}</div><h1>${esc(waiting ? t('booked.waiting', { name: o.tailorName }) : t('booked.confirmed', { name: o.tailorName }))}</h1>
    <p>${esc(o.styleName || '')} · ${esc(t('booked.ready', { date: fmtDate(o.readyDate) }))}</p><p class="no">${esc(t('order.title', { no: o.no }))}</p></div>
    ${waiting ? card(small(t('booked.waitingBody')), 'gold') : ''}
    ${card(`${label(t('booked.yourTailor'))}<b>${esc(o.tailorName)}</b>${small(t('booked.tailorNote'))}`)}
    ${S.code && !waiting ? card(`${label(t('booked.code'))}<div class="code">${esc(String(S.code).split('').join(' '))}</div>${small(t('order.codeHelp'))}`) : ''}
    ${card(`${label(t('booked.next'))}${p(t('booked.next1', { slot: o.pickupSlot ? slotLabel(o.pickupSlot) : '', date: fmtDate(o.pickupDay || o.createdAt) }))}${p(t('booked.next2', { name: o.tailorName }))}${p(t('booked.next3', { date: fmtDate(o.readyDate), total: rs(o.total) }))}`)}
    ${appSoon()}
    <div class="jrow">${button(t('booked.home'), 'home', { kind: 'secondary' })}<a class="btn btn-plum jbtn" href="#/order/${esc(o.id)}">${esc(t('booked.track'))}</a></div>`;
}
function ordersPage() {
  if (!S.user) return `<h1>${esc(t('myorders.title'))}</h1>${p(L('Enter your mobile number to see your orders.', 'अपने ऑर्डर देखने के लिए मोबाइल नंबर डालें।'))}${loginBox().replace(esc(t('mix.signInToBook')), esc(L('Sign in to see your orders', 'अपने ऑर्डर देखने के लिए साइन इन करें')))}`;
  if (!S.orders) return `<h1>${esc(t('myorders.title'))}</h1>${p(t('common.loading'))}`;
  const past = (o) => ['delivered', 'cancelled'].includes(o.status);
  const active = S.orders.filter((o) => !past(o));
  const done = S.orders.filter(past);
  const item = (o) => `<a class="ocard" href="#/order/${esc(o.id)}"><div><b>${esc(o.styleName || t(`garment.${o.garment}`, { defaultValue: o.garment || '' }))} · ${esc(o.tailorName || '')}</b>${statusPill(o.status)}</div><small>${esc(t('order.title', { no: o.no }))} · ${rs(o.total)} · ${esc(t('order.readyBy', { date: fmtDate(o.readyDate) }))}</small></a>`;
  return `<div class="bhead"><h1>${esc(t('myorders.title'))}</h1><a class="linkbtn" href="#/">${esc(t('stitch.title1'))} ›</a></div>
    ${label(t('myorders.activeN', { count: active.length }))}${active.length ? active.map(item).join('') : small(t('myorders.noneActive'))}
    ${done.length ? label(t('myorders.pastN', { count: done.length })) + done.map(item).join('') : ''}
    ${appSoon()}`;
}

// Measurements (app screen 8): per person and garment, read only; FitXprt profiles are locked.
function fieldName(k) { const f = FIELDS[k]; return f ? (f.label[lang()] || f.label.en) : k; }
function fieldVal(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'object') { const n = [v.value, v.final, v.a, v.b, ...(Array.isArray(v) ? v : [])].find((x) => x != null && x !== ''); return n == null ? '' : `${n}`; }
  return `${v}`;
}
function measuresPage() {
  if (!S.user) return signInFirst(t('measure.title'), L('Sign in to see the measurements Laara’s saved for you.', 'लारा’ज़ ने आपके जो नाप सेव किए हैं, उन्हें देखने के लिए साइन इन करें।'));
  if (!S.meas) return `<h1>${esc(t('measure.title'))}</h1>${p(t('common.loading'))}`;
  if (!S.meas.length) return `<h1>${esc(t('measure.title'))}</h1>${card(`${p(t('measure.none'))}<a class="btn btn-ghost jbtn" href="#/">${esc(t('measure.startOrder'))}</a>`)}`;
  const who = (m) => (m.person && m.person.name ? `${m.person.name}${m.person.isKid ? ` · ${t('measure.kid')}` : ''}` : t('measure.me'));
  const list = [...S.meas].sort((a, b) => who(a).localeCompare(who(b)) || GARMENTS.indexOf(a.garmentId) - GARMENTS.indexOf(b.garmentId));
  return `<h1>${esc(t('measure.title'))}</h1>${list.map((m) => {
    const vals = Object.entries(m.values || {}).map(([k, v]) => [k, fieldVal(v)]).filter(([, v]) => v);
    const tag = m.locked ? t('measure.locked') : m.source === 'sampleGarment' ? t('measure.fromSample') : t('measure.self');
    return card(`<div class="bhead"><b>${esc(who(m))} · ${esc(t(`garment.${m.garmentId}`, { defaultValue: m.garmentId || '' }))}</b><span class="pill ${m.locked ? 'green' : 'gold'}">${esc(tag)}</span></div>
      ${m.updatedAt ? small(t('measure.updated', { date: fmtDate(m.updatedAt) })) : ''}
      ${vals.length ? `<div class="mgrid">${vals.map(([k, v]) => `<div><small>${esc(fieldName(k))}</small><b>${esc(v)} ${esc(t('measure.inches'))}</b></div>`).join('')}</div>` : small(t('measure.noneFor', { defaultValue: '' }))}`);
  }).join('')}<a class="btn btn-plum jbtn" href="#/">${esc(t('measure.stitchWithThese'))}</a>`;
}

// Account (app screen 34): details with edit-for-approval, city, language, WhatsApp settings, help, policies, delete, log out.
function accountPage() {
  if (!S.user) return signInFirst(t('tab.profile'), L('Sign in to see your details, orders and measurements.', 'अपनी जानकारी, ऑर्डर और नाप देखने के लिए साइन इन करें।'));
  const me = S.me || {};
  const A = S.acct;
  const c = cityNow();
  const pending = S.req && S.req.status === 'pending' ? S.req : null;
  const reqNote = pending ? card(`<b>${esc(t('pedit.pendingTitle'))}</b>${small(t('pedit.pendingSub'))}${button(t('pedit.cancelReq'), 'cancelReq', { kind: 'secondary', small: true, disabled: A.busy })}`, 'gold')
    : S.req && S.req.status === 'rejected' ? card(small(t('pedit.rejected', { reason: S.req.reason || '' })))
      : S.req && S.req.status === 'approved' ? card(small(t('pedit.approved'))) : '';
  const fld = (k, max, area) => `<label class="jfield"><span class="jflabel">${esc(t(`pedit.f.${k}`))}</span>${area ? `<textarea data-bind="acct.${k}" rows="2" maxlength="${max}">${esc(A.form[k] || '')}</textarea>` : `<input data-bind="acct.${k}" maxlength="${max}" value="${esc(A.form[k] || '')}">`}${A.problems.includes(k) ? red(t(`pedit.p.${k}`, { defaultValue: '' })) : ''}</label>`;
  const details = A.edit && A.form
    ? card(`${label(t('pedit.title'))}${small(t('pedit.sub'))}${fld('name', 60)}${fld('area', 60)}${fld('address', 200, true)}
        ${A.problems.includes('nothing') ? red(t('pedit.p.nothing')) : ''}${A.err ? red(A.err) : ''}
        <div class="jrow">${button(t('pedit.send'), 'sendReq', { disabled: A.busy })}${button(t('common.cancel'), 'editOff', { kind: 'secondary' })}</div>`)
    : card(`<div class="bhead">${label(t('profile.editTitle'))}${pending ? '' : `<button type="button" class="linkbtn" data-act="editOn">${esc(t('profile.edit'))}</button>`}</div>
        ${row(t('pedit.f.name'), me.name || '—')}${row(L('Mobile', 'मोबाइल'), S.user.phone || '—')}
        ${row(t('profile.addresses'), [me.address, me.landmark, me.area, me.pincode].filter(Boolean).join(', ') || t('profile.noAddress'))}
        ${row(t('profile.city'), cityName(c))}${small(L('Change the city from the menu at the top of the page.', 'शहर पेज के ऊपर वाले मेन्यू से बदलें।'))}`);
  const tog = (on, act, title, body) => check(on, act, title, body);
  return `<div class="bhead"><h1>${esc(myName() || t('tab.profile'))}</h1></div>${small(S.user.phone)}
    ${reqNote}${details}
    ${card(`<a class="lrow" href="#/orders"><b>${esc(t('profile.payments'))}</b><small>${esc(t('profile.paymentsSub'))}</small></a>
      <a class="lrow" href="#/measures"><b>${esc(t('profile.measureProfiles'))}</b></a>`)}
    ${card(`${label(t('common.language'))}<div class="jchips">${chip(lang() === 'en', 'setLang', 'en', 'English')}${chip(lang() === 'hi', 'setLang', 'hi', 'हिंदी')}</div>`)}
    ${card(`${tog(me.waUpdates !== false, 'waUpd', t('waupd.label'), t('waupd.sub', { defaultValue: '' }))}${tog(!!me.waOptIn, 'waOpt', t('waopt.label'), t('waopt.profileSub', { defaultValue: '' }))}`)}
    ${card(`<a class="lrow" href="${WA}" target="_blank" rel="noopener"><b>${esc(t('profile.helpTitle'))}</b><small>${esc(t('profile.helpSub'))}</small></a>
      <a class="lrow" href="/terms.html"><b>${esc(t('profile.termsTitle'))}</b></a>
      <a class="lrow" href="/partners/"><b>${esc(t('profile.joinTitle', { defaultValue: 'Work with Laara’s' }))}</b><small>${esc(t('profile.joinSub', { defaultValue: '' }))}</small></a>`)}
    ${card(A.askDelete ? `<b>${esc(t('pedit.deleteTitle'))}</b>${small(t('pedit.deleteSub.customer'))}
        <label class="jfield"><span class="jflabel">${esc(t('pedit.reason'))}</span><textarea data-bind="acct.reason" rows="2" maxlength="300">${esc(A.reason)}</textarea></label>
        ${A.problems.includes('reason') ? red(t('pedit.p.reason', { defaultValue: '' })) : ''}
        <div class="jrow">${button(t('pedit.deleteSend'), 'sendDelete', { disabled: A.busy })}${button(t('common.cancel'), 'deleteOff', { kind: 'secondary' })}</div>`
    : `<button type="button" class="linkbtn" data-act="deleteOn">${esc(t('pedit.deleteAsk'))}</button>`)}
    <p class="center">${button(t('common.logout'), 'logout', { kind: 'secondary' })}</p>`;
}
const TRACK = ['confirmed', 'picked_up', 'received_at_boutique', 'cutting', 'trial_ready', 'stitching', 'ready_for_pickup', 'out_for_delivery', 'delivered'];
function orderPage() {
  if (!S.user) return ordersPage();
  const o = S.order;
  if (!o) return p(t('common.loading'));
  const at = TRACK.indexOf(o.status);
  const track = o.status === 'cancelled' || o.status === 'awaiting_tailor' || o.status === 'needs_new_tailor' ? ''
    : `<ol class="track">${TRACK.filter((s) => s !== 'trial_ready' || o.trialWanted !== false).map((s) => { const i = TRACK.indexOf(s); return `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${esc(t(`order.status.${s}`))}</li>`; }).join('')}</ol>`;
  return `${backLink('#/orders')}<div class="bhead"><h1>${esc(t('order.title', { no: o.no }))}</h1>${statusPill(o.status)}</div>
    ${p(`${o.styleName || ''} · ${t('order.stitchedBy', { name: o.tailorName || '' })}`)}
    ${o.status === 'awaiting_tailor' ? card(small(t('order.awaiting', { name: o.tailorName })), 'gold') : ''}
    ${o.status === 'needs_new_tailor' ? card(`${small(t('order.needsTailor'))}<a class="btn btn-wa jbtn small" href="${WA}?text=${encodeURIComponent(`Hi Laara's, order ${o.no}: please help me choose a new tailor`)}">WhatsApp</a>`, 'gold') : ''}
    ${track}
    ${S.code ? card(`${label(t('booked.code'))}<div class="code">${esc(String(S.code).split('').join(' '))}</div>${small(t('order.codeHelp'))}`) : ''}
    ${card(`${row(t('order.pickupAt', { slot: o.pickupSlot ? slotLabel(o.pickupSlot) : '' }), fmtDate(o.pickupDay || o.createdAt))}${row(L('Ready by', 'तैयार होगा'), fmtDate(o.readyDate))}
      ${(o.lines || []).filter((l) => l.amount).map((l) => row(t(`tl.line.${l.key}`, { defaultValue: l.key }), rs(l.amount))).join('')}<div class="brow total"><span>${esc(t('order.total'))}</span><b>${rs(o.total)}</b></div>${small(t('order.payOnDelivery'))}`)}
    ${(o.status === 'delivered' && !o.rated) || (!o.isStudio && chatOpen(o)) ? `<div class="jrow">${o.status === 'delivered' && !o.rated ? `<a class="btn btn-ghost jbtn" href="#/rate/${esc(o.id)}">${esc(t('myorders.rate', { defaultValue: t('rate.title') }))}</a>` : ''}${!o.isStudio && chatOpen(o) ? `<a class="btn btn-plum jbtn" href="#/chat/${esc(o.id)}">${esc(t('order.chatWith', { defaultValue: t('chat.open') }))}</a>` : ''}</div>` : ''}
    ${card(`${small(L('Need help with this order? WhatsApp us with your order number.', 'इस ऑर्डर में मदद चाहिए? ऑर्डर नंबर के साथ WhatsApp करें।'))}<a class="btn btn-wa jbtn small" href="${WA}?text=${encodeURIComponent(`Hi Laara's, about order ${o.no}`)}">WhatsApp</a>`)}
    ${appSoon()}`;
}
// Screen 35 · chat with the tailor (only partner-tailor orders, until 7 days after delivery). Messages go through sendMessage.
function chatPage() {
  if (!S.user) return ordersPage();
  const o = S.order;
  if (!o) return p(t('common.loading'));
  const open = !o.isStudio && chatOpen(o);
  const msgs = S.msgs || [];
  return `${backLink(`#/order/${esc(o.id)}`)}<h1>${esc(t('chat.title', { name: o.tailorName || '' }))}</h1>${small(`#${o.no}`)}
    ${card(small(`🛡 ${t('chat.note')}`), 'gold')}
    <div class="chat">${msgs.length ? msgs.map((m) => `<div class="bub ${m.from === 'customer' ? 'me' : 'them'}">${esc(m.text)}</div>`).join('') : small(L('No messages yet. Say hello to your tailor.', 'अभी कोई मैसेज नहीं। अपने दर्ज़ी को नमस्ते कहें।'), 'center')}</div>
    ${open ? `<div class="chatbar"><input id="chatText" data-bind="chatText" maxlength="500" placeholder="${esc(t('chat.placeholder'))}" value="${esc(S.chatText)}">${button(t('chat.send'), 'chatSend', { disabled: S.chatBusy })}</div>` : p(t('chat.closed'))}`;
}
// Screen 40 · rate & review: tailor stars, fit, rider stars, comment. "Didn't fit" raises a free-alteration complaint (server).
function ratePage() {
  if (!S.user) return ordersPage();
  const o = S.order;
  if (!o) return p(t('common.loading'));
  const R = S.rate;
  if (R.done || o.rated) return `<h1>${esc(t('rate.thanks'))}</h1>${R.fit === 'poor' ? card(p(t('rate.complaintSent')), 'gold') : ''}<a class="btn btn-plum jbtn" href="#/orders">${esc(t('common.done', { defaultValue: 'Done' }))}</a>`;
  const stars = (k) => `<div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star${n <= R[k] ? ' on' : ''}" data-act="star" data-val="${k}:${n}" aria-label="${n}">★</button>`).join('')}</div>`;
  return `${backLink(`#/order/${esc(o.id)}`)}<h1>${esc(t('rate.title'))}</h1>${small(`#${o.no} · ${o.styleName || ''}`)}
    ${card(`${label(t('rate.tailor'))}${stars('tailor')}
      ${label(t('rate.fit'))}<div class="jchips">${['perfect', 'small', 'poor'].map((f) => chip(R.fit === f, 'fit', f, t(`rate.fitOpt.${f}`))).join('')}</div>
      ${R.fit && R.fit !== 'perfect' ? small(t('rate.freeAlteration')) : ''}
      ${label(t('rate.rider'))}${stars('rider')}
      <label class="jfield"><span class="jflabel">${esc(t('rate.comment'))}</span><textarea data-bind="rate.comment" rows="3" maxlength="500">${esc(R.comment)}</textarea></label>`)}
    ${R.err ? red(R.err) : ''}${!R.tailor || !R.fit ? small(t('why.rate', { defaultValue: '' })) : ''}
    ${button(t('rate.submit'), 'rateSend', { disabled: R.busy || !R.tailor || !R.fit })}`;
}
const appSoon = () => small(L("Laara's app is launching soon. Your orders will be there too, with the same mobile number.", 'लारा\'ज़ ऐप जल्द आ रहा है। उसी मोबाइल नंबर से आपके ऑर्डर वहाँ भी दिखेंगे।'), 'center');
const goHome = () => { setTimeout(() => { if (['design', 'tailors', 'book'].includes(S.route.page)) location.hash = '#/'; }, 0); return ''; };
const backLink = (href) => `<a class="back" href="${href}">‹ ${esc(t('common.back', { defaultValue: 'Back' }))}</a>`;

const PAGES = { styles: stylesPage, design: designPage, tailors: tailorsPage, book: bookPage, booked: bookedPage, orders: ordersPage, order: orderPage, measures: measuresPage, account: accountPage, chat: chatPage, rate: ratePage };
/** PIN hint under the pincode box (same as the app): city check, district/state, post-office areas to tap. */
async function pinHint() {
  const box = document.getElementById('bkPin');
  if (!box) return;
  const v = String(S.book.addr.pincode || '');
  box.innerHTML = '';
  if (v.length !== 6) return;
  const c = cityNow();
  if (addressProblem(c, { pincode: v })) { box.innerHTML = red(words('pinOutside', c, { pin: v })); return; }
  const info = await pinInfo(v);
  if (String(S.book.addr.pincode) !== v || !info || !document.getElementById('bkPin')) return;
  if (info.none) { box.innerHTML = red(words('pinNotFound')); return; }
  const a = S.book.addr.area;
  box.innerHTML = small(`${info.district}, ${info.state}`) + (info.areas.length > 1 || (info.areas[0] && info.areas[0] !== a)
    ? `${small(words('pickArea'))}<div class="jchips">${info.areas.map((x) => chip(a === x, 'area', x, x)).join('')}</div>` : '');
}
function render() {
  const a = document.activeElement;
  const key = a && a.getAttribute && (a.getAttribute('data-bind') || a.id);
  const sel = a && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  root.innerHTML = custTabs() + acctBar() + PAGES[S.route.page]();
  root.querySelectorAll('img[data-fallback]').forEach((img) => { img.onerror = () => { img.onerror = null; img.src = img.dataset.fallback; }; });
  if (key) {
    const el = root.querySelector(`[data-bind="${key}"]`) || document.getElementById(key);
    if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* date inputs */ } } }
  }
  if (S.route.page === 'book') pinHint();
}
window.addEventListener('laaras:lang', () => render());
window.addEventListener('laaras:city', () => { S.match = null; if (['tailors', 'book'].includes(S.route.page)) location.hash = '#/design'; render(); });

// ---------- routes and data ----------
let unsub = [];
const stopSubs = () => { unsub.forEach((f) => { try { f(); } catch (e) { /* gone */ } }); unsub = []; };
function onRoute() {
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const page = { '': 'styles', design: 'design', tailors: 'tailors', book: 'book', booked: 'booked', orders: 'orders', order: 'order', measures: 'measures', account: 'account', chat: 'chat', rate: 'rate' }[parts[0]] || 'styles';
  S.route = { page, id: parts[1] || null };
  stopSubs(); S.order = null; S.code = null;
  if (page === 'tailors') loadTailors();
  if (['booked', 'order', 'chat', 'rate'].includes(page) && S.user && S.route.id) watchOrder(S.route.id);
  if (page === 'chat' && S.user && S.route.id) { S.msgs = null; unsub.push(onSnapshot(query(collection(db, 'orders', S.route.id, 'messages'), orderBy('at', 'asc'), limit(200)), (q) => { S.msgs = q.docs.map((d) => ({ id: d.id, ...d.data() })); render(); const c = document.querySelector('.chat'); if (c) c.scrollTop = c.scrollHeight; }, () => { S.msgs = []; render(); })); }
  if (page === 'rate') S.rate = { tailor: 0, fit: null, rider: 0, comment: '', busy: false, done: false, err: '' };
  if (page === 'orders' && S.user) watchOrders();
  if (page === 'book' && S.user) loadForBooking();
  if (page === 'measures' && S.user) loadMeasures();
  if (page === 'account' && S.user) loadReq();
  render(); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', onRoute);

async function loadCities() {
  try {
    const snap = await getDocs(collection(db, 'cities'));
    S.cities = Object.fromEntries(snap.docs.map((d) => { const c = d.data(); return [d.id, { ...c, id: d.id, serviceArea: (c.serviceArea || []).map((q) => [q.lat, q.lng]) }]; }));
    render();
  } catch (e) { /* static settings stay */ }
}
async function loadTailors() {
  const c = cityNow();
  if (!S.draft.sel || !c) return;
  S.match = null; S.matchErr = '';
  const geo = c.centre ? { lat: c.centre[0] ?? c.centre.lat, lng: c.centre[1] ?? c.centre.lng } : null;
  S.draft.geo = S.draft.geo || geo; saveDraft();
  let res;
  try { res = await call('matchTailors', { sel: S.draft.sel, geo: S.draft.geo, cityId: c.id }); } catch (e) { res = { instant: [], checking: [], studio: null }; S.matchErr = String((e && (e.code || e.message)) || 'error'); }
  const studio = res.studio || studioOption(S.draft.sel, c);
  S.match = { instant: res.instant || [], checking: res.checking || [], studio };
  if (S.route.page === 'tailors') render();
}
async function loadForBooking() {
  try {
    const u = (await getDoc(doc(db, 'users', S.user.uid))).data() || {};
    const a = S.book.addr;
    S.book.addr = { name: a.name || u.name || '', line1: a.line1 || u.address || '', landmark: a.landmark || u.landmark || '', area: a.area || u.area || '', pincode: a.pincode || u.pincode || '' };
    S.book.waAsk = u.waOptIn === undefined;
  } catch (e) { /* new customer */ }
  try {
    const snap = await getDocs(query(collection(db, 'measurementProfiles'), where('ownerUid', '==', S.user.uid)));
    S.profiles = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) { S.profiles = []; }
  if (S.route.page === 'book') render();
}
async function loadMe() {
  try { S.me = (await getDoc(doc(db, 'users', S.user.uid))).data() || {}; } catch (e) { S.me = S.me || {}; }
  render();
}
async function loadMeasures() {
  try { const snap = await getDocs(query(collection(db, 'measurementProfiles'), where('ownerUid', '==', S.user.uid))); S.meas = snap.docs.map((d) => ({ id: d.id, ...d.data() })); } catch (e) { S.meas = []; }
  if (S.route.page === 'measures') render();
}
async function loadReq() {
  try { const d = await getDoc(doc(db, 'profileRequests', `${S.user.uid}_customer`)); S.req = d.exists() ? d.data() : null; } catch (e) { S.req = null; }
  if (S.route.page === 'account') render();
}
async function saveMe(patch) {
  S.me = { ...(S.me || {}), ...patch }; render();
  try { await setDoc(doc(db, 'users', S.user.uid), patch, { merge: true }); } catch (e) { loadMe(); }
}
function watchOrder(id) {
  unsub.push(onSnapshot(doc(db, 'orders', id), (d) => { S.order = d.exists() ? { id: d.id, ...d.data() } : null; render(); }, () => { S.order = null; render(); }));
  unsub.push(onSnapshot(doc(db, 'orderCodes', id), (d) => { S.code = d.exists() ? d.data().code : null; render(); }, () => {}));
}
function watchOrders() {
  unsub.push(onSnapshot(query(collection(db, 'orders'), where('customerUid', '==', S.user.uid), orderBy('createdAt', 'desc'), limit(50)),
    (s) => { S.orders = s.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, () => { S.orders = []; render(); }));
}

// ---------- actions ----------
const go = (hash) => { location.hash = hash; };
const ACT = {
  group: (el) => { S.group = el.dataset.val; S.section = SECTION_GROUPS[S.group][0]; S.occ = 'all'; render(); },
  section: (el) => { S.section = el.dataset.val; S.occ = 'all'; render(); },
  occ: (el) => { S.occ = el.dataset.val; render(); },
  choose: (el) => { S.draft = { sel: { styleId: el.dataset.val, designs: {}, addOns: [], qty: 1 } }; S.match = null; saveDraft(); go('#/design'); },
  design: (el) => { const d = S.draft.sel.designs || {}; const k = el.dataset.kind; d[k] = d[k] === el.dataset.val ? undefined : el.dataset.val; S.draft.sel.designs = d; S.match = null; saveDraft(); render(); },
  colour: (el) => { S.draft.sel.colour = S.draft.sel.colour === el.dataset.val ? null : el.dataset.val; saveDraft(); render(); },
  lining: (el) => { S.draft.sel.lining = S.draft.sel.lining === el.dataset.val ? null : el.dataset.val; S.match = null; saveDraft(); render(); },
  addon: (el) => { const a = S.draft.sel.addOns || []; S.draft.sel.addOns = a.includes(el.dataset.val) ? a.filter((x) => x !== el.dataset.val) : [...a, el.dataset.val]; S.match = null; saveDraft(); render(); },
  express: () => { S.draft.sel.express = !S.draft.sel.express; S.match = null; saveDraft(); render(); },
  toTailors: () => go('#/tailors'),
  sort: (el) => { S.sort = el.dataset.val; render(); },
  pickTailor: (el) => {
    const m = S.match || {};
    const o = [...(m.instant || []), ...(m.checking || []), ...(m.studio ? [m.studio] : [])].find((x) => x.tailorUid === el.dataset.val);
    if (!o) return;
    S.draft.option = o; saveDraft(); go('#/book');
  },
  method: (el) => { S.book.method = el.dataset.val; render(); },
  day: (el) => { S.book.day = Number(el.dataset.val); S.book.slot = null; render(); },
  slot: (el) => { S.book.slot = el.dataset.val; render(); },
  trial: () => { if (S.book.trial) S.book.askSkip = true; else S.book.trial = true; render(); },
  useLoc: async () => {
    S.book.locMsg = words('locBusy'); S.book.locBad = false; render();
    try {
      S.draft.geo = await locate(); saveDraft();
      const bad = addressProblem(cityNow(), { geo: S.draft.geo }) === 'geoOutside';
      S.book.locMsg = bad ? words('geoOutside', cityNow()) : words('locOk'); S.book.locBad = bad;
    } catch (e) { S.book.locMsg = words('locNo'); S.book.locBad = true; }
    render();
  },
  locRemove: () => { S.draft.geo = null; saveDraft(); S.book.locMsg = ''; render(); },
  area: (el) => { S.book.addr.area = el.dataset.val; render(); },
  keepTrial: () => { S.book.askSkip = false; S.book.trial = true; render(); },
  skipTrial: () => { S.book.askSkip = false; S.book.trial = false; render(); },
  autoMove: () => { S.book.autoMove = !S.book.autoMove; render(); },
  book: () => placeBooking(),
  home: () => { S.draft = {}; saveDraft(); go('#/'); },
  sendOtp: () => sendOtp(false),
  smsOtp: () => sendOtp(true),
  changePhone: () => { S.otp.sent = null; S.otp.code = ''; S.otp.msg = ''; render(); },
  verifyOtp: () => verifyOtp(),
  star: (el) => { const [k, n] = el.dataset.val.split(':'); S.rate[k] = Number(n); render(); },
  fit: (el) => { S.rate.fit = el.dataset.val; render(); },
  rateSend: async () => {
    const R = S.rate;
    R.busy = true; R.err = ''; render();
    try { await call('rateOrder', { orderId: S.route.id, tailor: R.tailor, fit: R.fit, rider: R.rider, comment: R.comment.trim(), photos: [], showPhotos: false }); R.done = true; } catch (e) { R.err = L('Could not send. Please try again.', 'भेजा नहीं जा सका। फिर कोशिश करें।'); }
    R.busy = false; render();
  },
  chatSend: async () => {
    const text = S.chatText.trim();
    if (!text || S.chatBusy) return;
    S.chatBusy = true; render();
    try { await call('sendMessage', { orderId: S.route.id, text }); S.chatText = ''; } catch (e) { /* keep text */ }
    S.chatBusy = false; render();
  },
  editOn: () => { S.acct = { ...S.acct, edit: true, form: currentValues('customer', S.me || {}), problems: [], err: '' }; render(); },
  editOff: () => { S.acct.edit = false; render(); },
  sendReq: async () => {
    const A = S.acct;
    const changes = diffChanges('customer', currentValues('customer', S.me || {}), A.form);
    A.problems = changeProblems('customer', changes);
    if (A.problems.length) { render(); return; }
    A.busy = true; A.err = ''; render();
    try { await call('requestProfileChange', { role: 'customer', changes }); A.edit = false; await loadReq(); } catch (e) { A.err = t(`pedit.err.${e && e.message}`, { defaultValue: t('pedit.err.generic', { defaultValue: L('Could not send. Please try again.', 'भेजा नहीं जा सका। फिर कोशिश करें।') }) }); }
    A.busy = false; render();
  },
  cancelReq: async () => { S.acct.busy = true; render(); try { await call('cancelProfileRequest', { role: 'customer' }); } catch (e) { /* stays */ } S.acct.busy = false; loadReq(); },
  deleteOn: () => { S.acct.askDelete = true; S.acct.problems = []; render(); },
  deleteOff: () => { S.acct.askDelete = false; render(); },
  sendDelete: async () => {
    const A = S.acct;
    if (!A.reason.trim()) { A.problems = ['reason']; render(); return; }
    A.busy = true; render();
    try { await call('requestProfileDelete', { role: 'customer', reason: A.reason.trim() }); A.askDelete = false; A.reason = ''; await loadReq(); } catch (e) { A.err = L('Could not send. Please try again.', 'भेजा नहीं जा सका। फिर कोशिश करें।'); }
    A.busy = false; render();
  },
  setLang: (el) => { const want = el.dataset.val; if (lang() !== want) { const b = document.getElementById('langBtn'); if (b) b.click(); } if (S.user) saveMe({ language: want }); },
  waUpd: () => saveMe({ waUpdates: !(S.me && S.me.waUpdates !== false) }),
  waOpt: () => saveMe({ waOptIn: !(S.me && S.me.waOptIn), waOptInSource: 'web' }),
  logout: async () => { await signOut(auth).catch(() => {}); S.user = null; S.orders = null; S.me = null; S.meas = null; S.req = null; S.otp = { phone: '', sent: null, code: '', msg: '', busy: false }; onRoute(); },
};
async function placeBooking() {
  const c = cityNow();
  const B = S.book;
  const st = bookState(c);
  if (st.missing.length) { B.tried = true; B.err = ''; render(); return; }
  B.busy = true; B.err = ''; render();
  try {
    const a = B.addr;
    await setDoc(doc(db, 'users', S.user.uid), { name: a.name.trim(), address: a.line1.trim(), landmark: a.landmark.trim(), area: a.area.trim(), pincode: a.pincode.trim(), cityId: c.id }, { merge: true }).catch(() => {});
    S.me = { ...(S.me || {}), name: a.name.trim(), address: a.line1.trim(), landmark: a.landmark.trim(), area: a.area.trim(), pincode: a.pincode.trim() };
    const style = findStyle(S.draft.sel.styleId);
    const isAlteration = style.group === 'alteration';
    const r = await call('bookOrder', {
      address: a, sel: S.draft.sel, option: S.draft.option, measureMethod: st.method, pickupDay: st.day, pickupSlot: st.slot,
      measurementProfileId: st.method === 'saved' ? (S.profiles[0] && S.profiles[0].id) || null : null,
      trialWanted: isAlteration ? true : B.trial, autoMoveOk: B.autoMove, geo: S.draft.geo || null, fabric: S.draft.fabric || null, needBy: S.draft.needBy || null,
    });
    S.draft = {}; saveDraft(); B.busy = false; B.tried = false;
    go(`#/booked/${r.orderId}`);
  } catch (e) {
    const msg = String((e && e.message) || '');
    B.err = `${t('book.failed')}${msg ? ` (${msg})` : ''}`;
    B.busy = false; render();
  }
}
let recaptcha = null;
async function sendOtp(sms) {
  const o = S.otp;
  if (!sms) o.phone = ((document.getElementById('otpPhone') || {}).value || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(o.phone)) { o.msg = t('login.badPhone'); render(); return; }
  o.busy = true; o.msg = ''; render();
  try {
    if (!sms) {
      const r = await call('waOtpSend', { phone: o.phone }).catch((e) => (/tooSoon|tooMany/.test(String(e.message)) ? Promise.reject(e) : { useSms: true }));
      if (r && r.ok) { o.sent = { via: 'whatsapp' }; return; }
    }
    if (!recaptcha) recaptcha = new RecaptchaVerifier(auth, 'recaptcha', { size: 'invisible' });
    const conf = await signInWithPhoneNumber(auth, `+91${o.phone}`, recaptcha);
    o.sent = { via: 'sms', confirm: (code) => conf.confirm(code) };
  } catch (e) {
    o.msg = /tooSoon|tooMany|too-many/.test(String(e.message || e.code)) ? L('Too many tries. Please wait a few minutes and try again.', 'बहुत बार कोशिश हुई। थोड़ी देर बाद फिर करें।') : t('book.failed');
    if (recaptcha) { try { recaptcha.clear(); } catch (x) { /* ignore */ } recaptcha = null; }
  } finally { o.busy = false; render(); }
}
async function verifyOtp() {
  const o = S.otp;
  o.code = (document.getElementById('otpCode') || {}).value || '';
  if (!/^\d{6}$/.test(o.code)) { o.msg = t('login.need6'); render(); return; }
  o.busy = true; o.msg = ''; render();
  try {
    if (o.sent.via === 'whatsapp') await signInWithCustomToken(auth, (await call('waOtpVerify', { phone: o.phone, code: o.code })).token);
    else await o.sent.confirm(o.code);
  } catch (e) { o.msg = t('login.badOtp'); o.busy = false; render(); return; }
  o.busy = false; // onAuthStateChanged carries on
}

// ---------- input ----------
root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const f = ACT[el.dataset.act];
  if (f) { e.preventDefault(); f(el); }
});
root.addEventListener('input', (e) => {
  const el = e.target;
  const path = el.getAttribute('data-bind');
  if (!path) return;
  let v = el.value;
  if (path === 'chatText') { S.chatText = v; return; }
  if (path === 'rate.comment') { S.rate.comment = v; return; }
  if (path.startsWith('acct.')) {
    const k = path.slice(5);
    if (k === 'reason') S.acct.reason = v; else if (S.acct.form) S.acct.form[k] = v;
    return;
  }
  if (path.startsWith('addr.')) {
    const k = path.slice(5);
    if (k === 'pincode') { v = v.replace(/\D/g, '').slice(0, 6); if (el.value !== v) el.value = v; }
    S.book.addr[k] = v; if (k === 'pincode') pinHint(); return;
  }
  if (path === 'fabric.note') { S.draft.fabric = { ...(S.draft.fabric || {}), note: v }; saveDraft(); return; }
  if (path === 'fabric.lengthM') { const n = parseFloat(v.replace(/[^0-9.]/g, '')); S.draft.fabric = { ...(S.draft.fabric || {}), lengthM: Number.isFinite(n) && n > 0 && n < 50 ? n : null }; saveDraft(); return; }
  if (path === 'needBy') { S.draft.needBy = v || null; saveDraft(); render(); }
});
root.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'otpPhone') { e.preventDefault(); sendOtp(false); }
  if (e.target.id === 'otpCode') { e.preventDefault(); verifyOtp(); }
  if (e.target.id === 'chatText') { e.preventDefault(); ACT.chatSend(); }
});

// ---------- start ----------
let started = false;
onAuthStateChanged(auth, (u) => {
  if (!u) { signInAnonymously(auth).catch(() => {}); S.user = null; if (!started) { started = true; onRoute(); } return; }
  const wasUser = S.user && S.user.uid;
  S.user = u.isAnonymous ? null : { uid: u.uid, phone: u.phoneNumber ? u.phoneNumber.replace(/^\+91/, '+91 ') : (S.otp.phone ? `+91 ${S.otp.phone}` : '') };
  if (!S.cities) loadCities();
  if (S.user && (!S.me || wasUser !== S.user.uid)) { S.me = null; loadMe(); }
  if (!started || (S.user && S.user.uid) !== wasUser) { started = true; onRoute(); }
});
