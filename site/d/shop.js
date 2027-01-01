// Fashion designer's own Laara's shop page: laarasclothing.in/d/<username> (screens D10, D11, D12 on canvas page 7).
// Approved by Lalit 31 Dec 2026; built 1 Jan 2027 ("build1 and 2"). Data agreed with the app thread:
// - designerShops/{username}: public, written only by the server after Admin approves the name, photo and text
//   (uid, username, name, photoUrl|null, about, ratingAvg, ratingCount, ordersDone, status, showFirst, updatedAt).
//   The joining selfie is never here.
// - Designs: the designs collection with the same rules as the Designer collection (listedDesigns), "From ₹" stitch quote.
// - Reward link: {u, at} kept 30 days in localStorage 'laarasRefDesigner'; booking calls send refDesigner + refDesignerAt.
// - cityOpenAsk for visitors outside open cities (D11: look only), shopVisit once per page open.
import { initializeApp, getAuth, signInAnonymously, onAuthStateChanged, getFunctions, httpsCallable, getFirestore, doc, getDoc, collection, getDocs, query, where, limit } from '/book/fb.js';
import { firebaseConfig, REGION } from '/studio/config.js';
import { listedDesigns } from '/partners/lib/collections.js';
import { designFromQuote } from '/partners/lib/designQuotes.js';

const REF_KEY = 'laarasRefDesigner';
const REF_DAYS = 30;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const L = (en, hi) => `<span data-l="en">${en}</span><span data-l="hi">${hi}</span>`;
const hiNow = () => document.body.classList.contains('hi');

