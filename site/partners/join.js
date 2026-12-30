// Partner sign-up on the website: the same steps, wording, checks and server calls as the app's partner sign-up
// (screens 77–83 for tailors and designers, 60–63 for riders). Built 22 Dec 2026 for the app launch.
// - Wording: strings.js, copied from the app (scripts/sync-from-app.mjs). Rules: lib/, copied from the app's shared/.
// - Sign-in: WhatsApp code first (waOtpSend / waOtpVerify), SMS with reCAPTCHA when WhatsApp isn't possible.
// - Photos go to Firebase Storage partners/{uid}/{folder}/; the application goes to registerPartner / registerRider,
//   exactly as from the app, so the admin sees it in the same place and the partner can log in to the app afterwards.
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, onAuthStateChanged, signOut,
  getFunctions, httpsCallable, getStorage, ref as sref, uploadBytes, getDownloadURL,
} from './fb.js';
import { firebaseConfig, REGION } from '../studio/config.js';
import { STRINGS } from './strings.js';
import {
  TAILOR_TYPES, isUpi, isPan, needsPan, identityDone, isFirm, businessProblems, applicationProblems, skillsAllowed,
  SKILL_GROUPS, CONSTITUTIONS, COMPANY_TYPES, PARTNERS_MAX, usernameProblem,
} from './lib/partners.js';
import { riderSignUpProblems, GENDERS, MIN_RIDER_AGE, RIDER_VEHICLES } from './lib/riders.js';
import { namesMatch } from './lib/kyc.js';
import { pinOutsideCity, resolveCity } from './lib/city.js';
import { SECTIONS, orderableStyles } from './lib/catalogue.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const fns = getFunctions(app, REGION);
const storage = getStorage(app);
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;
const CITIES = window.LAARAS_CITIES || {};
const root = document.getElementById('app');

// ---------- wording ----------
const lang = () => (document.body.classList.contains('hi') ? 'hi' : 'en');
const dig = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function t(key, vars = {}) {
  let s = dig(STRINGS[lang()], key);
  if (typeof s !== 'string') s = dig(STRINGS.en, key);
  if (typeof s !== 'string') s = vars.defaultValue != null ? vars.defaultValue : key;
  return s.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] != null ? vars[k] : ''));
}
const has = (key) => typeof dig(STRINGS.en, key) === 'string';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cityName = (c) => (c ? (c.name && (c.name[lang()] || c.name.en)) || c.id : '');

