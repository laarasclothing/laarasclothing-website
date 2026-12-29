// Partner sign-up rules (screens 18–21; TR-01, TR-02, ID-08) and shop settings (50).

// Order on screen 78 (12 Dec 2026): Boutique / Tailor shop, Home tailor, Alteration kiosk / street.
export const TAILOR_TYPES = ['shop', 'home', 'street'];
/** PAN is required for designers, boutiques / tailor shops and home tailors; not for street kiosks (12 Dec 2026). */
export const needsPan = (kind, tailorType) => kind === 'designer' || tailorType === 'shop' || tailorType === 'home';
export const ALTERATION_SKILLS = ['alteration'];
// Catalogue groups (8 Dec 2026) plus the older garment names kept for existing records.
export const STITCHING_SKILLS = ['suit', 'blouse', 'kurti', 'bottoms', 'skirts', 'men', 'kids', 'lehenga', 'mensTop', 'mensBottom'];
export const SKILL_GROUPS = ['suit', 'blouse', 'kurti', 'bottoms', 'skirts', 'men', 'kids', 'alteration'];

/** Skills a tailor type may pick: street / kiosk tailors do alterations only. */
export function skillsAllowed(type) {
  return type === 'street' ? ALTERATION_SKILLS : [...STITCHING_SKILLS, ...ALTERATION_SKILLS];
}

/** Customer-facing label key (honest labels). */
export function labelKey(tailor) {
  if ((tailor.orders ?? 0) < 5 && tailor.level === 'basic') return 'new';
  return tailor.tailorType; // shop → "Verified shop" / shop name, street → "Alteration expert · street", home → "Home tailor · area"
}

// ----- Laara's Premium Partner (11 Dec 2026) -----
// 1 to 3 hand-picked tailor shops per city (city.premiumMax). With Laara's Studio, only they show and
// stitch the designers' collections. Laara's appoints them; it replaces the dropped "Certified" level.

/** Who may be made a Premium Partner: an approved, Verified boutique / tailor shop. */
export const canBePremium = (p) => !!p && p.status === 'approved' && p.tailorType === 'shop' && p.level === 'verified';

/** Problems in making this partner Premium (empty = fine). count = Premium Partners the city has now. */
export function premiumProblems(p, count, city) {
  const out = [];
  if (!canBePremium(p)) out.push('notVerifiedShop');
  if (p?.premium) out.push('alreadyPremium');
  if (count >= (city?.premiumMax ?? 3)) out.push('premiumFull');
  return out;
}

/** Verified route by type: samples (shop, home) or alteration test at the Studio (street). */
export const verificationMethod = (type) => (type === 'street' ? 'alterationTest' : 'samples');

export const isGstin = (s) => /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(s || '').trim().toUpperCase());
export const isPan = (s) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(String(s || '').trim().toUpperCase());
export const isUpi = (s) => /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(String(s || '').trim());
export const isIfsc = (s) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(s || '').trim().toUpperCase());
export const isAccountNo = (s) => /^\d{9,18}$/.test(String(s || '').trim());
/** Aadhaar done: verified through DigiLocker (14 Dec 2026), or a photo + the last 4 digits checked by the admin. */
export const identityDone = (id) => (id?.method === 'digilocker' ? !!id.verified : !!(id?.photoUrl && /^\d{4}$/.test(String(id?.last4 || ''))));
/** Only the last 4 digits of Aadhaar are ever kept. */
export const maskAadhaar = (last4) => (/^\d{4}$/.test(String(last4)) ? `XXXX XXXX ${last4}` : null);

/** Problems in a sign-up before it can be submitted (empty = ready). */
export function signUpProblems(p) {
  const out = [];
  if (!TAILOR_TYPES.includes(p.tailorType)) out.push('type');
  if (!p.name || p.name.trim().length < 2) out.push('name');
  if (!Array.isArray(p.geo) || p.geo.length !== 2) out.push('workSpot');
  if (!p.area) out.push('area');
  if (!p.identity || !(p.identity.method === 'digilocker' || (p.identity.method === 'photo' && p.identity.photoUrl))) out.push('identity');
  const allowed = skillsAllowed(p.tailorType);
  if (!p.skills?.length) out.push('skills');
  else if (p.skills.some((s) => !allowed.includes(s))) out.push('skillNotAllowed');
  for (const s of p.skills || []) if (!(p.priceList?.[s] > 0)) { out.push('price'); break; }
  if (!isPan(p.pan)) out.push('pan');
  const pay = p.payout || {};
  if (!(isUpi(pay.upi) || (isAccountNo(pay.accountNo) && isIfsc(pay.ifsc)))) out.push('payout');
  if (!p.termsAcceptedAt) out.push('terms');
  return out;
}

