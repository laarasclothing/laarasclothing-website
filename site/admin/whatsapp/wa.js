// Admin page: WhatsApp Embedded Signup → server callable waMetaConnect (app PR 160). The server checks the admin claim.
import {
  initializeApp, getAuth, RecaptchaVerifier, signInWithPhoneNumber, signInWithCustomToken, onAuthStateChanged, signOut,
  getFunctions, httpsCallable,
} from '/book/fb.js';
import { firebaseConfig, REGION } from '/studio/config.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const fns = getFunctions(fb, REGION);
const call = async (name, data = {}) => (await httpsCallable(fns, name)(data)).data;
const app = document.getElementById('app');
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const errText = (e) => esc((e && (e.message || e.code)) || String(e)).replace(/^FirebaseError:\s*/, '');

const S = { user: null, otp: { phone: '', sent: null, busy: false, msg: '' }, busy: false, msg: '', result: null, session: null };

// ---------- Embedded Signup session info (postMessage from Facebook) ----------
window.addEventListener('message', (ev) => {
  let host = '';
  try { host = new URL(ev.origin).hostname; } catch (e) { return; }
  if (!(host === 'facebook.com' || host.endsWith('.facebook.com'))) return;
  let d; try { d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
  if (!d || d.type !== 'WA_EMBEDDED_SIGNUP') return;
  const x = d.data || {};
  S.session = {
    event: d.event || '',
    phoneId: x.phone_number_id || '',
    wabaId: x.waba_id || '',
    messagingAccountIds: x.messaging_account_ids || null,
    step: x.current_step || '',
    error: x.error_message || (x.error && (x.error.message || x.error)) || '',
  };
  if (/CANCEL|ERROR/i.test(S.session.event)) {
    S.busy = false;
    S.msg = `Meta sign-up stopped (${esc(S.session.event)})${S.session.step ? ' at step: ' + esc(S.session.step) : ''}${S.session.error ? '. Error: ' + esc(S.session.error) : '.'}`;
  }
  render();
});

const waitSession = (ms) => new Promise((res) => {
  const t0 = Date.now();
  const tick = () => (S.session && (S.session.phoneId || S.session.wabaId || S.session.messagingAccountIds)) || Date.now() - t0 >= ms ? res() : setTimeout(tick, 100);
  tick();
});

function connect() {
  if (!window.FB) { S.msg = 'Facebook is still loading. Try again in a few seconds (turn off any ad blocker for this page).'; render(); return; }
  S.busy = true; S.msg = ''; S.result = null; S.session = null; render();
  window.FB.login((resp) => {
    const code = resp && resp.authResponse && resp.authResponse.code;
    if (!code) { S.busy = false; if (!S.msg) S.msg = 'Meta sign-up was closed before it finished. Nothing was changed.'; render(); return; }
    (async () => {
      await waitSession(2000); // the code expires in 30 seconds
      const s = S.session || {};
      try {
        S.result = await call('waMetaConnect', { code, phoneId: s.phoneId || null, wabaId: s.wabaId || null, messagingAccountIds: s.messagingAccountIds || null });
        S.msg = '';
      } catch (e) { S.msg = 'Connect failed: ' + errText(e); }
      S.busy = false; render();
    })();
  }, { config_id: '29786678624299342', response_type: 'code', override_default_response_type: true, extras: { version: 'v5', setup: {} } });
}

// ---------- sign-in (same WhatsApp-code login as /book/, SMS fallback) ----------
let recaptcha = null;
async function sendOtp(sms) {
  const o = S.otp;
  if (!sms) o.phone = ((document.getElementById('otpPhone') || {}).value || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(o.phone)) { o.msg = 'Enter a 10-digit mobile number.'; render(); return; }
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
    o.msg = /tooSoon|tooMany|too-many/.test(String(e.message || e.code)) ? 'Too many tries. Please wait a few minutes.' : 'Could not send the code: ' + errText(e);
    if (recaptcha) { try { recaptcha.clear(); } catch (x) { /* ignore */ } recaptcha = null; }
  } finally { o.busy = false; render(); }
}
async function verifyOtp() {
  const o = S.otp;
  const code = (document.getElementById('otpCode') || {}).value || '';
  if (!/^\d{6}$/.test(code)) { o.msg = 'Enter the 6-digit code.'; render(); return; }
  o.busy = true; o.msg = ''; render();
  try {
    if (o.sent.via === 'whatsapp') await signInWithCustomToken(auth, (await call('waOtpVerify', { phone: o.phone, code })).token);
    else await o.sent.confirm(code);
  } catch (e) { o.msg = 'Wrong or expired code.'; }
  o.busy = false; render();
}

