// Customer booking on the website: the app's stitching flow (screens 71–75), My orders (39) and order tracking,
// with the same wording (strings.js, copied from the app), rules (../partners/lib, copied from the app's shared/)
// and server calls (matchTailors, bookOrder). Built 25 Dec 2026: Lalit asked that the website match the app.
// - Guests browse with an anonymous Firebase session, like the app (no sign-in needed to see styles and tailors).
// - Booking asks for the mobile number (WhatsApp code first, SMS if WhatsApp isn't possible), then calls bookOrder.
// - Orders are the same orders the app shows, so a customer can later track them in the app with the same number.
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, signInAnonymously, onAuthStateChanged, signOut,
  getFunctions, httpsCallable, getFirestore, doc, getDoc, setDoc, collection, getDocs, query, where, orderBy, limit, onSnapshot,
  getStorage, sref, uploadBytes, getDownloadURL,
} from './fb.js';
import { firebaseConfig, REGION } from '../studio/config.js';
import { STRINGS } from './strings.js';
import {
  findStyle, designPicId, designPickers, liningChoices, addOnsFor, LINING, priceSelection, studioPrice, studioHides,
  sectionItems, occasionOf, OCCASIONS, SECTION_GROUPS, groupOfSection, ADD_ONS,
} from '../partners/lib/catalogue.js';
import { studioOption, lateForNeedBy } from '../partners/lib/booking.js';
import { customerTotal, orderMoneySnapshot } from '../partners/lib/pricing.js';
// Pickup + delivery depends on distance from the Studio (Lalit 30 Dec 2026): use the pinned location when there is one.
const feesAt = (c) => orderMoneySnapshot(c, (S.draft && S.draft.geoExact && S.draft.geo) || null).fees;
import { amountDue, paidSoFar, paidOnlineTotal, addressProblems, advanceFor, chatOpen, customQuoteProblems, canPayNow, payNowAmount, advanceUnpaid, canChangeBeforePickup, ISSUE_KINDS } from '../partners/lib/customer.js';
import { listedDesigns, designFromPrice, canStitchDesign } from '../partners/lib/collections.js';
import { designQuotes, designFromQuote, FINAL_REPLY_HOURS } from '../partners/lib/designQuotes.js';
import { quoteOptions, canEditQuote } from '../partners/lib/quotes.js';
import { quotePickupProblems, quoteReadyMs, QUOTE_PICKUP_DAYS } from '../partners/lib/quotePickup.js';
import { EVENT_BUFFER_DAYS, needsFitExpert } from '../partners/lib/designers.js';
import { trialOptions, rescheduleProblems, changesLeft, slotStartIst, trialOpen, istDay } from '../partners/lib/trial.js';
import { visitNeeded, visitSlots, canMoveVisit, FIXABLE_ISSUES } from '../partners/lib/visits.js';
import { FABRIC_PICK_MAX, fabricVisitFee, optionCost } from '../partners/lib/fabric.js';
import { cleanIdeaFields, eventCheck, IDEA_OCCASIONS, IDEA_LEVELS, HANDWORK } from '../partners/lib/customIdeas.js';
import { slotLabel } from '../partners/lib/city.js';
import { visitHours, slotInHours, visitSlotLabel } from '../partners/lib/safety.js';
import { COLOURS } from '../partners/lib/colours.js';
import { pinInfo, addressProblem, locate, words } from '../addr-check.js';
import { FIELDS, GARMENTS } from '../partners/lib/data/measurementTemplates.js';
import { currentValues, diffChanges, changeProblems } from '../partners/lib/profileRequests.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fns = getFunctions(fb, REGION);
const db = getFirestore(fb);
const storage = getStorage(fb);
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
  ofx: null, approval: null, trialSel: null, fab: null, reas: null,
  designs: null, dz: undefined, cq: freshCq(), myQuotes: null, quote: undefined, qPick: null, qpk: { edit: false, busy: false, err: '' }, payBusy: false, payMsg: '',
};
function freshCq() { return { garment: 'lehenga', occasion: null, level: null, handwork: [], description: '', budget: '', event: '', files: [], tried: false, busy: false, err: '', sent: null }; }
function loadDraft() { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null') || {}; } catch (e) { return {}; } }
/** Duplicate-order guard (app PR 162): bookOrder returns the first order again for a repeated bookKey. */
const newBookKey = () => `w${(crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9]/g, '').slice(0, 30)}`;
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
  const on = { styles: 'book', design: 'book', tailors: 'book', book: 'book', booked: 'orders', orders: 'orders', order: 'orders', chat: 'orders', rate: 'orders', trial: 'orders', fabric: 'orders', reassign: 'orders', measures: 'measures', account: 'account', designs: 'book', dz: 'book', dzreq: 'book', custom: 'book', quote: 'book' }[pg];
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
    <div class="twocards">${card(`<b>${esc(t('designs.title'))}</b>${small(t('designs.banner'))}<a class="btn btn-plum jbtn small" href="#/designs">${esc(t('designs.open'))}</a>`, 'gold')}
    ${card(`<b>${esc(t('stitch.ownDesign'))}</b>${small(t('custom.body', { pct: c ? c.advancePct : 10, min: c ? c.advanceMin || 0 : 1000, hours: (c && c.quoteReplyHours) || 2 }))}<a class="btn btn-plum jbtn small" href="#/custom">${esc(t('custom.send'))}</a>`, 'gold')}</div>`;
}

function selBill(c) {
  const sel = S.draft.sel;
  return sel && c ? priceSelection(sel, c, S.draft.studioOnly ? studioPrice(findStyle(sel.styleId), c) : undefined) : null;
}
function lineLabel(l, style) {
  if (l.key === 'style') return S.draft.sel && S.draft.sel.designId ? t('designs.base', { style: styleName(style) }) : styleName(style);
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
  const design = sel.designId ? S.draft.design : null; // designer collection (app 11 Dec 2026)
  const designFee = design ? design.fee * ((bill && bill.qty) || 1) : 0;
  const full = bill ? customerTotal({ orderValue: bill.total, fees: feesAt(c), designFee }) : null;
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
  const lines = bill ? [...bill.lines.map((l) => row(lineLabel(l, style), rs(l.amount))), ...(design ? [row(t('designs.feeLine', { name: design.designerName }), rs(designFee))] : []), row(t('review.pickupDelivery'), rs(c.fees.pickupDelivery))].join('') : '';
  return `${backLink(design ? `#/dz/${esc(design.id)}` : '#/')}${steps(1)}
    ${design ? `<div class="dhead">${designPhoto(design)}<div><h1>${esc(design.title)}</h1>${small(`${t('designs.by', { name: design.designerName })} · ${styleName(style)}`)}<p class="price">${esc(t('stitch.fromPrice', { price: rs(style.price + (design.fee || 0)) }))}</p>${small(t('designs.who'))}</div></div>`
    : `<div class="dhead">${pic(style.id, styleName(style))}<div><h1>${esc(styleName(style))}</h1><p class="price">${esc(t('stitch.fromPrice', { price: rs(studioPrice(style, c) ?? style.price) }))}</p>${small(isAlteration ? t('stitch.alterNote') : t('stitch.fabricNote'))}</div></div>`}
    ${pickers}${colours}${extras}${fabric}
    <div class="pbar"><details class="jcard pdet"><summary><span>${esc(t('pbar.total'))} <small>${esc(t('pbar.details'))} ▾</small></span><b>${full ? rs(full.total) : '—'}</b></summary>${lines}${design ? whatYouPay(design.designerName) : ''}${small(t('pbar.tailorNote'))}</details>
    ${button(t('stitch.seeTailors'), 'toTailors', { disabled: !bill })}</div>`;
}

const SORTS = { best: null, price: (a, b) => a.price - b.price, fast: (a, b) => new Date(a.readyDate) - new Date(b.readyDate), near: (a, b) => (a.km || 0) - (b.km || 0) };
function tailorCard(o, top, c) {
  const dz = S.draft.sel && S.draft.sel.designId ? S.draft.design : null;
  const full = customerTotal({ orderValue: o.price, fees: feesAt(c), designFee: dz ? dz.fee || 0 : 0 }).total; // each tailor's full price for this design (app 19 Dec 2026)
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
  const design = S.draft.sel.designId ? S.draft.design : null;
  const m = design ? { ...S.match, instant: S.match.instant.filter(canStitchDesign), checking: S.match.checking.filter(canStitchDesign) } : S.match;
  const sorted = (l) => (SORTS[S.sort] ? [...l].sort(SORTS[S.sort]) : l);
  const none = !m.instant.length && !m.checking.length;
  return `${backLink('#/design')}${steps(2)}
    <div class="strip"><b>${esc(styleName(style))}</b><a href="#/design" class="linkbtn">${esc(t('tl.change'))}</a></div>
    <label class="jfield"><span class="jflabel">${esc(t('needby.title'))}</span><input type="date" data-bind="needBy" value="${esc(S.draft.needBy || '')}" min="${new Date().toISOString().slice(0, 10)}"></label>
    <div class="jchips">${Object.keys(SORTS).map((k) => chip(S.sort === k, 'sort', k, t(`tl.sort.${k}`))).join('')}</div>
    ${design ? card(small(t('designs.whoTailors', { fee: rs(design.fee), name: design.designerName || '' })), 'gold') : ''}${none ? small(`ⓘ ${t('tl.none')}`) : ''}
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
function bookState(c, { days = pickupDays(), forced = null } = {}) {
  const B = S.book;
  const day = days.includes(B.day) ? B.day : days[1];
  const method = forced || B.method || (S.profiles.length ? 'saved' : 'fitExpert');
  const hrs = visitHours(c, day);
  const slots = (c.pickupSlots || []).filter((s) => slotOpen(day, s) && (method !== 'fitExpert' || slotInHours(s, hrs)));
  const slot = slots.includes(B.slot) ? B.slot : slots[0] || null;
  const addrBad = addressProblems(B.addr);
  const where = addrBad.includes('pincode') ? null : addressProblem(c, { pincode: B.addr.pincode, geo: S.draft.geoExact ? S.draft.geo : null });
  const missing = [...addrBad.map((k) => t(`book.miss.${k}`)), ...(!slot ? [t('book.miss.slot')] : []), ...(where ? [words(where, c, { pin: B.addr.pincode })] : [])];
  return { days, day, method, slots, slot, addrBad, missing };
}
// The three cards a booking and a quote's pickup details share (26 Dec 2026).
const measureCard = (st) => card(`${label(t('book.measureTitle'))}
      ${S.profiles.length ? radio(st.method === 'saved', 'method', 'saved', t('book.saved'), t('book.savedSub', { n: S.profiles.length })) : ''}
      ${radio(st.method === 'fitExpert', 'method', 'fitExpert', t('book.fitExpert'), t('book.fitExpertSub'))}
      ${radio(st.method === 'sampleGarment', 'method', 'sampleGarment', t('book.sample'), t('book.sampleSub'))}
      ${st.method === 'sampleGarment' ? small(t('book.sampleHow')) : ''}${small(t('book.noSelf'))}`);
const whenCard = (st) => card(`${label(t('book.pickupTitle'))}
      <div class="jchips">${st.days.map((d, i) => chip(st.day === d, 'day', d, i === 0 ? t('book.today') : i === 1 ? t('book.tomorrow') : fmtDate(d))).join('')}</div>
      <div class="jchips">${st.slots.map((s) => chip(st.slot === s, 'slot', s, st.method === 'fitExpert' ? visitSlotLabel(s, visitHours(cityNow(), st.day)) : slotLabel(s))).join('')}</div>
      ${st.slots.length ? '' : small(t('book.noSlots'))}`);
// Order updates + bill on WhatsApp (Lalit, 29 Dec 2026): the customer's own tick on this booking, else her saved answer;
// never pre-ticked for someone who never answered.
const WA_CONSENT_VERSION = 'wa-updates-2026-12-29';
const waUpdOn = () => (typeof S.book.waUpd === 'boolean' ? S.book.waUpd : !!(S.me && S.me.waUpdates === true));
function addressCard(st) {
  const B = S.book;
  const f = (k, lbl, o = {}) => `<label class="jfield"><span class="jflabel">${esc(lbl)}</span><input data-bind="addr.${k}" value="${esc(B.addr[k] || '')}" ${o.inputmode ? `inputmode="${o.inputmode}"` : ''} maxlength="${o.max || 80}" ${o.ac ? `autocomplete="${o.ac}"` : ''}>${B.tried && o.err && st.addrBad.includes(k) ? red(o.err) : ''}</label>`;
  return card(`${label(t('book.addressTitle'))}
      ${f('name', t('book.addrName'), { max: 60, err: t('book.errName'), ac: 'name' })}${f('line1', t('book.addrLine1'), { max: 120, err: t('book.errLine1'), ac: 'street-address' })}
      ${f('landmark', t('book.addrLandmark'))}${f('area', t('book.addrArea'), { max: 60 })}${f('pincode', t('book.addrPin'), { inputmode: 'numeric', max: 6, err: t('book.errPin'), ac: 'postal-code' })}<div id="bkPin"></div>
      <div class="jrow">${button(words('useLoc'), 'useLoc', { kind: 'secondary', small: true })}${S.draft.geoExact ? button(words('locRemove'), 'locRemove', { kind: 'secondary', small: true }) : ''}</div>
      ${B.locMsg ? (B.locBad ? red(B.locMsg) : small(B.locMsg)) : ''}
      ${small(t('book.addrSaved'))}`);
}
function bookPage() {
  const c = cityNow();
  const opt = S.draft.option;
  const style = S.draft.sel && findStyle(S.draft.sel.styleId);
  if (!opt || !style || !c) return goHome();
  const head = `${backLink('#/tailors')}${steps(3)}${card(`${label(t('mix.confirmTitle'))}${row(styleName(style), rs(opt.price))}${small(opt.name)}`)}`;
  if (!S.user) return head + loginBox();
  if (!S.draft.bookKey) { S.draft.bookKey = newBookKey(); saveDraft(); } // one key per confirm screen: retries and double taps reuse it, so the server books once
  const B = S.book;
  const st = bookState(c);
  const isAlteration = style.group === 'alteration';
  const design = S.draft.sel.designId ? S.draft.design : null;
  const designFee = design ? design.fee * (S.draft.sel.qty || 1) : 0;
  const bill = customerTotal({ orderValue: opt.price, fees: feesAt(c), designFee });
  const adv = design ? advanceFor(bill.total, c.advancePct, c.advanceMin) : 0;
  return `${head}
    ${measureCard(st)}${whenCard(st)}${addressCard(st)}
    ${card(`${label(t('book.bill'))}${row(`${design ? t('designs.base', { style: styleName(style) }) : styleName(style)} · ${opt.name}`, rs(opt.price))}${design ? row(t('designs.feeLine', { name: design.designerName }), rs(designFee)) + whatYouPay(design.designerName) : ''}${row(t('review.pickupDelivery'), rs(c.fees.pickupDelivery))}
      ${!isAlteration ? check(B.trial, 'trial', t('book.trial'), t('book.trialSub')) : ''}
      ${st.method === 'fitExpert' ? row(t('book.fitExpertLine'), t('common.free')) : ''}
      <div class="brow total"><span>${esc(t('book.payAfter'))}</span><b>${rs(bill.total)}</b></div>${small(t('book.inclGst'))}
      ${design ? `${row(t('fabric.advanceNow', { pct: c.advancePct, min: rs(c.advanceMin || 0) }), rs(adv), 'total')}${row(t('fabric.onDelivery'), rs(bill.total - adv))}${small(`${t('book.readyBy', { date: fmtDate(opt.readyDate) })} · ${t('fabric.advanceHeld')}`)}`
        : small(`${t('book.readyBy', { date: fmtDate(opt.readyDate) })} · ${t('book.noAdvance')}`)}
      ${lateForNeedBy(opt.readyDate, S.draft.needBy) ? red(t('needby.lateBook', { date: fmtYmd(S.draft.needBy) })) : ''}`)}
    ${design ? card(`${label(t('fabric.sourceTitle'))}${radio((B.fabricSource || 'laaras') === 'laaras', 'fabricSrc', 'laaras', t('fabric.laaras'), t('fabric.laarasSub'))}${radio(B.fabricSource === 'own', 'fabricSrc', 'own', t('fabric.own'), t('fabric.ownSub'))}${small(t('fabric.after'))}`) : ''}
    ${!opt.isStudio ? card(`${check(B.autoMove, 'autoMove', t('book.autoMove'), t('book.autoMoveSub'))}`) : ''}
    ${card(check(waUpdOn(), 'waUpdBook', t('waupd.bookLabel'), t('waupd.bookBody')))}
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
    ${card(`${tog(me.waUpdates === true, 'waUpd', t('waupd.label'), t('waupd.sub', { defaultValue: '' }))}${tog(!!me.waOptIn, 'waOpt', t('waopt.label'), t('waopt.profileSub', { defaultValue: '' }))}`)}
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
    ${p(`${o.design && o.design.title ? `${o.design.title} · ` : ''}${o.styleName || ''} · ${t('order.stitchedBy', { name: o.tailorName || '' })}`)}
    ${o.status === 'awaiting_tailor' ? card(small(t('order.awaiting', { name: o.tailorName })), 'gold') : ''}
    ${o.status === 'needs_new_tailor' ? card(`<b>${esc(t('reassign.title'))}</b>${small(t('order.needsTailor'))}<a class="btn btn-plum jbtn small" href="#/reassign/${esc(o.id)}">${esc(t('reassign.choose'))}</a>`, 'gold') : ''}
    ${orderActions(o)}
    ${track}
    ${S.code ? card(`${label(t('booked.code'))}<div class="code">${esc(String(S.code).split('').join(' '))}</div>${small(t('order.codeHelp'))}`) : ''}
    ${card(`${row(t('order.pickupAt', { slot: o.pickupSlot ? slotLabel(o.pickupSlot) : '' }), fmtDate(o.pickupDay || o.createdAt))}${row(L('Ready by', 'तैयार होगा'), fmtDate(o.readyDate))}
      ${(o.lines || []).map((l) => row(l.key === 'trial' && o.deliveryKind === 'fitCheckDelivery' ? t('review.fitCheck') : t(LINE_KEYS[l.key] || `tl.line.${l.key}`, { defaultValue: l.key }), l.amount === 0 ? t('common.free') : rs(l.amount))).join('')}<div class="brow total"><span>${esc(t('order.total'))}</span><b>${rs(o.total)}</b></div>${paidSoFar(o) > 0 && amountDue(o) > 0 && o.status !== 'cancelled' ? small(t('pay.partPaid', { paid: rs(paidSoFar(o)), left: rs(amountDue(o)) })) : paidSoFar(o) > 0 ? row(t('pay.paid'), rs(paidSoFar(o))) : ''}${small(o.trialSkipped ? t('order.trialSkipped') : t('order.payOnDelivery'))}`)}
    ${canPayNow(o) ? card(`${advanceUnpaid(o) ? `<b>${esc(t('fabric.advanceDue', { amount: rs(o.advanceDue) }))}</b>${small(t('fabric.advanceHeld'))}` : ''}${button(advanceUnpaid(o) ? t('fabric.payAdvance', { amount: rs(payNowAmount(o)) }) : t('pay.now', { amount: payNowAmount(o) }), 'payOrder', { disabled: S.payBusy })}${S.payMsg ? small(S.payMsg, 'center') : ''}`, 'gold') : ''}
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
// ---------- designer collection (app 71b and the design screen): designs by Laara's designers, stitched only by Laara's Studio or a Premium Partner ----------
// "What am I paying for?" (app PR 159, Lalit 25 Dec 2026: customers mixed up the design fee and stitching).
function whatYouPay(name) {
  const c = cityNow() || {};
  const rows = [['silai', t('price.whatSilai')], ['design', t('price.whatDesign', { name: name || '' })], ['extras', t('price.whatExtras')],
    ['pickup', t('price.whatPickup', { fee: rs((c.fees || {}).pickupDelivery || 0) }) + ((c.fees || {}).pickupDeliveryFar ? ' ' + t('price.pickupRule', { near: rs(c.fees.pickupDelivery), far: rs(c.fees.pickupDeliveryFar), km: c.fees.farKm ?? 5 }) : '')], ['pay', t('price.whatPay', { pct: c.advancePct ?? 10, min: rs(c.advanceMin || 0) })]];
  return `<details class="wyp"><summary>ⓘ ${esc(t('price.what'))}</summary>${rows.map(([k, x]) => `<div><b>${esc(t(`price.head.${k}`))}</b>${small(x)}</div>`).join('')}</details>`;
}
const designPhoto = (d) => { const u = (d.photos || []).filter(Boolean)[0]; return u ? `<img src="${esc(u)}" alt="${esc(d.title)}" loading="lazy">` : pic(d.styleId, d.title); };
function designsPage() {
  const list = S.designs;
  return `${backLink('#/')}<h1>${esc(t('designs.title'))}</h1>${p(t('designs.intro'))}${card(small(t('designs.who')), 'gold')}
    ${list == null ? p(t('common.loading')) : !list.length ? card(p(t('designs.none'))) : `<div class="bgrid">${list.map((d) => { const from = designFromQuote(d, cityId()); return `<a class="btile" href="#/dz/${esc(d.id)}">${designPhoto(d)}<b>${esc(d.title)}</b><small>${esc(t('designs.by', { name: d.designerName || '' }))}</small><span>${esc(from != null ? t('stitch.fromPrice', { price: rs(from) }) : t('dquote.notQuotedShort'))}</span></a>`; }).join('')}</div>`}`;
}
// Lalit 25 Dec 2026 (app PR 165): designer outfits are priced by stitching quotes (a range) from Laara's Studio and Premium Partners.
const cityId = () => (cityNow() || {}).id || 'bhiwani';
// Designer shop link (laarasclothing.in/d/<username>, 1 Jan 2027): sent with bookings for 30 days; the server decides the ₹100 reward.
const refArgs = () => { try { const r = JSON.parse(localStorage.getItem('laarasRefDesigner') || 'null'); if (r && r.u && Date.now() - r.at < 30 * 864e5) return { refDesigner: r.u, refDesignerAt: r.at }; } catch (e) {} return {}; };
function dzPage() {
  const d = S.dz;
  if (d === undefined) return p(t('common.loading'));
  const style = d && findStyle(d.styleId);
  if (!d || !style || d.listed === false || d.underReview || d.adminHidden) return `${backLink('#/designs')}${p(t('designs.missing'))}`;
  const photos = (d.photos || []).filter(Boolean);
  const cid = cityId();
  const quotes = designQuotes(d, cid);
  const chosen = quotes.find((q) => q.key === S.dzPick) || quotes[0] || null;
  const fee = Number(d.fee) || 0;
  const asked = S.dzAsked === d.id || !!(d.priceAsks && d.priceAsks[cid] && d.priceAsks[cid].open);
  const priceBox = quotes.length
    ? `${label(t('dquote.quotesTitle', { n: quotes.length }))}${quotes.map((q) => radio(!!chosen && chosen.key === q.key, 'dzPick', q.key, `${q.isStudio ? t('pquote.studio') : q.name} · ${rs(q.min + fee)} – ${rs(q.max + fee)}`,
      `${q.isStudio ? t('pquote.studioSub') : t('pquote.partnerSub')} · ${t('pquote.readyIn', { days: q.days })} · ${t('dquote.split', { min: rs(q.min), max: rs(q.max), name: d.designerName || '', fee: rs(fee) })}`)).join('')}${small(t('dquote.howFinal'))}`
    : card(`<b>${esc(t('dquote.notQuoted'))}</b>${small(asked ? t('dquote.askedSub') : t('dquote.notQuotedSub'))}${row(t('designs.feeLine', { name: d.designerName || '' }), rs(fee), 'muted')}${S.dzErr ? red(S.dzErr) : ''}`);
  const action = chosen ? button(t('dquote.sendOrder'), 'dzSend')
    : asked ? button(t('dquote.askedBtn'), 'noop', { kind: 'secondary', disabled: true })
    : !S.user && S.dzWantLogin ? loginBox().replace(esc(t('mix.signInToBook')), esc(L('Sign in to ask for the price', 'कीमत पूछने के लिए साइन इन करें')))
    : button(S.dzBusy ? t('common.loading') : t('dquote.getPrice'), 'dzAsk', { disabled: S.dzBusy });
  return `${backLink('#/designs')}
    <div class="dzpics">${photos.length ? photos.map((u) => `<img src="${esc(u)}" alt="${esc(d.title)}" loading="lazy">`).join('') : pic(style.id, d.title)}</div>
    <h1>${esc(d.title)}</h1>${small(`${t('designs.by', { name: d.designerName || '' })} · ${styleName(style)}`)}${d.details ? p(d.details) : ''}
    ${priceBox}${card(whatYouPay(d.designerName))}
    ${card(small(t('designs.who')), 'gold')}
    ${action}`;
}
// "Send my order" for a designer design (app designs/request): fabric, size and changes; nothing is paid now.
function dzReqPage() {
  if (!S.user) return `${backLink(`#/dz/${esc(S.route.id || '')}`)}${signInFirst(t('dquote.requestTitle'), L('Sign in with your mobile number to send your order.', 'ऑर्डर भेजने के लिए अपने मोबाइल नंबर से साइन इन करें।'))}`;
  const d = S.dz;
  if (d === undefined) return p(t('common.loading'));
  const R = S.dzr;
  const q = d ? designQuotes(d, cityId()).find((x) => x.key === R.key) : null;
  if (!d || !q) return `${backLink('#/designs')}${p(t('dquote.quoteGone'))}`;
  const fee = Number(d.fee) || 0;
  const short = R.text.trim().length < 5;
  return `${backLink(`#/dz/${esc(d.id)}`)}<h1>${esc(t('dquote.requestTitle'))}</h1>
    ${card(`<div class="dhead">${designPhoto(d)}<div><b>${esc(d.title)}</b>${row(q.isStudio ? t('pquote.studio') : q.name, `${rs(q.min + fee)} – ${rs(q.max + fee)}`, 'total')}${small(t('dquote.split', { min: rs(q.min), max: rs(q.max), name: d.designerName || '', fee: rs(fee) }))}</div></div>`)}
    ${label(t('fabric.sourceTitle'))}${radio(R.fabricSource === 'laaras', 'dzSrc', 'laaras', t('fabric.laaras'), t('fabric.laarasSub'))}${radio(R.fabricSource === 'own', 'dzSrc', 'own', t('fabric.own'), t('fabric.ownSub'))}
    ${card(`<label class="jfield"><span class="jflabel">${esc(t('dquote.tellUs'))}</span><textarea data-bind="dzr.text" rows="3" maxlength="1000">${esc(R.text)}</textarea>${small(t('dquote.tellUsHint'))}</label>`)}
    ${card(small(t('dquote.nextSteps', { hours: FINAL_REPLY_HOURS })), 'gold')}
    ${R.err ? red(R.err) : ''}${button(R.busy ? t('common.loading') : t('dquote.sendNow'), 'dzReqSend', { disabled: R.busy || short })}${short ? small(t('dquote.whyText'), 'center') : ''}`;
}

// ---------- custom and bridal work (app screens 9 and 43): ask Laara's Studio and Premium Partners for a quote, accept one and pay the advance ----------
const evMs = (ymd) => (ymd ? new Date(`${ymd}T12:00:00`).getTime() : null);
function customPage() {
  const c = cityNow();
  if (!c) return '';
  const Q = S.cq;
  const hrs = c.quoteReplyHours || 2;
  if (Q.sent) {
    return `<h1>${esc(t('custom.sentTitle'))}</h1>${card(`${p(t('custom.sent', { hours: hrs }))}${small(t('custom.sentNext'))}`, 'gold')}
      <div class="jrow">${Q.sent !== 'sent' ? `<a class="btn btn-plum jbtn" href="#/quote/${esc(Q.sent)}">${esc(t('custom.seeRequest'))}</a>` : ''}${button(t('custom.another'), 'cqAnother', { kind: 'secondary' })}</div>`;
  }
  const problems = customQuoteProblems(Q, c.customQuoteMin || 0);
  const chk = Q.event ? eventCheck(evMs(Q.event), Date.now(), EVENT_BUFFER_DAYS) : null;
  const mine = S.user && S.myQuotes && S.myQuotes.length ? `<h2>${esc(t('custom.mine'))}</h2>${S.myQuotes.map((m) => `<a class="ocard" href="${m.orderId ? `#/order/${esc(m.orderId)}` : `#/quote/${esc(m.id)}`}"><div><b>${esc(t(`garment.${m.garment}`, { defaultValue: m.garment || '' }))} · ${rs(m.price || m.budget)}</b><span class="pill${m.status === 'quoted' ? ' green' : ''}">${esc(t(`custom.status.${m.status}`, { defaultValue: m.status }))}</span></div></a>`).join('')}` : '';
  const send = S.user ? button(Q.busy ? t('common.loading') : t('custom.send'), 'cqSend', { disabled: Q.busy })
    : Q.tried && !problems.length ? loginBox().replace(esc(t('mix.signInToBook')), esc(t('custom.signInSend'))) : button(t('custom.signInSend'), 'cqSend');
  return `${backLink('#/')}<h1>${esc(t('custom.title'))}</h1>${p(t('custom.body', { pct: c.advancePct, min: c.advanceMin || 0, hours: hrs }))}
    ${card(`<div class="jchips">${GARMENTS.filter((g) => g !== 'alteration').map((g) => chip(Q.garment === g, 'cqGarment', g, t(`garment.${g}`))).join('')}</div>
      ${label(t('cidea.occasion'))}<div class="jchips">${IDEA_OCCASIONS.map((o) => chip(Q.occasion === o, 'cqOcc', o, t(`cidea.occ.${o}`))).join('')}</div>
      <div class="jchips">${IDEA_LEVELS.map((l) => chip(Q.level === l, 'cqLevel', l, t(`cidea.level.${l}`))).join('')}</div>
      ${label(t('cidea.handworkPick'))}<div class="jchips">${HANDWORK.map((h) => chip(Q.handwork.includes(h), 'cqHw', h, t(`cidea.hw.${h}`))).join('')}</div>`)}
    ${card(`<label class="jfield"><span class="jflabel">${esc(t('custom.describe'))}</span><textarea data-bind="cq.description" rows="3" maxlength="1000">${esc(Q.description)}</textarea></label>
      <label class="jfield"><span class="jflabel">${esc(t('custom.budget', { min: c.customQuoteMin || 0 }))}</span><input data-bind="cq.budget" inputmode="numeric" maxlength="7" value="${esc(Q.budget)}"></label>
      <label class="jfield"><span class="jflabel">${esc(t('custom.event'))}</span><input type="date" data-bind="cq.event" value="${esc(Q.event)}" min="${new Date().toISOString().slice(0, 10)}">${small(t('custom.eventHint'))}</label>
      ${chk ? small(chk.tight ? t('cidea.dateTight', { date: fmtDate(chk.readyBy) }) : t('cidea.dateOk', { date: fmtDate(chk.readyBy) }), chk.tight ? 'red' : 'green') : ''}
      ${label(t('custom.photos'))}<div class="cqpics">${Q.files.map((f, i) => `<span class="cqpic"><img src="${esc(f.url)}" alt=""><button type="button" data-act="cqRm" data-val="${i}" aria-label="${esc(L('Remove', 'हटाएँ'))}">×</button></span>`).join('')}${Q.files.length < 4 ? `<label class="cqadd" aria-label="${esc(L('Add photo', 'फ़ोटो जोड़ें'))}">+<input type="file" accept="image/*" id="cqFile" hidden></label>` : ''}</div>`)}
    ${card(small(t('cidea.next', { pct: c.advancePct, min: rs(c.advanceMin || 0) })))}
    ${Q.tried && problems.length ? red(t('custom.fixThese')) + problems.map((k) => red(`• ${t(`custom.problem.${k}`)}`)).join('') : ''}${Q.err ? red(Q.err) : ''}
    ${send}${mine}`;
}
// Pickup details of a quote (26 Dec 2026, same as the app): address, day, slot and how we measure, before the advance.
const pickupReady = (q, c) => !!q.pickup && !quotePickupProblems(q, q.pickup, c, Date.now(), 1).length;
const quoteDays = () => Array.from({ length: QUOTE_PICKUP_DAYS }, (_, i) => istDay(Date.now()) + i * 86400000);
const quoteState = (q, c) => bookState(c, { days: quoteDays(), forced: needsFitExpert(q.card) ? 'fitExpert' : null });
function quotePickup(q, c) {
  const K = S.qpk;
  const x = q.pickup;
  if (pickupReady(q, c) && !K.edit) {
    return card(`${label(t('qpick.title'))}<b>${esc(fmtDate(x.day))} · ${esc(x.method === 'fitExpert' ? visitSlotLabel(x.slot, visitHours(c, x.day)) : slotLabel(x.slot))}</b>${small(t(`qpick.method.${x.method}`))}${small([x.address.name, x.address.line1, x.address.landmark, x.address.area, x.address.pincode].filter(Boolean).join(', '))}${button(t('tl.change'), 'qpkEdit', { kind: 'secondary', small: true })}`);
  }
  const st = quoteState(q, c);
  return `${card(`${label(t('qpick.title'))}${small(t('qpick.why'))}`, 'gold')}${needsFitExpert(q.card) ? card(small(t('quote.fitExpertFree'))) : measureCard(st)}${whenCard(st)}${addressCard(st)}
    ${S.book.tried && st.missing.length ? red(t('book.fillThese', { list: st.missing.join(', ') })) : ''}${K.err ? red(K.err) : ''}${button(t('qpick.save'), 'qpkSave', { disabled: K.busy })}`;
}
async function saveQuotePickup() {
  const q = S.quote; const c = cityNow(); const K = S.qpk;
  if (!q || !c || K.busy) return;
  const st = quoteState(q, c);
  S.book.tried = true; K.err = '';
  if (st.missing.length) { render(); return; }
  K.busy = true; render();
  try {
    const a = S.book.addr;
    await call('saveQuotePickup', { quoteId: q.id, address: a, day: st.day, slot: st.slot, method: st.method, measurementProfileId: st.method === 'saved' ? (S.profiles[0] && S.profiles[0].id) || null : null,
      geo: (S.draft.geoExact && S.draft.geo) || null, geoExact: !!S.draft.geoExact });
    setDoc(doc(db, 'users', S.user.uid), { name: a.name.trim(), address: a.line1.trim(), landmark: a.landmark.trim(), area: a.area.trim(), pincode: a.pincode.trim() }, { merge: true }).catch(() => {});
    K.edit = false; S.book.tried = false;
  } catch (e) { K.err = t(/slotPast|visitHours/.test(String((e && e.message) || '')) ? 'qpick.slotGone' : 'qpick.failed'); }
  K.busy = false; render();
}
function quotePage() {
  if (!S.user) return signInFirst(t('quote.title'), L('Sign in with the same mobile number to see your quote.', 'अपना कोटेशन देखने के लिए उसी मोबाइल नंबर से साइन इन करें।'));
  const q = S.quote;
  const c = cityNow();
  if (q === undefined) return p(t('common.loading'));
  if (!q || !c) return `${backLink('#/custom')}${p(L('This request was not found.', 'यह अनुरोध नहीं मिला।'))}`;
  const hrs = c.quoteReplyHours || 2;
  const dzo = !!q.designOrder; // a designer design ordered from a stitching quote (app PR 165)
  const head = `${backLink(dzo ? '#/designs' : '#/custom')}<h1>${esc(q.designerName ? t('quote.fromDesigner', { name: q.designerName }) : dzo ? t('dquote.quoteTitle') : t('quote.title'))}</h1>`;
  const late = q.dueAt && Date.now() > q.dueAt;
  const about = dzo ? card(`<div class="dhead">${q.design && q.design.photo ? `<img src="${esc(q.design.photo)}" alt="${esc(q.design.title || '')}" loading="lazy">` : ''}<div><b>${esc((q.design && q.design.title) || '')}</b>${small(`${t('d4.by', { name: (q.design && q.design.designerName) || '' })} · ${t('designs.fee')} ${rs((q.design && q.design.fee) || 0)}`)}${small(t('dquote.yourRange', { min: rs((q.range || {}).min || 0), max: rs((q.range || {}).max || 0) }), 'plum')}</div></div>
    ${q.dueAt && q.status === 'asked' ? small(t(late ? 'dquote.lateSince' : 'dquote.dueBy', { time: new Date(q.dueAt).toLocaleString(lang() === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) }), late ? 'red' : '') : ''}${small(q.description)}`) : card(`<b>${esc(t(`garment.${q.garment}`, { defaultValue: q.garment || '' }))} · ${rs(q.budget || 0)}</b>${small(q.description)}${q.eventDate ? small(t('quote.event', { date: fmtDate(q.eventDate) })) : ''}
    ${(q.photoUrls || []).length ? `<div class="cqpics">${q.photoUrls.map((u) => `<span class="cqpic"><img src="${esc(u)}" alt=""></span>`).join('')}</div>` : ''}
    ${q.status === 'declined' ? `<span class="pill">${esc(t('custom.status.declined'))}</span>` : canEditQuote(q) ? `${small(t('custom.editNote'))}${button(t('custom.cancelRequest'), 'qDecline', { kind: 'secondary', small: true })}` : ''}`);
  if (q.status === 'accepted') return `${head}${card(`<b>${esc(t('pay.successTitle'))}</b>${small(t('custom.status.accepted'))}`, 'gold')}${about}${q.orderId ? `<a class="btn btn-plum jbtn" href="#/order/${esc(q.orderId)}">${esc(t('pay.track'))}</a>` : ''}`;
  if (q.status === 'declined') return head + about;
  const options = q.designerUid ? (q.status === 'quoted' ? [{ key: 'studio', offerUid: null, isStudio: true, price: q.price, days: q.readyDays }] : []) : quoteOptions(q);
  const chosen = options.find((o) => o.key === S.qPick) || options[0] || null;
  const fee = dzo ? Number((q.design || {}).fee) || 0 : 0; // stitching price + design fee
  const price = chosen ? chosen.price + fee : 0;
  const adv = advanceFor(price, c.advancePct, c.advanceMin);
  const dzLines = dzo && chosen ? `${row(t('dquote.stitchLine', { name: chosen.isStudio ? t('pquote.studio') : chosen.name }), rs(chosen.price), 'muted')}${row(t('designs.feeLine', { name: (q.design || {}).designerName || '' }), rs(fee), 'muted')}${chosen.notes ? small(chosen.notes) : ''}` : '';
  return `${head}${about}
    ${dzo && !chosen && q.status === 'asked' ? card(small(t('dquote.waitingFinal')), 'gold') : ''}
    ${!q.designerUid && !dzo ? `${label(t('pquote.yourQuotes', { n: options.length, hours: hrs }))}${!options.length ? card(small(t('pquote.waiting', { hours: hrs })), 'gold') : ''}
      ${options.map((o) => radio(!!chosen && chosen.key === o.key, 'qPick', o.key, `${o.isStudio ? t('pquote.studio') : o.name} · ${rs(o.price)}`, `${o.isStudio ? t('pquote.studioSub') : t('pquote.partnerSub')} · ${t('pquote.readyIn', { days: o.days })}${o.notes ? ` · ${o.notes}` : ''}`)).join('')}
      ${small(t('pquote.rule', { hours: hrs }))}` : ''}
    ${chosen ? `${card(`${dzLines}${row(t('quote.price'), rs(price), 'total')}${row(t('quote.ready'), fmtDate(quoteReadyMs(chosen.days, q.pickup && q.pickup.day)))}${row(t('quote.advance', { pct: c.advancePct, min: c.advanceMin || 0 }), rs(adv))}${small(t('quote.balance'))}${small(t('quote.receipt'))}`, 'gold')}
      ${quotePickup(q, c)}${pickupReady(q, c) && !S.qpk.edit ? button(`${t('quote.accept')} · ${rs(adv)}`, 'qPay', { disabled: S.payBusy }) : small(t('qpick.first'), 'center')}${S.payMsg ? small(S.payMsg, 'center') : ''}${button(t('quote.decline'), 'qDecline', { kind: 'secondary' })}` : ''}
    ${q.notes ? card(`${small(t('quote.notes'))}${p(q.notes)}`) : ''}`;
}
// ---------- order actions (app screen 7 and its sheets): move or cancel before pickup, trial, fit check, problems, fabric, measurements ----------
const LINE_KEYS = { orderValue: 'review.stitching', pickupDelivery: 'review.pickupDelivery', trial: 'review.trial', repeatTrial: 'order.repeatTrial', discount: 'order.discount', designFee: 'designs.fee', fabric: 'fabric.line', fabricVisit: 'fabric.visitLine' };
const msOf = (v) => (v == null ? null : typeof v === 'number' ? v : v.toMillis ? v.toMillis() : v.seconds ? v.seconds * 1000 : Date.parse(v) || null);
const freshOfx = () => ({ sheet: null, day: null, slot: null, issue: { kind: 'fit', text: '', files: [] }, err: '', busy: false });
// "Choose a time" (27 Dec 2026, same card as the app): a missed trial or delivery, measuring again, the free fit fix.
function chooseVisitCard(o, c, X) {
  const v = visitNeeded(o);
  if (!v || !c.pickupSlots) return '';
  const measure = v.kind === 'measurement';
  const lab = (day, sl) => (measure ? visitSlotLabel(sl, visitHours(c, day)) : slotLabel(sl));
  const w = v.need === 'missed' && measure ? 'missedMeasure' : v.need;
  if (v.booked && X.sheet !== 'visit') {
    return card(`<b>${esc(t(`choose.${w}Booked`))}</b>${p(`${fmtDate(v.booked.day)} · ${lab(v.booked.day, v.booked.slot)}`)}${canMoveVisit(v.booked) ? button(t('choose.change'), 'cvChange', { kind: 'secondary', small: true }) : ''}`, 'gold');
  }
  const today = istDay(Date.now());
  const days = [0, 1, 2, 3, 4, 5].map((n) => today + n * 86400000).filter((d) => visitSlots(v.kind, d, c).length);
  const day = days.includes(X.vDay) ? X.vDay : days[0];
  const slots = day ? visitSlots(v.kind, day, c) : [];
  const ready = slots.includes(X.vSlot);
  return card(`<b>${esc(t(`choose.${w}Title`))}</b>${small(t(`choose.${w}Body`))}
    <div class="jchips">${days.map((d) => chip(day === d, 'cvDay', d, d === today ? t('book.today') : d === today + 86400000 ? t('book.tomorrow') : fmtDate(d))).join('')}</div>
    <div class="jchips">${slots.map((sl) => chip(X.vSlot === sl, 'cvSlot', sl, lab(day, sl))).join('')}</div>
    ${X.vErr ? red(X.vErr) : ''}${button(t('choose.save'), 'cvSave', { disabled: X.busy || !ready })}`, 'gold');
}
function orderActions(o) {
  const c = cityNow() || {};
  const X = S.ofx || (S.ofx = freshOfx());
  const lockH = c.pickupChangeLockHours ?? 1;
  const canChange = (o.notHome && o.status === 'confirmed') || (o.pickupDay && o.pickupSlot && canChangeBeforePickup(o, slotStartIst(o.pickupDay, o.pickupSlot), Date.now(), lockH));
  const delivered = msOf(o.deliveredAt);
  const fixDays = c.fitFixDays ?? 7;
  const canReport = o.status === 'delivered' && !(o.issue && o.issue.state === 'open') && (!delivered || Date.now() - delivered <= fixDays * 86400000);
  const ap = S.approval;
  const out = [];
  if (o.status === 'cancelled') out.push(card(small(paidOnlineTotal(o) > 0 ? t('ordfix.cancelledRefund', { amount: rs(paidOnlineTotal(o)) }) : t('ordfix.cancelled')), 'gold'));
  const visit = visitNeeded(o);
  out.push(chooseVisitCard(o, c, X));
  if (o.notHome && !(visit && visit.need === 'missed')) out.push(card(small(t('ordfix.missed')), 'gold'));
  if (o.riderEta?.reachedAt) out.push(card(`<b>${esc(t('live.atDoor', { name: o.riderEta.riderName || t('onway.rider') }))}</b>`, 'gold'));
  else if (o.riderEta && Date.now() - o.riderEta.at < 3 * 3600000) out.push(card(`<b>${esc(t('onway.custTitle'))}</b>${p(Date.now() < o.riderEta.etaAt ? t('onway.custBody', { name: o.riderEta.riderName || t('onway.rider'), min: Math.max(1, Math.round((o.riderEta.etaAt - Date.now()) / 60000)) }) : t('onway.custSoon', { name: o.riderEta.riderName || t('onway.rider') }))}`, 'gold'));
  if (ap && ap.status === 'pending' && ap.profile) {
    const vals = Object.entries(ap.profile.values || {}).map(([k, v]) => row(fieldName(k), fieldVal(v))).join('');
    out.push(card(`<b>${esc(t('order.approveTitle'))}</b>${small(t('order.approveBody', { name: ap.fitExpertName || '' }))}${vals}${button(t('order.approve'), 'approveMeas', { disabled: X.busy })}`, 'gold'));
  }
  if (trialOpen(o) && !(visit && visit.need === 'missed')) out.push(`<a class="jcard gold linkcard" href="#/trial/${esc(o.id)}"><b>${esc(t(o.status === 'trial_ready' ? 'trial.kacchiCardTitle' : 'trial.cardTitle', { day: fmtDate(o.trial.day), slot: slotLabel(o.trial.slot) }))}</b>${small(t(o.status === 'trial_ready' ? 'trial.kacchiCardSub' : 'trial.cardSub'))}</a>`);
  if (o.fabricConsult) out.push(`<a class="jcard linkcard" href="#/fabric/${esc(o.id)}"><b>${esc(t('fabric.title'))}</b>${small(t(`fabric.status.${o.fabricConsult.status}`))}</a>`);
  if (o.delays && o.delays.length && o.status !== 'delivered') { const d = o.delays[o.delays.length - 1]; out.push(card(`<b>${esc(t('order.delayTitle', { date: fmtDate(o.readyDate) }))}</b>${d.reason ? small(t('order.delayWhy', { reason: d.reason })) : ''}`, 'gold')); }
  if (o.issue) out.push(card(`<b>${esc(t('ordfix.issueTitle'))}</b>${small(`${t(`ordfix.kind.${o.issue.kind}`)} · ${o.issue.state !== 'open' ? t(o.issue.fix && o.issue.fix.state === 'done' ? 'choose.fix.done' : 'ordfix.issueClosed') : FIXABLE_ISSUES.includes(o.issue.kind) ? t(`choose.fix.${(o.issue.fix && o.issue.fix.state) || 'choose'}`) : t('ordfix.issueOpen')}`)}${small(o.issue.text)}`, 'gold'));
  if (canChange) {
    out.push(card(`${small(t('ordfix.changeNote', { hours: lockH }))}<div class="jrow">${button(t('ordfix.move'), 'ofxMove', { kind: 'secondary', small: true })}${button(t('ordfix.cancel'), 'ofxCancel', { kind: 'secondary', small: true })}</div>`));
    if (X.sheet === 'move') {
      const days = pickupDays();
      const day = X.day || days[1];
      const slots = (c.pickupSlots || []).filter((sl) => slotOpen(day, sl));
      out.push(card(`<b>${esc(t('ordfix.move'))}</b><div class="jchips">${days.map((d, i) => chip(day === d, 'ofxDay', d, i === 0 ? t('book.today') : i === 1 ? t('book.tomorrow') : fmtDate(d))).join('')}</div>
        <div class="jchips">${slots.map((sl) => chip(X.slot === sl, 'ofxSlot', sl, slotLabel(sl))).join('')}</div>${slots.length ? '' : small(t('book.noSlots'))}
        ${X.err ? red(X.err) : ''}${button(t('ordfix.moveSave'), 'ofxMoveSave', { disabled: X.busy || !X.slot })}`, 'gold'));
    }
    if (X.sheet === 'cancel') out.push(card(`<b>${esc(t('ordfix.cancelTitle'))}</b>${p(t('ordfix.cancelBody'))}${X.err ? red(X.err) : ''}<div class="jrow">${button(t('ordfix.keep'), 'ofxClose', { kind: 'secondary', small: true })}${button(t('ordfix.cancelYes'), 'ofxCancelYes', { small: true, disabled: X.busy })}</div>`, 'gold'));
  }
  if (canReport && !o.fitOk) out.push(card(`<b>${esc(t('fitpromise.askTitle'))}</b>${small(t('fitpromise.askBody', { days: fixDays }))}<div class="jrow">${button(t('fitpromise.allGood'), 'fitOk', { small: true, disabled: X.busy })}${button(t('fitpromise.needFix'), 'ofxIssue', { kind: 'secondary', small: true })}</div>`, 'gold'));
  if (canReport && o.fitOk && X.sheet !== 'issue') out.push(button(t('ordfix.report', { days: fixDays }), 'ofxIssue', { kind: 'secondary' }));
  if (canReport && X.sheet === 'issue') {
    const I = X.issue;
    out.push(card(`<b>${esc(t('ordfix.issueTitle'))}</b><div class="jchips">${ISSUE_KINDS.map((k) => chip(I.kind === k, 'ofxKind', k, t(`ordfix.kind.${k}`))).join('')}</div>
      <label class="jfield"><span class="jflabel">${esc(t('ordfix.issueText'))}</span><textarea data-bind="ofx.text" rows="3" maxlength="500">${esc(I.text)}</textarea></label>
      <div class="cqpics">${I.files.map((f, i) => `<span class="cqpic"><img src="${esc(f.url)}" alt=""><button type="button" data-act="ofxRm" data-val="${i}" aria-label="${esc(L('Remove', 'हटाएँ'))}">×</button></span>`).join('')}${I.files.length < 4 ? `<label class="cqadd" aria-label="${esc(L('Add photo', 'फ़ोटो जोड़ें'))}">+<input type="file" accept="image/*" id="ofxFile" hidden></label>` : ''}</div>
      ${small(t(FIXABLE_ISSUES.includes(I.kind) ? 'ordfix.issueHow' : 'ordfix.issueCall'))}${X.err ? red(X.err) : ''}${button(t('ordfix.issueSend'), 'ofxIssueSend', { disabled: X.busy || I.text.trim().length < 10 })}`, 'gold'));
  }
  return out.join('');
}
const fixErr = (e) => String((e && e.message) || '').split(',').map((k) => t(`ordfix.problem.${k}`, { defaultValue: k })).join(' ') || t('ordfix.couldNot');
// Trial at home (app trial screen): confirm you'll be home, or move the slot (a set number of times, until an hour before).
function trialPage() {
  if (!S.user) return ordersPage();
  const o = S.order; const c = cityNow();
  if (!o || !c) return p(t('common.loading'));
  if (!o.trial) return `${backLink(`#/order/${esc(o.id)}`)}${p(t('trial.notYet'))}`;
  const T = S.trialSel || (S.trialSel = { day: null, slot: null, msg: '', ok: false, busy: false });
  const opts = trialOptions(msOf(o.status === 'trial_ready' ? o.trialReadyAt : o.readyAt) || Date.now(), c);
  const days = [...new Set(opts.map((x) => x.day))];
  const day = T.day ?? o.trial.day;
  const slots = opts.filter((x) => x.day === day).map((x) => x.slot);
  const left = changesLeft(o.trial, c);
  const locked = rescheduleProblems(o, { day: -1, slot: '' }, c).some((k) => ['tooLate', 'tooManyChanges', 'notReady'].includes(k));
  const problems = T.slot ? rescheduleProblems(o, { day, slot: T.slot }, c) : ['slot'];
  return `${backLink(`#/order/${esc(o.id)}`)}<h1>${esc(t('trial.title'))}</h1>
    ${card(`${label(o.trial.auto ? t('trial.bookedByApp') : t('trial.bookedByYou'))}<h2>${esc(fmtDate(o.trial.day))} · ${esc(slotLabel(o.trial.slot))}</h2>${small(t(o.status === 'trial_ready' ? 'trial.kacchiWhat' : 'trial.what', { no: o.no }))}${row(t('trial.changesLeft'), String(left))}
      ${o.trial.confirmedAt ? small(`✓ ${t('trial.confirmed')}`, 'green') : `${small(t('trial.askConfirm'))}${button(t('trial.imHome'), 'trialHome', { disabled: T.busy })}`}`, 'gold')}
    ${locked ? card(p(left === 0 ? t('trial.noChanges') : t('trial.tooLate'))) : card(`${label(t('trial.change'))}<div class="jchips">${days.map((d) => chip(day === d, 'trialDay', d, fmtDate(d))).join('')}</div>
      <div class="jchips">${slots.map((sl) => chip(T.slot === sl, 'trialSlot', sl, slotLabel(sl))).join('')}</div>${small(t('trial.rules', { n: left }))}
      ${button(t('trial.save'), 'trialSave', { disabled: T.busy || problems.length > 0 })}`)}
    ${T.msg ? small(T.msg, T.ok ? 'green' : 'red') : ''}`;
}
// Fabric consultation (design and custom orders): tick up to 3 fabric options, book the FitXprt home visit.
function fabricPage() {
  if (!S.user) return ordersPage();
  const o = S.order; const c = cityNow();
  if (!o || !c) return p(t('common.loading'));
  const fc = o.fabricConsult;
  if (!fc) return `${backLink(`#/order/${esc(o.id)}`)}${p(t('fabric.none'))}`;
  const F = S.fab || (S.fab = { picked: null, day: null, slot: null, err: '', busy: false });
  const ticks = F.picked ?? fc.picked ?? [];
  const base = pickupDays()[0];
  const days = [1, 2, 3, 4, 5].map((n) => base + n * 86400000);
  const day = F.day || days[0];
  const hrs = visitHours(c, day);
  const slots = (c.pickupSlots || []).filter((sl) => slotOpen(day, sl) && slotInHours(sl, hrs));
  const slot = slots.includes(F.slot) ? F.slot : slots[0] || null;
  const fee = fabricVisitFee(fc, c.fees);
  const step = { selecting: 1, optionsSent: 2, visitBooked: 3, done: 4 }[fc.status] || 1;
  const st8 = (n) => (step > n ? 'done' : step === n ? 'now' : '');
  return `${backLink(`#/order/${esc(o.id)}`)}<h1>${esc(t('fabric.title'))}</h1>
    <ol class="track"><li class="done">${esc(t('fabric.t1'))}</li><li class="${st8(1)}">${esc(t('fabric.t2'))}</li><li class="${st8(2)}">${esc(t('fabric.t3', { n: FABRIC_PICK_MAX }))}</li><li class="${st8(3)}">${esc(t('fabric.t4'))}${fc.visit ? ` · ${esc(fmtDate(fc.visit.day))} ${esc(slotLabel(fc.visit.slot))}` : ''}</li></ol>
    ${fc.status === 'selecting' ? card(p(t('fabric.shortlyBody')), 'gold') : ''}
    ${fc.final ? card(`${label(t('fabric.finalTitle'))}<b>${esc(fc.final.name)}</b>${small(t('fabric.costLine', { per: rs(fc.final.pricePerM), m: fc.final.metres, cost: rs(fc.final.cost) }))}`, 'gold') : ''}
    ${fc.options && fc.options.length && !fc.final ? `${label(t('fabric.pickTitle', { n: FABRIC_PICK_MAX }))}${small(t('fabric.pickedN', { n: ticks.length, max: FABRIC_PICK_MAX }))}
      ${fc.options.map((f) => { const on = ticks.includes(f.id); return `<button type="button" class="fabopt${on ? ' on' : ''}" aria-pressed="${on}" data-act="fabTick" data-val="${esc(f.id)}">${f.photoUrl ? `<img src="${esc(f.photoUrl)}" alt="">` : '<span class="ph"></span>'}<span><b>${esc(f.name)}</b><small>${esc(t('fabric.costLine', { per: rs(f.pricePerM), m: f.metres, cost: rs(optionCost(f)) }))}</small></span><i>${on ? '✓' : '○'}</i></button>`; }).join('')}
      ${card(`${label(t('fabric.homeTitle'))}${small(t('fabric.homeBody'))}${small(fee ? t('fabric.visitFee', { fee: rs(fee) }) : t('fabric.visitFree'))}
        <div class="jchips">${days.map((d) => chip(day === d, 'fabDay', d, fmtDate(d))).join('')}</div>
        <div class="jchips">${slots.map((sl) => chip(slot === sl, 'fabSlot', sl, visitSlotLabel(sl, hrs))).join('')}</div>${slots.length ? '' : small(t('book.noSlots'))}${small(t('fabric.priceNote'))}`)}
      ${F.err ? red(F.err) : ''}${button(fee ? t('fabric.bookPaid', { fee: rs(fee) }) : t('fabric.bookFree'), 'fabBook', { disabled: F.busy || !ticks.length || !slot })}` : ''}`;
}
// Your tailor couldn't take it (app screen 76): choose another tailor or Laara's Studio, or cancel free.
function reassignPage() {
  if (!S.user) return ordersPage();
  const o = S.order;
  const A = S.reas;
  if (!o || !A || !A.choices) return p(t('common.loading'));
  if (o.status !== 'needs_new_tailor') return `${card(small(t('reassign.done', { name: o.tailorName })))}<a class="btn btn-plum jbtn" href="#/order/${esc(o.id)}">${esc(t('booked.track'))}</a>`;
  const last = (o.history || [])[(o.history || []).length - 1];
  const diff = (price) => (price > o.orderValue ? t('reassign.more', { d: rs(price - o.orderValue) }) : price < o.orderValue ? t('reassign.less', { d: rs(o.orderValue - price) }) : t('reassign.same'));
  const pick = A.pick;
  return `${backLink(`#/order/${esc(o.id)}`)}<h1>${esc(t('reassign.title'))}</h1>
    ${card(`<b>${esc(t('reassign.sorry'))}</b>${small(t('reassign.apology'))}${small(t('reassign.body', { name: (last && last.name) || o.tailorName, style: o.styleName || '' }))}`, 'gold')}
    ${A.choices.some((x) => x.price > o.orderValue) ? card(`<b>${esc(t('reassign.priceAlert'))}</b>${small(t('reassign.priceAlertBody', { price: rs(o.orderValue) }))}`) : ''}
    ${label(t('reassign.choose'))}
    ${A.choices.map((x) => radio(pick && pick !== 'cancel' && pick.tailorUid === x.tailorUid, 'reasPick', x.tailorUid, `${x.name} · ${rs(x.price)}`, `${x.isStudio ? t('tl.studioSub') : `${x.rating ? `★ ${x.rating} · ` : ''}${x.km != null ? `${x.km} km` : ''}`} · ${t('tl.ready', { date: fmtDate(x.readyDate) })} · ${x.instant ? t('reassign.instant') : t('reassign.check')} · ${diff(x.price)}`)).join('')}
    ${radio(pick === 'cancel', 'reasPick', 'cancel', t('reassign.cancel'), t('reassign.cancelSub'))}
    ${small(t('reassign.never'))}
    ${button(pick === 'cancel' ? t('reassign.cancelBtn') : t('reassign.confirm', { name: pick ? pick.name : '', price: rs((pick && pick.price) || 0) }), 'reasGo', { disabled: A.busy || !pick })}`;
}
async function uploadPhotos(files, folder) {
  const out = [];
  for (const f of files) {
    const r = sref(storage, `partners/${S.user.uid}/${folder}/${Date.now()}.jpg`);
    await uploadBytes(r, await shrink(f.file), { contentType: 'image/jpeg' });
    out.push(await getDownloadURL(r));
  }
  return out;
}
async function ofxRun(fn, after) {
  const X = S.ofx; X.busy = true; X.err = ''; render();
  try { await fn(); X.sheet = null; if (after) after(); } catch (e) { X.err = fixErr(e); }
  X.busy = false; render();
}
const appSoon = () => small(L("Laara's app is launching soon. Your orders will be there too, with the same mobile number.", 'लारा\'ज़ ऐप जल्द आ रहा है। उसी मोबाइल नंबर से आपके ऑर्डर वहाँ भी दिखेंगे।'), 'center');
const goHome = () => { setTimeout(() => { if (['design', 'tailors', 'book'].includes(S.route.page)) location.hash = '#/'; }, 0); return ''; };
const backLink = (href) => `<a class="back" href="${href}">‹ ${esc(t('common.back', { defaultValue: 'Back' }))}</a>`;

const PAGES = { trial: trialPage, fabric: fabricPage, reassign: reassignPage, designs: designsPage, dz: dzPage, dzreq: dzReqPage, custom: customPage, quote: quotePage, styles: stylesPage, design: designPage, tailors: tailorsPage, book: bookPage, booked: bookedPage, orders: ordersPage, order: orderPage, measures: measuresPage, account: accountPage, chat: chatPage, rate: ratePage };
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
  if (document.getElementById('bkPin')) pinHint();
}
window.addEventListener('laaras:lang', () => render());
window.addEventListener('laaras:city', () => { S.match = null; if (['tailors', 'book'].includes(S.route.page)) location.hash = '#/design'; render(); });

// ---------- routes and data ----------
let unsub = [];
const stopSubs = () => { unsub.forEach((f) => { try { f(); } catch (e) { /* gone */ } }); unsub = []; };
function onRoute() {
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const page = { '': 'styles', design: 'design', tailors: 'tailors', book: 'book', booked: 'booked', orders: 'orders', order: 'order', measures: 'measures', account: 'account', chat: 'chat', rate: 'rate', designs: 'designs', dz: 'dz', dzreq: 'dzreq', custom: 'custom', quote: 'quote', trial: 'trial', fabric: 'fabric', reassign: 'reassign' }[parts[0]] || 'styles';
  S.route = { page, id: parts[1] || null, key: parts[2] ? decodeURIComponent(parts[2]) : null };
  stopSubs(); S.order = null; S.code = null;
  if (page === 'tailors') loadTailors();
  if (['booked', 'order', 'chat', 'rate', 'trial', 'fabric', 'reassign'].includes(page) && S.user && S.route.id) watchOrder(S.route.id);
  S.ofx = freshOfx(); S.approval = null; S.trialSel = null; S.fab = null; S.reas = null;
  if (page === 'order' && S.user && S.route.id) unsub.push(onSnapshot(doc(db, 'measurementApprovals', S.route.id), (d) => { S.approval = d.exists() ? d.data() : null; render(); }, () => {}));
  if (page === 'reassign' && S.user && S.route.id) { S.reas = { choices: null, pick: null, busy: false }; call('reassignOptions', { orderId: S.route.id }).then((r) => { const ch = (r && r.choices) || []; S.reas = { choices: ch, pick: ch[0] || 'cancel', busy: false }; render(); }).catch(() => { S.reas = { choices: [], pick: 'cancel', busy: false }; render(); }); }
  if (page === 'chat' && S.user && S.route.id) { S.msgs = null; unsub.push(onSnapshot(query(collection(db, 'orders', S.route.id, 'messages'), orderBy('at', 'asc'), limit(200)), (q) => { S.msgs = q.docs.map((d) => ({ id: d.id, ...d.data() })); render(); const c = document.querySelector('.chat'); if (c) c.scrollTop = c.scrollHeight; }, () => { S.msgs = []; render(); })); }
  if (page === 'rate') S.rate = { tailor: 0, fit: null, rider: 0, comment: '', busy: false, done: false, err: '' };
  if (page === 'orders' && S.user) watchOrders();
  if (page === 'book' && S.user) loadForBooking();
  if (page === 'measures' && S.user) loadMeasures();
  if (page === 'account' && S.user) loadReq();
  S.payMsg = ''; S.payBusy = false;
  if (page === 'designs') loadDesigns();
  if (page === 'dzreq' && (!S.dzr || S.dzr.id !== S.route.id || S.dzr.key !== S.route.key)) S.dzr = { id: S.route.id, key: S.route.key, text: '', fabricSource: 'laaras', busy: false, err: '' };
  if (page === 'dz') { S.dzPick = null; S.dzErr = ''; S.dzWantLogin = false; }
  if (page === 'dz' || (page === 'dzreq' && !(S.dz && S.dz.id === S.route.id))) { S.dz = undefined; getDoc(doc(db, 'designs', String(S.route.id))).then((d) => { S.dz = d.exists() ? { id: d.id, ...d.data() } : null; render(); }).catch(() => { S.dz = null; render(); }); }
  if (page === 'custom' && S.user) unsub.push(onSnapshot(query(collection(db, 'customQuotes'), where('customerUid', '==', S.user.uid), orderBy('createdAt', 'desc'), limit(30)), (q) => { S.myQuotes = q.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, () => { S.myQuotes = []; }));
  if (page === 'quote') { S.quote = undefined; S.qPick = null; S.qpk = { edit: false, busy: false, err: '' }; S.book.tried = false; if (S.user) loadForBooking(); if (S.user && S.route.id) unsub.push(onSnapshot(doc(db, 'customQuotes', S.route.id), (d) => { S.quote = d.exists() ? { id: d.id, ...d.data() } : null; render(); }, () => { S.quote = null; render(); })); }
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
async function loadDesigns() {
  const c = cityNow();
  if (!c) return;
  S.designs = null;
  try {
    const snap = await getDocs(query(collection(db, 'designs'), where('listed', '==', true), limit(300))); // every city's designs: designers are open to all of India (25 Dec 2026)
    const ms = (v) => (v && v.toMillis ? v.toMillis() : v || 0);
    S.designs = listedDesigns(snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ms(d.data().createdAt) })), c.id);
    S.designsErr = false;
  } catch (e) { S.designs = []; S.designsErr = true; } // e.g. asked before the guest sign-in finished: tried again once signed in
  if (S.route.page === 'designs') render();
}
// Photos: shrink to at most 1600 px (Storage takes images under 5 MB), as on the partner sign-up.
function shrink(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob((b) => { URL.revokeObjectURL(url); resolve(b || file); }, 'image/jpeg', 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
async function sendCustomQuote() {
  const c = cityNow();
  const Q = S.cq;
  Q.tried = true; Q.err = '';
  if (customQuoteProblems(Q, c.customQuoteMin || 0).length || !S.user) { render(); return; }
  Q.busy = true; render();
  try {
    const photoUrls = [];
    for (const f of Q.files) {
      const r = sref(storage, `partners/${S.user.uid}/quotes/${Date.now()}.jpg`);
      await uploadBytes(r, await shrink(f.file), { contentType: 'image/jpeg' });
      photoUrls.push(await getDownloadURL(r));
    }
    const res = await call('createCustomQuote', { ...refArgs(), cityId: c.id, garment: Q.garment, description: Q.description.trim(), budget: Number(Q.budget), photoUrls, eventDate: evMs(Q.event), ...cleanIdeaFields(Q), likeDesigner: null });
    S.cq = { ...freshCq(), sent: (res && res.quoteId) || 'sent' };
  } catch (e) { Q.err = `${t('custom.failed')}${e && e.message ? ` (${e.message})` : ''}`; Q.busy = false; }
  render();
}
// Razorpay's secure payment page (same server call as the app's Pay button). It opens in a new tab, and this page updates by itself once paid.
async function openPayment(data) {
  const w = window.open('', '_blank');
  S.payBusy = true; S.payMsg = t('pay.opening'); render();
  try {
    const { url } = await call('createPaymentLink', data);
    if (w) w.location.href = url; else location.href = url;
    S.payMsg = t('pay.waiting');
  } catch (e) {
    if (w) w.close();
    const m = String((e && e.message) || '');
    S.payMsg = /paymentsNotSetUp/.test(m) ? `${t('pay.notOpenTitle')}. ${t('pay.notOpenBody')}` : /pickupMissing/.test(m) ? t('qpick.slotGone') : `${t('pay.failedTitle')}. ${t('pay.failedBody')}`;
  }
  S.payBusy = false; render();
}
async function loadTailors() {
  const c = cityNow();
  if (!S.draft.sel || !c) return;
  S.match = null; S.matchErr = '';
  // The city centre only finds nearby tailors. It is never saved as the pickup point: the rider and FitXprt would be
  // sent there (26 Dec 2026).
  const geo = S.draft.geoExact ? S.draft.geo : c.centre ? [c.centre[0] ?? c.centre.lat, c.centre[1] ?? c.centre.lng] : null;
  let res;
  try { res = await call('matchTailors', { sel: S.draft.sel, geo, cityId: c.id }); } catch (e) { res = { instant: [], checking: [], studio: null }; S.matchErr = String((e && (e.code || e.message)) || 'error'); }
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
  if (['book', 'quote'].includes(S.route.page)) render();
}
async function loadMe() {
  try { S.me = (await getDoc(doc(db, 'users', S.user.uid))).data() || {}; } catch (e) { S.me = S.me || {}; }
  markSignedIn();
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
  S.me = { ...(S.me || {}), ...patch }; markSignedIn(); render();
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
  waUpdBook: () => { S.book.waUpd = !waUpdOn(); render(); },
  trial: () => { if (S.book.trial) S.book.askSkip = true; else S.book.trial = true; render(); },
  useLoc: async () => {
    S.book.locMsg = words('locBusy'); S.book.locBad = false; render();
    try {
      S.draft.geo = await locate(); S.draft.geoExact = true; saveDraft();
      const bad = addressProblem(cityNow(), { geo: S.draft.geo }) === 'geoOutside';
      S.book.locMsg = bad ? words('geoOutside', cityNow()) : words('locOk'); S.book.locBad = bad;
    } catch (e) { S.book.locMsg = words('locNo'); S.book.locBad = true; }
    render();
  },
  locRemove: () => { S.draft.geo = null; S.draft.geoExact = false; saveDraft(); S.book.locMsg = ''; render(); },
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
  ofxMove: () => { S.ofx.sheet = S.ofx.sheet === 'move' ? null : 'move'; S.ofx.day = null; S.ofx.slot = null; S.ofx.err = ''; render(); },
  ofxCancel: () => { S.ofx.sheet = S.ofx.sheet === 'cancel' ? null : 'cancel'; S.ofx.err = ''; render(); },
  ofxClose: () => { S.ofx.sheet = null; render(); },
  ofxDay: (el) => { S.ofx.day = Number(el.dataset.val); S.ofx.slot = null; render(); },
  ofxSlot: (el) => { S.ofx.slot = el.dataset.val; render(); },
  ofxMoveSave: () => ofxRun(() => call('changePickup', { orderId: S.order.id, day: S.ofx.day || pickupDays()[1], slot: S.ofx.slot })),
  cvChange: () => { S.ofx.sheet = 'visit'; S.ofx.vDay = null; S.ofx.vSlot = null; S.ofx.vErr = ''; render(); },
  cvDay: (el) => { S.ofx.vDay = Number(el.dataset.val); S.ofx.vSlot = null; render(); },
  cvSlot: (el) => { S.ofx.vSlot = el.dataset.val; render(); },
  cvSave: async () => {
    const X = S.ofx; const o = S.order; const v = visitNeeded(o);
    if (!v || X.busy) return;
    const today = istDay(Date.now());
    const day = X.vDay || [0, 1, 2, 3, 4, 5].map((n) => today + n * 86400000).find((d) => visitSlots(v.kind, d, cityNow()).length);
    X.busy = true; X.vErr = ''; render();
    try { await call('chooseVisit', { orderId: o.id, day, slot: X.vSlot }); X.sheet = null; X.vDay = null; X.vSlot = null; }
    catch (e) { const k = ['tooLate', 'notNeeded', 'slot'].find((x) => String((e && e.message) || '').includes(x)); X.vErr = k ? t(`choose.problem.${k}`) : t('ordfix.couldNot'); }
    X.busy = false; render();
  },
  ofxCancelYes: () => ofxRun(() => call('cancelMyOrder', { orderId: S.order.id, reason: '' })),
  ofxIssue: () => { S.ofx.sheet = 'issue'; S.ofx.issue = { kind: 'fit', text: '', files: [] }; S.ofx.err = ''; render(); },
  ofxKind: (el) => { S.ofx.issue.kind = el.dataset.val; render(); },
  ofxRm: (el) => { S.ofx.issue.files.splice(Number(el.dataset.val), 1); render(); },
  ofxIssueSend: () => { const I = S.ofx.issue; ofxRun(async () => call('reportIssue', { orderId: S.order.id, kind: I.kind, text: I.text.trim(), photos: await uploadPhotos(I.files, 'issues') })); },
  fitOk: () => { const id = S.order.id; ofxRun(() => call('confirmFit', { orderId: id }), () => go(`#/rate/${id}`)); },
  approveMeas: () => ofxRun(() => call('approveMeasurements', { orderId: S.order.id })),
  trialDay: (el) => { S.trialSel.day = Number(el.dataset.val); S.trialSel.slot = null; render(); },
  trialSlot: (el) => { S.trialSel.slot = el.dataset.val; render(); },
  trialHome: async () => { const T = S.trialSel; T.busy = true; render(); try { await call('confirmTrial', { orderId: S.order.id }); T.msg = ''; } catch (e) { T.msg = String((e && e.message) || e); T.ok = false; } T.busy = false; render(); },
  trialSave: async () => {
    const T = S.trialSel; const o = S.order;
    T.busy = true; T.msg = ''; render();
    try { await call('rescheduleTrial', { orderId: o.id, day: T.day ?? o.trial.day, slot: T.slot }); T.msg = t('trial.moved'); T.ok = true; T.day = null; T.slot = null; } catch (e) { T.msg = String((e && e.message) || e); T.ok = false; }
    T.busy = false; render();
  },
  fabTick: (el) => {
    const F = S.fab; const fc = S.order.fabricConsult; const cur = F.picked ?? fc.picked ?? []; const id = el.dataset.val;
    F.picked = cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= FABRIC_PICK_MAX ? cur : [...cur, id]; render();
  },
  fabDay: (el) => { S.fab.day = Number(el.dataset.val); S.fab.slot = null; render(); },
  fabSlot: (el) => { S.fab.slot = el.dataset.val; render(); },
  fabBook: async () => {
    const F = S.fab; const o = S.order; const c = cityNow();
    const base = pickupDays()[0]; const day = F.day || base + 86400000;
    const hrs = visitHours(c, day); const slots = (c.pickupSlots || []).filter((sl) => slotOpen(day, sl) && slotInHours(sl, hrs));
    const slot = slots.includes(F.slot) ? F.slot : slots[0];
    F.busy = true; F.err = ''; render();
    try { if (F.picked) await call('pickFabrics', { orderId: o.id, ids: F.picked }); await call('bookFabricVisit', { orderId: o.id, day, slot }); F.picked = null; } catch (e) { F.err = String((e && e.message) || e); }
    F.busy = false; render();
  },
  reasPick: (el) => { S.reas.pick = el.dataset.val === 'cancel' ? 'cancel' : S.reas.choices.find((x) => x.tailorUid === el.dataset.val) || null; render(); },
  reasGo: async () => {
    const A = S.reas; const o = S.order;
    A.busy = true; render();
    try { await call('chooseReassign', { orderId: o.id, choice: A.pick }); go(A.pick === 'cancel' ? '#/orders' : `#/booked/${o.id}`); } catch (e) { A.busy = false; render(); }
  },
  stitchDesign: () => {
    const d = S.dz;
    if (!d) return;
    const photos = (d.photos || []).filter(Boolean);
    S.draft = { sel: { styleId: d.styleId, designs: {}, addOns: [], qty: 1, designId: d.id }, design: { id: d.id, title: d.title, fee: d.fee, designerName: d.designerName, designerUid: d.designerUid, styleId: d.styleId, photos } };
    S.match = null; saveDraft(); go('#/design');
  },
  dzPick: (el) => { S.dzPick = el.dataset.val; render(); },
  dzSend: () => { const d = S.dz; const q = d && (designQuotes(d, cityId()).find((x) => x.key === S.dzPick) || designQuotes(d, cityId())[0]); if (q) go(`#/dzreq/${encodeURIComponent(d.id)}/${encodeURIComponent(q.key)}`); },
  dzAsk: async () => {
    const d = S.dz;
    if (!d) return;
    if (!S.user) { S.dzWantLogin = true; render(); return; }
    S.dzBusy = true; S.dzErr = ''; render();
    try { await call('askDesignPrice', { designId: d.id, cityId: cityId() }); S.dzAsked = d.id; } catch (e) { const k = String((e && e.message) || e); S.dzErr = t(`dquote.problem.${k}`, { defaultValue: k }); }
    S.dzBusy = false; render();
  },
  dzSrc: (el) => { S.dzr.fabricSource = el.dataset.val === 'own' ? 'own' : 'laaras'; render(); },
  dzReqSend: async () => {
    const R = S.dzr; const d = S.dz;
    if (!R || !d || R.busy || R.text.trim().length < 5) return;
    R.busy = true; R.err = ''; render();
    try {
      const r = await call('requestDesignOrder', { ...refArgs(), designId: d.id, cityId: cityId(), quoteKey: R.key, description: R.text.trim(), fabricSource: R.fabricSource });
      S.dzr = null;
      history.replaceState(null, '', location.pathname + location.search); // Back must not send the order again
      go(`#/quote/${r.quoteId}`);
      return;
    } catch (e) { const k = String((e && e.message) || e); R.err = t(`dquote.problem.${k}`, { defaultValue: k }); }
    R.busy = false; render();
  },
  noop: () => {},
  fabricSrc: (el) => { S.book.fabricSource = el.dataset.val; render(); },
  payOrder: () => openPayment({ orderId: S.order.id, quoteId: null, offerUid: null }),
  cqGarment: (el) => { S.cq.garment = el.dataset.val; render(); },
  cqOcc: (el) => { S.cq.occasion = S.cq.occasion === el.dataset.val ? null : el.dataset.val; render(); },
  cqLevel: (el) => { S.cq.level = S.cq.level === el.dataset.val ? null : el.dataset.val; render(); },
  cqHw: (el) => { const h = S.cq.handwork; S.cq.handwork = h.includes(el.dataset.val) ? h.filter((x) => x !== el.dataset.val) : [...h, el.dataset.val]; render(); },
  cqRm: (el) => { S.cq.files.splice(Number(el.dataset.val), 1); render(); },
  cqSend: () => sendCustomQuote(),
  cqAnother: () => { S.cq = freshCq(); render(); },
  qPick: (el) => { S.qPick = el.dataset.val; render(); },
  qPay: () => {
    const q = S.quote;
    const options = q.designerUid ? [{ key: 'studio', offerUid: null }] : quoteOptions(q);
    const chosen = options.find((o) => o.key === S.qPick) || options[0];
    if (chosen) openPayment({ orderId: null, quoteId: q.id, offerUid: chosen.offerUid || null });
  },
  qpkEdit: () => { const x = S.quote.pickup; S.qpk.edit = true; Object.assign(S.book, { method: x.method, day: x.day, slot: x.slot, addr: { ...S.book.addr, ...x.address } }); render(); },
  qpkSave: () => saveQuotePickup(),
  qDecline: async () => { try { await call('declineQuote', { quoteId: S.quote.id }); } catch (e) { /* stays */ } },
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
  waUpd: () => saveMe({ waUpdates: !(S.me && S.me.waUpdates === true), waUpdatesAt: Date.now(), waUpdatesSource: 'profile', waUpdatesText: WA_CONSENT_VERSION }),
  waOpt: () => saveMe({ waOptIn: !(S.me && S.me.waOptIn), waOptInSource: 'web' }),
  logout: async () => { await signOut(auth).catch(() => {}); S.user = null; S.orders = null; S.me = null; S.meas = null; S.req = null; S.otp = { phone: '', sent: null, code: '', msg: '', busy: false }; onRoute(); },
};
async function placeBooking() {
  const c = cityNow();
  const B = S.book;
  const st = bookState(c);
  if (st.missing.length) { B.tried = true; B.err = ''; render(); return; }
  if (B.busy) return; // a second tap while the first is still sending
  if (!S.draft.bookKey) { S.draft.bookKey = newBookKey(); saveDraft(); }
  B.busy = true; B.err = ''; render();
  try {
    const a = B.addr;
    await setDoc(doc(db, 'users', S.user.uid), { name: a.name.trim(), address: a.line1.trim(), landmark: a.landmark.trim(), area: a.area.trim(), pincode: a.pincode.trim(), cityId: c.id }, { merge: true }).catch(() => {});
    S.me = { ...(S.me || {}), name: a.name.trim(), address: a.line1.trim(), landmark: a.landmark.trim(), area: a.area.trim(), pincode: a.pincode.trim() };
    const style = findStyle(S.draft.sel.styleId);
    const isAlteration = style.group === 'alteration';
    const r = await call('bookOrder', { ...refArgs(),
      waConsent: waUpdOn(), waConsentSource: 'website',
      address: a, sel: S.draft.sel, option: S.draft.option, measureMethod: st.method, pickupDay: st.day, pickupSlot: st.slot,
      measurementProfileId: st.method === 'saved' ? (S.profiles[0] && S.profiles[0].id) || null : null,
      trialWanted: isAlteration ? true : B.trial, autoMoveOk: B.autoMove, geo: (S.draft.geoExact && S.draft.geo) || null, geoExact: !!S.draft.geoExact, fabric: S.draft.fabric || null, needBy: S.draft.needBy || null,
      bookKey: S.draft.bookKey,
      ...(S.draft.sel.designId ? { fabricSource: B.fabricSource === 'own' ? 'own' : 'laaras' } : {}),
    });
    const wasDesign = !!S.draft.sel.designId;
    S.draft = {}; saveDraft(); B.busy = false; B.tried = false;
    history.replaceState(null, '', location.pathname + location.search); // Back must not land on the confirm screen again
    go(wasDesign ? `#/order/${r.orderId}` : `#/booked/${r.orderId}`); // a design order opens with its Pay advance button, as in the app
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
  if (path === 'dzr.text') { if (S.dzr) S.dzr.text = v; const b = root.querySelector('[data-act="dzReqSend"]'); if (b && S.dzr) b.disabled = S.dzr.busy || v.trim().length < 5; return; }
  if (path === 'ofx.text') { S.ofx.issue.text = v; const b = root.querySelector('[data-act="ofxIssueSend"]'); if (b) b.disabled = S.ofx.busy || v.trim().length < 10; return; }
  if (path.startsWith('cq.')) {
    const k = path.slice(3);
    if (k === 'budget') { v = v.replace(/\D/g, '').slice(0, 7); if (el.value !== v) el.value = v; }
    S.cq[k] = v; if (k === 'event') render(); return;
  }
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
root.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (e.target.id === 'ofxFile') { if (file && S.ofx.issue.files.length < 4) { S.ofx.issue.files.push({ file, url: URL.createObjectURL(file) }); render(); } return; }
  if (e.target.id !== 'cqFile') return;
  if (file && S.cq.files.length < 4) { S.cq.files.push({ file, url: URL.createObjectURL(file) }); render(); }
});
root.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'otpPhone') { e.preventDefault(); sendOtp(false); }
  if (e.target.id === 'otpCode') { e.preventDefault(); verifyOtp(); }
  if (e.target.id === 'chatText') { e.preventDefault(); ACT.chatSend(); }
});

