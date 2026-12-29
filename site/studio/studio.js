// Laara's Studio counter (14 Dec 2026): the Studio Manager (or Laara's Admin) signs in with OTP and issues
// GST tax invoices and advance receipts for walk-ins. Bills are numbered and saved by the app's server
// (callables issueCounterBill / issueCounterReceipt / counterBills / invoicePdf in laarasclothing-app), so they
// share the app's GST register and invoice series. The tax shown here is a preview; the server's figures are final.
import { initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, onAuthStateChanged, signOut, getFunctions, httpsCallable } from './fb.js';
import { firebaseConfig, REGION, CITIES } from './config.js';
import JsBarcode from './barcode.js';

const $ = (id) => document.getElementById(id);
const show = (id, on = true) => { $(id).hidden = !on; };
const money = (n) => '₹' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const digits = (s) => String(s || '').replace(/\D/g, '');

if (!firebaseConfig.apiKey || !firebaseConfig.appId) { show('setup'); throw new Error('config'); }
const app = initializeApp(Object.fromEntries(Object.entries(firebaseConfig).filter(([, v]) => v)));
const auth = getAuth(app);
auth.languageCode = 'en';
const fns = getFunctions(app, REGION);
const call = (name, data) => httpsCallable(fns, name)(data).then((r) => r.data);

// ---------- sign in ----------
let confirmation = null;
let staff = null; // { role, cityId, name }
let verifier = null;
const loginMsg = (t, ok = false) => { $('login-msg').textContent = t; $('login-msg').className = ok ? 'msg ok' : 'msg'; };

$('send').onclick = async () => {
  const d = digits($('phone').value).slice(-10);
  if (!/^[6-9]\d{9}$/.test(d)) return loginMsg('Enter the 10-digit mobile number (it starts with 6, 7, 8 or 9).');
  loginMsg('Sending OTP…', true);
  try {
    verifier = verifier || new RecaptchaVerifier(auth, 'recaptcha', { size: 'invisible' });
    confirmation = await signInWithPhoneNumber(auth, `+91${d}`, verifier);
    $('otp-to').textContent = `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
    show('step-phone', false); show('step-otp'); $('otp').focus(); loginMsg('');
  } catch (e) {
    // A failed attempt leaves the reCAPTCHA used up: make a fresh one for the next try.
    try { verifier?.clear(); } catch {}
    verifier = null; $('recaptcha').innerHTML = '';
    if (e.code === 'auth/network-request-failed') return loginMsg('Could not reach Google to send the OTP. Check the internet, turn off any ad-blocker for this page, and tap Send OTP again.');
    loginMsg(e.code === 'auth/too-many-requests' ? 'Too many tries from this number. Wait a while and try again.' : `Could not send the OTP (${e.code || e.message}).`);
  }
};
$('back').onclick = () => { show('step-otp', false); show('step-phone'); loginMsg(''); };
$('verify').onclick = async () => {
  const code = digits($('otp').value);
  if (code.length !== 6) return loginMsg('Enter the 6-digit OTP from the SMS.');
  loginMsg('Checking…', true);
  try { await confirmation.confirm(code); } catch (e) { loginMsg(e.code === 'auth/invalid-verification-code' ? 'That OTP is wrong. Check the SMS and type it again.' : `Sign-in failed (${e.code || e.message}).`); }
};
$('out').onclick = () => { try { verifier?.clear(); } catch {} verifier = null; $('recaptcha').innerHTML = ''; signOut(auth).finally(() => location.assign('/')); };

onAuthStateChanged(auth, async (user) => {
  staff = null;
  if (!user) { show('app', false); show('out', false); $('who').textContent = ''; show('login'); show('step-phone'); show('step-otp', false); return; }
  try {
    const s = await call('staffSignIn', {});
    if (!s.role) { loginMsg("This number is not on Laara's staff list. Ask Laara's Admin to add it in the app (Admin › Laara's staff)."); await signOut(auth); return; }
    await user.getIdToken(true); // pick up the Studio Manager claim given at first sign-in
    staff = s;
    $('who').textContent = s.role === 'admin' ? "Laara's Admin" : `${s.name || 'Studio Manager'} · Studio Manager`;
    show('login', false); show('out'); show('app');
    setupCity(); await loadStock(); resetBill(); resetReceipt();
  } catch (e) {
    // Never leave a blank page: show the sign-in card with the reason and a way to start again.
    show('app', false); show('login'); show('step-phone', false); show('step-otp', false); show('out');
    loginMsg(`Signed in, but could not reach Laara's server to check your staff access (${e.code || ''} ${e.message}). Check the internet, turn off any ad-blocker for this page, then reload. Or tap Sign out (top right) and sign in again.`);
  }
});

function setupCity() {
  const sel = $('city');
  sel.innerHTML = CITIES.map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  if (staff.role === 'admin') { show('city-pick', CITIES.length > 1); } else { sel.value = staff.cityId; show('city-pick', false); }
}
const cityId = () => (staff?.role === 'admin' ? $('city').value : staff?.cityId);
$('city').onchange = async () => { await loadStock(); resetBill(); };

