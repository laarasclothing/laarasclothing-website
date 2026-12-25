// Seed for measurementTemplates/{garmentId} (part D1), from claude/Laara_Fit_Expert_Measurements.md.
// Inches, nearest ¼". double = taken twice; choice = shown in the mirror and confirmed by the customer.
// Ranges are first guesses — confirm with 2–3 Bhiwani master tailors.

const F = (en, hi, pa, min, max, extra = {}) => ({ label: { en, hi, pa }, unit: 'in', step: 0.25, min, max, ...extra });

export const FIELDS = {
  length: F('Length', 'लंबाई', 'ਲੰਬਾਈ', 8, 60, { choice: true }),
  upperChest: F('Upper chest', 'ऊपरी छाती', 'ਉੱਪਰਲੀ ਛਾਤੀ', 24, 56),
  bust: F('Bust', 'छाती (बस्ट)', 'ਛਾਤੀ (ਬਸਟ)', 26, 60, { double: true }),
  underBust: F('Under-bust', 'बस्ट के नीचे', 'ਬਸਟ ਦੇ ਹੇਠਾਂ', 22, 54),
  waist: F('Waist', 'कमर', 'ਕਮਰ', 20, 60, { double: true }),
  hip: F('Hip', 'हिप', 'ਹਿੱਪ', 26, 64, { double: true }),
  shoulder: F('Shoulder', 'कंधा', 'ਮੋਢਾ', 11, 22),
  armhole: F('Armhole', 'आर्महोल', 'ਆਰਮਹੋਲ', 12, 26),
  sleeveLength: F('Sleeve length', 'बाजू की लंबाई', 'ਬਾਂਹ ਦੀ ਲੰਬਾਈ', 2, 26, { choice: true }),
  sleeveRound: F('Sleeve round', 'बाजू की गोलाई', 'ਬਾਂਹ ਦੀ ਗੋਲਾਈ', 7, 20),
  frontNeck: F('Front neck depth', 'आगे का गला', 'ਅੱਗੇ ਦਾ ਗਲਾ', 3, 12, { choice: true }),
  backNeck: F('Back neck depth', 'पीछे का गला', 'ਪਿੱਛੇ ਦਾ ਗਲਾ', 2, 14, { choice: true }),
  shoulderToApex: F('Shoulder to bust point', 'कंधे से बस्ट पॉइंट', 'ਮੋਢੇ ਤੋਂ ਬਸਟ ਪੁਆਇੰਟ', 7, 14),
  apexToApex: F('Bust point gap', 'बस्ट पॉइंट के बीच दूरी', 'ਬਸਟ ਪੁਆਇੰਟਾਂ ਵਿਚਕਾਰ ਦੂਰੀ', 5, 10),
  biceps: F('Biceps', 'बाइसेप्स', 'ਬਾਈਸੈਪਸ', 8, 22),
  sleeveEnd: F('Round at sleeve end', 'बाजू के सिरे की गोलाई', 'ਬਾਂਹ ਦੇ ਸਿਰੇ ਦੀ ਗੋਲਾਈ', 5, 18),
  waistLength: F('Shoulder to waist', 'कंधे से कमर', 'ਮੋਢੇ ਤੋਂ ਕਮਰ', 12, 22),
  slitLength: F('Slit length', 'स्लिट की लंबाई', 'ਸਲਿਟ ਦੀ ਲੰਬਾਈ', 4, 30, { choice: true }),
  frontLength: F('Front length', 'आगे की लंबाई', 'ਅੱਗੇ ਦੀ ਲੰਬਾਈ', 20, 50, { choice: true }),
  backLength: F('Back length', 'पीछे की लंबाई', 'ਪਿੱਛੇ ਦੀ ਲੰਬਾਈ', 20, 56, { choice: true }),
  neckRound: F('Neck round', 'गले की गोलाई', 'ਗਲੇ ਦੀ ਗੋਲਾਈ', 11, 22),
  neckWidth: F('Neck width', 'गले की चौड़ाई', 'ਗਲੇ ਦੀ ਚੌੜਾਈ', 6, 14, { choice: true }),
  strapWidth: F('Strap width', 'स्ट्रैप की चौड़ाई', 'ਸਟ੍ਰੈਪ ਦੀ ਚੌੜਾਈ', 0.5, 4, { choice: true }),
  wrist: F('Wrist / hand round', 'कलाई / हाथ की गोलाई', 'ਗੁੱਟ / ਹੱਥ ਦੀ ਗੋਲਾਈ', 5, 12),
  fullLength: F('Full length (in footwear)', 'पूरी लंबाई (चप्पल पहनकर)', 'ਪੂਰੀ ਲੰਬਾਈ (ਜੁੱਤੀ ਪਾ ਕੇ)', 36, 64, { choice: true }),
  mohri: F('Bottom opening (mohri)', 'मोहरी', 'ਮੋਹਰੀ', 5, 30, { choice: true }),
  bottomRound: F('Bottom round', 'नीचे की गोलाई', 'ਹੇਠਾਂ ਦੀ ਗੋਲਾਈ', 5, 40, { choice: true }),
  crotchDepth: F('Crotch depth', 'क्रॉच डेप्थ (मोरी)', 'ਕ੍ਰੌਚ ਡੈਪਥ', 8, 16),
  thigh: F('Thigh', 'जांघ', 'ਪੱਟ', 14, 36),
  knee: F('Knee', 'घुटना', 'ਗੋਡਾ', 10, 24),
  calf: F('Calf', 'पिंडली', 'ਪਿੰਨੀ', 9, 22),
  ankle: F('Ankle', 'टखना', 'ਗਿੱਟਾ', 7, 14),
  inseam: F('Inseam', 'अंदर की लंबाई', 'ਅੰਦਰਲੀ ਲੰਬਾਈ', 20, 38),
  outseam: F('Outseam (side length)', 'बाहर की लंबाई', 'ਬਾਹਰਲੀ ਲੰਬਾਈ', 30, 46, { choice: true }),
  waistToKnee: F('Waist to knee', 'कमर से घुटना', 'ਕਮਰ ਤੋਂ ਗੋਡਾ', 18, 28),
  kneeRound: F('Knee round', 'घुटने की गोलाई', 'ਗੋਡੇ ਦੀ ਗੋਲਾਈ', 12, 30),
  waistToFloor: F('Waist to floor (in footwear)', 'कमर से ज़मीन (चप्पल पहनकर)', 'ਕਮਰ ਤੋਂ ਜ਼ਮੀਨ (ਜੁੱਤੀ ਪਾ ਕੇ)', 30, 48, { choice: true }),
  flarePoint: F('Flare point from waist', 'कमर से फ्लेयर पॉइंट', 'ਕਮਰ ਤੋਂ ਫਲੇਅਰ ਪੁਆਇੰਟ', 15, 30, { choice: true }),
  chest: F('Chest', 'छाती', 'ਛਾਤੀ', 20, 60, { double: true }),
  stomach: F('Stomach', 'पेट', 'ਪੇਟ', 20, 64, { double: true }),
  seat: F('Seat', 'सीट (हिप)', 'ਸੀਟ (ਹਿੱਪ)', 24, 64, { double: true }),
  neck: F('Neck', 'गला', 'ਗਲਾ', 10, 22),
  height: F('Height', 'कद', 'ਕੱਦ', 24, 72),
};