// ---------- start ----------
// The public pages (site/ui.js) show "Hi NAME · My account" instead of "Customer login" while someone is signed in here.
const SIGNED = 'laaraSignedIn';
function markSignedIn() {
  try {
    if (S.user) localStorage.setItem(SIGNED, JSON.stringify({ name: String((S.me && S.me.name) || '').trim().split(/\s+/)[0].slice(0, 20), phone: S.user.phone || '' }));
    else localStorage.removeItem(SIGNED);
  } catch (e) { /* private mode */ }
}
let started = false;
onAuthStateChanged(auth, (u) => {
  if (u && ['designs', 'dz'].includes(S.route.page) && (S.designsErr || S.dz === null)) { S.designsErr = false; onRoute(); } // first try ran before sign-in
  if (!u) { signInAnonymously(auth).catch(() => {}); S.user = null; markSignedIn(); if (!started) { started = true; onRoute(); } return; }
  const wasUser = S.user && S.user.uid;
  S.user = u.isAnonymous ? null : { uid: u.uid, phone: u.phoneNumber ? u.phoneNumber.replace(/^\+91/, '+91 ') : (S.otp.phone ? `+91 ${S.otp.phone}` : '') };
  markSignedIn();
  if (!S.cities) loadCities();
  if (S.user && (!S.me || wasUser !== S.user.uid)) { S.me = null; loadMe(); }
  if (!started || (S.user && S.user.uid) !== wasUser) { started = true; onRoute(); }
});
