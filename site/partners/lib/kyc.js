// Partner KYC through Sandbox (api.sandbox.co.in), Lalit 14 Dec 2026: Aadhaar from DigiLocker (the partner signs in
// to DigiLocker and consents), then PAN Verify with the name and date of birth from that Aadhaar.
// Sandbox prices (their email, 14 Dec 2026): DigiLocker ₹1 + GST per document, PAN Verify ₹0.59 incl. GST, from the wallet.
// Kept: the last 4 Aadhaar digits, the name, date of birth and gender, and (27 Dec 2026, with the partner's consent) the
// photo, which only Laara's Admin can see. The Aadhaar file itself is never stored.

const attr = (tag, name, xml) => {
  const m = new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`, 'i').exec(xml);
  return m ? m[1].trim() : null;
};

/** DigiLocker Aadhaar XML → { name, dob 'DD-MM-YYYY', gender, last4 } (fields missing in the file are null). */
export function parseAadhaarXml(xml) {
  const s = String(xml || '');
  const uid = attr('UidData', 'uid', s) || attr('KycRes', 'uid', s) || '';
  const digits = uid.replace(/\D/g, '');
  return {
    name: attr('Poi', 'name', s),
    dob: attr('Poi', 'dob', s),
    gender: attr('Poi', 'gender', s),
    last4: digits.length >= 4 ? digits.slice(-4) : null,
  };
}

/** The holder's photo in the DigiLocker Aadhaar XML → { base64, type }, or null when it is missing or not a JPEG / PNG. */
export function aadhaarPhoto(xml) {
  const m = /<Pht\b[^>]*>([^<]+)<\/Pht>/i.exec(String(xml || ''));
  const base64 = m ? m[1].replace(/\s+/g, '') : '';
  if (base64.length < 200 || base64.length > 4000000 || !/^[A-Za-z0-9+/]+=*$/.test(base64)) return null;
  const type = base64.startsWith('/9j/') ? 'image/jpeg' : base64.startsWith('iVBORw0KGgo') ? 'image/png' : null;
  return type ? { base64, type } : null;
}

/** 'DD-MM-YYYY' or 'YYYY-MM-DD' → 'DD/MM/YYYY' (PAN Verify's format), or null. */
export function panDob(dob) {
  const s = String(dob || '').trim();
  let m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

const words = (n) => String(n || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter((w) => w.length > 1);

/** Loose name match for the admin's eye: every word of the shorter name appears in the longer one. */
export function namesMatch(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w) => long.includes(w));
}

/** Sandbox server for a key: test keys go to the test server. */
export const sandboxBase = (key) => (String(key || '').startsWith('key_test') ? 'https://test-api.sandbox.co.in' : 'https://api.sandbox.co.in');

/** Session status → our state. */
export const kycState = (status) => (status === 'succeeded' ? 'verified' : status === 'failed' ? 'failed' : 'pending');
