// Riders and Fit Experts (screens 15–17, 53, 58, 60–64; RD-01..RD-11, PY-03, PY-04).
import { distanceKm } from './matching.js';
import { deliveryKind } from './pricing.js';
import { namesMatch } from './kyc.js';
import { istDay, slotStartIst } from './trial.js';

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const TRIAL_KINDS = ['trialDelivery', 'repeatTrial', 'kacchiTrial'];
export const MEASURE_KINDS = ['measurement', 'measurementWithPickup'];
/** Outfit on rent (30 Dec 2026): take it to the renter, bring it back, home trial (FitXprt-style visit, trial training needed). */
export const RENT_TASK_KINDS = ['rentDeliver', 'rentCollect', 'rentTrial'];

/** Pay for one completed task (RD-06). prevGeo = previous stop on the same run, if any. */
export function taskPay(task, rates, prevGeo = null) {
  if (task.byStudioRider) return 0;
  if (task.outcome === 'notHome') return rates.notHome;
  const base = {
    pickup: rates.stop, delivery: rates.stop, fitCheckDelivery: rates.stop, sample: rates.stop, returnToTailor: rates.stop, fixPickup: rates.stop, fixReturn: rates.stop,
    trialDelivery: rates.trial, repeatTrial: rates.trial, kacchiTrial: rates.trial,
    measurement: rates.measurement, measurementWithPickup: rates.measurementWithPickup,
    rentDeliver: rates.stop, rentCollect: rates.stop, rentTrial: rates.trial,
  }[task.kind];
  if (base == null) throw new Error(`Unknown task kind: ${task.kind}`);
  const plainStop = base === rates.stop;
  const near = plainStop && prevGeo && task.geo && distanceKm(prevGeo, task.geo) <= rates.nearbyKm;
  const extraKm = Math.max(0, Math.ceil((task.km ?? 0) - 3));
  return (near ? rates.nearbyStop : base) + extraKm * rates.perKmAfter3;
}

/** Weekly bonus (RD-07): highest slab reached; none if blocked by a complaint or missed deposit. */
export function weeklyBonus(completedTasks, slabs, blocked = false) {
  if (blocked) return 0;
  return slabs.reduce((best, [n, amt]) => (completedTasks >= n ? Math.max(best, amt) : best), 0);
}

// Gender and date of birth on 82 (12 Dec 2026). Only women can be Woman Fit Experts, set from gender, never a self-toggle.
export const GENDERS = ['female', 'male', 'other'];
export const MIN_RIDER_AGE = 18;
const WOMENS_GARMENTS = ['blouse', 'kurti', 'bottoms', 'lehenga'];
/** Age in whole years from 'DD/MM/YYYY' (or null if the date is not real). */
export function ageFrom(dob, now = Date.now()) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dob || '').trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const born = new Date(y, mo - 1, d);
  if (born.getFullYear() !== y || born.getMonth() !== mo - 1 || born.getDate() !== d) return null;
  const today = new Date(now);
  let age = today.getFullYear() - y;
  if (today.getMonth() < mo - 1 || (today.getMonth() === mo - 1 && today.getDate() < d)) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}
export const isWomanFitExpert = (r) => r?.type === 'fitExpert' && r?.gender === 'female';
/** Women's stitching measured at home goes only to women Fit Experts (12 Dec 2026). */
export const needsWomanFitExpert = (order) => !!order.fitExpertVisit?.woman || WOMENS_GARMENTS.includes(order.garment);

/** Problems before a rider sign-up can be submitted (60–63). */
// Lalit 27 Dec 2026: vehicle number and driving licence are required for every rider, Studio riders too,
// so a rider needs a motor vehicle (a cycle has neither).
export const RIDER_VEHICLES = ['bike', 'scooter'];
const compact = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Vehicle number as typed ("HR 16 AB 1234", "22 BH 1234 AA") → "HR16AB1234", or '' if it isn't one. */
export function cleanVehicleNo(v) {
  const s = compact(v);
  return /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(s) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(s) ? s : '';
}
/** Driving licence number ("HR-1620190012345", "HR16 20190012345") → "HR1620190012345", or '' if it isn't one. */
export function cleanDlNo(v) {
  const s = compact(v);
  return /^[A-Z]{2}[0-9]{2}[0-9A-Z]{6,14}$/.test(s) ? s : '';
}

export function riderSignUpProblems(r) {
  const p = [];
  if (!['rider', 'fitExpert'].includes(r.type)) p.push('type');
  if (!r.name || r.name.trim().length < 2) p.push('name');
  if (!GENDERS.includes(r.gender)) p.push('gender');
  const age = ageFrom(r.dob);
  if (age == null || age < MIN_RIDER_AGE) p.push('age');
  if (!r.zones?.length) p.push('zones');
  if (!RIDER_VEHICLES.includes(r.vehicle)) p.push('vehicle');
  if (!cleanVehicleNo(r.vehicleNo)) p.push('vehicleNo');
  const d = r.documents || {};
  if (!d.aadhaarVerified && (!d.aadhaarPhotoUrl || !/^\d{4}$/.test(d.aadhaarLast4 || ''))) p.push('aadhaar');
  // Lalit 15 Dec 2026: the name must match the Aadhaar from DigiLocker, and every partner gives a PAN.
  if (d.aadhaarVerified && d.aadhaarName && !namesMatch(r.name, d.aadhaarName)) p.push('nameAadhaar');
  if (!PAN_RE.test(String(r.pan || '').trim().toUpperCase())) p.push('pan'); // aadhaarVerified: DigiLocker, set by the server (14 Dec 2026)
  if (!d.selfieUrl) p.push('selfie');
  if (!cleanDlNo(d.dlNo)) p.push('dlNo');
  if (!d.licenceUrl || !d.rcUrl) p.push('licence');
  const pv = r.policeVerification || {};
  if (!(pv.fileUrl || pv.status === 'helping')) p.push('police');
  if (!r.emergencyContact?.name || !/^\d{10}$/.test(r.emergencyContact?.phone || '')) p.push('emergency');
  if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(r.payout?.upi || '')) p.push('upi');
  if (!r.rulesAcceptedAt) p.push('rules');
  return p;
}