// ---------- stock list (used by the bill and the Stock tab) ----------
let stock = [];
async function loadStock() {
  try { stock = await call('stockItems', { cityId: cityId() }); } catch { stock = []; }
  document.querySelectorAll('#items .item').forEach((el) => el._fillStock && el._fillStock());
  if (!$('tab-stock').hidden) drawStock();
}
const unitOf = (k) => (k === 'fabric' ? 'm' : 'pcs');
const qtyText = (it) => `${Number(it.qty || 0)} ${it.unit || unitOf(it.kind)}`;

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  ['bill', 'receipt', 'list', 'stock'].forEach((t) => show(`tab-${t}`, t === b.dataset.tab));
  if (b.dataset.tab === 'list') loadList();
  if (b.dataset.tab === 'stock') loadStock().then(drawStock);
}));

// ---------- items + preview (same rules as shared/billing.js counterItemTax; CA to confirm rates) ----------
const KINDS = { stitching: 'Stitching', alteration: 'Alteration', garment: 'Ready-made garment', fabric: 'Fabric', other: 'Other item' };
const DEFAULT_CODE = { stitching: '998822', alteration: '998822', garment: '6204', fabric: '5208', other: '' };
function previewRate(kind, unit, rate) {
  if (kind === 'stitching' || kind === 'alteration' || kind === 'fabric') return 5;
  if (kind === 'garment') return (unit * 100) / 105 <= 2500 ? 5 : 18;
  return Number(rate) || 0;
}
function split(price, rate) {
  const half = r2((price * (rate / 2)) / (100 + rate));
  return { price: r2(price), taxable: r2(price - 2 * half), cgst: half, sgst: half };
}

function itemRow() {
  const el = document.createElement('div');
  el.className = 'item';
  el.innerHTML = `
    <label>Type<select class="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label class="desc">Description<input class="d" maxlength="80" placeholder="e.g. Blouse stitching, Anarkali kurti"></label>
    <label>HSN / SAC<input class="code" inputmode="numeric" maxlength="8"></label>
    <label class="gstbox">GST %<select class="r"><option value="">–</option><option>0</option><option>5</option><option>18</option><option>40</option></select></label>
    <label>Qty<input class="q" inputmode="decimal" value="1"></label>
    <label>Price per piece ₹<input class="p" inputmode="decimal"></label>
    <div class="amt">₹0<div class="rate"></div></div>
    <button class="del" title="Remove item" aria-label="Remove item">×</button>
    <label class="stockpick" hidden>From stock <span class="mut">(stock goes down when the bill is issued)</span><select class="sid"></select></label>`;
  const kind = el.querySelector('.kind');
  const code = el.querySelector('.code');
  const sync = () => {
    const k = kind.value;
    code.value = k === 'stitching' || k === 'alteration' ? '998822' : (code.dataset.kind !== k ? DEFAULT_CODE[k] : code.value);
    code.readOnly = k === 'stitching' || k === 'alteration';
    code.dataset.kind = k;
    el.querySelector('.gstbox').style.visibility = k === 'other' ? 'visible' : 'hidden';
    refresh();
  };
  const sid = el.querySelector('.sid');
  el._fillStock = () => {
    const k = kind.value;
    const keep = sid.value;
    const list = stock.filter((x) => x.kind === k && x.active !== false);
    sid.innerHTML = `<option value="">Not from stock (type it in)</option>` + list.map((x) => `<option value="${x.id}">${esc(x.name)}${x.size ? ' · ' + esc(x.size) : ''}${x.colour ? ' · ' + esc(x.colour) : ''}${x.sku ? ' · ' + esc(x.sku) : ''} · ${money(x.price)} · ${qtyText(x)} left</option>`).join('');
    sid.value = list.some((x) => x.id === keep) ? keep : '';
    el.querySelector('.stockpick').hidden = !(k === 'garment' || k === 'fabric') || !list.length;
  };
  sid.onchange = () => {
    const x = stock.find((y) => y.id === sid.value);
    el.querySelector('.d').readOnly = !!x;
    if (x) {
      el.querySelector('.d').value = [x.name, x.size, x.colour].filter(Boolean).join(' ').slice(0, 80);
      if (x.hsn) code.value = x.hsn;
      el.querySelector('.p').value = x.price;
    }
    refresh();
  };
  kind.onchange = () => { sid.value = ''; el.querySelector('.d').readOnly = false; sync(); el._fillStock(); };
  el.querySelectorAll('input,select').forEach((i) => i.addEventListener('input', refresh));
  el.querySelector('.del').onclick = () => { if ($('items').children.length > 1) { el.remove(); refresh(); } };
  $('items').appendChild(el);
  sync();
  el._fillStock();
}
$('add-item').onclick = () => itemRow();

function readItems() {
  return [...$('items').children].map((el) => ({
    kind: el.querySelector('.kind').value, desc: el.querySelector('.d').value.trim(), code: digits(el.querySelector('.code').value),
    rate: el.querySelector('.r').value === '' ? null : Number(el.querySelector('.r').value),
    qty: Number(el.querySelector('.q').value.replace(/[^\d.]/g, '')) || 0, stockId: el.querySelector('.sid').value || null, price: Number(el.querySelector('.p').value.replace(/[^\d.]/g, '')) || 0, el,
  }));
}

