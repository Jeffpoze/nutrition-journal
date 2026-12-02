const { foodBarcodeDigits, lookupBarcode, productUnit, productValues, servingQuantity } = require('./barcode');

const labelKeys = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sodium'];
const tidy = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const number = '(\\d+(?:[.,]\\d+)?)';
const amount = (value) => Number(String(value).replace(',', '.'));
const prefixes = {
  kcal: /\b(?:calories|energie|energy)\b/,
  protein: /\bprot(?:ein(?:e)?s?)\b/,
  carbs: /\b(?:carbohydrates?|glucides?)\b/,
  fat: /\b(?:total fat|fat|lipides?)\b/,
  fiber: /\b(?:dietary fi(?:ber|bre)|fi(?:ber|bre)s?)\b/,
  sodium: /\bsodium\b/,
};

function readNutritionLabel(lines) {
  const result = {};
  const rows = lines.flatMap((line) => tidy(line).split('\n'));
  for (const row of rows) {
    if (/\b(per|pour|serving size|portion)\b/.test(row) && !result.grams) {
      const grams = row.match(new RegExp(number + '\\s*g\\b'));
      const volume = row.match(new RegExp(number + '\\s*ml\\b'));
      if (grams && amount(grams[1]) > 0) result.grams = grams[1];
      else if (volume && amount(volume[1]) > 0) {
        result.grams = volume[1];
        result.basisUnit = 'mL';
      }
    }
    if (/\b(saturated|satures|trans|polyunsaturated|monounsaturated)\b/.test(row)
      && !/^\s*(?:total fat|fat|lipides?)\b/.test(row)) continue;
    const nextLabels = Object.entries(prefixes).flatMap(([key, pattern]) => {
      const match = row.match(pattern);
      return match ? [{ key, index: match.index, end: match.index + match[0].length }] : [];
    }).sort((a, b) => a.index - b.index);
    if (nextLabels.length === 1 && nextLabels[0].key === 'fat' && /\b(saturated|satures|trans)\b/.test(row.slice(0, nextLabels[0].index))) continue;
    nextLabels.forEach(({ key, end }, index) => {
      if (result[key] != null) return;
      const tail = row.slice(end, nextLabels[index + 1]?.index);
      const match = tail.match(new RegExp(key === 'kcal' ? number + '(?![\\d.,])(?:\\s*kcal\\b|(?!\\s*(?:%|kj\\b|mg\\b|g\\b)))'
        : number + '\\s*' + (key === 'sodium' ? 'mg' : 'g') + '\\b'));
      if (match) result[key] = match[1];
    });
  }
  return result;
}

const packageKey = (barcode) => {
  const code = foodBarcodeDigits(barcode);
  return code ? 'packageLabel:' + code.padStart(14, '0') : null;
};
const savedPackage = (settings, barcode) => settings?.[packageKey(barcode)] ?? null;

function listSavedPackages(settings, query = '') {
  const terms = tidy(query).trim().split(/\s+/).filter(Boolean);
  const matchingBarcode = foodBarcodeDigits(query);
  return Object.entries(settings ?? {})
    .filter(([key, product]) => typeof product?.name === 'string' && packageKey(product.barcode) === key)
    .map(([, product]) => product)
    .filter((product) => {
      const text = tidy([product.name, product.brand, product.barcode].filter(Boolean).join(' '));
      return (matchingBarcode && packageKey(matchingBarcode) === packageKey(product.barcode))
        || terms.every((term) => text.includes(term));
    })
    .sort((a, b) => a.name.localeCompare(b.name) || (a.brand ?? '').localeCompare(b.brand ?? ''));
}