const username = decodeURIComponent((location.pathname.match(/^\/d\/([^/?#]+)/) || [])[1] || '').toLowerCase().trim();
const CITIES = Object.values(window.LAARAS_CITIES || {});
const LIVE = CITIES.filter((c) => c.status === 'live');
const liveNames = (k) => LIVE.map((c) => (c.name && (c.name[k] || c.name.en)) || c.id).join(', ') || 'Bhiwani';
const firstLiveId = (LIVE[0] || {}).id || 'bhiwani';

const S = { shop: undefined, designs: null, outside: false, asked: false, askErr: '', busy: false };
try { S.outside = localStorage.getItem('laarasOutsideCity') === '1'; } catch (e) {}

function keepRef(u) {
  if (!u) return;
  try {
    const old = JSON.parse(localStorage.getItem(REF_KEY) || 'null');
    const fresh = old && old.u === u && Date.now() - old.at < REF_DAYS * 864e5;
    if (!fresh) localStorage.setItem(REF_KEY, JSON.stringify({ u, at: Date.now() }));
  } catch (e) {}
}

function designCard(d) {
  const photo = (d.photos || []).filter(Boolean)[0];
  const img = photo ? `<img src="${esc(photo)}" alt="${esc(d.title)}" loading="lazy">` : `<img src="/img/styles/${esc(d.styleId)}.webp" alt="${esc(d.title)}" loading="lazy">`;
  const from = designFromQuote(d, firstLiveId);
  const price = from != null ? `<small>${L('From', 'शुरुआत')}</small><em class="pr">${rs(from)}</em>` : `<small>${L('Price on request', 'कीमत पूछें')}</small><em class="pr">&nbsp;</em>`;
  const body = `${img}<b>${esc(d.title)}</b>${price}`;
  return S.outside
    ? `<button type="button" class="ds-card" data-pic="${esc(photo || `/img/styles/${d.styleId}.webp`)}">${body}</button>`
    : `<a class="ds-card" href="/book/#/dz/${encodeURIComponent(d.id)}">${body}</a>`;
}

function notFound() {
  return `<div class="wrap ds-empty"><h1>${L('This designer page is not available', 'यह डिज़ाइनर पेज उपलब्ध नहीं है')}</h1>
    <p>${L('It may have moved, or it is not open yet.', 'शायद यह हट गया है, या अभी खुला नहीं है।')}</p>
    <p><a class="btn" href="/book/#/designs">${L('See all designer designs', 'सभी डिज़ाइनर डिज़ाइन देखें')}</a></p></div>`;
}

function render() {
  const root = $('shop');
  const sh = S.shop;
  if (sh === undefined) return;
  if (!sh) { root.innerHTML = notFound(); return; }
  const name = esc(sh.name || sh.username);
  const meta = [`@${esc(sh.username)}`, L('Fashion designer', 'फ़ैशन डिज़ाइनर')];
  if (sh.ratingCount > 0 && sh.ratingAvg) meta.push(`★ ${Number(sh.ratingAvg).toFixed(1)}`);
  if (sh.ordersDone > 0) meta.push(L(`${sh.ordersDone} orders`, `${sh.ordersDone} ऑर्डर`));
  const av = sh.photoUrl ? `<img src="${esc(sh.photoUrl)}" alt="${name}">` : esc((sh.name || sh.username || '?').trim().charAt(0).toUpperCase());
  const list = S.designs;
  const note = S.outside
    ? `<div class="ds-note"><b>${L(`We open in your city soon`, `आपके शहर में हम जल्द आ रहे हैं`)}</b>
        ${L(`Orders from home are open only in ${liveNames('en')} city for now. You can look at ${name}'s designs, and we'll send you one message when your city opens.`,
            `घर से ऑर्डर अभी सिर्फ़ ${liveNames('hi')} शहर में हैं। आप ${name} के डिज़ाइन देख सकते हैं, और आपका शहर खुलने पर हम आपको एक मैसेज भेजेंगे।`)}
        ${S.asked ? `<p class="ds-msg">${L('Thank you. We will tell you when your city opens.', 'धन्यवाद। आपका शहर खुलने पर हम बताएंगे।')}</p>`
          : `<form class="ds-form" id="askForm">
          <input id="askName" autocomplete="name" maxlength="60" placeholder="${hiNow() ? 'आपका नाम' : 'Your name'}" required>
          <input id="askPhone" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="${hiNow() ? '10 अंकों का मोबाइल नंबर' : '10-digit mobile number'}" required>
          <input id="askCity" maxlength="40" placeholder="${hiNow() ? 'आपका शहर' : 'Your city'}" required>
          <button type="submit" ${S.busy ? 'disabled' : ''}>${L('Tell me when my city opens', 'मेरा शहर खुलने पर बताएं')}</button>
          ${S.askErr ? `<p class="ds-msg" style="color:#b3261e">${S.askErr}</p>` : ''}
          <small>${L('We use your number only for this one message. See our <a href="/privacy.html">Privacy Policy</a>.', 'आपका नंबर सिर्फ़ इसी एक मैसेज के लिए। हमारी <a href="/privacy.html">प्राइवेसी पॉलिसी</a> देखें।')}</small></form>`}
        <p style="margin:10px 0 0"><a href="#" id="inCity">${L(`I live in ${liveNames('en')}`, `मैं ${liveNames('hi')} में रहती/रहता हूँ`)}</a></p></div>`
    : `<div class="ds-note"><b>${L(`Order from home in ${liveNames('en')} city`, `${liveNames('hi')} शहर में घर से ऑर्डर करें`)}</b>
        ${L('We come to your door for pickup and measurements, a trial, and delivery. Other cities will open soon.', 'हम पिकअप और नाप, ट्रायल और डिलीवरी के लिए आपके घर आते हैं। दूसरे शहर जल्द खुलेंगे।')}
        <a href="#" id="outCity">${L(`Not in ${liveNames('en')}?`, `${liveNames('hi')} में नहीं हैं?`)}</a></div>`;
  root.innerHTML = `
  <section class="ds-hero"><div class="wrap">
    <div class="ds-av">${av}</div>
    <div class="ds-id"><h1>${name}</h1><div class="ds-meta">${meta.join(' · ')}</div>${sh.about ? `<p class="ds-about">${esc(sh.about)}</p>` : ''}</div>
    <button class="ds-share" type="button" id="share">${L('Share', 'शेयर करें')}</button>
  </div></section>
  <main class="wrap">
    ${note}
    <h2 class="ds-h">${L('Designs', 'डिज़ाइन')} ${list && list.length ? `<span class="ds-n">${list.length}</span>` : ''}</h2>
    ${list == null ? `<p>${L('Loading…', 'लोड हो रहा है…')}</p>` : !list.length ? `<p>${L('New designs are coming soon.', 'नए डिज़ाइन जल्द आ रहे हैं।')}</p>` : `<div class="ds-grid">${list.map(designCard).join('')}</div>`}
    <p class="ds-fine">${L('Prices include stitching and the design fee. Fabric is yours.', 'कीमत में सिलाई और डिज़ाइन फ़ीस शामिल है। कपड़ा आपका।')}</p>
    <div class="ds-two">
      <div><h2 class="ds-h">${L('How it works', 'कैसे काम करता है')}</h2>
        <div class="ds-steps"><div><i>1</i>${L('Choose a design', 'डिज़ाइन चुनें')}</div><div><i>2</i>${L('We measure you at home', 'घर पर नाप')}</div><div><i>3</i>${L('Trial at home', 'घर पर ट्रायल')}</div><div><i>4</i>${L('Delivered', 'डिलीवरी')}</div></div></div>
      <div><h2 class="ds-h">${L('Want something different?', 'कुछ अलग चाहिए?')}</h2>
        <a class="ds-box" href="${S.outside ? '#' : '/book/#/custom'}" id="custom"><b>${L('Ask for a custom design', 'कस्टम डिज़ाइन पूछें')}</b>
        ${L(`Send photos and your budget. Laara's Studio works with ${name} and sends you one price.`, `फ़ोटो और बजट भेजें। Laara's स्टूडियो ${name} के साथ काम करके आपको एक कीमत भेजेगा।`)}</a></div>
    </div>
  </main>`;
  wire();
}

function toast(m) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => { t.style.display = 'none'; }, 1800); }
function setOutside(v) { S.outside = v; try { localStorage.setItem('laarasOutsideCity', v ? '1' : '0'); } catch (e) {} render(); }

function wire() {
  const sh = $('share');
  if (sh) sh.onclick = async () => {
    const url = `https://laarasclothing.in/d/${encodeURIComponent(S.shop.username)}`;
    const text = hiNow() ? `${S.shop.name} के डिज़ाइन Laara's पर देखें` : `See ${S.shop.name}'s designs on Laara's`;
    try { if (navigator.share) { await navigator.share({ title: S.shop.name, text, url }); return; } } catch (e) { return; }
    try { await navigator.clipboard.writeText(url); toast(hiNow() ? 'लिंक कॉपी हो गया' : 'Link copied'); } catch (e) { prompt('Link', url); }
  };
  const o = $('outCity'); if (o) o.onclick = (e) => { e.preventDefault(); setOutside(true); };
  const i = $('inCity'); if (i) i.onclick = (e) => { e.preventDefault(); setOutside(false); };
  const c = $('custom'); if (c && S.outside) c.onclick = (e) => { e.preventDefault(); toast(hiNow() ? 'आपके शहर में जल्द' : 'Coming soon in your city'); };
  document.querySelectorAll('[data-pic]').forEach((b) => { b.onclick = () => { $('lbImg').src = b.dataset.pic; $('lb').classList.add('show'); }; });
  const f = $('askForm');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const name = $('askName').value.trim(), phone = $('askPhone').value.replace(/\D/g, ''), city = $('askCity').value.trim();
    if (!name || !city) { S.askErr = L('Please fill in your name and city.', 'कृपया नाम और शहर भरें।'); render(); return; }
    if (!/^[6-9]\d{9}$/.test(phone)) { S.askErr = L('Please enter a 10-digit mobile number.', 'कृपया 10 अंकों का मोबाइल नंबर डालें।'); render(); return; }
    S.busy = true; S.askErr = ''; render();
    try { await call('cityOpenAsk', { name, phone, city, via: 'designerShop', username: S.shop.username }); S.asked = true; }
    catch (err) { S.askErr = L('Could not send. Please try again, or message us on WhatsApp.', 'भेज नहीं पाए। फिर से कोशिश करें, या WhatsApp करें।'); }
    S.busy = false; render();
  };
}
$('lbX').onclick = () => $('lb').classList.remove('show');
$('lb').onclick = (e) => { if (e.target.id === 'lb') $('lb').classList.remove('show'); };
document.getElementById('langBtn').addEventListener('click', () => render());

let call = async () => { throw new Error('not ready'); };
function orderDesigns(all, shop) {
  const mine = listedDesigns(all.filter((d) => d.designerUid === shop.uid), firstLiveId);
  const first = Array.isArray(shop.showFirst) ? shop.showFirst : [];
  const rank = (d) => { const i = first.indexOf(d.id); return i < 0 ? 1e6 : i; };
  return mine.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d) - rank(b.d) || a.i - b.i).map((x) => x.d);
}

