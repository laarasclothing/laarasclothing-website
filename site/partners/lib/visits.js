// Visits the customer has to choose a time for (27 Dec 2026): a missed trial or delivery, measurements the tailor
// flagged, and the free fit fix after delivery. One rule set for the app, the website and the server.
import { needsWomanFitExpert, MEASURE_KINDS } from './riders.js';
import { slotStartIst } from './trial.js';
import { visitHours, slotInHours } from './safety.js';

const HOUR = 3600000;
const PICKUP_KINDS = ['pickup', 'measurementWithPickup']; // these use "Change pickup time"
const BEFORE_READY = ['confirmed', 'picked_up', 'received_at_boutique', 'cutting', 'trial_ready', 'stitching'];

/** Tasks that start by collecting the garment from the Studio / tailor. If nobody is home it goes back there. */
export const GARMENT_KINDS = ['delivery', 'trialDelivery', 'fitCheckDelivery', 'kacchiTrial', 'repeatTrial', 'fixReturn'];
export const FIX_KINDS = ['fixPickup', 'fixReturn'];
/** Problems our rider collects the garment for. Damage, late and other problems are handled on a call. */
export const FIXABLE_ISSUES = ['fit', 'stitching'];

// What belongs to one trip only. A second visit must not start with the first rider's times (27 Dec 2026).
const TRIP_FIELDS = ['id', 'collectedAt', 'waitStartedAt', 'startedAt', 'visit', 'safety', 'leftUnsafe', 'stage', 'pickedAt', 'checkedInAt', 'checkInBy', 'checkInGeo',
  'acceptedAt', 'releasedAt', 'releasedBy', 'assignedBy', 'noRiderAlerted', 'byStudioRider', 'doneAt', 'pay', 'approved', 'onWayAt', 'onWayLeg', 'etaMin', 'outcome', 'minutesAtDoor', 'cashCollected', 'closedBy'];

/** The next visit after "customer not home": the same job with nothing left over from the first trip. */
export function retryTask(task, retryOf) {
  const t = { ...task };
  for (const k of TRIP_FIELDS) delete t[k];
  return { ...t, status: 'waitingCustomer', riderUid: null, retryOf };
}

/** Does the rider at the door have the garment, so that it must go back to the Studio / tailor? */
export const hasGarment = (task) => GARMENT_KINDS.includes(task?.kind) && !!(task.collectedAt || task.startedAt);

/**
 * The visit this order needs a time for: { need, kind, booked } or null.
 * need: 'missed' (nobody was home) | 'measure' | 'fixPickup' | 'fixReturn'. booked: { day, slot, taskId } once chosen.
 */
export function visitNeeded(o) {
  if (!o || o.status === 'cancelled') return null;
  if (o.notHome?.taskId && !PICKUP_KINDS.includes(o.notHome.kind)) return { need: 'missed', kind: o.notHome.kind, booked: null };
  if (o.measurementFlagged && BEFORE_READY.includes(o.status)) return { need: 'measure', kind: 'measurement', booked: o.remeasure || null };
  if (o.status === 'delivered' && o.issue?.state === 'open' && FIXABLE_ISSUES.includes(o.issue.kind)) {
    const f = o.issue.fix;
    if (!f || f.state === 'booked') return { need: 'fixPickup', kind: 'fixPickup', booked: f || null };
    if (['ready', 'returnBooked'].includes(f.state)) return { need: 'fixReturn', kind: 'fixReturn', booked: f.state === 'returnBooked' ? f : null };
  }
  return null;
}

/** Slots she may choose on a day: at least an hour from now; measuring only inside the safe visit hours. */
export function visitSlots(kind, day, city, now = Date.now()) {
  const measure = MEASURE_KINDS.includes(kind);
  const hours = measure ? visitHours(city, day) : null;
  return (city?.pickupSlots || []).filter((s) => slotStartIst(day, s) > now + HOUR && (!measure || slotInHours(s, hours)));
}

/** May a booked visit still be moved? Until an hour before its slot. */
export const canMoveVisit = (booked, now = Date.now()) => !!booked && now < slotStartIst(booked.day, booked.slot) - HOUR;

/** Problems with the time she chose (empty = fine). */
export function chooseVisitProblems(o, { day, slot } = {}, city, now = Date.now()) {
  const v = visitNeeded(o);
  if (!v) return ['notNeeded'];
  if (v.booked && !canMoveVisit(v.booked, now)) return ['tooLate'];
  const d = Number(day);
  if (!Number.isFinite(d) || d > now + 8 * 24 * HOUR || !visitSlots(v.kind, d, city, now).includes(slot)) return ['slot'];
  return [];
}

/** A new task for a chosen visit (measuring again, collecting or returning a fit fix). */
export function visitTask(order, kind, { day, slot }) {
  return { orderId: order.id, cityId: order.cityId, kind, day, slot, geo: order.customerGeo || null, geoExact: !!order.geoExact, status: 'offered',
    ...(kind === 'measurement' ? { womanFitExpert: needsWomanFitExpert(order), remeasure: true, flagNote: order.measurementFlagNote || '' } : {}) };
}

/** Where the chosen time is kept on the order, for a missed visit of this kind. */
export function missedVisitPatch(o, { day, slot }, taskId) {
  const kind = o.notHome?.kind;
  const when = { day, slot };
  if (kind === 'kacchiTrial') return { trial: { ...o.trial, ...when, auto: false } };
  if (kind === 'fixPickup' || kind === 'fixReturn') return { issue: { ...o.issue, fix: { ...o.issue?.fix, ...when, taskId } } };
  if (kind === 'measurement') return o.remeasure ? { remeasure: { ...o.remeasure, ...when, taskId } } : o.fabricConsult?.visit ? { fabricConsult: { ...o.fabricConsult, visit: { ...o.fabricConsult.visit, ...when } } } : {};
  if (o.delivery) return { delivery: { ...o.delivery, ...when } };
  return { trial: { ...o.trial, ...when, auto: false } };
}