/** Prices outside the city's price guide get a soft warning (tailor still sets their own). */
export function priceWarnings(priceList, guide = {}) {
  return Object.entries(priceList || {})
    .filter(([g, v]) => guide[g] && (v < guide[g][0] * 0.5 || v > guide[g][1] * 1.5))
    .map(([g]) => g);
}

// ----- Joining as a partner (8 Dec 2026: screens 77–83) -----
export const PARTNER_KINDS = ['tailor', 'designer'];
export const NOTIFY_BY = ['whatsapp']; // WhatsApp is required for order alerts for every partner (12 Dec 2026)

/** Problems in a tailor or designer application (empty = ready to send). Aadhaar photo + last 4 digits for all; PAN per needsPan. */
export function applicationProblems(p) {
  const out = [];
  const kind = p.kind || 'tailor';
  if (!PARTNER_KINDS.includes(kind)) out.push('kind');
  if (kind === 'tailor' && !TAILOR_TYPES.includes(p.tailorType)) out.push('type');
  if (!p.name || p.name.trim().length < 2) out.push('name');
  if (!/^\d{10}$/.test(String(p.phone || ''))) out.push('phone');
  if (!p.area) out.push('area');
  // Designers can be anywhere in India and only give their town (Lalit 25 Dec 2026): no map pin for them.
  if (kind !== 'designer' && (!Array.isArray(p.geo) || p.geo.length !== 2)) out.push('workSpot');
  if (!identityDone(p.identity)) out.push(p.identity?.method !== 'digilocker' && p.identity?.photoUrl ? 'aadhaarLast4' : 'identity');
  if (needsPan(kind, p.tailorType) && !isPan(p.pan)) out.push('pan'); // designers, shops and home tailors are paid: PAN needed (TDS, gateway KYC)
  if (p.gstin && !isGstin(p.gstin)) out.push('gstin');
  const allowed = kind === 'designer' ? SKILL_GROUPS.filter((g) => g !== 'alteration') : skillsAllowed(p.tailorType);
  if (!p.skills?.length) out.push('skills');
  else if (p.skills.some((s) => !allowed.includes(s))) out.push('skillNotAllowed');
  if (!(p.weeklyLimit >= 1 && p.weeklyLimit <= 200)) out.push('weeklyLimit');
  if (p.notify && !NOTIFY_BY.includes(p.notify)) out.push('notify');
  if (p.pan && !isPan(p.pan) && !out.includes('pan')) out.push('pan');
  if (!isUpi(p.payout?.upi)) out.push('payout');
  if (!p.termsAcceptedAt) out.push('terms');
  if (kind === 'designer' && !p.adsConsentAt) out.push('adsConsent'); // 29 Dec 2026: rights to designs + use in ads
  if (kind === 'designer') { const u = usernameProblem(p.username); if (u) out.push(u); }
  return out;
}

// Fashion designer username (Lalit 22 Dec 2026): chosen by the designer, unique, shown as @username on the profile.
// 3–20 characters: small letters, numbers, dot or underscore; starts and ends with a letter or number.
export const USERNAME_RESERVED = ['laaras', 'laara', 'admin', 'studio', 'support', 'help', 'official', 'fitxprt', 'team'];
export const cleanUsername = (u) => String(u || '').trim().replace(/^@/, '').toLowerCase();
export function usernameProblem(u) {
  const v = cleanUsername(u);
  if (!v) return 'username';
  if (!/^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/.test(v) || /[._]{2}/.test(v)) return 'usernameFormat';
  if (USERNAME_RESERVED.some((r) => v === r || v.startsWith(r))) return 'usernameReserved';
  return null;
}

