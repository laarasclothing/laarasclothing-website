// Order status steps and who may move them (screens 7, 11, 12, 46; FB-03).

import { istDay } from './trial.js';

export const STATUSES = ['confirmed', 'picked_up', 'received_at_boutique', 'cutting', 'trial_ready', 'stitching', 'ready_for_pickup', 'out_for_delivery', 'delivered'];
const TAILOR_STEPS = { picked_up: 'received_at_boutique', received_at_boutique: 'cutting', cutting: 'stitching', stitching: 'ready_for_pickup' };
const DAY = 86400000;

/**
 * Kacchi silai trial (Lalit, 14 Dec 2026): every stitching order with a trial is tried on in temporary
 * (kacchi) stitching, about 2/3 of the way to the ready date. The rider always takes it back to the tailor,
 * who then does the final stitching. Customers may still skip the trial (with a warning); alterations keep
 * the 2-minute fit check at delivery. Trial at Laara's cost: no extra fee.
 */
export const hasKacchiTrial = (o) => !!o && o.deliveryKind === 'trialDelivery' && !o.trialSkipped;

/** The next status a tailor may set, or null. Walk-ins also start at 'received_at_boutique'. */
export function nextTailorStatus(status, order = null) {
  if (status === 'cutting' && hasKacchiTrial(order) && !order.kacchiDone) return 'trial_ready';
  return TAILOR_STEPS[status] ?? null;
}

/** The customer's timeline steps for this order. */
export function orderSteps(o) {
  const kacchi = hasKacchiTrial(o) || o?.kacchiDone;
  return ['confirmed', 'picked_up', 'received_at_boutique', 'cutting', ...(kacchi ? ['trial_ready'] : []), 'stitching', 'ready_for_pickup', 'delivered'];
}

const ms = (v) => (v == null ? null : typeof v === 'number' ? v : v.toMillis ? v.toMillis() : v.toDate ? v.toDate().getTime() : Date.parse(v));

/** Expected day of a step that hasn't happened yet (19 Dec 2026, "a date for each stage"), from the pickup day and
 * the ready date: received the pickup day, cutting the next day, stitching after the trial (or half way), delivered
 * the ready date. Null when the dates aren't known. */
export function expectedStepMs(o, step) {
  const start = ms(o?.pickupDay);
  const ready = ms(o?.readyDate);
  if (start == null || !ready || ready < start) return null;
  const span = Math.max(0, Math.round((ready - start) / DAY));
  if (step === 'received_at_boutique') return start;
  if (step === 'cutting') return start + Math.min(1, span) * DAY;
  if (step === 'stitching') {
    const trial = (hasKacchiTrial(o) || o.kacchiDone) ? ms(o.trial?.day) ?? plannedTrialMs(o) : null;
    return trial != null ? istDay(trial) + DAY : start + Math.round(span / 2) * DAY; // the day after the trial
  }
  if (step === 'delivered') return ready;
  return null;
}

/**
 * Lalit 27 Dec 2026: after the kacchi trial, the final stitching takes the next day and delivery is the day after,
 * at the earliest. So with a kacchi trial: at the tailor on the pickup day, cutting + kacchi silai the next day, trial
 * 2 days after pickup at the earliest, final stitching the day after the trial, ready 2 days after the trial.
 */
export const TRIAL_TO_READY_DAYS = 2;
const EARLIEST_TRIAL_DAYS = 2; // after the pickup day
const SIX_PM = 18 * 3600000;
/** Earliest ready time (6 pm IST) for a kacchi-trial order picked up on pickupDayMs. */
export const kacchiReadyMin = (pickupDayMs) => istDay(pickupDayMs) + (EARLIEST_TRIAL_DAYS + TRIAL_TO_READY_DAYS) * DAY + SIX_PM;
/** The ready date with the kacchi-trial gaps kept (only for orders with a kacchi trial and a pickup day). */
export function readyWithTrialGap(o, readyMs) {
  const pick = ms(o?.pickupDay);
  if (!readyMs || pick == null || !hasKacchiTrial(o)) return readyMs;
  return Math.max(readyMs, kacchiReadyMin(pick));
}

