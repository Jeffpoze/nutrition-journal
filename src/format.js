// Display helpers. Dates are stored as local YYYY-MM-DD strings; noon avoids DST edges.
const asDate = (day) => new Date(day + 'T12:00:00');

export const longDay = (day) => asDate(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
export const shortDay = (day) => asDate(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
export const weekday = (day) => asDate(day).toLocaleDateString(undefined, { weekday: 'narrow' });
export const dayNumber = (day) => String(Number(day.slice(8, 10)));

export const number = (value) => (value == null ? '—'
  : Math.round(value).toLocaleString(undefined, { maximumFractionDigits: 0 }));
export const grams = (value) => (value == null ? '—' : (Math.round(value * 10) / 10).toLocaleString() + ' g');

export const sourceLabel = (entry) => ({
  manual: 'Logged in app' + ({ cnf: ' · Canadian Nutrient File', usda: ' · USDA FoodData Central', off: ' · Open Food Facts' }[entry.reference?.db]
    ?? (entry.barcode ? ' · barcode' : '')),
  cronometer: 'Cronometer import',
  summary: 'Cronometer daily total',
}[entry.source] ?? entry.source);

export const labels = { kcal: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat', fiber: 'Fiber' };
export const units = { kcal: 'kcal', protein: 'g', carbs: 'g', fat: 'g', fiber: 'g' };