export const TEMPLATES = {
  blouse: {
    name: { en: 'Blouse', hi: 'ब्लाउज़', pa: 'ਬਲਾਊਜ਼' }, audience: 'women',
    core: ['length', 'upperChest', 'bust', 'underBust', 'waist', 'shoulder', 'armhole', 'sleeveLength', 'sleeveRound', 'frontNeck', 'backNeck', 'shoulderToApex', 'apexToApex'],
    styles: [
      { id: 'collar', label: { en: 'Collar', hi: 'कॉलर', pa: 'ਕਾਲਰ' }, adds: ['neckRound'] },
      { id: 'boatNeck', label: { en: 'Boat neck', hi: 'बोट नेक', pa: 'ਬੋਟ ਨੈੱਕ' }, adds: ['neckWidth'] },
      { id: 'halter', label: { en: 'Halter / strappy', hi: 'हॉल्टर / स्ट्रैपी', pa: 'ਹਾਲਟਰ / ਸਟ੍ਰੈਪੀ' }, adds: ['neckRound', 'strapWidth'] },
      { id: 'longSleeves', label: { en: 'Elbow / ¾ / full sleeves', hi: 'कोहनी / ¾ / पूरी बाजू', pa: 'ਕੂਹਣੀ / ¾ / ਪੂਰੀ ਬਾਂਹ' }, adds: ['sleeveEnd', 'wrist'] },
    ],
    extras: ['braSize'],
  },
  kurti: {
    name: { en: 'Kurti / suit top', hi: 'कुर्ती / सूट', pa: 'ਕੁੜਤੀ / ਸੂਟ' }, audience: 'women',
    core: ['length', 'bust', 'waist', 'hip', 'shoulder', 'armhole', 'sleeveLength', 'biceps', 'sleeveEnd', 'frontNeck', 'backNeck', 'waistLength'],
    styles: [
      { id: 'slits', label: { en: 'Side slits', hi: 'साइड स्लिट', pa: 'ਸਾਈਡ ਸਲਿਟ' }, adds: ['slitLength'] },
      { id: 'highLow', label: { en: 'High-low', hi: 'हाई-लो', pa: 'ਹਾਈ-ਲੋ' }, adds: ['frontLength', 'backLength'] },
      { id: 'shirtStyle', label: { en: 'Shirt style / collar', hi: 'शर्ट स्टाइल / कॉलर', pa: 'ਸ਼ਰਟ ਸਟਾਈਲ / ਕਾਲਰ' }, adds: ['neckRound'] },
      { id: 'anarkali', label: { en: 'Anarkali / flared', hi: 'अनारकली / फ्लेयर', pa: 'ਅਨਾਰਕਲੀ / ਫਲੇਅਰ' }, adds: ['fullLength'] },
      { id: 'fullSleeves', label: { en: 'Full sleeves', hi: 'पूरी बाजू', pa: 'ਪੂਰੀ ਬਾਂਹ' }, adds: ['wrist'] },
    ],
  },
  bottoms: {
    name: { en: 'Salwar / pants', hi: 'सलवार / पैंट', pa: 'ਸਲਵਾਰ / ਪੈਂਟ' }, audience: 'women',
    core: ['length', 'waist', 'hip'],
    styles: [
      { id: 'salwar', label: { en: 'Salwar / patiala', hi: 'सलवार / पटियाला', pa: 'ਸਲਵਾਰ / ਪਟਿਆਲਾ' }, adds: ['mohri'] },
      { id: 'palazzo', label: { en: 'Palazzo', hi: 'प्लाज़ो', pa: 'ਪਲਾਜ਼ੋ' }, adds: ['bottomRound', 'crotchDepth'] },
      { id: 'pants', label: { en: 'Pants', hi: 'पैंट', pa: 'ਪੈਂਟ' }, adds: ['thigh', 'knee', 'calf', 'bottomRound', 'crotchDepth', 'inseam'] },
      { id: 'churidar', label: { en: 'Churidar', hi: 'चूड़ीदार', pa: 'ਚੂੜੀਦਾਰ' }, adds: ['thigh', 'knee', 'calf', 'ankle', 'crotchDepth'] },
      { id: 'sharara', label: { en: 'Sharara / gharara', hi: 'शरारा / गरारा', pa: 'ਸ਼ਰਾਰਾ / ਗਰਾਰਾ' }, adds: ['waistToKnee', 'kneeRound'] },
    ],
  },
  lehenga: {
    name: { en: 'Skirt / lehenga', hi: 'स्कर्ट / लहंगा', pa: 'ਸਕਰਟ / ਲਹਿੰਗਾ' }, audience: 'women',
    core: ['waist', 'hip', 'waistToFloor'],
    styles: [
      { id: 'mermaid', label: { en: 'Mermaid', hi: 'मरमेड', pa: 'ਮਰਮੇਡ' }, adds: ['thigh', 'knee', 'flarePoint'] },
      { id: 'withBlouse', label: { en: 'With blouse', hi: 'ब्लाउज़ के साथ', pa: 'ਬਲਾਊਜ਼ ਨਾਲ' }, includes: 'blouse' },
    ],
    extras: ['heelHeight'],
  },
  mensTop: {
    name: { en: "Men's shirt / kurta", hi: 'पुरुष शर्ट / कुर्ता', pa: 'ਮਰਦਾਨਾ ਸ਼ਰਟ / ਕੁੜਤਾ' }, audience: 'men',
    core: ['length', 'chest', 'stomach', 'seat', 'shoulder', 'neck', 'sleeveLength', 'biceps', 'wrist'],
    styles: [],
  },
  mensBottom: {
    name: { en: "Men's trousers / pyjama", hi: 'पुरुष पैंट / पजामा', pa: 'ਮਰਦਾਨਾ ਪੈਂਟ / ਪਜਾਮਾ' }, audience: 'men',
    core: ['waist', 'seat', 'thigh', 'knee', 'bottomRound', 'outseam', 'inseam', 'crotchDepth'],
    styles: [],
  },
  kids: {
    name: { en: "Kids' wear", hi: 'बच्चों के कपड़े', pa: 'ਬੱਚਿਆਂ ਦੇ ਕੱਪੜੇ' }, audience: 'kids',
    core: ['height', 'chest'],
    styles: [
      { id: 'frock', label: { en: 'Frock', hi: 'फ्रॉक', pa: 'ਫ੍ਰਾਕ' }, adds: ['waist', 'shoulder', 'armhole', 'length', 'sleeveLength'] },
    ],
    needsAge: true,
  },
};

// Catalogue groups (8 Dec 2026) measure like these garments: a suit = kurti + bottom, skirts = lehenga, men = men's top.
TEMPLATES.suit = TEMPLATES.kurti;
TEMPLATES.skirts = TEMPLATES.lehenga;
TEMPLATES.men = TEMPLATES.mensTop;

/** Garment ids customers can pick in the request form (alteration has no template). */
export const GARMENTS = ['blouse', 'kurti', 'bottoms', 'lehenga', 'mensTop', 'mensBottom', 'kids', 'alteration'];