/** Planned day of the kacchi trial: 2/3 of the way from the pickup to the ready date, but at least 2 days after the
 * pickup and at least 2 days before the ready date (27 Dec 2026). */
export function plannedTrialMs(o) {
  const start = ms(o?.pickupDay) ?? ms(o?.createdAt);
  const ready = ms(o?.readyDate);
  if (start == null || !ready || ready <= start) return null;
  const s = istDay(start);
  const twoThirds = s + Math.round(((ready - start) * 2) / 3 / DAY) * DAY;
  const latest = istDay(ready) - TRIAL_TO_READY_DAYS * DAY;
  return Math.max(s + Math.min(EARLIEST_TRIAL_DAYS * DAY, Math.max(0, latest - s)), Math.min(twoThirds, latest));
}

/** Ready date once the trial is on trialDayMs: never earlier than before, at least 2 days after the trial (final
 * stitching the next day, delivery the day after: Lalit 27 Dec 2026), and at least the last third after the trial. */
export function readyAfterTrial(o, trialDayMs) {
  const start = ms(o?.pickupDay) ?? ms(o?.createdAt);
  const ready = ms(o?.readyDate);
  if (!ready || !trialDayMs) return ready;
  const rest = Math.max(TRIAL_TO_READY_DAYS, Math.round((ready - (start ?? ready)) / 3 / DAY)) * DAY;
  return Math.max(ready, istDay(trialDayMs) + rest + SIX_PM);
}

/** Ready date after the customer moves the pickup: a later pickup pushes it back by the same number of days. */
export function readyAfterPickupMove(o, newPickupDayMs) {
  const ready = ms(o?.readyDate);
  const old = ms(o?.pickupDay);
  if (!ready || old == null || !(newPickupDayMs > old)) return ready;
  return ready + Math.round((newPickupDayMs - old) / DAY) * DAY;
}

/**
 * Check a tailor's status change. 'received_at_boutique' needs the fabric L × B (FB-03);
 * 'ready_for_pickup' needs at least one garment photo (46).
 */
export function tailorStatusProblems(order, next, data = {}) {
  if (nextTailorStatus(order.status, order) !== next) return ['notNextStep'];
  const p = [];
  if (next === 'received_at_boutique') {
    if (!(data.l > 0 && data.l < 20)) p.push('lengthM');
    if (!(data.b > 0 && data.b < 80)) p.push('widthIn');
  }
  if (next === 'ready_for_pickup' && !(data.photoUrls?.length > 0)) p.push('photo');
  if (next === 'ready_for_pickup' && order.returnTrip?.state === 'on_way') p.push('notBack'); // garment still coming back from the trial
  return p;
}

/** Fabric length check across the three records (customer, rider, tailor): flag > 10% difference. */
export function fabricMismatch(fabricLength) {
  const vals = ['customer', 'rider', 'tailor'].map((k) => fabricLength?.[k]?.l).filter((v) => v > 0);
  if (vals.length < 2) return false;
  return (Math.max(...vals) - Math.min(...vals)) / Math.max(...vals) > 0.1;
}

/** Walk-in order (13): commission-free; balance = total − advance. */
export function walkInTotals({ items, advance = 0 }) {
  const total = (items || []).reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
  return { total, advance: Math.min(advance, total), balance: Math.max(0, total - advance) };
}

/**
 * Trial with changes (11 Dec 2026, Lalit), or nobody home at a trial or delivery (27 Dec 2026, why: 'notHome'):
 * the rider takes the garment straight back to the tailor.
 * The return task is given to the same rider; it is done when the tailor confirms the garment is back.
 */
export function returnTripTask(order, orderId, riderUid, trialTask, why = 'trial') {
  return {
    kind: 'returnToTailor', why, orderId, cityId: order.cityId, orderNo: order.no, garment: order.garment,
    slot: trialTask?.slot || order.trial?.slot || order.pickupSlot, day: trialTask?.day || null,
    area: order.tailorArea || '', tailorName: order.tailorName || '', geo: null,
    status: 'accepted', riderUid,
  };
}

/** May the tailor confirm the garment is back? */
export const canConfirmReturn = (order, uid) => !!order && order.returnTrip?.state === 'on_way' && (order.tailorUid === uid || order.stitchTailorUid === uid);