function refresh() {
  const items = readItems();
  const byRate = {};
  let total = 0;
  for (const it of items) {
    const rate = previewRate(it.kind, it.price, it.rate);
    const s = split(it.price * it.qty, rate);
    it.el.querySelector('.amt').firstChild.textContent = money(s.price);
    it.el.querySelector('.rate').textContent = it.price ? `GST ${rate}%` : '';
    byRate[rate] = byRate[rate] || { taxable: 0, cgst: 0, sgst: 0, price: 0 };
    for (const f of ['taxable', 'cgst', 'sgst', 'price']) byRate[rate][f] = r2(byRate[rate][f] + s[f]);
    total = r2(total + s.price);
  }
  const rows = Object.entries(byRate).filter(([, v]) => v.price).sort((a, b) => a[0] - b[0]);
  const sum = rows.reduce((t, [, v]) => ({ taxable: r2(t.taxable + v.taxable), gst: r2(t.gst + v.cgst + v.sgst) }), { taxable: 0, gst: 0 });
  $('taxsum').innerHTML = `<tr><th>GST</th><th>Taxable ₹</th><th>CGST ₹</th><th>SGST ₹</th><th>Total ₹</th></tr>` +
    rows.map(([r, v]) => `<tr><td>${r}%</td><td>${v.taxable.toFixed(2)}</td><td>${v.cgst.toFixed(2)}</td><td>${v.sgst.toFixed(2)}</td><td>${v.price.toFixed(2)}</td></tr>`).join('') +
    `<tr class="tot"><td>Bill total</td><td>${sum.taxable.toFixed(2)}</td><td colspan="2">GST ${sum.gst.toFixed(2)}</td><td>${total.toFixed(2)}</td></tr>`;
  const adv = Number($('b-adv').value.replace(/[^\d.]/g, '')) || 0;
  $('b-due').textContent = money(Math.max(0, total - adv));
  return total;
}
['b-adv'].forEach((id) => $(id).addEventListener('input', refresh));

function resetBill() {
  $('items').innerHTML = '';
  ['b-name', 'b-phone', 'b-address', 'b-gstin', 'b-adv', 'b-advref', 'b-ref'].forEach((id) => ($(id).value = ''));
  $('b-waok').checked = false;
  $('b-state').value = 'Haryana';
  document.querySelectorAll('input[name=b-pay]').forEach((r) => (r.checked = false));
  $('b-msg').textContent = '';
  itemRow();
}

// Tell the manager exactly what is missing (no greyed-out buttons, Lalit 14 Dec 2026).
const PROBLEM = {
  items: 'Add at least one item.', name: "Write the customer's name.", phone: 'The mobile number should be 10 digits.',
  gstin: 'The GSTIN is not in the right format (15 characters).', otherState: 'This GSTIN is from another state. Ask Laara\'s Admin before billing it.',
  address: 'Write the customer\'s address: it is needed for a bill of ₹50,000 or more, or a customer with GSTIN.',
  payBy: 'Choose how the customer paid: Cash, UPI or Card.', advance: 'The advance cannot be more than the bill total.',
};
function problemText(codes, items) {
  return codes.map((c) => {
    const m = c.match(/^(kind|desc|qty|price|code|stock)(\d+)$/);
    if (m) {
      const n = Number(m[2]) + 1;
      return { kind: `Item ${n}: choose its type.`, desc: `Item ${n}: write what it is.`, qty: `Item ${n}: quantity should be 1 to 999 (fabric in metres, e.g. 2.5).`,
        stock: (() => { const st = stock.find((x) => x.id === items[n - 1]?.stockId); return `Item ${n}: not enough in stock${st ? ` (${qtyText(st)} left)` : ''}. Add it with "Stock in" on the Stock tab, or choose "Not from stock".`; })(),
        price: `Item ${n}: write the price per piece.`, code: `Item ${n}: an "Other item" needs its HSN code (4, 6 or 8 digits) and GST %.` }[m[1]];
    }
    return PROBLEM[c] || c;
  }).join('\n');
}
function localProblems(b) {
  const out = [];
  if (!b.items.length) out.push('items');
  b.items.forEach((it, i) => {
    if (!it.desc) out.push(`desc${i}`);
    if (!(it.kind === 'fabric' ? it.qty >= 0.1 && it.qty <= 999 && r2(it.qty) === it.qty : Number.isInteger(it.qty) && it.qty >= 1 && it.qty <= 999)) out.push(`qty${i}`);
    const st = it.stockId && stock.find((x) => x.id === it.stockId);
    const want = b.items.filter((y) => y.stockId && y.stockId === it.stockId).reduce((t, y) => r2(t + y.qty), 0);
    if (st && want > Number(st.qty || 0)) out.push(`stock${i}`);
    if (!(it.price > 0)) out.push(`price${i}`);
    if (it.kind === 'other' && (!/^\d{4}(\d{2}){0,2}$/.test(it.code) || it.rate == null)) out.push(`code${i}`);
  });
  if (!b.customer.name) out.push('name');
  if (b.customer.phone && !/^[6-9]\d{9}$/.test(b.customer.phone)) out.push('phone');
  if (b.customer.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(b.customer.gstin)) out.push('gstin');
  if (!b.payBy) out.push('payBy');
  return out;
}