// ---------- state ----------
const kind = new URLSearchParams(location.search).get('kind');
if (!['tailor', 'designer', 'rider'].includes(kind)) location.replace('/partners/');
const DRAFT_KEY = `laarasJoin:${kind}`;
const S = {
  page: 'login', user: null, d: {}, tried: false, busy: false, err: '',
  otp: { phone: '', sent: null, code: '', msg: '' },
  kyc: { loaded: false, started: false, manual: false, panRes: null, msg: '', busy: false },
  uname: null, locating: false, uploading: {},
};
function freshDraft(phone) {
  const cityId = (window.LAARAS_CITY && window.LAARAS_CITY.id) || null;
  return kind === 'rider'
    ? { type: 'rider', phone, cityId }
    : { kind, tailorType: undefined, autoAccept: kind === 'tailor', online: true, notify: 'whatsapp', weeklyLimit: 10, phone, cityId };
}
function loadDraft(uid, phone) {
  try { const x = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); if (x && x.uid === uid) return x.d; } catch (e) { /* none */ }
  return freshDraft(phone);
}
const saveDraft = () => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ uid: S.user && S.user.uid, d: S.d })); } catch (e) { /* private mode */ } };
function setPath(obj, path, val) {
  const ks = path.split('.');
  let o = obj;
  ks.slice(0, -1).forEach((k, i) => {
    if (o[k] == null || typeof o[k] !== 'object') o[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    o = o[k];
  });
  o[ks[ks.length - 1]] = val;
}
const get = (path) => dig(S.d, path);
function set(path, val, rerender = true) { setPath(S.d, path, val); saveDraft(); if (rerender) render(); }

// ---------- small pieces of HTML ----------
const card = (inner, cls = '') => `<div class="jcard ${cls}">${inner}</div>`;
const label = (s) => `<div class="jlabel">${esc(String(s).toUpperCase())}</div>`;
const small = (s, cls = '') => (s ? `<p class="jsmall ${cls}">${esc(s)}</p>` : '');
const red = (s) => small(s, 'red');
const p = (s, cls = '') => `<p class="jp ${cls}">${esc(s)}</p>`;
function field(lbl, path, o = {}) {
  const v = get(path);
  const val = v == null ? '' : v;
  const attrs = `data-bind="${path}" data-tf="${o.tf || ''}" ${o.rerender ? 'data-rerender="1"' : ''} ${o.maxlength ? `maxlength="${o.maxlength}"` : ''} ${o.placeholder ? `placeholder="${esc(o.placeholder)}"` : ''} ${o.inputmode ? `inputmode="${o.inputmode}"` : ''} ${o.autocap === false ? 'autocapitalize="none" autocorrect="off" spellcheck="false"' : ''} ${o.autocomplete ? `autocomplete="${o.autocomplete}"` : ''}`;
  const input = o.multiline ? `<textarea rows="3" ${attrs}>${esc(val)}</textarea>` : `<input type="${o.type || 'text'}" value="${esc(val)}" ${attrs}>`;
  return `<label class="jfield"><span class="jflabel">${esc(lbl)}</span>${o.prefix ? `<span class="jprefix"><b>${esc(o.prefix)}</b>${input}</span>` : input}${o.err ? red(o.err) : o.hint ? small(o.hint) : ''}</label>`;
}
const radioCard = (path, value, title, body) => {
  const on = get(path) === value;
  return `<button type="button" class="jradio${on ? ' on' : ''}" data-act="set" data-path="${path}" data-val='${esc(JSON.stringify(value))}' aria-pressed="${on}"><span class="dot"></span><span><b>${esc(title)}</b>${body ? `<small>${esc(body)}</small>` : ''}</span></button>`;
};
function chips(path, options, multi = false) {
  const cur = get(path);
  return `<div class="jchips">${options.map((o) => {
    const on = multi ? (cur || []).includes(o.value) : cur === o.value;
    return `<button type="button" class="jchip${on ? ' on' : ''}" aria-pressed="${on}" data-act="chip" data-path="${path}" data-multi="${multi ? 1 : ''}" data-val='${esc(JSON.stringify(o.value))}'>${esc(o.label)}</button>`;
  }).join('')}</div>`;
}
const check = (path, lbl) => `<button type="button" class="jcheck${get(path) ? ' on' : ''}" aria-pressed="${!!get(path)}" data-act="toggle" data-path="${path}"><span class="box">${get(path) ? '✓' : ''}</span><span>${esc(lbl)}</span></button>`;
const toggle = (path, title, sub, value) => `<button type="button" class="jtoggle${value ? ' on' : ''}" aria-pressed="${!!value}" data-act="toggle" data-path="${path}"><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="sw"></span></button>`;
const button = (title, act, o = {}) => `<button type="button" class="btn ${o.kind === 'secondary' ? 'btn-ghost' : 'btn-plum'} jbtn${o.small ? ' small' : ''}" data-act="${act}" ${o.data || ''} ${o.disabled ? 'disabled' : ''}>${esc(title)}</button>`;
/** Photo picker: a list (photosPath holds an array) or one photo (single: the path holds a URL). */
function photos(path, folder, max = 4, single = false) {
  const v = get(path);
  const urls = single ? (v ? [v] : []) : (v || []);
  const busy = S.uploading[path];
  return `<div class="jphotos">${urls.map((u, i) => `<span class="jthumb"><img src="${esc(u)}" alt=""><button type="button" aria-label="Remove" data-act="rmPhoto" data-path="${path}" data-i="${i}" data-single="${single ? 1 : ''}">×</button></span>`).join('')}
    ${urls.length < max ? `<label class="jthumb jadd">${busy ? '<span class="spin"></span>' : '＋'}<input type="file" accept="image/*" data-photo="${path}" data-folder="${folder}" data-single="${single ? 1 : ''}" ${busy ? 'disabled' : ''}></label>` : ''}</div>`;
}
function steps(list, current) {
  return `<ol class="jsteps">${list.map((s, i) => `<li class="${i < current ? 'done' : i === current ? 'now' : ''}"><span>${i + 1}</span>${esc(s)}</li>`).join('')}</ol>`;
}
function cityPicker(path, err) {
  const list = Object.values(CITIES).filter((c) => c && c.status !== 'off')
    .sort((a, b) => (a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1) || cityName(a).localeCompare(cityName(b)));
  const cur = get(path) || '';
  return `<label class="jfield"><span class="jflabel">${esc(t('pmeta.chooseCity'))}</span><select data-bind="${path}" data-rerender="1"><option value="">—</option>${list.map((c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(cityName(c))}${c.status === 'live' ? '' : ` · ${esc(t('pmeta.soon'))}`}</option>`).join('')}</select>${err ? red(err) : ''}</label>`;
}

// ---------- selfie, camera only (SelfieBox in the app, 27 Dec 2026) ----------
function selfieBox(path, need) {
  const url = get(path);
  const busy = S.uploading[path];
  return card(`<p class="jp strong">${esc(t('faces.selfie'))}</p>${small(t('faces.how'))}
    ${url ? `<img class="jselfie" src="${esc(url)}" alt="${esc(t('faces.selfie'))}">` : ''}
    ${button(busy ? t('faces.saving') : t(url ? 'faces.again' : 'faces.take'), 'selfie', { kind: url ? 'secondary' : '', small: !!url, disabled: busy, data: `data-path="${path}"` })}
    ${small(t('faces.who'))}${S.selfieMsg || (need && !url) ? red(S.selfieMsg || t('faces.need')) : ''}`);
}
const noCam = () => (lang() === 'hi' ? 'कैमरा नहीं खुला। ब्राउज़र में इस साइट को कैमरे की अनुमति दें। फिर भी न खुले तो अपने फ़ोन पर Chrome में यह पेज खोलें।' : 'The camera did not open. Allow the camera for this site in your browser. If it still does not open, open this page in Chrome on your phone.');
/** Opens the front camera over the page; resolves to a JPEG blob, or null when closed. */
async function cameraShot() {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'jcam'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', t('faces.selfie'));
    box.innerHTML = `<video autoplay playsinline muted></video><div class="jcamrow"><button type="button" class="btn btn-ghost jbtn" data-c="no">${esc(t('common.cancel'))}</button><button type="button" class="btn btn-plum jbtn" data-c="yes">${esc(t('faces.take'))}</button></div>`;
    const video = box.querySelector('video');
    const end = (blob) => { stream.getTracks().forEach((x) => x.stop()); box.remove(); window.removeEventListener('keydown', key); resolve(blob); };
    const key = (e) => { if (e.key === 'Escape') end(null); };
    window.addEventListener('keydown', key);
    box.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]');
      if (!c) return;
      if (c.dataset.c === 'no') { end(null); return; }
      if (!video.videoWidth) return; // the picture hasn't started yet
      const cv = document.createElement('canvas');
      cv.width = video.videoWidth; cv.height = video.videoHeight;
      cv.getContext('2d').drawImage(video, 0, 0);
      cv.toBlob((b) => end(b), 'image/jpeg', 0.85);
    });
    video.srcObject = stream;
    document.body.appendChild(box);
    box.querySelector('[data-c="yes"]').focus();
  });
}
async function takeSelfie(path) {
  if (!S.user || S.uploading[path]) return;
  S.selfieMsg = '';
  let blob;
  try { blob = await cameraShot(); } catch (e) { S.selfieMsg = noCam(); render(); return; }
  if (!blob) { render(); return; }
  S.uploading[path] = true; render();
  try {
    const r = sref(storage, `partners/${S.user.uid}/identity/${Date.now()}.jpg`);
    await uploadBytes(r, blob, { contentType: 'image/jpeg' });
    set(path, await getDownloadURL(r), false);
  } catch (e) { S.selfieMsg = t('faces.failed'); } finally { delete S.uploading[path]; render(); }
}

// ---------- business type (BusinessForm in the app) ----------
function businessType(missing) {
  const b = S.d.business || {};
  return card(`${label(t('pbiz.title'))}${small(t('pbiz.firstSub'))}
    ${CONSTITUTIONS.map((c) => `<button type="button" class="jradio${b.constitution === c ? ' on' : ''}" data-act="constitution" data-val="${c}"><span class="dot"></span><span><b>${esc(t(`pbiz.c.${c}`))}</b><small>${esc(t(`pbiz.c.${c}Sub`))}</small></span></button>`).join('')}
    ${b.constitution === 'company' ? `${label(t('pbiz.companyType'))}${chips('business.companyType', COMPANY_TYPES.map((v) => ({ value: v, label: t(`pbiz.ct.${v}`) })))}${S.tried && missing.includes('companyType') ? red(t('pbiz.p.companyType')) : ''}` : ''}
    ${S.tried && missing.includes('constitution') ? red(t('pbiz.p.constitution')) : ''}`);
}
function personNameLabel(b) {
  if (b.constitution === 'partnership') return t('pbiz.personPartner');
  if (b.constitution === 'company') return t('pbiz.personSignatory');
  return t('pbiz.personName');
}
function businessDetails(missing) {
  const b = S.d.business || {};
  const c = b.constitution;
  if (!c) return '';
  const err = (k) => (S.tried && missing.includes(k) ? t(`pbiz.p.${k}`) : undefined);
  const llp = b.companyType === 'llp';
  const doc = (key, lbl) => `<div>${p(lbl)}${photos(`business.${key}`, 'identity', 1, true)}</div>`;
  const n = Math.max(2, Math.min(PARTNERS_MAX, Number(b.partnersCount) || 2));
  let h = label(t(`pbiz.details.${c}`));
  if (c === 'individual') h += small(t('pbiz.individualNote'));
  if (c === 'proprietorship') {
    h += small(t('pbiz.proprietorNote')) + field(t('pbiz.tradeName'), 'business.tradeName', { hint: t('pbiz.tradeNameHint'), err: err('tradeName') })
      + field(t('pbiz.udyam'), 'business.regNo', { tf: 'upper', hint: t('pbiz.optional') });
  }
  if (isFirm(c)) {
    h += field(t(c === 'company' ? (llp ? 'pbiz.llpName' : 'pbiz.companyName') : 'pbiz.firmName'), 'business.firmName', { err: err('firmName') })
      + field(t(c === 'company' ? (llp ? 'pbiz.llpPan' : 'pbiz.companyPan') : 'pbiz.firmPan'), 'business.firmPan', { tf: 'upper', maxlength: 10, err: err('firmPan') || err('firmPanSame'), hint: t('pbiz.firmPanHint') })
      + field(t(c === 'company' ? (llp ? 'pbiz.llpin' : 'pbiz.cin') : 'pbiz.rofNo'), 'business.regNo', { tf: 'upper', err: err('regNo') });
  }
  if (c === 'partnership') {
    h += doc('deedUrl', t('pbiz.deedPhoto')) + (S.tried && missing.includes('deed') ? red(t('pbiz.p.deed')) : '')
      + doc('rofUrl', t('pbiz.rofPhoto')) + (S.tried && missing.includes('rof') ? red(t('pbiz.p.rof')) : '')
      + field(t('pbiz.partnersCount'), 'business.partnersCount', { tf: 'int', maxlength: 2, inputmode: 'numeric', rerender: true, err: err('partnersCount'), hint: t('pbiz.partnersCountHint') })
      + small(t('pbiz.othersNote'));
    if (Number(b.partnersCount) >= 2) {
      for (let i = 0; i < n - 1; i += 1) {
        const base = `business.partners.${i}`;
        h += `<div class="jsub">${label(t('pbiz.otherPartner', { n: i + 2 }))}${field(t('pbiz.pName'), `${base}.name`)}${field(t('pbiz.pPan'), `${base}.pan`, { tf: 'upper', maxlength: 10 })}${p(t('pbiz.pAadhaar'))}${photos(`${base}.aadhaarUrl`, 'identity', 1, true)}${field(t('ptailor.last4'), `${base}.last4`, { tf: 'digits', maxlength: 4, inputmode: 'numeric' })}</div>`;
      }
    }
    if (S.tried && missing.includes('partnersKyc')) h += red(t('pbiz.p.partnersKyc'));
  }
  if (c === 'company') {
    h += label(t('pbiz.yourRole')) + chips('business.role', (llp ? ['designatedPartner', 'signatory'] : ['director', 'signatory']).map((v) => ({ value: v, label: t(`pbiz.role.${v}`) })))
      + (S.tried && missing.includes('role') ? red(t('pbiz.p.role')) : '')
      + doc('incorporationUrl', t(llp ? 'pbiz.incorporationLlp' : 'pbiz.incorporation')) + (S.tried && missing.includes('incorporation') ? red(t('pbiz.p.incorporation')) : '')
      + doc('resolutionUrl', t(llp ? 'pbiz.resolutionLlp' : 'pbiz.resolution')) + (S.tried && missing.includes('resolution') ? red(t('pbiz.p.resolution')) : '')
      + small(t('pbiz.signatoryNote'));
  }
  h += field(t('pbiz.gstin'), 'business.gstin', { tf: 'upper', maxlength: 15, hint: t('pbiz.gstinHint'), err: err('gstin') || err('gstinPan') });
  return card(h);
}
function payoutCard(missing, sub) {
  const b = S.d.business || {};
  const pay = S.d.payout || {};
  let h = field(t('ptailor.upi'), 'payout.upi', { tf: 'trim', autocap: false, placeholder: 'name@bank' }) + small(sub);
  if (b.constitution === 'proprietorship') h += small(t('pbiz.payProprietor'));
  if (b.constitution === 'individual') h += small(t('pbiz.payIndividual'));
  if (isFirm(b.constitution)) {
    h += `<button type="button" class="jcheck${pay.businessAccount === true ? ' on' : ''}" data-act="toggle" data-path="payout.businessAccount"><span class="box">${pay.businessAccount === true ? '✓' : ''}</span><span>${esc(t(b.constitution === 'company' ? 'pbiz.payCompany' : 'pbiz.payFirm', { name: b.firmName || '—' }))}</span></button>`;
    if (S.tried && missing.includes('businessAccount')) h += red(t('pbiz.p.businessAccount'));
  }
  return card(h);
}

// ---------- Aadhaar through DigiLocker, PAN check (KycBox in the app) ----------
// cfg: { identity, onIdentity(i), pan, panField (HTML), namePath, manualHtml }
let KYC = null;
const kycErr = (e) => {
  const m = String((e && e.message) || e || '');
  const k = ['kycNotSetUp', 'kycTooMany', 'kycAadhaarFirst', 'kycNotStarted', 'pan'].find((x) => m.includes(x));
  return t(k ? `kyc.err.${k}` : 'kyc.err.other');
};
function kycBox(cfg) {
  KYC = cfg;
  const id = cfg.identity || {};
  const K = S.kyc;
  if (!K.loaded && S.user) {
    K.loaded = true;
    if (id.method === 'photo' && id.photoUrl) K.manual = true;
    call('kycStatus').then((r) => {
      if (!r) return;
      if (r.aadhaar && !(id.method === 'digilocker' && id.verified) && !K.manual) KYC.onIdentity({ method: 'digilocker', verified: true, name: r.aadhaar.name, last4: r.aadhaar.last4 });
      if (r.pan) K.panRes = r.pan;
      render();
    }).catch(() => {});
  }
  const head = `<p class="jsmall strong">${esc(t('kyc.aadhaarHead'))}</p>`;
  if (K.manual) return `${head}${cfg.manualHtml}${button(t('kyc.useDigilocker'), 'kycDigi', { kind: 'secondary', small: true })}${cfg.panField}`;
  const verified = id.method === 'digilocker' && id.verified;
  const pan = cfg.pan;
  const pr = K.panRes && (!K.panRes.pan || K.panRes.pan === pan) ? K.panRes : null;
  const panOk = pr && pr.status === 'valid' && pr.nameMatch && pr.dobMatch;
  const name = get(cfg.namePath);
  let h = head;
  if (verified) {
    h += `<p class="jp green strong">✓ ${esc(t('kyc.verified', { name: id.name || '—', last4: id.last4 || '—' }))}</p>`;
    if (id.name && name != null && !namesMatch(name || '', id.name)) h += red(`✗ ${t('kyc.nameMismatch', { name: id.name })}`) + button(t('kyc.useAadhaarName'), 'kycUseName', { kind: 'secondary', small: true });
  } else {
    h += p(t('kyc.why')) + button(t('kyc.start'), 'kycStart', { disabled: K.busy })
      + (K.started ? button(t('kyc.finished'), 'kycCheck', { kind: 'secondary', disabled: K.busy }) : '')
      + small(t('kyc.howItWorks').replace(/this app/g, 'this page').replace(/इस ऐप/g, 'इस पेज'))
      + button(t('kyc.usePhoto'), 'kycManual', { kind: 'secondary', disabled: K.busy });
  }
  h += cfg.panField;
  if (verified && isPan(pan) && !pr) h += red(t('kyc.panNeeded')) + button(t('kyc.checkPan'), 'kycPan', { kind: 'secondary', small: true, disabled: K.busy });
  if (pr) h += `<p class="jsmall strong ${panOk ? 'green' : 'red'}">${esc(panOk ? `✓ ${t('kyc.panOk')}` : pr.status !== 'valid' ? `✗ ${t('kyc.panInvalid')}` : `✗ ${t('kyc.panMismatch')}`)}</p>`;
  if (K.msg) h += red(K.msg);
  return h;
}
async function kycCheck(quiet) {
  const K = S.kyc;
  if (K.busy) return;
  K.busy = true; if (!quiet) K.msg = ''; render();
  try {
    const r = await call('kycCheck');
    if (r.state === 'verified' && r.aadhaar) { KYC.onIdentity({ method: 'digilocker', verified: true, name: r.aadhaar.name, last4: r.aadhaar.last4 }); K.msg = ''; }
    else if (!quiet) K.msg = t(r.state === 'failed' ? 'kyc.failed' : 'kyc.notYet');
  } catch (e) { if (!quiet) K.msg = kycErr(e); } finally { K.busy = false; render(); }
}
document.addEventListener('visibilitychange', () => {
  const id = KYC && KYC.identity;
  if (document.visibilityState === 'visible' && S.kyc.started && !(id && id.method === 'digilocker' && id.verified)) kycCheck(true);
});

// ---------- pages ----------
function loginPage() {
  const o = S.otp;
  const role = t(`home2.role.${kind}`);
  let h = `<h1>${esc(t('login.welcome'))}</h1>${p(t('login.youChose', { role }))}${p(t('login.sub'))}`;
  if (!o.sent) {
    h += card(`<label class="jfield"><span class="jflabel">${esc(t('login.mobile'))}</span><span class="jprefix"><b>+91</b><input id="otpPhone" type="tel" inputmode="numeric" maxlength="10" autocomplete="tel-national" value="${esc(o.phone)}"></span></label>
      ${o.msg ? red(o.msg) : ''}${button(t('login.sendOtp'), 'sendOtp', { disabled: S.busy })}${small(t('login.terms'))}`);
  } else {
    h += card(`${p(t('login.otpTitle', { phone: `+91 ${o.phone}` }))}${small(o.sent.via === 'whatsapp' ? (lang() === 'hi' ? 'कोड WhatsApp पर भेजा गया है।' : 'The code was sent on WhatsApp.') : t('login.otpSent'))}
      <label class="jfield"><span class="jflabel">${esc(t('login.enterOtp'))}</span><input id="otpCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${esc(o.code)}"></label>
      ${o.msg ? red(o.msg) : ''}${button(t('login.verifyContinue'), 'verifyOtp', { disabled: S.busy })}
      <div class="jrow">${button(t('login.change'), 'changePhone', { kind: 'secondary', small: true })}${o.sent.via === 'whatsapp' ? button(lang() === 'hi' ? 'SMS से कोड भेजें' : 'Send the code by SMS', 'smsOtp', { kind: 'secondary', small: true, disabled: S.busy }) : ''}</div>`);
  }
  return h;
}

function tailorMissing() {
  const d = S.d; const b = d.business || {}; const id = d.identity || {};
  return [
    !d.tailorType && 'type',
    (d.name || '').trim().length < 2 && 'name',
    !/^\d{10}$/.test(d.phone || '') && 'phone',
    !d.area && 'area',
    !d.geo && 'workSpot',
    !d.cityId && 'city',
    d.cityId && pinOutsideCity(d.geo, CITIES[d.cityId]) && 'pinOutside',
    !identityDone(id) && 'identity',
    needsPan('tailor', d.tailorType) && !isPan(d.pan) && 'pan',
    !d.selfieUrl && 'selfie',
    ...businessProblems(b, d.pan, d.payout || {}, id),
    !isUpi(d.payout && d.payout.upi) && 'upi',
  ].filter(Boolean);
}
function idNote(b) {
  return b.constitution && b.constitution !== 'individual' ? small(t(b.constitution === 'partnership' ? 'pbiz.idNotePartner' : b.constitution === 'company' ? 'pbiz.idNoteCompany' : 'pbiz.idNoteProprietor')) : '';
}
function partnerKyc(missing) {
  const d = S.d; const id = d.identity || {};
  return kycBox({
    identity: id, pan: d.pan, namePath: 'name',
    onIdentity: (identity) => set('identity', identity),
    panField: field(t('ptailor.pan'), 'pan', { tf: 'upper', maxlength: 10, rerender: true, hint: kind === 'designer' ? undefined : needsPan('tailor', d.tailorType) ? t('ptailor.panRequired') : t('ptailor.panOptional') }),
    manualHtml: `${p(t('ptailor.aadhaar'))}${photos('identity.photoUrl', 'identity', 1, true)}${field(t('ptailor.last4'), 'identity.last4', { tf: 'digits', maxlength: 4, inputmode: 'numeric' })}`,
  }) + (S.tried && missing.includes('digilocker') ? red(t('pbiz.p.digilocker')) : '');
}
function workSpot(missing) {
  const d = S.d;
  return `${button(d.geo ? t('ptailor.located') : S.locating ? t('login.locating') : t('ptailor.locate'), 'locate', { kind: 'secondary', small: true, disabled: S.locating })}
    ${!d.geo ? small(t('ptailor.locateHint')) : ''}${S.tried && missing.includes('pinOutside') ? red(t('pmeta.pinOutside')) : ''}`;
}
function tailorPage1() {
  const d = S.d; const b = d.business || {};
  const missing = tailorMissing();
  return steps([t('ptailor.step1'), t('ptailor.step2')], 0) + `<h1>${esc(t('ptailor.title'))}</h1>`
    + businessType(missing)
    + card(label(t('ptailor.kind')) + TAILOR_TYPES.map((ty) => `<button type="button" class="jradio${d.tailorType === ty ? ' on' : ''}" data-act="tailorType" data-val="${ty}"><span class="dot"></span><span><b>${esc(t(`ptailor.type.${ty}`))}</b><small>${esc(t(`ptailor.type.${ty}Sub`))}</small></span></button>`).join(''))
    + card(field(personNameLabel(b), 'name', { rerender: true, autocomplete: 'name', hint: isFirm(b.constitution) || b.constitution === 'proprietorship' ? t('pbiz.personHint') : undefined })
      + field(t('ptailor.phone'), 'phone', { prefix: '+91', tf: 'digits', maxlength: 10, inputmode: 'numeric' })
      + cityPicker('cityId', S.tried && !d.cityId ? t('pmeta.pickCity') : '')
      + field(t('ptailor.area'), 'area') + workSpot(missing))
    + card(label(t('ptailor.id')) + idNote(b) + partnerKyc(missing))
    + selfieBox('selfieUrl', S.tried)
    + businessDetails(missing)
    + card(label(t('ptailor.work')) + photos('workPhotoUrls', 'work', 6) + small(t('ptailor.workSub')))
    + payoutCard(missing, t('ptailor.upiSub'))
    + (S.tried && missing.length ? red(t('pbiz.missing', { list: missing.map((k) => t(`pbiz.m.${k}`)).join(', ') })) : '')
    + `<div class="jfoot">${button(t('ptailor.next'), 'tailorNext')}</div>`;
}
const sectionForGroup = (g) => SECTIONS.find((s) => s.group === g);
function stylePrices() {
  const prices = S.d.stylePrices || {};
  return (S.d.skills || []).map((g) => {
    const s = sectionForGroup(g);
    if (!s) return '';
    return `<div class="jgroup">${esc(t(`cat.${s.id}`))}</div>${orderableStyles(s.id).map((it) => `<div class="jline"><div><b>${esc(it.name)}</b><small>${esc(t('pprices.guide', { price: `₹${it.price}` }))}</small></div><input type="text" inputmode="numeric" aria-label="${esc(it.name)}" placeholder="${it.price}" value="${prices[it.id] ? prices[it.id] : ''}" data-bind="stylePrices.${it.id}" data-tf="intOrNull"></div>`).join('')}`;
  }).join('');
}
function tailorPage2() {
  const d = S.d;
  const allowed = skillsAllowed(d.tailorType).filter((g) => SKILL_GROUPS.includes(g));
  const problems = applicationProblems({ ...d, kind: 'tailor', termsAcceptedAt: d.termsAccepted ? Date.now() : null });
  return steps([t('ptailor.step1'), t('ptailor.step2')], 1) + `<h1>${esc(t('pprices.title'))}</h1>`
    + card(label(t('pprices.what')) + chips('skills', allowed.map((g) => ({ value: g, label: t(`cat.${(sectionForGroup(g) || {}).id || g}`) })), true) + stylePrices() + small(t('pprices.note')))
    + card(label(t('pprices.how')) + `<div class="jline"><div><b>${esc(t('pprices.perWeek'))}</b></div><input type="text" inputmode="numeric" value="${esc(d.weeklyLimit || '')}" data-bind="weeklyLimit" data-tf="int"></div>`
      + toggle('autoAccept', t('pprices.auto'), t('pprices.autoSub'), d.autoAccept) + toggle('online', t('pprices.taking'), t('pprices.takingSub'), d.online !== false))
    + card(label(t('pprices.tell')) + `<div class="jradio on"><span class="dot"></span><span><b>${esc(t('pprices.whatsappRequired'))}</b><small>${esc(t('pprices.whatsappRequiredSub'))}</small></span></div>`)
    + check('termsAccepted', t('pprices.terms')) + `<p class="jsmall"><a href="/terms.html" target="_blank">${esc(lang() === 'hi' ? 'शर्तें पढ़ें' : 'Read the terms')}</a></p>`
    + (S.err ? red(S.err) : '') + (S.tried && problems.length ? problems.map((x) => red(`• ${t(`pproblem.${x}`)}`)).join('') : '')
    + `<div class="jfoot jrow">${button(t('common.back'), 'back', { kind: 'secondary' })}${button(t('pprices.send'), 'tailorSubmit', { disabled: S.busy })}</div>`;
}
function designerApp() {
  const d = S.d;
  return { ...d, kind: 'designer', designerType: 'consultant', stitchesSelf: false, weeklyLimit: d.weeklyLimit || 10, termsAcceptedAt: d.termsAccepted ? Date.now() : null, adsConsentAt: d.adsConsent ? Date.now() : null };
}
function designerProblems() {
  const d = S.d; const b = d.business || {};
  const biz = businessProblems(b, d.pan, d.payout || {}, d.identity || {});
  return [...applicationProblems({ ...designerApp(), gstin: b.gstin || '' }), ...(d.selfieUrl ? [] : ['selfie']), ...biz.filter((k) => k !== 'gstin')];
}
function designerPage() {
  const d = S.d; const b = d.business || {};
  const problems = designerProblems();
  const u = S.uname;
  // Lalit 25 Dec 2026 (app PR 163): designers join from all of India, so show where customers can order their designs today.
  const liveCities = Object.values(CITIES).filter((c) => c.status === 'live').map(cityName).join(', ');
  return `<h1>${esc(t('pdesigner.title'))}</h1>`
    + card(label(t('pdesigner.citiesTitle').toUpperCase()) + p(liveCities || '…', 'jstrong') + small(t('pdesigner.citiesSub'))
      // Lalit 30 Dec 2026: doorstep stitching with trials is Bhiwani city only for now; 0% commission but the payment charge + its GST come off the design fee.
      + small(lang() === 'hi' ? 'घर पर सिलाई और ट्रायल अभी सिर्फ़ भिवानी शहर में है, जल्द और शहरों में। कमीशन 0% है; डिज़ाइन फ़ीस में से सिर्फ़ ऑनलाइन पेमेंट चार्ज और उस पर GST कटता है।' : 'Doorstep stitching with trials is in Bhiwani city only for now, and will expand soon. There is 0% commission; only the online payment charge and the GST on it are taken from your design fee.'), 'hl')
    + businessType(problems)
    + card(field(b.constitution && b.constitution !== 'individual' ? personNameLabel(b) : t('pdesigner.fullName'), 'name', { rerender: true, autocomplete: 'name', hint: b.constitution && b.constitution !== 'individual' ? t('pbiz.personHint') : undefined })
      + field(t('pdesigner.username'), 'username', { prefix: '@', tf: 'username', autocap: false, maxlength: 20, rerender: true, hint: u ? (u.ok ? t('pdesigner.usernameFree') : t(`pproblem.${u.problem}`)) : t('pdesigner.usernameHint') })
      + field(t('pdesigner.brand'), 'label') + field(t('pdesigner.bio'), 'bio', { multiline: true, maxlength: 300, hint: t('pdesigner.bioHint') })
      + field(t('ptailor.phone'), 'phone', { prefix: '+91', tf: 'digits', maxlength: 10, inputmode: 'numeric' })
      // Lalit 25 Dec 2026 (app PR 158): designers are open to all of India, so no Studio city to pick, only their own town.
      + field(t('pdesigner.town'), 'area', { hint: t('pdesigner.townHint') })
      + field(t('pdesigner.instagram'), 'instagram', { autocap: false }))
    + card(label(t('pdesigner.portfolio')) + photos('workPhotoUrls', 'work', 6) + small(t('pdesigner.portfolioSub')))
    + card(label(t('pdesigner.offer')) + chips('skills', SKILL_GROUPS.filter((g) => g !== 'alteration').map((g) => ({ value: g, label: t(`cat.${(sectionForGroup(g) || {}).id || g}`) })), true) + small(t('pdesigner.feeNote')))
    + card(label(t('ptailor.id')) + idNote(b) + partnerKyc(problems))
    + selfieBox('selfieUrl', S.tried)
    + businessDetails(problems)
    + payoutCard(problems, t('pdesigner.upiCheck'))
    + card(label(t('pdesigner.agreement')) + ['a1', 'a2', 'a3', 'a4', 'a5'].map((k) => small(`• ${t(`pdesigner.${k}`)}`)).join(''))
    // 29 Dec 2026 (app PR 204): designers confirm the rights to their designs and allow their use in ads.
    + check('adsConsent', t('pdesigner.adsConsent'))
    + check('termsAccepted', t('pdesigner.agree')) + `<p class="jsmall"><a href="/terms.html" target="_blank">${esc(lang() === 'hi' ? 'शर्तें पढ़ें' : 'Read the terms')}</a></p>`
    + (S.err ? red(S.err) : '') + (S.tried && problems.length ? problems.map((x) => red(`• ${t(`pproblem.${x}`, { defaultValue: t(`pbiz.p.${x}`, { defaultValue: t(`pbiz.m.${x}`) }) })}`)).join('') : '')
    + `<div class="jfoot">${button(t('pprices.send'), 'designerSubmit', { disabled: S.busy })}</div>`;
}
const riderSteps = (i) => steps([t('join.stepAbout'), t('join.stepTraining'), t('join.stepPay')], i);
const FIRST = ['name', 'zones', 'vehicle', 'vehicleNo', 'nameAadhaar', 'pan'];
function riderPage1() {
  if (S.d.zonesText == null && Array.isArray(S.d.zones)) S.d.zonesText = S.d.zones.join(', ');
  const d = S.d; const doc = d.documents || {}; const pv = d.policeVerification || {};
  const all = riderSignUpProblems({ ...d, rulesAcceptedAt: 1 });
  const first = all.filter((k) => FIRST.includes(k));
  const later = all.filter((k) => !['type', ...FIRST].includes(k));
  const identity = doc.aadhaarMethod === 'digilocker'
    ? { method: 'digilocker', verified: !!doc.aadhaarVerified, name: doc.aadhaarName, last4: doc.aadhaarLast4 }
    : { method: 'photo', photoUrl: doc.aadhaarPhotoUrl, last4: doc.aadhaarLast4 };
  const docPhoto = (key, lbl) => card(`<p class="jp strong">${esc(lbl)}</p>${photos(`documents.${key}`, 'identity', 1, true)}`);
  return riderSteps(0) + `<h1>${esc(t('rjoin.title'))}</h1>${small(t('rjoin.flexible'))}`
    + card(`<p class="jp strong">${esc(t('rjoin.needTitle'))}</p>${small(t('rjoin.needList'))}`, 'hl')
    + card(field(t('rjoin.name'), 'name', { rerender: true, autocomplete: 'name' }) + cityPicker('cityId')
      + small(t('rjoin.gender')) + chips('gender', GENDERS.map((g) => ({ value: g, label: t(`rjoin.g.${g}`) })))
      + field(t('rjoin.dob'), 'dob', { placeholder: 'DD/MM/YYYY', maxlength: 10, inputmode: 'numeric', tf: 'dob', hint: t('rjoin.dobHint', { age: MIN_RIDER_AGE }) })
      + field(t('rjoin.zones'), 'zonesText', { hint: lang() === 'hi' ? 'जैसे: सेक्टर 13, हुडा, रोहतक गेट' : 'For example: Sector 13, Huda, Rohtak Gate' })
      + toggle('fitExpertOn', t('prider.fitExpert'), d.gender === 'female' ? t('prider.fitExpertWoman') : t('prider.fitExpertSub'), d.type === 'fitExpert'))
    + `<h2>${esc(t('rjoin.times'))}</h2>` + chips('usualTimes', ['morning', 'afternoon', 'evening'].map((x) => ({ value: x, label: t(`rjoin.time.${x}`) })), true)
    + `<h2>${esc(t('rjoin.vehicleLabel'))}</h2>` + chips('vehicle', RIDER_VEHICLES.map((x) => ({ value: x, label: t(`rjoin.vehicle.${x}`) })))
    // Lalit 27 Dec 2026 (app PR 193): vehicle number and driving licence are required for every rider, Studio riders too.
    + card(field(t('rjoin.vehicleNo'), 'vehicleNo', { tf: 'upper', maxlength: 16, hint: t('rjoin.vehicleNoHint'), err: S.tried && first.includes('vehicleNo') ? t('pedit.p.vehicleNo', { defaultValue: t('rjoin.fillFirst', { list: t('rjoin.need.vehicleNo') }) }) : undefined }))
    + card(kycBox({
      identity, pan: d.pan, namePath: 'name',
      onIdentity: (i) => {
        const nd = { ...doc, aadhaarMethod: i.method || null, aadhaarVerified: !!i.verified, aadhaarName: i.name || null, aadhaarLast4: i.method === 'digilocker' ? i.last4 || '' : doc.aadhaarLast4 || '' };
        if (i.method === 'digilocker') nd.aadhaarPhotoUrl = null;
        set('documents', nd);
      },
      panField: field(t('kyc.panLabel'), 'pan', { tf: 'upper', maxlength: 10, rerender: true }),
      manualHtml: `${p(t('identity.photo'))}${photos('documents.aadhaarPhotoUrl', 'identity', 1, true)}${field(t('identity.last4'), 'documents.aadhaarLast4', { tf: 'digits', maxlength: 4, inputmode: 'numeric', hint: t('identity.neverStored') })}`,
    }))
    + selfieBox('documents.selfieUrl', false)
    + card(field(t('rjoin.dlNo'), 'documents.dlNo', { tf: 'upper', maxlength: 20, hint: t('rjoin.dlNoHint') }))
    + docPhoto('licenceUrl', t('rdocs.licence')) + docPhoto('rcUrl', t('rdocs.rc'))
    + card(`<h2>${esc(t('rdocs.police'))}</h2>${small(t('rdocs.policeWhy'))}${photos('policeVerification.fileUrl', 'identity', 1, true)}
      <button type="button" class="jcheck${pv.status === 'helping' ? ' on' : ''}" data-act="policeHelp"><span class="box">${pv.status === 'helping' ? '✓' : ''}</span><span>${esc(t('rdocs.policeHelp'))}</span></button>`)
    + card(field(t('rdocs.emergency'), 'emergencyContact.name') + field(t('rdocs.emergencyPhone'), 'emergencyContact.phone', { tf: 'digits', maxlength: 10, inputmode: 'numeric' }))
    + (later.length ? small(t('rjoin.stillNeeded', { list: later.map((k) => t(`rjoin.need.${k}`)).join(', ') }), 'center') : '')
    + (S.tried && first.length ? red(t('rjoin.fillFirst', { list: first.map((k) => t(`rjoin.need.${k}`)).join(', ') })) : '')
    + `<div class="jfoot">${button(t('common.next'), 'riderNext1')}</div>`;
}
const RIDER_VIDEOS = ['trial', 'cloth', 'respect'];
const FE_VIDEOS = ['fe1', 'fe2', 'fe3', 'fe4', 'fe5', 'fe6'];
function riderPage2() {
  const tr = S.d.training || {}; const done = tr.videosDone || [];
  const row = (v) => `<button type="button" class="jcheck${done.includes(v) ? ' on' : ''}" data-act="video" data-val="${v}"><span class="box">${done.includes(v) ? '✓' : ''}</span><span><b>${esc(t(`rtrain.v.${v}`))}</b><small>${esc(done.includes(v) ? t('rtrain.watched') : t('rtrain.watch'))}</small></span></button>`;
  return riderSteps(1) + `<h1>${esc(t('rtrain.title'))}</h1><h2>${esc(t('rtrain.all'))}</h2>` + card(RIDER_VIDEOS.map(row).join('') + small(t('rtrain.practice')))
    + (S.d.type === 'fitExpert' ? `<h2>${esc(t('rtrain.fe'))}</h2>` + card(FE_VIDEOS.map(row).join('') + p(t('rtrain.test')) + check('training.womanFitExpert', t('rtrain.woman'))) : '')
    + `<div class="jfoot jrow">${button(t('common.back'), 'back', { kind: 'secondary' })}${button(t('common.next'), 'riderNext2')}</div>`;
}
function rateCard(c) {
  const r = c && c.riderRates;
  if (!r) return card(small(lang() === 'hi' ? 'इस शहर के रेट शुरू होने से पहले बताए जाएँगे।' : 'Rates for this city will be shared before we start there.'));
  const [[a, x] = [], [b, y] = [], [cc, z] = []] = Array.isArray(r.bonusSlabs) ? r.bonusSlabs : [];
  return `<h2>${esc(t('rstatus.rateCard'))}</h2>` + card([
    t('rate.stop', { v: r.stop }), t('rate.nearby', { v: r.nearbyStop, km: r.nearbyKm }), t('rate.perKm', { v: r.perKmAfter3 }), t('rate.trial', { v: r.trial }),
    t('rate.measurement', { v: r.measurement, v2: r.measurementWithPickup }), t('rate.notHome', { v: r.notHome }),
    ...(r.bonusSlabs && r.bonusSlabs.length >= 3 ? [t('rate.bonus', { a, x, b, y, c: cc, z })] : []), t('rate.daily'),
  ].map((s) => small(`• ${s}`)).join(''))
    + `<h2>${esc(t('rstatus.rules'))}</h2>` + card([t('rule.cash', { limit: c.cashLimit }), t('rule.code'), t('rule.cloth'), t('rule.contact')].map((s) => small(`• ${s}`)).join(''));
}
function riderPage3() {
  const d = S.d;
  const problems = riderSignUpProblems({ ...d, rulesAcceptedAt: d.rulesAccepted ? Date.now() : null });
  const c = CITIES[d.cityId] || Object.values(CITIES).find((x) => x.status === 'live');
  return riderSteps(2) + `<h1>${esc(t('rstatus.title'))}</h1>`
    + card(field(t('payout.upi'), 'payout.upi', { tf: 'trim', autocap: false, placeholder: 'name@bank' }))
    + rateCard(c) + check('rulesAccepted', t('rstatus.accept'))
    + (S.err ? red(S.err) : '') + (S.tried && problems.length ? problems.map((x) => red(`• ${t(`rproblem.${x}`)}`)).join('') : '')
    + `<div class="jfoot jrow">${button(t('common.back'), 'back', { kind: 'secondary' })}${button(t('rstatus.submit'), 'riderSubmit', { disabled: S.busy })}</div>`;
}
function appLinks() {
  return `<div class="jfoot">${small(lang() === 'hi' ? 'लारा\'ज़ ऐप जल्द आ रहा है। ऐप खुलने पर इसी मोबाइल नंबर से लॉगिन करें: आपकी अर्ज़ी और स्टेटस वहीं दिखेंगे। तब तक हम WhatsApp पर संपर्क करेंगे।' : "Laara's app is launching soon. When it opens, log in with this same mobile number: your application and its status will be there. Until then we reach you on WhatsApp.")}
    <a class="btn btn-ghost jbtn" href="/">${esc(lang() === 'hi' ? 'होम पेज' : 'Home page')}</a></div>`;
}
function sentPage() {
  const designer = kind === 'designer';
  const name = (S.d.name || '').split(' ')[0];
  return `<div class="jcenter"><img src="/img/logo.png" alt="Laara's" width="220"><h1>${esc(t('psent.thanks', { name }))}</h1>${p(t('psent.call'))}</div>`
    + card(label(lang() === 'hi' ? 'आगे क्या होगा' : 'What happens next') + p(t('psent.s1')) + p(t(designer ? 'psent.d2' : 'psent.s2')) + p(t(designer ? 'psent.d3' : 'psent.s3')))
    + (designer ? '' : card(`<p class="jp strong">${esc(t('psent.book'))}</p>${small(t('psent.bookSub'))}`))
    + appLinks();
}
function riderDonePage() {
  return `<div class="jcenter"><img src="/img/logo.png" alt="Laara's" width="220"><h1>${esc(t('rstatus.title'))}</h1></div>` + card(p(t('rstatus.waiting')), 'hl') + appLinks();
}
const PAGES = { login: loginPage, tailor1: tailorPage1, tailor2: tailorPage2, designer: designerPage, rider1: riderPage1, rider2: riderPage2, rider3: riderPage3, sent: sentPage, riderDone: riderDonePage };
const firstPage = () => (kind === 'tailor' ? 'tailor1' : kind === 'designer' ? 'designer' : 'rider1');

function signedInBar() {
  if (!S.user || ['sent', 'riderDone'].includes(S.page)) return '';
  return `<div class="jwho"><span>${esc(t('home2.signedInAs', { role: t(`home2.role.${kind}`) }))} · ${esc(S.user.phone || '')}</span><button type="button" class="linkbtn" data-act="logout">${esc(t('common.logout'))}</button></div>`;
}
function render() {
  // keep focus and caret on the field being typed in
  const a = document.activeElement;
  const key = a && a.getAttribute && (a.getAttribute('data-bind') || a.id);
  const sel = a && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  root.innerHTML = signedInBar() + PAGES[S.page]();
  if (key) {
    const el = root.querySelector(`[data-bind="${key}"]`) || document.getElementById(key);
    if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* number inputs */ } } }
  }
}
function go(page) { S.page = page; S.tried = false; S.err = ''; render(); window.scrollTo(0, 0); }
window.addEventListener('laaras:lang', () => render());

// ---------- input ----------
const TF = {
  upper: (v) => v.toUpperCase().trim(), digits: (v) => v.replace(/\D/g, ''), trim: (v) => v.trim(),
  int: (v) => (v.replace(/\D/g, '') ? Number(v.replace(/\D/g, '')) : null),
  intOrNull: (v) => (Number(v.replace(/\D/g, '')) || undefined),
  username: (v) => v.replace(/^@/, '').toLowerCase().replace(/\s/g, ''),
  dob: (v) => v.replace(/[^\d/]/g, ''),
};
root.addEventListener('input', (e) => {
  const el = e.target;
  const path = el.getAttribute('data-bind');
  if (!path) return;
  const tf = TF[el.getAttribute('data-tf')];
  let v = tf ? tf(el.value) : el.value;
  if (path === 'zonesText') { set('zones', String(v).split(',').map((x) => x.trim()).filter(Boolean), false); }
  if (path === 'username') S.uname = null;
  set(path, v, false);
  if (el.getAttribute('data-tf') === 'upper' || el.getAttribute('data-tf') === 'digits' || el.getAttribute('data-tf') === 'username') {
    const pos = el.selectionStart; const shown = v == null ? '' : String(v);
    if (el.value !== shown) { el.value = shown; try { el.setSelectionRange(pos, pos); } catch (err) { /* ignore */ } }
  }
});
root.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('input[type=file][data-photo]')) { upload(el); return; }
  if (el.tagName === 'SELECT' && el.getAttribute('data-bind')) { set(el.getAttribute('data-bind'), el.value || null); return; }
  if (el.getAttribute('data-bind') === 'username' && S.d.username) checkUsername();
  if (el.getAttribute('data-rerender')) setTimeout(render, 0);
});
async function checkUsername() {
  const prob = usernameProblem(S.d.username);
  if (prob) { S.uname = { ok: false, problem: prob }; render(); return; }
  try { S.uname = await call('checkUsername', { username: S.d.username }); } catch (e) { S.uname = null; }
  render();
}

// Photos: shrink to at most 1600 px (Storage takes images under 5 MB), then upload under partners/{uid}/{folder}/.
function shrink(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => { URL.revokeObjectURL(url); resolve(b || file); }, 'image/jpeg', 0.8);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
async function upload(input) {
  const file = input.files && input.files[0];
  if (!file || !S.user) return;
  const path = input.getAttribute('data-photo');
  const folder = input.getAttribute('data-folder');
  const single = !!input.getAttribute('data-single');
  S.uploading[path] = true; render();
  try {
    const blob = await shrink(file);
    const r = sref(storage, `partners/${S.user.uid}/${folder}/${Date.now()}.jpg`);
    await uploadBytes(r, blob, { contentType: 'image/jpeg' });
    const url = await getDownloadURL(r);
    if (single) {
      if (path === 'policeVerification.fileUrl') set('policeVerification', { status: 'uploaded', fileUrl: url }, false);
      else if (path === 'documents.aadhaarPhotoUrl') set('documents', { ...(S.d.documents || {}), aadhaarMethod: 'photo', aadhaarPhotoUrl: url }, false);
      else if (path === 'identity.photoUrl') set('identity', { ...(S.d.identity || {}), method: 'photo', photoUrl: url }, false);
      else set(path, url, false);
    } else set(path, [...(get(path) || []), url], false);
  } catch (e) {
    alert(lang() === 'hi' ? 'फ़ोटो अपलोड नहीं हुई। इंटरनेट देखकर फिर कोशिश करें।' : 'The photo did not upload. Check your internet and try again.');
  } finally { delete S.uploading[path]; render(); }
}

// ---------- buttons ----------
const ACT = {
  set: (el) => set(el.dataset.path, JSON.parse(el.dataset.val)),
  toggle: (el) => {
    const path = el.dataset.path;
    if (path === 'fitExpertOn') { set('type', S.d.type === 'fitExpert' ? 'rider' : 'fitExpert'); return; }
    if (path === 'payout.businessAccount') { set(path, get(path) !== true); return; }
    if (path === 'online') { set(path, S.d.online === false); return; }
    set(path, !get(path));
  },
  chip: (el) => {
    const v = JSON.parse(el.dataset.val);
    if (el.dataset.multi) { const cur = get(el.dataset.path) || []; set(el.dataset.path, cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]); } else set(el.dataset.path, v);
  },
  constitution: (el) => {
    const c = el.dataset.val; const b = S.d.business || {};
    S.d.business = { ...b, constitution: c, role: c === 'partnership' ? 'partner' : c === 'company' ? b.role : null };
    if (!isFirm(c)) S.d.payout = { ...(S.d.payout || {}), businessAccount: false };
    saveDraft(); render();
  },
  tailorType: (el) => { const ty = el.dataset.val; S.d.tailorType = ty; if (ty === 'street') S.d.skills = ['alteration']; saveDraft(); render(); },
  rmPhoto: (el) => {
    const path = el.dataset.path;
    if (el.dataset.single) {
      if (path === 'policeVerification.fileUrl') set('policeVerification', { status: 'not_started', fileUrl: null });
      else set(path, null);
    } else { const cur = get(path) || []; set(path, cur.filter((_, i) => i !== Number(el.dataset.i))); }
  },
  policeHelp: () => { const pv = S.d.policeVerification || {}; set('policeVerification', { status: pv.status === 'helping' ? 'not_started' : 'helping', fileUrl: null }); },
  video: (el) => {
    const tr = S.d.training || {}; const done = tr.videosDone || []; const v = el.dataset.val;
    set('training', { ...tr, videosDone: done.includes(v) ? done.filter((x) => x !== v) : [...done, v] });
  },
  locate: () => {
    if (!navigator.geolocation) { alert(t('ptailor.locateHint')); return; }
    S.locating = true; render();
    navigator.geolocation.getCurrentPosition((pos) => {
      S.locating = false;
      const geo = [pos.coords.latitude, pos.coords.longitude];
      if (!S.d.cityId) { const found = resolveCity(geo, CITIES); if (found.city) S.d.cityId = found.city.id; }
      set('geo', geo);
    }, () => { S.locating = false; render(); alert(lang() === 'hi' ? 'लोकेशन नहीं मिली। ब्राउज़र में लोकेशन की अनुमति दें और फिर कोशिश करें।' : 'Could not get your location. Allow location for this site in your browser and try again.'); }, { enableHighAccuracy: true, timeout: 20000 });
  },
  kycStart: async () => {
    const K = S.kyc;
    const w = window.open('about:blank', '_blank'); // opened on the tap itself, so the browser doesn't block it
    K.busy = true; K.msg = ''; render();
    try {
      const r = await call('kycStart', { photo: true }); // the text above the button says the Aadhaar photo is kept too
      if (r.url) { K.started = true; if (w) w.location.href = r.url; else location.href = r.url; } else { if (w) w.close(); if (r.done || r.demo) { K.started = true; K.busy = false; await kycCheck(false); return; } }
    } catch (e) { if (w) w.close(); K.msg = kycErr(e); } finally { K.busy = false; render(); }
  },
  kycCheck: () => kycCheck(false),
  selfie: (el) => takeSelfie(el.dataset.path),
  kycPan: async () => {
    const K = S.kyc; K.busy = true; K.msg = ''; render();
    try { K.panRes = await call('kycPan', { pan: KYC.pan }); } catch (e) { K.msg = kycErr(e); } finally { K.busy = false; render(); }
  },
  kycManual: () => { S.kyc.manual = true; KYC.onIdentity({ method: 'photo' }); },
  kycDigi: () => { S.kyc.manual = false; KYC.onIdentity({}); },
  kycUseName: () => set(KYC.namePath, (KYC.identity || {}).name || ''),
  back: () => go({ tailor2: 'tailor1', rider2: 'rider1', rider3: 'rider2' }[S.page] || firstPage()),
  tailorNext: () => { if (tailorMissing().length) { S.tried = true; render(); return; } go('tailor2'); },
  tailorSubmit: async () => {
    const d = S.d;
    const appData = { ...d, kind: 'tailor', termsAcceptedAt: d.termsAccepted ? Date.now() : null };
    if (applicationProblems(appData).length) { S.tried = true; render(); return; }
    S.busy = true; S.err = ''; render();
    try {
      const found = resolveCity(d.geo, CITIES);
      const { termsAccepted, zonesText, ...rest } = appData;
      await call('registerPartner', { ...rest, cityId: d.cityId || (found.city && found.city.id) || null });
      go('sent');
    } catch (e) { S.err = serverErr(e, 'pproblem'); } finally { S.busy = false; render(); }
  },
  designerSubmit: async () => {
    S.tried = true;
    if (designerProblems().length || (S.uname && !S.uname.ok)) { render(); return; }
    S.busy = true; S.err = ''; render();
    try {
      const d = S.d;
      const { termsAccepted, adsConsent, hasGst, legalName, gstin, zonesText, ...rest } = designerApp();
      await call('registerPartner', { ...rest, geo: null, business: d.business || {}, cityId: null }); // designers give no pin (app PR 163)
      go('sent');
    } catch (e) { S.err = serverErr(e, 'pproblem'); } finally { S.busy = false; render(); }
  },
  riderNext1: () => {
    const first = riderSignUpProblems({ ...S.d, rulesAcceptedAt: 1 }).filter((k) => FIRST.includes(k));
    if (first.length) { S.tried = true; render(); return; }
    go('rider2');
  },
  riderNext2: () => go('rider3'),
  riderSubmit: async () => {
    const all = { ...S.d, rulesAcceptedAt: S.d.rulesAccepted ? Date.now() : null };
    if (riderSignUpProblems(all).length) { S.tried = true; render(); return; }
    S.busy = true; S.err = ''; render();
    try {
      const { rulesAccepted, zonesText, fitExpertOn, ...rest } = all;
      const live = Object.values(CITIES).find((c) => c.status === 'live');
      await call('registerRider', { ...rest, cityId: rest.cityId || (live && live.id) || null });
      go('riderDone');
    } catch (e) { S.err = serverErr(e, 'rproblem'); } finally { S.busy = false; render(); }
  },
  sendOtp: () => sendOtp(false),
  smsOtp: () => sendOtp(true),
  changePhone: () => { S.otp.sent = null; S.otp.code = ''; S.otp.msg = ''; render(); },
  verifyOtp: async () => {
    const o = S.otp;
    o.code = (document.getElementById('otpCode') || {}).value || '';
    if (!/^\d{6}$/.test(o.code)) { o.msg = t('login.need6'); render(); return; }
    S.busy = true; o.msg = ''; render();
    try {
      if (o.sent.via === 'whatsapp') {
        const r = await call('waOtpVerify', { phone: o.phone, code: o.code });
        await signInWithCustomToken(auth, r.token);
      } else await o.sent.confirm(o.code);
    } catch (e) { o.msg = t('login.badOtp'); S.busy = false; render(); return; }
    S.busy = false; // onAuthStateChanged opens the form
  },
  logout: async () => { await signOut(auth).catch(() => {}); S.user = null; S.otp = { phone: '', sent: null, code: '', msg: '' }; go('login'); },
};
function serverErr(e, group) {
  const msg = String((e && e.message) || '');
  const parts = msg.split(',').map((k) => t(`${group}.${k.trim()}`, { defaultValue: t(`pproblem.${k.trim()}`, { defaultValue: '' }) })).filter(Boolean);
  return parts.join(' ') || t('pjoin.failed');
}
let recaptcha = null;
async function sendOtp(sms) {
  const o = S.otp;
  if (!sms) o.phone = ((document.getElementById('otpPhone') || {}).value || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(o.phone)) { o.msg = t('login.badPhone'); render(); return; }
  S.busy = true; o.msg = ''; render();
  try {
    if (!sms) {
      const r = await call('waOtpSend', { phone: o.phone }).catch((e) => (/tooSoon|tooMany/.test(String(e.message)) ? Promise.reject(e) : { useSms: true }));
      if (r && r.ok) { o.sent = { via: 'whatsapp' }; return; }
    }
    if (!recaptcha) recaptcha = new RecaptchaVerifier(auth, 'recaptcha', { size: 'invisible' });
    const c = await signInWithPhoneNumber(auth, `+91${o.phone}`, recaptcha);
    o.sent = { via: 'sms', confirm: (code) => c.confirm(code) };
  } catch (e) {
    o.msg = /tooSoon|tooMany|too-many/.test(String(e.message || e.code)) ? (lang() === 'hi' ? 'बहुत बार कोशिश हुई। थोड़ी देर बाद फिर करें।' : 'Too many tries. Please wait a few minutes and try again.') : t('pjoin.failed');
    if (recaptcha) { try { recaptcha.clear(); } catch (x) { /* ignore */ } recaptcha = null; }
  } finally { S.busy = false; render(); }
}
root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const f = ACT[el.dataset.act];
  if (f) { e.preventDefault(); f(el); }
});
root.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'otpPhone') { e.preventDefault(); sendOtp(false); }
  if (e.target.id === 'otpCode') { e.preventDefault(); ACT.verifyOtp(); }
});

// ---------- start ----------
onAuthStateChanged(auth, (u) => {
  if (u && !u.isAnonymous) {
    const phone = String(u.phoneNumber || '').replace(/^\+91/, '').replace(/\D/g, '').slice(-10);
    const same = S.user && S.user.uid === u.uid;
    S.user = { uid: u.uid, phone: u.phoneNumber || '' };
    if (!same) { S.d = loadDraft(u.uid, phone); S.kyc = { loaded: false, started: false, manual: false, panRes: null, msg: '', busy: false }; }
    if (S.page === 'login') go(firstPage()); else render();
  } else {
    S.user = null;
    go('login');
  }
});
