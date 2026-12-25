// Colours a customer can pick for the free design card (18 Dec 2026, option A). Only for the picture: the real
// garment is made in the customer's own fabric. Names are in the locales under colour.<id>.
export const COLOURS = [
  { id: 'red', hex: '#C62828' }, { id: 'maroon', hex: '#7B1E2B' }, { id: 'rani', hex: '#C2185B' },
  { id: 'peach', hex: '#F2A285' }, { id: 'orange', hex: '#E8742C' }, { id: 'mustard', hex: '#D4A017' },
  { id: 'parrot', hex: '#4CAF50' }, { id: 'bottle', hex: '#1E5E3A' }, { id: 'sky', hex: '#6FA8DC' },
  { id: 'royal', hex: '#1F4FA8' }, { id: 'navy', hex: '#1C2A4A' }, { id: 'purple', hex: '#6A1B9A' },
];
export const colourById = (id) => COLOURS.find((c) => c.id === id) || null;
export const cleanColour = (id) => (colourById(id) ? id : null);

// Fabric photo → nearest colour (19 Dec 2026). Compares in a rough perceptual space (CIE Lab) so dark and
// light shades of the same hue land on the right swatch.
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function lab([r, g, b]) {
  const lin = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), y = f(R * 0.2126 + G * 0.7152 + B * 0.0722), z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function nearestColour(rgb) {
  if (!Array.isArray(rgb) || rgb.length < 3 || rgb.some((v) => !Number.isFinite(v))) return null;
  const a = lab(rgb);
  let best = null, bestD = Infinity;
  for (const c of COLOURS) {
    const b = lab(hexRgb(c.hex));
    const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    if (d < bestD) { bestD = d; best = c.id; }
  }
  return best;
}
// Middle half of the photo (the fabric, not the floor or a hand), every few pixels; data is RGBA.
export function middleColour(data, width, height) {
  if (!data || !width || !height) return null;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 120));
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.floor(height / 4); y < Math.ceil(height * 3 / 4); y += step) {
    for (let x = Math.floor(width / 4); x < Math.ceil(width * 3 / 4); x += step) {
      const i = (y * width + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
  }
  return n ? [r / n, g / n, b / n] : null;
}