function makeLabelProduct(form, barcode) {
  const name = form.name.trim();
  const unit = ['g', 'mL', 'serving'].includes(form.basisUnit) ? form.basisUnit : 'g';
  const grams = unit === 'serving' ? 1 : amount(form.grams);
  if (!name) throw new Error('Enter the full product name from the package.');
  if (!(grams > 0) || grams > 10_000) throw new Error(`Enter the labeled serving amount in ${unit}.`);
  const code = foodBarcodeDigits(barcode);
  if (String(barcode ?? '').trim() && !code) throw new Error('Enter an 8–14 digit barcode or leave it blank.');
  const per100g = {};
  for (const key of labelKeys) {
    const raw = form[key]?.trim();
    if (!raw) continue;
    if (!/^\d+(?:[.,]\d+)?$/.test(raw)) throw new Error('Enter label values as non-negative numbers.');
    const value = amount(raw);
    if (!Number.isFinite(value) || value > 100_000) throw new Error('Check the label numbers.');
    per100g[key] = value / grams * 100;
    if (key === 'kcal' && unit !== 'serving' && per100g[key] > 1000) throw new Error('Check calories and the serving weight against the label.');
  }
  if (!Object.keys(per100g).length) throw new Error('Enter at least one value from the label.');
  return { name, brand: form.brand.trim(), barcode: code, origin: 'label', reference: { db: 'label', id: code },
    ...(unit === 'g' ? { per100g } : { basisUnit: unit, per100: per100g }),
    servings: [{ label: form.servingLabel?.trim() || 'Label serving', ...(unit === 'g' ? { grams } : { quantity: grams }) }],
    directions: form.directions.trim() };
}

function productForm(product, barcode) {
  const values = productValues(product);
  const grams = servingQuantity(product?.servings?.[0]) ?? (Object.keys(values).length ? 100 : null);
  const form = { name: product?.name ?? '', brand: product?.brand ?? '', grams: grams ? String(grams) : '',
    basisUnit: productUnit(product), servingLabel: product?.servings?.[0]?.label ?? '',
    barcode: barcode ?? product?.barcode ?? '', directions: product?.directions ?? '' };
  for (const key of labelKeys) {
    const value = values[key];
    form[key] = grams && value != null ? String(Math.round(value * grams) / 100) : '';
  }
  return form;
}

async function findPackage(barcode, settings) {
  return savedPackage(settings, barcode) ?? lookupBarcode(foodBarcodeDigits(barcode) ?? '');
}

function readSupplementRows(lines) {
  const rows = [];
  const seen = new Set();
  for (const line of lines.flatMap((part) => part.split('\n'))) {
    const match = line.match(/^\s*([\p{L}][^\n]{1,95}?)\s+(\d+(?:[.,]\d+)?)\s*(mcg|[µμ]g|mg|g|IU|UI|mL)\b/iu);
    if (!match || /^(per|pour|amount|serving|each|dose|calories|non.medicinal)\b/i.test(match[1])) continue;
    const [, name, quantity, unit] = match;
    if (seen.has(tidy(name))) continue;
    seen.add(tidy(name));
    rows.push(`${name} | ${quantity} ${/^(UI|IU)$/i.test(unit) ? 'IU' : /^[µμ]g$/iu.test(unit) ? 'mcg' : unit}`);
  }
  return rows.slice(0, 20).join('\n');
}

function confirmedSupplementRows(text) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length > 20) throw new Error('Use up to 20 supplement ingredients.');
  const seen = new Set();
  return lines.map((line) => {
    const match = line.match(/^([^|]{2,95})\|\s*(\d+(?:[.,]\d+)?)\s*(mcg|mg|g|IU|mL)$/i);
    if (!match || !(amount(match[2]) > 0) || !Number.isFinite(amount(match[2]))) throw new Error('Use one line per ingredient, such as Zinc | 10 mg.');
    const name = match[1].trim();
    if (name.length < 2 || seen.has(tidy(name))) throw new Error('Keep one amount per ingredient. Use just one unit if the label prints two.');
    seen.add(tidy(name));
    const unit = match[3].toLowerCase();
    return { name, strength: amount(match[2]), unit: unit === 'iu' ? 'IU' : unit === 'ml' ? 'mL' : unit };
  });
}

module.exports = { labelKeys, readNutritionLabel, readSupplementRows, confirmedSupplementRows,
  packageKey, savedPackage, listSavedPackages, makeLabelProduct, productForm, findPackage };
