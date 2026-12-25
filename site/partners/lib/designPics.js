// Exact design picture (19 Dec 2026, Lalit): after booking, the app makes one AI picture of the customer's exact
// design (style + neck, sleeve, back + colour). One revision is free; each further one costs the city's
// fees.designPicture (₹12 unless the admin changes it), added to the order's bill. Changes close once the order
// is picked up. Alterations get no picture.
export const DESIGN_PIC_FREE_REVISIONS = 1;
export const DESIGN_PIC_DEFAULT_FEE = 12;
export const DESIGN_PIC_NOTE_MAX = 200;
/** Statuses where the picture can still be made or revised: before pickup. */
export const DESIGN_PIC_OPEN = ['awaiting_tailor', 'confirmed'];

export const designPicFee = (order) => {
  const f = Number(order?.fees?.designPicture);
  return Number.isFinite(f) && f >= 0 ? f : DESIGN_PIC_DEFAULT_FEE;
};

/** Why no (more) picture can be made now, or '' when it can. */
export function designPicBlock(order) {
  if (!order) return 'noOrder';
  if (order.garment === 'alteration') return 'alteration';
  const made = (order.designPics || []).length;
  if (made > 0 && !DESIGN_PIC_OPEN.includes(order.status)) return 'pickedUp';
  if (['cancelled', 'delivered'].includes(order.status)) return 'closed';
  return '';
}

/** What the next picture costs the customer: 0 for the first picture and the free revision(s). */
export function nextDesignPicCharge(order) {
  const made = (order?.designPics || []).length;
  return made <= DESIGN_PIC_FREE_REVISIONS ? 0 : designPicFee(order);
}

/** Free revisions left (the first picture is not a revision). */
export const freeRevisionsLeft = (order) => Math.max(0, DESIGN_PIC_FREE_REVISIONS + 1 - (order?.designPics || []).length);

/** Total the customer owes for extra pictures. */
export const designPicCharges = (order) => (order?.designPics || []).reduce((s, p) => s + (p.charge || 0), 0);

/** The prompt for the picture: names of the chosen style and designs, the colour, and the customer's note. */
export function designPicPrompt({ styleName, parts = [], colourName, note, fabric = false }) {
  const bits = parts.filter((p) => p && p.name).map((p) => `${p.kind}: ${p.name}`);
  return [
    `Realistic catalogue photo of a ${styleName} (Indian tailoring), stitched and displayed on a plain white dress-form mannequin`,
    'against a plain soft cream wall, soft daylight, whole garment in frame, centred, no people, no text, no logos.',
    'The first reference image shows the style; any other reference images show the chosen design details. Follow them closely.',
    bits.length ? `Design details: ${bits.join('; ')}.` : '',
    fabric ? 'The LAST reference image is a photo of the customer\'s own fabric: make the main garment in that fabric, copying its colour, print and texture.' : '',
    colourName && !fabric ? `Main fabric colour: ${colourName}.` : '',
    note ? `Customer's request: ${String(note).slice(0, DESIGN_PIC_NOTE_MAX)}.` : '',
  ].filter(Boolean).join(' ');
}

/** Colour words for the picture prompt (English, with the hex as a guide). */
export const COLOUR_WORDS = { red: 'red', maroon: 'maroon', rani: 'rani pink (deep magenta)', peach: 'peach', orange: 'orange',
  mustard: 'mustard yellow', parrot: 'parrot green', bottle: 'bottle green', sky: 'sky blue', royal: 'royal blue', navy: 'navy blue', purple: 'purple' };