/** Status steps shown on 63. */
export const RIDER_STEPS = ['submitted', 'docs_checked', 'police', 'training', 'active'];

/** A Studio rider may hold tasks of at most this many orders at a time (Lalit 15 Dec 2026). */
export const STUDIO_RIDER_MAX_ORDERS = 10;

/** Can this rider be offered this task? (RD-03, RD-04, PY-03). openOrderIds: orders the rider already has open tasks on. */
export function canTakeTask(rider, task, cashLimit, openOrderIds = []) {
  if (rider.status !== 'active') return 'notActive';
  if (rider.policeVerification?.status !== 'accepted') return 'police';
  if ((TRIAL_KINDS.includes(task.kind) || task.kind === 'rentTrial') && !rider.training?.trialDone) return 'trialTraining';
  if (MEASURE_KINDS.includes(task.kind) && !(rider.type === 'fitExpert' && rider.training?.fitExpertTestPassed)) return 'fitExpertTest';
  // Studio riders are exempt from the woman-FitXprt rule (Lalit 15 Dec 2026).
  if (task.womanFitExpert && !rider.studio && !rider.training?.womanFitExpert) return 'womanRequested';
  // Studio rider / Fit Expert (Lalit 15 Dec 2026): Laara's own person, may take any task any number of times.
  if (!rider.studio && (rider.cashInHand ?? 0) >= cashLimit) return 'cashLimit';
  const orders = new Set(openOrderIds);
  if (rider.studio && !orders.has(task.orderId) && orders.size >= STUDIO_RIDER_MAX_ORDERS) return 'studioMax';
  return null;
}

/** Trial timer at the door (RD-09): after the limit the rider may close with notes. */
export function trialClock(startedAt, now = Date.now(), limitMin = 15) {
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  return { secs, minutes: Math.floor(secs / 60), overLimit: secs >= limitMin * 60 };
}

/** Fit Expert check-in (64): GPS within 150 m of the customer's address. */
export const withinMeters = (a, b, m) => distanceKm(a, b) * 1000 <= m;

/**
 * Tasks to create when an order reaches a status. confirmed → pickup (or measurement with pickup when a
 * Fit Expert visit was booked); ready_for_pickup → delivery with free trial, 2-minute fit check, or plain.
 */
export function tasksForOrder(order, status) {
  const common = { orderId: order.id, cityId: order.cityId, slot: order.pickupSlot, day: order.pickupDay || null, geo: order.customerGeo || null, geoExact: !!order.geoExact, status: 'offered' };
  if (status === 'confirmed') {
    return [{ ...common, kind: order.measureMethod === 'fitExpert' ? 'measurementWithPickup' : 'pickup', womanFitExpert: order.measureMethod === 'fitExpert' && needsWomanFitExpert(order) }];
  }
  if (status === 'trial_ready') {
    // Kacchi silai trial (14 Dec 2026) in the slot the app booked (order.trial); the rider brings it back to the tailor.
    if (!order.trial) return [];
    return [{ ...common, slot: order.trial.slot, day: order.trial.day, kind: 'kacchiTrial' }];
  }
  if (status === 'ready_for_pickup') {
    // Delivery goes in the slot the app booked: order.trial (alterations, older trial orders) or order.delivery.
    const when = order.delivery || order.trial;
    if (when) Object.assign(common, { slot: when.slot, day: when.day });
    const kind = order.kacchiDone ? 'fitCheckDelivery' // 2-minute fit check after the kacchi trial
      : deliveryKind({ isAlteration: order.deliveryKind === 'fitCheckDelivery', trialWanted: order.trialWanted && !order.trialSkipped });
    return [{ ...common, kind }];
  }
  return [];
}

/** A task no rider accepted within N minutes of its slot opening goes to the Studio rider (RD-08). */
export function isUnclaimed(task, slotStartMs, now, minutes) {
  return task.status === 'offered' && now - slotStartMs >= minutes * 60000;
}

/** Slot '10-12' on a date → start time in ms, always in Indian time (the server runs in UTC, 26 Dec 2026). */
export const slotStart = (slotId, day = new Date()) => slotStartIst(istDay(new Date(day).getTime()), slotId);

/** Cash in hand after collecting (PY-03): new tasks pause at the limit. */
export function cashAfterCollect(cashInHand, amount, limit) {
  const total = cashInHand + amount;
  return { cashInHand: total, paused: total >= limit };
}

/** 4-digit handover code shown in the customer's app (pickup, delivery, OTP approval). */
export const newCode = (rand = Math.random) => String(Math.floor(1000 + rand() * 9000));

/**
 * "Customer not home" (walk-through 11 Dec 2026): the rider first starts a wait at the door, and may mark the
 * customer not home only after waitMin minutes. Returns the milliseconds still to wait, or null if no wait started.
 */
export function notHomeWaitLeft(task, now = Date.now(), waitMin = 10) {
  if (!task?.waitStartedAt) return null;
  return Math.max(0, task.waitStartedAt + waitMin * 60000 - now);
}