/** Keep only sane own prices: ₹1–₹1,00,000, whole rupees. */
export function cleanStylePrices(prices) {
  return Object.fromEntries(Object.entries(prices || {}).filter(([k, v]) => /^[a-z0-9-]+$/.test(k) && Number.isFinite(v) && v >= 1 && v <= 100000).map(([k, v]) => [k, Math.round(v)]));
}

// Business type of a tailor (Lalit 15 Dec 2026): individual, proprietorship, partnership firm or company / LLP,
// with that type's details, and an optional GSTIN. The person's own PAN is checked against Aadhaar; a firm or
// company also gives its own PAN (payouts and TDS go in that name). A GSTIN must carry the PAN of whoever is paid.
export const CONSTITUTIONS = ['individual', 'proprietorship', 'partnership', 'company'];
export const isFirm = (c) => c === 'partnership' || c === 'company';
// Lalit 20 Dec 2026: a company asks its type; an LLP is handled like a company.
export const COMPANY_TYPES = ['opc', 'pvt', 'public', 'llp'];
export const PARTNERS_MAX = 20;
const isUrl = (u) => typeof u === 'string' && /^https:\/\//.test(u);

/** Display name customers see: the business name for a shop, firm or company; the person's own name otherwise. */
export function shopDisplayName(b = {}, personName = '') {
  const c = b.constitution;
  const n = c === 'proprietorship' ? b.tradeName : isFirm(c) ? b.firmName : null;
  return String(n || personName || '').trim();
}

/**
 * Problems in the business details (empty = fine). personalPan: the signing person's own PAN (Lalit 20 Dec 2026):
 * - individual: everything in the person's name.
 * - proprietorship: only the shop name differs (optional Udyam); PAN and Aadhaar are the proprietor's.
 * - partnership: firm PAN, partnership deed + Registrar of Firms certificate, number of partners and every other
 *   partner's KYC (name, PAN, Aadhaar photo + last 4); the signing partner's Aadhaar comes from DigiLocker.
 * - company / LLP: type, name, company PAN, CIN or LLPIN, board resolution (or LLP partners' resolution),
 *   certificate of incorporation, the authorised signatory's role; the signatory's own KYC is the signing person's.
 * Firms and companies are paid only to their own bank account (UPI linked to it).
 */
export function businessProblems(b = {}, personalPan = '', payout = {}, identity = undefined) {
  const out = [];
  if (!CONSTITUTIONS.includes(b.constitution)) { out.push('constitution'); return out; }
  const c = b.constitution;
  if (c === 'company' && !COMPANY_TYPES.includes(b.companyType)) out.push('companyType');
  if (c === 'proprietorship' && String(b.tradeName || '').trim().length < 2) out.push('tradeName'); // the only thing that differs from the proprietor
  if (isFirm(c)) {
    if (String(b.firmName || '').trim().length < 2) out.push('firmName');
    if (!isPan(b.firmPan)) out.push('firmPan');
    else if (personalPan && String(b.firmPan).toUpperCase() === String(personalPan).toUpperCase()) out.push('firmPanSame');
    if (String(b.regNo || '').trim().length < 4) out.push('regNo');
    if (String(b.role || '').trim().length < 2) out.push('role');
    if (payout && payout.businessAccount !== true) out.push('businessAccount');
  }
  if (c === 'partnership') {
    // at least one partner (the one signing up) is verified through DigiLocker; skipped when no identity is passed
    if (identity !== undefined && !(identity?.method === 'digilocker' && identity?.verified)) out.push('digilocker');
    if (!isUrl(b.deedUrl)) out.push('deed');
    if (!isUrl(b.rofUrl)) out.push('rof');
    const n = Number(b.partnersCount);
    if (!Number.isInteger(n) || n < 2 || n > PARTNERS_MAX) out.push('partnersCount');
    else {
      const others = Array.isArray(b.partners) ? b.partners : [];
      const ok = others.slice(0, n - 1).filter((x) => String(x?.name || '').trim().length >= 2 && isPan(x?.pan) && isUrl(x?.aadhaarUrl) && /^\d{4}$/.test(String(x?.last4 || '')));
      if (ok.length < n - 1) out.push('partnersKyc');
    }
  }
  if (c === 'company') {
    if (!isUrl(b.resolutionUrl)) out.push('resolution');
    if (!isUrl(b.incorporationUrl)) out.push('incorporation');
  }
  const g = String(b.gstin || '').trim().toUpperCase();
  if (g) {
    if (!isGstin(g)) out.push('gstin');
    else {
      const payPan = String(isFirm(c) ? b.firmPan : personalPan || '').trim().toUpperCase();
      if (payPan && g.slice(2, 12) !== payPan) out.push('gstinPan');
    }
  }
  return out;
}

