// Trial at home, fixed by the app (10 Dec 2026): when the tailor marks the garment ready for trial,
// the app books the first free delivery slot after a short lead time, preferring the customer's own
// pickup slot. The customer can move it to another slot in the next few days, a limited number of times,
// until an hour before the booked slot starts. All times are IST.

const IST = 5.5 * 3600000;
const HOUR = 3600000;
const DAY = 24 * HOUR;

/** Defaults; a city may set trialLeadHours, trialDaysAhead, trialRescheduleMax, trialLockHours. */
export const TRIAL_DEFAULTS = { trialLeadHours: 2, trialDaysAhead: 3, trialRescheduleMax: 2, trialLockHours: 1 };
const rule = (city, k) => city?.[k] ?? TRIAL_DEFAULTS[k];

/** Midnight IST of the day containing ms (as a UTC ms value). */
export const istDay = (ms) => Math.floor((ms + IST) / DAY) * DAY - IST;

/** Start (ms) of slot '10-12' on an IST day. */
export const slotStartIst = (dayMs, slot) => dayMs + (Number(String(slot).split('-')[0]) || 0) * HOUR;

/** Every slot the customer may choose: from ready + lead time, over the next trialDaysAhead days. */
export function trialOptions(readyAt, city, now = Date.now()) {
  const from = Math.max(readyAt, now) + rule(city, 'trialLeadHours') * HOUR;
  const first = istDay(from);
  const out = [];
  for (let i = 0; i < rule(city, 'trialDaysAhead') + 1; i++) {
    const day = first + i * DAY;
    for (const slot of city.pickupSlots || []) if (slotStartIst(day, slot) >= from) out.push({ day, slot, start: slotStartIst(day, slot) });
  }
  return out;
}

/** The slot the app books: the customer's pickup slot if it comes within a day of the first free one, else the first free slot. */
export function autoTrialSlot(readyAt, city, preferredSlot, now = Date.now()) {
  const opts = trialOptions(readyAt, city, now);
  if (!opts.length) return null;
  const pref = preferredSlot && opts.find((o) => o.slot === preferredSlot && o.start - opts[0].start < DAY);
  const pick = pref || opts[0];
  return { day: pick.day, slot: pick.slot, auto: true, changes: 0 };
}

/** Can the customer move the trial to {day, slot}? Returns a list of problems (empty = yes). */
export function rescheduleProblems(order, choice, city, now = Date.now()) {
  const p = [];
  if (!['trial_ready', 'ready_for_pickup'].includes(order.status) || !order.trial || (order.status === 'ready_for_pickup' && order.kacchiDone)) p.push('notReady'); // kacchi trial (14 Dec 2026) or trial at delivery
  else {
    if ((order.trial.changes || 0) >= rule(city, 'trialRescheduleMax')) p.push('tooManyChanges');
    if (now > slotStartIst(order.trial.day, order.trial.slot) - rule(city, 'trialLockHours') * HOUR) p.push('tooLate');
    const readyAt = (order.status === 'trial_ready' ? order.trialReadyAt : order.readyAt) || now;
    if (!trialOptions(readyAt, city, now).some((o) => o.day === choice?.day && o.slot === choice?.slot)) p.push('slot');
    if (order.trial.day === choice?.day && order.trial.slot === choice?.slot) p.push('same');
  }
  return p;
}

/** The order's trial after a customer change. */
export const rescheduled = (trial, choice) => ({ day: choice.day, slot: choice.slot, auto: false, changes: (trial.changes || 0) + 1 });

/** Changes left for the customer. */
export const changesLeft = (trial, city) => Math.max(0, rule(city, 'trialRescheduleMax') - (trial?.changes || 0));

/** Is the order waiting for a trial the customer can see and move? (kacchi trial, or trial at delivery for older orders and alterations) */
export const trialOpen = (o) => !!o?.trial && (o.status === 'trial_ready' || (o.status === 'ready_for_pickup' && !o.kacchiDone));