$('b-issue').onclick = () => {
  const items = readItems();
  const total = refresh();
  const b = {
    cityId: cityId(),
    items: items.map(({ kind, desc, code, rate, qty, price, stockId }) => ({ kind, desc, code, rate, qty, price, ...(stockId ? { stockId } : {}) })),
    customer: { name: $('b-name').value.trim(), phone: digits($('b-phone').value).slice(-10), address: $('b-address').value.trim(), state: $('b-state').value.trim(), gstin: $('b-gstin').value.trim().toUpperCase() },
    payBy: document.querySelector('input[name=b-pay]:checked')?.value || '',
    upiRef: $('b-ref').value.trim(), advance: Number($('b-adv').value.replace(/[^\d.]/g, '')) || 0, advanceRef: $('b-advref').value.trim(),
    waConsent: $('b-waok').checked, // Lalit, 29 Dec 2026: WhatsApp only with the customer's yes
  };
  const p = localProblems(b);
  if (b.advance > total) p.push('advance');
  if ((b.customer.gstin || total >= 50000) && !b.customer.address) { p.push('address'); $('b-more').open = true; }
  if (p.length) { $('b-msg').className = 'msg'; $('b-msg').textContent = problemText(p, items); return; }
  $('b-msg').textContent = '';
  confirmModal('Issue this tax invoice?',
    `<p><b>${esc(b.customer.name)}</b> · ${items.length} item${items.length > 1 ? 's' : ''} · total <b>${money(total)}</b>${b.advance ? `, advance ${money(b.advance)}, collect <b>${money(total - b.advance)}</b>` : ''} by ${b.payBy.toUpperCase()}.</p><p class="mut">An issued invoice can't be edited. A mistake is corrected with a credit note by Laara's Admin.</p>`,
    'Yes, issue invoice', async () => {
      const res = await call('issueCounterBill', b);
      done(res, { ...b.customer, waOk: b.waConsent }, 'Tax invoice issued');
      await loadStock();
      resetBill();
    }, 'b-msg');
};

// ---------- receipt voucher ----------
function resetReceipt() {
  ['r-name', 'r-phone', 'r-for', 'r-amt', 'r-ref'].forEach((id) => ($(id).value = ''));
  $('r-waok').checked = false;
  $('r-kind').value = '';
  document.querySelectorAll('input[name=r-pay]').forEach((r) => (r.checked = false));
  $('r-msg').textContent = '';
}
$('r-issue').onclick = () => {
  const d = {
    cityId: cityId(), amount: Number($('r-amt').value.replace(/[^\d.]/g, '')) || 0, goods: $('r-kind').value === 'goods', forWhat: $('r-for').value.trim(),
    customer: { name: $('r-name').value.trim(), phone: digits($('r-phone').value).slice(-10) },
    payBy: document.querySelector('input[name=r-pay]:checked')?.value || '', upiRef: $('r-ref').value.trim(),
    waConsent: $('r-waok').checked,
  };
  const miss = [];
  if (!d.customer.name) miss.push("Write the customer's name.");
  if (d.customer.phone && !/^[6-9]\d{9}$/.test(d.customer.phone)) miss.push('The mobile number should be 10 digits.');
  if (!$('r-kind').value) miss.push('Choose what the advance is for.');
  if (!(d.amount > 0)) miss.push('Write the advance amount.');
  if (!d.payBy) miss.push('Choose how the customer paid: Cash, UPI or Card.');
  if (miss.length) { $('r-msg').className = 'msg'; $('r-msg').textContent = miss.join('\n'); return; }
  confirmModal('Issue this receipt voucher?', `<p><b>${esc(d.customer.name)}</b> · advance <b>${money(d.amount)}</b> by ${d.payBy.toUpperCase()} · ${d.goods ? 'goods (no GST now)' : 'stitching (GST 5% included)'}.</p>`,
    'Yes, issue receipt', async () => {
      const res = await call('issueCounterReceipt', d);
      done(res, { ...d.customer, waOk: d.waConsent }, 'Receipt voucher issued');
      resetReceipt();
    }, 'r-msg');
};

// ---------- modal, PDF, WhatsApp ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function modal(title, body, actions) {
  $('m-title').textContent = title; $('m-body').innerHTML = body; $('m-actions').innerHTML = '';
  for (const [label, cls, fn] of actions) { const b = document.createElement('button'); b.className = `btn ${cls}`; b.textContent = label; b.onclick = fn; $('m-actions').appendChild(b); }
  show('modal');
}
const close = () => show('modal', false);
function confirmModal(title, body, yes, fn, msgId) {
  modal(title, body, [['Cancel', 'ghost', close], [yes, '', async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Issuing…';
    try { await fn(); } catch (e) {
      close();
      const codes = String(e.message || '').split(',');
      $(msgId).className = 'msg';
      $(msgId).textContent = e.code === 'functions/permission-denied' ? 'You are not allowed to do this for this studio.' : e.code === 'functions/failed-precondition' ? problemText(codes, msgId === 'b-msg' ? readItems() : []) : `Could not save: ${e.message}`;
      if (msgId === 'b-msg' && codes.some((x) => x.startsWith('stock'))) loadStock();
    }
  }]]);
}
async function pdfUrl(id) { return (await call('invoicePdf', { invoiceId: id })).url; }
async function openPdf(id, btn) {
  const w = window.open('', '_blank');
  if (btn) btn.textContent = 'Opening…';
  try { const url = await pdfUrl(id); if (w) w.location = url; else location.href = url; } catch (e) { if (w) w.close(); alertMsg(`Could not open the PDF: ${e.message}`); }
  if (btn) btn.textContent = 'PDF';
}
async function sendWhatsApp(id, number, name, phone, total, btn) {
  if (!phone) return alertMsg('No mobile number on this bill. Open the PDF and share it from your phone instead.');
  const w = window.open('', '_blank');
  if (btn) btn.textContent = 'Preparing…';
  try {
    const url = await pdfUrl(id);
    const text = `Namaste ${name}, thank you for visiting Laara's Studio. Your bill ${number} for ${money(total)}: ${url}\nBook stitching online: www.laarasclothing.in`;
    const wa = `https://wa.me/${digits(phone)}?text=${encodeURIComponent(text)}`;
    if (w) w.location = wa; else location.href = wa;
  } catch (e) { if (w) w.close(); alertMsg(`Could not prepare the bill: ${e.message}`); }
  if (btn) btn.textContent = 'WhatsApp';
}
const alertMsg = (t) => modal('Note', `<p>${esc(t)}</p>`, [['OK', '', close]]);
function done(res, cu, title) {
  const phone = cu.phone ? `+91${cu.phone}` : null;
  const noWa = phone && !cu.waOk ? '<p class="mut">The customer did not agree to WhatsApp, so print the bill or show the PDF.</p>' : '';
  modal(title, `<p>No. <b>${esc(res.number)}</b> · ${money(res.total)}${res.balance != null && res.balance !== res.total ? ` · collected ${money(res.balance)}` : ''}</p>${noWa}`,
    [['Open PDF / print', 'ghost', (ev) => openPdf(res.id, ev.target)],
      ...(phone && cu.waOk ? [['Send on WhatsApp', 'gold', (ev) => sendWhatsApp(res.id, res.number, cu.name, phone, res.total, ev.target)]] : []),
      ['Done', '', close]]);
}

