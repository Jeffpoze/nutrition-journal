// Pure diary logic shared by the screens. No React or storage here so it can be tested in Node.
const { nutrients } = require('./diary');
const { gramsIn } = require('./kitchenScale');
const { isSupplement } = require('./supplements');

const keys = Object.keys(nutrients);
const mealOrder = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Uncategorized'];
const normalize = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const round1 = (value) => Math.round(value * 10) / 10;

// Totals with coverage: a nutrient's total is only complete when every entry has a value.
function dayTotals(entries) {
  const foods = entries.filter((entry) => !isSupplement(entry));
  return Object.fromEntries(keys.map((key) => {
    const values = foods.map((entry) => entry[key]).filter((value) => value != null);
    return [key, {
      value: values.length ? round1(values.reduce((sum, value) => sum + value, 0)) : null,
      missing: foods.length - values.length,
      count: foods.length,
    }];
  }));
}

function groupByMeal(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (isSupplement(entry)) continue;
    const meal = entry.meal || 'Uncategorized';
    groups.set(meal, [...(groups.get(meal) ?? []), entry]);
  }
  const order = (meal) => {
    const index = mealOrder.indexOf(meal);
    return index < 0 ? mealOrder.length - 1 : index;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([meal, items]) => ({ meal, entries: items, totals: dayTotals(items) }));
}

// A food is the same "food" for reuse when its name, brand and portion match.
const foodKey = (food) => JSON.stringify([normalize(food.name), normalize(food.brand), normalize(food.amount)]);

// Snapshot of what is needed to log a food again. Values are the ones used at the time.
function toFood(entry) {
  const food = { name: entry.name, amount: entry.amount ?? '' };
  if (entry.brand) food.brand = entry.brand;
  if (entry.barcode) food.barcode = entry.barcode;
  if (entry.reference) food.reference = entry.reference;
  for (const key of keys) food[key] = entry[key] ?? null;
  return food;
}

// Most recently logged distinct foods. `entries` must be newest first. Daily totals are not foods.
function recentFoods(entries, limit = 30) {
  const seen = new Set();
  const foods = [];
  for (const entry of entries) {
    if (entry.hidden || entry.source === 'summary' || isSupplement(entry)) continue;
    const key = foodKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    foods.push({ ...toFood(entry), key, lastDay: entry.day });
    if (foods.length >= limit) break;
  }
  return foods;
}

// "150 g" × 1.5 → "225 g". Portions without a leading number become "1.5 × cup".
function scaleAmount(amount, factor) {
  const text = String(amount ?? '').trim();
  if (factor === 1) return text;
  const match = text.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (match) {
    const value = round1(Number(match[1].replace(',', '.')) * factor);
    const label = match[2].replace(/\((\d+(?:[.,]\d+)?)\s*(g|kg|lbs?|oz|ml)\)$/i,
      (_, quantity, unit) => `(${round1(Number(quantity.replace(',', '.')) * factor)} ${unit})`);
    return (value + (label ? ' ' + label : '')).trim();
  }
  return factor + ' × ' + (text || 'serving');
}

// Logging a food again always creates a new entry with its own id and a copy of the values.
function reuseFood(food, { id, day, meal, factor = 1, weightGrams }) {
  if (weightGrams != null) {
    const originalWeight = gramsIn(food.amount);
    if (!(originalWeight > 0) || !Number.isFinite(weightGrams) || weightGrams <= 0) {
      throw new Error('Enter a weight above zero for a food with a known gram portion.');
    }
    factor = weightGrams / originalWeight;
  }
  if (!Number.isFinite(factor) || !(factor > 0)) throw new Error('Enter a serving amount above zero.');
  const entry = { id, day, meal, name: food.name, amount: weightGrams == null ? scaleAmount(food.amount, factor) : `${weightGrams} g`, time: '', source: 'manual' };
  if (food.brand) entry.brand = food.brand;
  if (food.barcode) entry.barcode = food.barcode;
  if (food.reference) entry.reference = food.reference;
  for (const key of keys) entry[key] = food[key] == null ? null : round1(food[key] * factor);
  return entry;
}

// Search words to try for a logged food name, from most to least specific.
function relaxedQueries(name) {
  const parts = name.split(/[,(]/).map((part) => part.replace(/[)]/g, '').trim()).filter(Boolean);
  const words = (parts[0] ?? '').split(/\s+/).filter((word) => word.length > 2);
  return [...new Set([name, parts.slice(0, 2).join(' '), parts[0], words.slice(-2).join(' '), words.slice(0, 2).join(' '), ...words])]
    .filter((query) => query && query.trim().length > 2);
}

// Fills the missing macros of a food that has calories, from a reference food scaled to the same calories.
// Only blanks are filled; anything recorded stays. The entry notes which values are estimates and from what.
function estimateMacros(entry, reference) {
  const per100 = reference.per100g ?? {};
  if (!(entry.kcal > 0) || !(per100.kcal > 0)) return null;
  const ratio = entry.kcal / per100.kcal;
  const filled = {};
  for (const key of ['protein', 'carbs', 'fat', 'fiber']) {
    if (entry[key] == null && per100[key] != null) filled[key] = round1(per100[key] * ratio);
  }
  if (!Object.keys(filled).length) return null;
  return { ...entry, ...filled, estimated: { from: reference.name, keys: Object.keys(filled) } };
}