async function load(db) {
  if (!username) { S.shop = null; render(); return; }
  try {
    const s = await getDoc(doc(db, 'designerShops', username));
    const sh = s.exists() ? s.data() : null;
    S.shop = sh && sh.status === 'live' ? { ...sh, username: sh.username || username } : null;
  } catch (e) { S.shop = null; }
  render();
  if (!S.shop) return;
  document.title = `${S.shop.name || S.shop.username} — Laara's Clothing by aRu`;
  keepRef(S.shop.username);
  call('shopVisit', { username: S.shop.username }).catch(() => {});
  try {
    const snap = await getDocs(query(collection(db, 'designs'), where('listed', '==', true), limit(300)));
    const ms = (v) => (v && v.toMillis ? v.toMillis() : v || 0);
    S.designs = orderDesigns(snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ms(d.data().createdAt), rightsAt: ms(d.data().rightsAt) })), S.shop);
  } catch (e) { S.designs = []; }
  render();
}

// Test hook: render without Firebase, e.g. LaarasShop.preview({name:'Aarti Label', username:'aartilabel', ...}, [designs]).
window.LaarasShop = { preview(shop, designs) { S.shop = shop; S.designs = designs ? orderDesigns(designs, shop) : null; render(); } };

if (!window.LAARAS_SHOP_PREVIEW) {
  try {
    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const db = getFirestore(app);
    const fns = getFunctions(app, REGION);
    call = (name, data) => httpsCallable(fns, name)(data).then((r) => r.data);
    let started = false;
    onAuthStateChanged(auth, (u) => {
      if (!u) { signInAnonymously(auth).catch(() => { if (!started) { started = true; load(db); } }); return; }
      if (!started) { started = true; load(db); }
    });
  } catch (e) { S.shop = null; render(); }
}