/** The business details as stored (only the fields that type uses). */
export function cleanBusiness(b = {}) {
  const c = CONSTITUTIONS.includes(b.constitution) ? b.constitution : 'individual';
  const s = (v, n) => String(v || '').trim().slice(0, n);
  const u = (v) => (isUrl(v) ? String(v).slice(0, 600) : null);
  const n = Math.max(2, Math.min(PARTNERS_MAX, Math.round(Number(b.partnersCount)) || 2));
  return {
    constitution: c,
    companyType: c === 'company' && COMPANY_TYPES.includes(b.companyType) ? b.companyType : null,
    tradeName: c === 'proprietorship' ? s(b.tradeName, 80) || null : null,
    firmName: isFirm(c) ? s(b.firmName, 80) : null,
    firmPan: isFirm(c) ? s(b.firmPan, 10).toUpperCase() : null,
    regNo: c !== 'individual' ? s(b.regNo, 30).toUpperCase() || null : null, // Udyam (optional) / deed or firm reg. no. / CIN or LLPIN
    role: isFirm(c) ? s(b.role, 40) || null : null,
    deedUrl: c === 'partnership' ? u(b.deedUrl) : null,
    rofUrl: c === 'partnership' ? u(b.rofUrl) : null,
    partnersCount: c === 'partnership' ? n : null,
    partners: c === 'partnership' ? (Array.isArray(b.partners) ? b.partners : []).slice(0, n - 1).map((x) => ({
      name: s(x?.name, 80), pan: s(x?.pan, 10).toUpperCase(), aadhaarUrl: u(x?.aadhaarUrl), last4: /^\d{4}$/.test(String(x?.last4 || '')) ? String(x.last4) : null,
    })) : [],
    resolutionUrl: c === 'company' ? u(b.resolutionUrl) : null,
    incorporationUrl: c === 'company' ? u(b.incorporationUrl) : null,
    gstin: s(b.gstin, 15).toUpperCase() || null,
  };
}

// ----- Premium Partner added by the admin (Lalit 16 Dec 2026) -----
// Only the admin onboards a Premium Partner: they enter the shop's details and check the KYC themselves. The
// tailor never signs up; their first sign-in as Tailor with this number opens the Premium Partner terms to accept.
export const PREMIUM_TERMS_VERSION = '2026-12-18';
const GEO_TEXT = /^\s*-?\d{1,2}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?\s*$/;

/** Problems in the admin's Premium Partner form (empty = fine). */
export function premiumInviteProblems(d = {}) {
  const out = [];
  if (String(d.name || '').trim().length < 2) out.push('name');
  if (!/^[6-9]\d{9}$/.test(String(d.phone || ''))) out.push('phone');
  if (!['female', 'male', 'other'].includes(d.gender)) out.push('gender');
  if (String(d.shopName || '').trim().length < 2) out.push('shopName');
  if (String(d.area || '').trim().length < 2) out.push('area');
  if (!d.cityId) out.push('city');
  if (!GEO_TEXT.test(String(d.geo || ''))) out.push('geo');
  if (!isUpi(d.upi)) out.push('upi');
  if (!/^\d{4}$/.test(String(d.aadhaarLast4 || ''))) out.push('aadhaar');
  if (!isPan(String(d.pan || '').toUpperCase())) out.push('pan');
  if (d.gstin && !isGstin(d.gstin)) out.push('gstin');
  if (!d.kycChecked) out.push('kycChecked');
  return out;
}