// Foods logged with calories but without protein, carbs or fat, grouped by name.
function missingMacros(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (entry.hidden || entry.source === 'summary' || !(entry.kcal > 0)) continue;
    if (entry.protein != null && entry.carbs != null && entry.fat != null) continue;
    const key = entry.name.trim().toLowerCase();
    const group = groups.get(key) ?? { name: entry.name, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.entries.length - a.entries.length);
}

// Earliest and latest logged time for a day, from entries with a clock time.
function eatingWindow(entries) {
  const times = entries.filter((entry) => !entry.hidden && !isSupplement(entry) && /^\d{1,2}:\d{2}/.test(entry.time ?? '')).map((entry) => entry.time.slice(0, 5).padStart(5, '0')).sort();
  if (!times.length) return null;
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  return { first: times[0], last: times[times.length - 1], hours: Math.round((minutes(times[times.length - 1]) - minutes(times[0])) / 6) / 10, count: times.length };
}

// Your own foods with the most protein per calorie, for "protein still to go" suggestions.
function proteinPicks(foods, { limit = 3, minProtein = 10 } = {}) {
  return foods.filter((food) => food.protein >= minProtein && food.kcal > 0)
    .map((food) => ({ ...food, density: food.protein / food.kcal * 100 }))
    .sort((a, b) => b.density - a.density)
    .slice(0, limit);
}

// Copies a day's foods to another date. Daily totals are skipped: they describe a whole date.
function copyDay(entries, { day, makeId }) {
  return entries
    .filter((entry) => !entry.hidden && entry.source !== 'summary' && !isSupplement(entry))
    .map((entry) => reuseFood(toFood(entry), { id: makeId(), day, meal: entry.meal || 'Uncategorized' }));
}

// A saved meal keeps a snapshot of each food, so later edits to the diary never change it.
function makeMeal(name, entries, { id, day }) {
  const title = String(name ?? '').trim();
  if (!title) throw new Error('Give the meal a name.');
  const items = entries.filter((entry) => entry.source !== 'summary' && !isSupplement(entry)).map(toFood);
  if (!items.length) throw new Error('Choose at least one food.');
  return { id, day, name: title, items };
}

// Logging a saved meal creates one new entry per food, scaled together.
function logMeal(saved, { day, meal, factor = 1, makeId }) {
  return saved.items.map((food) => reuseFood(food, { id: makeId(), day, meal, factor }));
}

function mealTotals(saved) {
  return dayTotals(saved.items);
}

function filterFoods(foods, query) {
  const words = normalize(query).split(' ').filter(Boolean);
  if (!words.length) return foods;
  return foods.filter((food) => {
    const text = normalize([food.name, food.brand].filter(Boolean).join(' '));
    return words.every((word) => text.includes(word));
  });
}

// Per-day totals for a range of dates, newest last. Days without entries are kept as gaps.
function rangeSummary(entries, days) {
  const byDay = new Map(days.map((day) => [day, []]));
  for (const entry of entries) if (!entry.hidden && !isSupplement(entry) && byDay.has(entry.day)) byDay.get(entry.day).push(entry);
  const perDay = days.map((day) => ({ day, count: byDay.get(day).length, totals: dayTotals(byDay.get(day)) }));
  const logged = perDay.filter((item) => item.count > 0);
  const averages = Object.fromEntries(keys.map((key) => {
    const complete = logged.filter((item) => item.totals[key].missing === 0);
    return [key, {
      value: complete.length ? round1(complete.reduce((sum, item) => sum + item.totals[key].value, 0) / complete.length) : null,
      days: complete.length,
    }];
  }));
  return { perDay, logged: logged.length, averages };
}

function lastDays(endDay, count) {
  const end = new Date(endDay + 'T12:00:00Z');
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (count - 1 - index));
    return date.toISOString().slice(0, 10);
  });
}

// Every day from `from` to `to`, inclusive.
function daysBetween(from, to) {
  const days = [];
  for (let day = from; day <= to && days.length < 3660; day = shiftDay(day, 1)) days.push(day);
  return days;
}

function shiftDay(day, delta) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

// Monday-first week containing `day`.
function weekOf(day) {
  const date = new Date(day + 'T12:00:00Z');
  const offset = (date.getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, index) => shiftDay(day, index - offset));
}

// Goals are optional. Blank means no goal; zero or negative is rejected.
function readGoals(values) {
  return Object.fromEntries(keys.map((key) => {
    const raw = String(values[key] ?? '').trim();
    if (!raw) return [key, null];
    const number = Number(raw.replace(',', '.'));
    if (!Number.isFinite(number) || number <= 0) throw new Error('Goals must be positive numbers or left blank.');
    return [key, number];
  }));
}

module.exports = {
  mealOrder, dayTotals, groupByMeal, foodKey, toFood, recentFoods, scaleAmount, reuseFood, copyDay,
  filterFoods, makeMeal, logMeal, mealTotals, proteinPicks, relaxedQueries, estimateMacros, missingMacros, eatingWindow, rangeSummary, lastDays, daysBetween, shiftDay, weekOf, readGoals,
};