// ---------- list ----------
const ym = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
$('l-month').value = ym();
$('l-month').onchange = loadList;
async function loadList() {
  $('l-rows').innerHTML = '<p class="mut">Loading…</p>';
  try {
    const list = await call('counterBills', { cityId: cityId(), month: $('l-month').value || ym() });
    const today = new Date().toDateString();
    const t = { cash: 0, upi: 0, card: 0, n: 0 };
    for (const x of list) if (new Date(x.issuedAt).toDateString() === today && x.payBy) { t[x.payBy] = r2((t[x.payBy] || 0) + (x.balance ?? x.total)); t.n += 1; }
    $('l-today').innerHTML = `<b>Today</b>: ${t.n} document${t.n === 1 ? '' : 's'} · Cash ${money(t.cash)} · UPI ${money(t.upi)} · Card ${money(t.card)} · <b>Total ${money(t.cash + t.upi + t.card)}</b>`;
    $('l-rows').innerHTML = list.length ? '' : '<p class="mut">No counter bills this month yet.</p>';
    for (const x of list) {
      const el = document.createElement('div');
      el.className = 'row';
      const when = new Date(x.issuedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      el.innerHTML = `<div><div class="no">${esc(x.number)}</div><div class="mut">${when}${x.type === 'receipt' ? '<span class="tag">Advance</span>' : ''}${x.credited ? '<span class="tag">Credit note</span>' : ''}</div></div>
        <div class="nm">${esc(x.name)}<div class="mut">${esc((x.lines || []).map((l) => l.desc === 'advance' ? 'Advance' : l.desc).join(', ').slice(0, 70))}</div></div>
        <div class="t">${money(x.total)}</div><div class="mut">${(x.payBy || '').toUpperCase()}</div>
        <div class="acts"><button class="btn ghost">PDF</button>${x.phone && x.waConsent !== false ? '<button class="btn gold">WhatsApp</button>' : ''}</div>`;
      const [pdfBtn, waBtn] = el.querySelectorAll('.acts button');
      pdfBtn.onclick = () => openPdf(x.id, pdfBtn);
      if (waBtn) waBtn.onclick = () => sendWhatsApp(x.id, x.number, x.name, x.phone, x.total, waBtn);
      $('l-rows').appendChild(el);
    }
  } catch (e) { $('l-rows').innerHTML = `<p class="msg">Could not load the bills: ${esc(e.message)}</p>`; }
}


// ---------- Stock tab (14 Dec 2026) ----------
const REASONS = { count: 'Stock count difference', damaged: 'Damaged / defective', return: 'Customer return', used: 'Used in the Studio (e.g. for stitching)', other: 'Other (write why)' };
$('s-find').oninput = () => drawStock();
function drawStock() {
  const f = $('s-find').value.trim().toLowerCase();
  const list = stock.filter((x) => !f || [x.name, x.sku, x.size, x.colour].join(' ').toLowerCase().includes(f));
  const low = stock.filter((x) => x.low);
  $('s-low').hidden = !low.length;
  $('s-low').innerHTML = `<b>Running low (${low.length})</b>: ` + low.map((x) => `${esc(x.name)}${x.size ? ' ' + esc(x.size) : ''} — ${qtyText(x)}`).join(' · ');
  $('s-rows').innerHTML = list.length ? '' : `<p class="mut">${stock.length ? 'Nothing matches the search.' : 'No stock items yet. Tap "+ Add item" to add your first garment or fabric.'}</p>`;
  for (const x of list) {
    const el = document.createElement('div');
    el.className = 'srow';
    el.innerHTML = `<div><b>${esc(x.name)}</b>${x.active === false ? '<span class="tag">Hidden</span>' : ''}<div class="mut">${x.kind === 'fabric' ? 'Fabric' : 'Garment'}${x.size ? ' · ' + esc(x.size) : ''}${x.colour ? ' · ' + esc(x.colour) : ''}${x.sku ? ' · ' + esc(x.sku) : ''}</div></div>
      <div class="q ${x.low ? 'lowq' : ''}">${qtyText(x)}</div>
      <div>${money(x.price)}<div class="mut">sell / ${unitOf(x.kind)}</div></div>
      <div>${money(x.cost)}<div class="mut">cost / ${unitOf(x.kind)}</div></div>
      <div class="acts"><button class="btn gold">Stock in</button><button class="btn ghost">Correct</button><button class="btn ghost">Label</button><button class="btn ghost">Edit</button></div>`;
    const [inB, adjB, lbB, edB] = el.querySelectorAll('.acts button');
    lbB.onclick = () => labelForm(x);
    inB.onclick = () => moveForm(x, 'in');
    adjB.onclick = () => moveForm(x, 'adjust');
    edB.onclick = () => itemForm(x);
    $('s-rows').appendChild(el);
  }
}
$('s-add').onclick = () => itemForm(null);

const ITEM_PROBLEM = { name: 'Write the item name.', kind: 'Choose garment or fabric.', sku: 'The item code can have only letters, digits and - . / (3 to 30, no spaces).', skuTaken: 'Another item already has this barcode / code.', hsn: 'HSN should be 4, 6 or 8 digits (or leave it empty).',
  price: 'Write the selling price (GST included).', cost: 'The cost price should be a number.', minQty: 'The low-stock level should be a number.', kindInStock: 'This item has stock, so its type can\'t change.',
  qty: 'Write the quantity (garments in whole pieces, fabric in metres like 2.5; a correction can be minus).', reason: 'Choose the reason for the correction.', note: 'Write why you are correcting the stock.',
  short: 'You can\'t take out more than is in stock.', type: 'Choose stock in or correction.' };
const formMsg = (codes) => codes.map((c) => ITEM_PROBLEM[c] || c).join('\n');
const val = (id) => $(id).value.trim();
const num = (id) => (val(id) === '' ? '' : Number(val(id).replace(/[^\d.-]/g, '')));

function itemForm(x) {
  modal(x ? 'Edit stock item' : 'Add stock item', `<div class="mform">
    <label>Type *<select id="f-kind"><option value="garment">Ready-made garment (pieces)</option><option value="fabric">Fabric (metres)</option></select></label>
    <label>Name *<input id="f-name" maxlength="60" placeholder="e.g. Anarkali kurti, Cotton cambric"></label>
    <div class="grid2"><label>Size<input id="f-size" maxlength="15" placeholder="S, M, L, 38…"></label><label>Colour<input id="f-colour" maxlength="20"></label></div>
    <div class="grid2"><label>Barcode / item code <span class="mut">(leave empty and we make one; or scan the maker's barcode here)</span><input id="f-sku" maxlength="30" style="text-transform:uppercase"></label><label>HSN <span class="mut">(empty = 6204 garment, 5208 fabric)</span><input id="f-hsn" inputmode="numeric" maxlength="8"></label></div>
    <div class="grid2"><label>Selling price ₹ * <span class="mut">(GST included)</span><input id="f-price" inputmode="decimal"></label><label>Cost price ₹<input id="f-cost" inputmode="decimal"></label></div>
    <label>Warn me when stock is at or below<input id="f-min" inputmode="decimal" placeholder="e.g. 2"></label>
    ${x ? '<label><input type="checkbox" id="f-active" style="width:auto"> Show this item on bills</label>' : ''}
    <p id="f-msg" class="msg"></p></div>`, [['Cancel', 'ghost', close], [x ? 'Save' : 'Add item', '', async (ev) => {
    const item = { kind: $('f-kind').value, name: val('f-name'), size: val('f-size'), colour: val('f-colour'), sku: val('f-sku'), hsn: digits(val('f-hsn')),
      price: num('f-price'), cost: num('f-cost'), minQty: num('f-min'), active: x ? $('f-active').checked : true };
    const miss = [];
    if (!item.name) miss.push('name');
    if (!(item.price > 0)) miss.push('price');
    if (item.hsn && !/^\d{4}(\d{2}){0,2}$/.test(item.hsn)) miss.push('hsn');
    item.sku = item.sku.toUpperCase();
    if (item.sku && !/^[A-Z0-9][A-Z0-9\-./]{2,29}$/.test(item.sku)) miss.push('sku');
    if (miss.length) { $('f-msg').textContent = formMsg(miss); return; }
    ev.target.disabled = true; ev.target.textContent = 'Saving…';
    try {
      const res = await call('saveStockItem', { cityId: cityId(), id: x?.id || null, item });
      close(); await loadStock();
      if (!x) { const it = stock.find((y) => y.id === res.id); if (it) modal('Item added', `<p><b>${esc(it.name)}</b> · code <b>${esc(it.sku)}</b></p><p class="mut">Next: "Stock in" to add the quantity you have, then print its barcode labels.</p>`, [['Print labels', 'ghost', () => labelForm(it)], ['Stock in', 'gold', () => moveForm(it, 'in')], ['Done', '', close]]); }
    }
    catch (e) { ev.target.disabled = false; ev.target.textContent = x ? 'Save' : 'Add item'; $('f-msg').textContent = e.code === 'functions/failed-precondition' ? formMsg(String(e.message).split(',')) : `Could not save: ${e.message}`; }
  }]]);
  if (x) { $('f-kind').value = x.kind; $('f-name').value = x.name; $('f-size').value = x.size || ''; $('f-colour').value = x.colour || ''; $('f-sku').value = x.sku || '';
    $('f-hsn').value = x.hsn || ''; $('f-price').value = x.price; $('f-cost').value = x.cost || ''; $('f-min').value = x.minQty || ''; $('f-active').checked = x.active !== false; }
}

function moveForm(x, type) {
  const u = unitOf(x.kind);
  const body = type === 'in'
    ? `<div class="mform"><p><b>${esc(x.name)}</b> · now ${qtyText(x)}</p>
      <div class="grid2"><label>Quantity received (${u}) *<input id="v-qty" inputmode="decimal"></label><label>Cost price ₹ per ${u}<input id="v-cost" inputmode="decimal" value="${x.cost || ''}"></label></div>
      <div class="grid2"><label>Supplier<input id="v-sup" maxlength="60"></label><label>Supplier bill no.<input id="v-bill" maxlength="30"></label></div>
      <p class="mut">Keep the supplier's GST bill: Laara's claims input tax on it.</p><p id="v-msg" class="msg"></p></div>`
    : `<div class="mform"><p><b>${esc(x.name)}</b> · now ${qtyText(x)}</p>
      <label>Change (${u}) * <span class="mut">(minus to take out, e.g. -1; plus to add back)</span><input id="v-qty" inputmode="decimal"></label>
      <label>Reason *<select id="v-reason"><option value="">Choose…</option>${Object.entries(REASONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Note<input id="v-note" maxlength="120"></label><p id="v-msg" class="msg"></p></div>`;
  modal(type === 'in' ? 'Stock in' : 'Correct stock', body, [['Cancel', 'ghost', close], [type === 'in' ? 'Add to stock' : 'Save correction', '', async (ev) => {
    const d = { cityId: cityId(), itemId: x.id, type, qty: num('v-qty') };
    if (type === 'in') Object.assign(d, { cost: num('v-cost'), supplier: val('v-sup'), billNo: val('v-bill') });
    else Object.assign(d, { reason: $('v-reason').value, note: val('v-note') });
    const miss = [];
    const q = Number(d.qty);
    if (!q || (type === 'in' && q < 0) || (x.kind !== 'fabric' && !Number.isInteger(q))) miss.push('qty');
    if (type === 'adjust' && !d.reason) miss.push('reason');
    if (type === 'adjust' && d.reason === 'other' && !d.note) miss.push('note');
    if (type === 'adjust' && q < 0 && Number(x.qty || 0) + q < 0) miss.push('short');
    if (miss.length) { $('v-msg').textContent = formMsg(miss); return; }
    ev.target.disabled = true; ev.target.textContent = 'Saving…';
    try { await call('stockMove', d); close(); await loadStock(); }
    catch (e) { ev.target.disabled = false; ev.target.textContent = 'Try again'; $('v-msg').textContent = e.code === 'functions/failed-precondition' ? formMsg(String(e.message).split(',')) : `Could not save: ${e.message}`; }
  }]]);
}

// Monthly stock register (for the CA: opening, in, sold, corrections, closing, value at cost).
$('s-month').value = ym();
let lastReport = null;
$('s-rep').onclick = async () => {
  $('s-report').innerHTML = '<p class="mut">Loading…</p>'; $('s-csv').hidden = true;
  try {
    const r = await call('stockReport', { cityId: cityId(), month: $('s-month').value || ym() });
    lastReport = r;
    const f = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    $('s-report').innerHTML = r.rows.length ? `<table class="reg"><tr><th>Item</th><th>Unit</th><th>Opening</th><th>In</th><th>Sold</th><th>Corrected</th><th>Closing</th><th>Value at cost ₹</th></tr>` +
      r.rows.map((x) => `<tr><td>${esc(x.name)}${x.sku ? ' <span class="mut">' + esc(x.sku) + '</span>' : ''}</td><td>${x.unit}</td><td>${f(x.opening)}</td><td>${f(x.added)}</td><td>${f(x.sold)}</td><td>${f(x.adjusted)}</td><td>${f(x.closing)}</td><td>${f(x.value)}</td></tr>`).join('') +
      `<tr class="tot"><td colspan="7">Closing stock value</td><td>${f(r.value)}</td></tr></table>` : '<p class="mut">No stock items.</p>';
    $('s-csv').hidden = !r.rows.length;
  } catch (e) { $('s-report').innerHTML = `<p class="msg">Could not load the register: ${esc(e.message)}</p>`; }
};
$('s-csv').onclick = () => {
  if (!lastReport) return;
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Item', 'Code', 'Unit', 'Opening', 'In', 'Sold', 'Corrected', 'Closing', 'Value at cost'].map(q).join(',')]
    .concat(lastReport.rows.map((x) => [x.name, x.sku, x.unit, x.opening, x.added, x.sold, x.adjusted, x.closing, x.value].map(q).join(',')))
    .concat([['Closing stock value', '', '', '', '', '', '', '', lastReport.value].map(q).join(',')]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = `Laaras_stock_${cityId()}_${lastReport.month}.csv`;
  a.click();
};


// ---------- Barcodes (14 Dec 2026, Lalit: "Barcode on each inventory") ----------
// Labels are Code 128 of the item code, 50 x 25 mm, for a thermal label printer or A4 label sheets.
function barcodeSvg(code) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, code, { format: 'CODE128', width: 1.6, height: 38, fontSize: 12, margin: 0, displayValue: true });
  return svg.outerHTML;
}
function labelForm(x) {
  if (!x.sku) return alertMsg('This item has no code yet. Open Edit and save it once: a code is made for it.');
  const n = Math.max(1, Math.ceil(Number(x.qty) || 1));
  modal(`Labels · ${x.name}`, `<div class="mform"><div class="lblprev">${barcodeSvg(x.sku)}</div>
    <label>How many labels<input id="lb-n" inputmode="numeric" value="${x.kind === 'fabric' ? 1 : n}"></label>
    <p class="mut">${x.kind === 'fabric' ? 'For fabric, stick one label on the roll or bolt.' : 'One label per piece. Print on 50 × 25 mm labels.'}</p><p id="lb-msg" class="msg"></p></div>`,
  [['Cancel', 'ghost', close], ['Print', 'gold', () => {
    const k = Number(digits($('lb-n').value));
    if (!(k >= 1 && k <= 500)) { $('lb-msg').textContent = 'Write how many labels, 1 to 500.'; return; }
    close(); printLabels([{ it: x, n: k }]);
  }]]);
}
$('s-labels').onclick = () => {
  const list = stock.filter((x) => x.active !== false && x.sku && Number(x.qty) > 0).map((it) => ({ it, n: it.kind === 'fabric' ? 1 : Math.ceil(Number(it.qty)) }));
  if (!list.length) return alertMsg('No items in stock to label yet. Add items and use "Stock in" first.');
  printLabels(list);
};
function printLabels(list) {
  const w = window.open('', '_blank');
  if (!w) return alertMsg('Allow pop-ups for this page to print labels.');
  const one = (it) => `<div class="l"><div class="b">Laara's</div><div class="n">${esc(it.name)}${it.size ? ' · ' + esc(it.size) : ''}${it.colour ? ' · ' + esc(it.colour) : ''}</div>
    ${barcodeSvg(it.sku)}<div class="p">₹${Number(it.price).toLocaleString('en-IN')}${it.kind === 'fabric' ? ' / m' : ''} <small>incl. of all taxes</small></div></div>`;
  const body = list.map(({ it, n }) => Array.from({ length: n }, () => one(it)).join('')).join('');
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Labels</title><style>
    @page{size:50mm 25mm;margin:0}body{margin:0;font-family:Arial,sans-serif}
    .l{width:50mm;height:25mm;box-sizing:border-box;padding:1mm 2mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;page-break-after:always;overflow:hidden}
    .b{font-size:7pt;font-weight:700;color:#4A1942}.n{font-size:7pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46mm}
    svg{height:12mm;width:auto;max-width:46mm}.p{font-size:8pt;font-weight:700}.p small{font-weight:400;font-size:5.5pt}
    @media screen{body{display:flex;flex-wrap:wrap;gap:4mm;padding:4mm;background:#eee}.l{background:#fff;border:1px dashed #999}}
  </style></head><body>${body}<script>onload=()=>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}

// Scan on the bill: a USB / Bluetooth scanner types the code and presses Enter; the phone camera works in Chrome.
function addScanned(raw) {
  const code = String(raw || '').trim().toUpperCase();
  if (!code) return;
  const it = stock.find((x) => (x.sku || '').toUpperCase() === code);
  const msg = $('scan-msg');
  if (!it) { msg.className = 'msg'; msg.textContent = `No stock item has the code ${code}. Check the Stock tab, or add the item there first.`; return; }
  if (it.active === false) { msg.className = 'msg'; msg.textContent = `${it.name} is hidden from bills. Open it in the Stock tab and tick "Show this item on bills".`; return; }
  const rows = [...$('items').children];
  let el = rows.find((r) => r.querySelector('.sid').value === it.id);
  if (el) {
    const q = el.querySelector('.q');
    q.value = String(Number(q.value || 0) + 1);
  } else {
    el = rows.find((r) => !r.querySelector('.d').value.trim() && !r.querySelector('.p').value.trim());
    if (!el) { itemRow(); el = $('items').lastElementChild; }
    const k = el.querySelector('.kind');
    k.value = it.kind; k.onchange();
    el.querySelector('.sid').value = it.id; el.querySelector('.sid').onchange();
    el.querySelector('.q').value = '1';
  }
  refresh();
  msg.className = 'msg ok'; msg.textContent = `Added ${it.name}${it.size ? ' ' + it.size : ''} · ${qtyText(it)} in stock.`;
}
$('scan').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addScanned($('scan').value); $('scan').value = ''; } });

$('cam').onclick = async () => {
  if (!('BarcodeDetector' in window)) return alertMsg('Camera scanning works in Chrome on an Android phone. On this device use a USB / Bluetooth barcode scanner, or type the code.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { return alertMsg('Allow the camera for this page to scan barcodes.'); }
  const det = new window.BarcodeDetector({ formats: ['code_128', 'ean_13', 'ean_8', 'upc_a', 'code_39'] });
  let on = true;
  const stop = () => { on = false; stream.getTracks().forEach((t) => t.stop()); close(); };
  modal('Scan barcode', '<video id="camv" class="camv" playsinline muted></video><p class="mut">Hold the label steady in the frame.</p>', [['Close', 'ghost', stop]]);
  const v = $('camv'); v.srcObject = stream; await v.play().catch(() => {});
  const tick = async () => {
    if (!on) return;
    try { const [hit] = await det.detect(v); if (hit) { stop(); addScanned(hit.rawValue); return; } } catch {}
    setTimeout(tick, 250);
  };
  tick();
};
