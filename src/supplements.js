const { findSupplementLabel } = require('./supplementLookup');

const supplementUnits = ['IU', 'mcg', 'mg', 'g', 'mL'];
const isSupplement = (entry) => entry?.kind === 'supplement';

function validSupplementIngredients(ingredients, count) {
  return Array.isArray(ingredients) && ingredients.length > 0 && ingredients.length <= 20 && ingredients.every((item) =>
    typeof item?.name === 'string' && item.name.trim().length > 1 && supplementUnits.includes(item.unit)
    && Number.isFinite(item.strength) && item.strength > 0 && Number.isFinite(item.strength * count));
}

function supplementServing(value) {
  const match = String(value ?? '').trim().match(/^(\d+)\s+(capsules?|tablets?|gumm(?:y|ies)|softgels?|scoops?)$/i);
  if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1) return null;
  const unit = match[2].toLowerCase();
  const singular = /^gumm/.test(unit) ? 'gummy' : unit.replace(/s$/, '');
  return { count: Number(match[1]), singular, plural: singular === 'gummy' ? 'gummies' : singular + 's' };
}

// Personal journal entry presets, not suggested or prescribed doses. Only
// recognized gummy products use these; existing entries and label strengths are unchanged.
function supplementLogCount(entry) {
  const basis = supplementServing(entry?.labelServing);
  const label = findSupplementLabel(entry ?? {});
  if (!entry?.labelServing || basis?.singular === 'gummy') {
    if (label?.npn === '80041741') return 3;
    if (label?.npn === '80123340') return 2;
  }
  return basis?.count ?? 1;
}

function supplementEntry({ name, strength, unit, servings, barcode, npn, ingredients, labelServing }, { id, day, time = '' }) {
  const label = name.trim();
  const count = Number(String(servings).trim().replace(',', '.'));
  const size = String(strength).trim();
  const value = Number(size.replace(',', '.'));
  if (!label) throw new Error('Enter the supplement name from the label.');
  if (!Number.isFinite(count) || count <= 0) throw new Error('Enter the number of servings you took.');
  if (size && (!supplementUnits.includes(unit) || !Number.isFinite(value * count) || value <= 0)) {
    throw new Error('Enter a positive strength from the label, or leave it blank.');
  }
  if (barcode && !/^\d{8,14}$/.test(barcode)) throw new Error('Enter an 8–14 digit barcode or leave it blank.');
  if (npn && !/^\d{8}$/.test(npn)) throw new Error('Enter an eight-digit NPN or leave it blank.');
  if (ingredients?.length && (!labelServing?.trim() || !validSupplementIngredients(ingredients, count))) {
    throw new Error('Check the ingredient amounts and enter the serving shown on the label.');
  }
  return {
    id, day, time, source: 'manual', kind: 'supplement', name: label,
    servings: count, strength: size ? value : null, unit: size ? unit : null,
    ...(barcode ? { barcode } : {}),
    ...(npn ? { npn } : {}),
    ...(ingredients?.length ? { ingredients, labelServing: labelServing?.trim() ?? '' } : {}),
  };
}

const displayNumber = (value) => Number(value.toPrecision(12)).toLocaleString();
function supplementAmount(entry) {
  const basis = supplementServing(entry.labelServing);
  const taken = entry.servings * (basis?.count ?? 1);
  const servings = basis ? `${displayNumber(taken)} ${taken === 1 ? basis.singular : basis.plural}`
    : `${displayNumber(entry.servings)} ${entry.servings === 1 ? 'serving' : 'servings'}`;
  if (entry.ingredients?.length) return `${servings} · ${ingredientAmounts(entry.ingredients.map((item) => ({
    ...item, strength: item.strength * entry.servings,
  })))}`;
  if (entry.strength == null) return servings;
  const total = `${displayNumber(entry.strength * entry.servings)} ${entry.unit}`;
  return `${servings} · ${total}`;
}

function dailySupplementIngredients(entries) {
  const totals = new Map();
  for (const entry of entries) {
    if (!isSupplement(entry) || entry.hidden || !Number.isFinite(entry.servings) || entry.servings <= 0) continue;
    const label = findSupplementLabel(entry);
    if (!entry.ingredients?.length && !label?.ingredients) continue;
    // A different saved strength can represent a different serving size.
    const matchesLabel = entry.ingredients?.length || entry.strength == null || (entry.strength === label.strength && entry.unit === label.unit);
    const matchesVitaminDInMcg = label?.unit === 'IU' && entry.unit === 'mcg' && entry.strength * 40 === label.strength;
    if (!matchesLabel && !matchesVitaminDInMcg) continue;
    for (const ingredient of entry.ingredients?.length ? entry.ingredients : label.ingredients) {
      const key = `${ingredient.name} ${ingredient.unit}`;
      const strength = (totals.get(key)?.strength ?? 0) + ingredient.strength * entry.servings;
      if (Number.isFinite(strength)) totals.set(key, { ...ingredient, strength });
    }
  }
  return [...totals.values()];
}

function ingredientAmounts(ingredients) {
  return ingredients.map(({ name, strength, unit }) => `${name} ${displayNumber(strength)} ${unit}`).join(' · ');
}

module.exports = { supplementLogCount, supplementServing, isSupplement, supplementUnits, validSupplementIngredients, supplementEntry, supplementAmount, dailySupplementIngredients, ingredientAmounts };