// ---------- view ----------
const yesNo = (v) => (v ? '<span class="ok">Yes</span>' : '<b style="color:#B3261E">No</b>');
function resultView(r) {
  const p = (r && r.phone) || {};
  return `<h3 style="margin:16px 0 8px">Result</h3><dl>
    <dt>Subscribed</dt><dd>${yesNo(r && r.subscribed)}</dd>
    <dt>Number</dt><dd>${esc(p.number || p.display_phone_number || '—')}</dd>
    <dt>Name</dt><dd>${esc(p.name || p.verified_name || '—')}</dd>
    <dt>Status</dt><dd>${esc(p.status || p.code_verification_status || '—')}</dd>
    <dt>Platform</dt><dd>${esc(p.platform || p.platform_type || '—')}</dd></dl>`;
}
function render() {
  const o = S.otp;
  if (!S.user) {
    app.innerHTML = !o.sent
      ? `<label for="otpPhone">Admin mobile number</label><input id="otpPhone" inputmode="numeric" autocomplete="tel-national" placeholder="10-digit number" value="${esc(o.phone)}">
         <div class="row"><button class="btn btn-plum" data-act="send" ${o.busy ? 'disabled' : ''}>Send code</button></div>
         <p><small>The code comes on WhatsApp, or by SMS if WhatsApp can't reach this number.</small></p>${o.msg ? `<p class="msg">${o.msg}</p>` : ''}`
      : `<label for="otpCode">Code sent by ${o.sent.via === 'whatsapp' ? 'WhatsApp' : 'SMS'} to +91 ${esc(o.phone)}</label><input id="otpCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
         <div class="row"><button class="btn btn-plum" data-act="verify" ${o.busy ? 'disabled' : ''}>Sign in</button>
         ${o.sent.via === 'whatsapp' ? `<button class="btn btn-ghost" data-act="sms" ${o.busy ? 'disabled' : ''}>Send by SMS instead</button>` : ''}
         <button class="btn btn-ghost" data-act="back">Change number</button></div>${o.msg ? `<p class="msg">${o.msg}</p>` : ''}`;
    return;
  }
  app.innerHTML = `<p><small>Signed in as ${esc(S.user.phoneNumber || S.user.uid)} · <a href="#" data-act="out">Sign out</a></small></p>
    <p>Tap the button, sign in to Facebook, and pick Laara's business and the number <b>+91 62800 80140</b>. Finish every step in the window that opens.</p>
    <div class="row"><button class="btn btn-wa" data-act="connect" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Connecting…' : 'Connect WhatsApp'}</button></div>
    ${S.session && S.session.event && !/CANCEL|ERROR/i.test(S.session.event) ? `<p><small>Meta: ${esc(S.session.event)}</small></p>` : ''}
    ${S.msg ? `<p class="msg">${S.msg}</p>` : ''}${S.result ? resultView(S.result) : ''}`;
}
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  e.preventDefault();
  ({ send: () => sendOtp(false), sms: () => sendOtp(true), verify: verifyOtp, back: () => { S.otp.sent = null; S.otp.msg = ''; render(); },
     connect, out: () => signOut(auth) })[el.dataset.act]();
});
app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'otpPhone') { e.preventDefault(); sendOtp(false); }
  if (e.target.id === 'otpCode') { e.preventDefault(); verifyOtp(); }
});
onAuthStateChanged(auth, (u) => { S.user = u && !u.isAnonymous ? u : null; if (!u) S.otp.sent = null; render(); });
render();
