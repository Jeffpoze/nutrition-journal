// Display helpers. Dates are stored as local YYYY-MM-DD strings; noon avoids DST edges.
const asDate = (day) => new Date(day + 'T12:00:00');

// toLocaleString builds a new formatter on every call, which on Android (Hermes goes through Java for it) costs
// about a millisecond each: hundreds per screen made every tap wait. One formatter per style, and remembered
// results for the same value, make it nearly free.
function formatter(kind, options) {
  const Format = kind === 'number' ? Intl.NumberFormat : Intl.DateTimeFormat;
  let format;
  try { format = new Format(undefined, options).format; } catch { format = null; }
  const fallback = kind === 'number' ? (value) => value.toLocaleString(undefined, options)
    : (value) => value.toLocaleString(undefined, options);
  const remembered = new Map();
  return (value, key = value) => {
    const known = remembered.get(key);
    if (known !== undefined) return known;
    const text = format ? format(value) : fallback(value);
    if (remembered.size > 2000) remembered.clear();
    remembered.set(key, text);
    return text;
  };
}
export const formatDate = (options) => {
  const format = formatter('date', options);
  return (date) => { const value = date instanceof Date ? date : new Date(date); return format(value, value.getTime()); };
};
export const formatNumber = (options) => formatter('number', options);

const long = formatDate({ weekday: 'long', month: 'long', day: 'numeric' });
const short = formatDate({ weekday: 'short', month: 'short', day: 'numeric' });
const narrow = formatDate({ weekday: 'narrow' });
const whole = formatNumber({ maximumFractionDigits: 0 });
const tenths = formatNumber({ maximumFractionDigits: 1 });
export const clockTime = formatDate({ hour: 'numeric', minute: '2-digit' });

export const longDay = (day) => long(asDate(day));
export const shortDay = (day) => short(asDate(day));
export const weekday = (day) => narrow(asDate(day));
export const dayNumber = (day) => String(Number(day.slice(8, 10)));

export const number = (value) => (value == null ? '—' : whole(Math.round(value)));
export const grams = (value) => (value == null ? '—' : tenths(Math.round(value * 10) / 10) + ' g');

export const sourceLabel = (entry) => ({
  manual: 'Logged in app' + ({ cnf: ' · Canadian Nutrient File', usda: ' · USDA FoodData Central', off: ' · Open Food Facts', label: ' · Confirmed package label' }[entry.reference?.db]
    ?? (entry.barcode ? ' · barcode' : '')),
  cronometer: 'Cronometer import',
  summary: 'Cronometer daily total',
}[entry.source] ?? entry.source);

export const labels = { kcal: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat', fiber: 'Fiber' };
export const units = { kcal: 'kcal', protein: 'g', carbs: 'g', fat: 'g', fiber: 'g' };
