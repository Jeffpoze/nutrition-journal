const { findSupplementLabel } = require('./supplementLookup');

const supplementUnits = ['IU', 'mcg', 'mg', 'g', 'mL'];
const isSupplement = (entry) => entry?.kind === 'supplement';

function supplementEntry({ name, strength, unit, servings, barcode, npn }, { id, day, time = '' }) {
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
  return {
    id, day, time, source: 'manual', kind: 'supplement', name: label,
    servings: count, strength: size ? value : null, unit: size ? unit : null,
    ...(barcode ? { barcode } : {}),
    ...(npn ? { npn } : {}),
  };
}

const displayNumber = (value) => Number(value.toPrecision(12)).toLocaleString();
function supplementAmount(entry) {
  const servings = `${displayNumber(entry.servings)} ${entry.servings === 1 ? 'serving' : 'servings'}`;
  if (entry.strength == null) return servings;
  const total = `${displayNumber(entry.strength * entry.servings)} ${entry.unit}`;
  return `${servings} · ${total}`;
}

function dailySupplementIngredients(entries) {
  const totals = new Map();
  for (const entry of entries) {
    if (!isSupplement(entry) || entry.hidden || !Number.isFinite(entry.servings) || entry.servings <= 0) continue;
    const label = findSupplementLabel(entry);
    if (!label?.ingredients) continue;
    // A different saved strength can represent a different serving size.
    const matchesLabel = entry.strength == null || (entry.strength === label.strength && entry.unit === label.unit);
    const matchesVitaminDInMcg = label.unit === 'IU' && entry.unit === 'mcg' && entry.strength * 40 === label.strength;
    if (!matchesLabel && !matchesVitaminDInMcg) continue;
    for (const ingredient of label.ingredients) {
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

module.exports = { isSupplement, supplementUnits, supplementEntry, supplementAmount, dailySupplementIngredients, ingredientAmounts };
