// Pickup address checks for the website, the same as the app (25 Dec 2026, Lalit: "Ensure address and location
// validation too.. similar as app does"):
// - PIN code hint: district/state and the post-office areas for that PIN (public directory api.postalpincode.in,
//   same as the app's PinHint). It only suggests; if the directory is down nothing is shown.
// - The PIN must be one the city serves, and a shared location must sit inside the city's service area
//   (app rule addressOutsideCity, shared/city.js).
// - "Use my current location" adds the map point to the order, so the rider and FitXprt find the house.
import { addressOutsideCity, pinOutsideCity, cityPincodes } from '/partners/lib/city.js';

const cache = {};
/** {district, state, areas[]} | {none:true} | null (directory unreachable). */
export async function pinInfo(pin) {
  pin = String(pin || '');
  if (!/^\d{6}$/.test(pin)) return null;
  if (cache[pin]) return cache[pin];
  const ctl = new AbortController();
  const h = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await (await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: ctl.signal })).json();
    const offices = r && r[0] && r[0].Status === 'Success' ? r[0].PostOffice || [] : [];
    cache[pin] = offices.length ? { district: offices[0].District, state: offices[0].State, areas: [...new Set(offices.map((o) => o.Name))].slice(0, 8) } : { none: true };
    return cache[pin];
  } catch (e) { return null; } finally { clearTimeout(h); }
}

/** Why this address can't be picked up in this city: 'pinOutside' | 'geoOutside' | null. */
export function addressProblem(city, { pincode, geo } = {}) {
  if (!city) return null;
  if (geo && pinOutsideCity(geo, city)) return 'geoOutside';
  if (addressOutsideCity(city, { pincode })) return 'pinOutside';
  return null;
}
export { cityPincodes };

/** The phone's location as [lat, lng]; rejects 'noLocation' if refused or unavailable. */
export function locate() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) { no(new Error('noLocation')); return; }
    navigator.geolocation.getCurrentPosition((p) => ok([p.coords.latitude, p.coords.longitude]), () => no(new Error('noLocation')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

const L = (en, hi) => (document.body.classList.contains('hi') || document.documentElement.lang === 'hi' ? hi : en);
const cityName = (c) => (c && c.name && (L(c.name.en, c.name.hi || c.name.en))) || '';
/** Customer-facing words for a problem or a hint. */
export function words(kind, c, x = {}) {
  const n = cityName(c);
  switch (kind) {
    case 'pinOutside': return L(`We don't pick up from PIN ${x.pin} in ${n} yet. Please check the PIN code, or choose your city at the top of the page.`, `${n} में हम अभी पिन ${x.pin} से पिकअप नहीं करते। पिन कोड जाँचें, या पेज के ऊपर अपना शहर चुनें।`);
    case 'geoOutside': return L(`Your location is outside our ${n} pickup area. If you are booking for another address, tap "Remove location".`, `आपकी लोकेशन हमारे ${n} पिकअप इलाके से बाहर है। किसी और पते के लिए बुक कर रहे हैं तो "लोकेशन हटाएँ" दबाएँ।`);
    case 'pinNotFound': return L("We couldn't find this PIN code. Please check it.", 'यह पिन कोड नहीं मिला। कृपया जाँचें।');
    case 'pickArea': return L('Tap your area:', 'अपना इलाका चुनें:');
    case 'useLoc': return L('📍 Use my current location', '📍 मेरी अभी की लोकेशन लें');
    case 'locOk': return L('Location added. The rider will come to this point.', 'लोकेशन जुड़ गई। राइडर इसी जगह आएगा।');
    case 'locNo': return L("Couldn't get your location. Allow location for this site, or just fill in the address.", 'लोकेशन नहीं मिली। इस साइट को लोकेशन की अनुमति दें, या सिर्फ़ पता भरें।');
    case 'locBusy': return L('Finding your location…', 'लोकेशन ढूँढ रहे हैं…');
    case 'locRemove': return L('Remove location', 'लोकेशन हटाएँ');
    default: return '';
  }
}
