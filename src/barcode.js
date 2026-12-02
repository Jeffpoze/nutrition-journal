const fields = ['product_name', 'product_name_en', 'product_name_fr', 'brands', 'quantity', 'serving_size', 'serving_quantity', 'serving_quantity_unit', 'nutriments',
  'image_front_thumb_url', 'image_front_small_url', 'image_thumb_url', 'image_small_url', 'image_front_url'];
const KJ_PER_KCAL = 4.184;

function foodBarcodeDigits(input) {
  const code = String(input ?? '').trim().replace(/[\s-]+/g, '');
  return /^\d{8,14}$/.test(code) ? code : null;
}

async function lookupBarcode(code, { allProducts = false } = {}) {
  if (!/^\d{8,14}$/.test(code)) throw new Error('Scan or enter an 8–14 digit food barcode.');
  const api = 'https://world.openfoodfacts.org/api/v2/product/';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let response;
  try {
    response = await fetch(api + code + '.json?fields=' + fields.join(',') + (allProducts ? '&product_type=all' : ''), {
      headers: { 'User-Agent': 'NutritionJournal/0.2 (personal food diary)' },
      signal: controller.signal,
    });
  } catch {
    throw new Error('Food lookup could not connect. Try again or log the food manually.');
  } finally {
    clearTimeout(timeout);
  }
  if (response.status === 404) throw new Error('Barcode unavailable. You can enter the food manually.');
  if (!response.ok) throw new Error('Food lookup is unavailable right now.');
  const product = readProduct((await response.json()).product, code);
  if (!product) throw new Error('Barcode unavailable. You can enter the food manually.');
  return product;
}

const usable = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const clean = (value) => (typeof value === 'string' ? value.trim() : '');

function productPhotoUrl(value) {
  const url = clean(value);
  return /^https:\/\/images\.openfoodfacts\.org\/images\/products\/[a-z0-9/_.-]+\.(?:jpe?g|png|webp)$/i.test(url) ? url : undefined;
}

// Open Food Facts uses its per-100 fields for either grams or millilitres.
function readProduct(product, barcode) {
  const name = clean(product?.product_name) || clean(product?.product_name_en) || clean(product?.product_name_fr);
  if (!name) return null;
  const raw = product.nutriments ?? {};
  const per100g = {
    protein: raw.proteins_100g, carbs: raw.carbohydrates_100g, fat: raw.fat_100g, fiber: raw.fiber_100g,
  };
  if (usable(raw.sodium_100g)) per100g.sodium = raw.sodium_100g * 1000;
  let kcalFromKj = false;
  if (usable(raw['energy-kcal_100g'])) per100g.kcal = raw['energy-kcal_100g'];
  else {
    // Some labels only list kilojoules. Open Food Facts stores plain "energy" in kJ.
    const kj = usable(raw['energy-kj_100g']) ? raw['energy-kj_100g'] : raw.energy_100g;
    if (usable(kj)) {
      per100g.kcal = kj / KJ_PER_KCAL;
      kcalFromKj = true;
    }
  }
  for (const key of Object.keys(per100g)) if (!usable(per100g[key])) delete per100g[key];
  const names = [clean(product.product_name_en), clean(product.product_name_fr)]
    .filter((value) => value && value.toLowerCase() !== name.toLowerCase());
  const size = clean(product.serving_size);
  const declaredUnit = clean(product.serving_quantity_unit).toLowerCase();
  const unit = declaredUnit === 'ml' || (!declaredUnit && /\d\s*ml\b/i.test(size) && !/\d\s*g\b/i.test(size)) ? 'mL' : 'g';
  const quantity = Number(product.serving_quantity) || (unit === 'mL' ? Number(size.match(/(\d+(?:[.,]\d+)?)\s*ml\b/i)?.[1].replace(',', '.')) : 0);
  const compatible = !declaredUnit || declaredUnit === 'g' || declaredUnit === 'ml';
  const servings = compatible && Number.isFinite(quantity) && quantity > 0
    ? [{ label: '1 serving' + (size ? ` (${size})` : ''), ...(unit === 'g' ? { grams: quantity } : { quantity }) }] : [];
  const photoUrl = [product.image_front_thumb_url, product.image_front_small_url, product.image_thumb_url,
    product.image_small_url, product.image_front_url].map(productPhotoUrl).find(Boolean);
  return {
    barcode,
    ...(photoUrl ? { photoUrl } : {}),
    reference: { db: 'off', id: barcode },
    servings,
    name,
    otherNames: [...new Set(names)],
    // The product API returns brands as text; the search API returns a list.
    brand: (Array.isArray(product.brands) ? clean(product.brands[0]) : clean(product.brands).split(',')[0]?.trim()) ?? '',
    quantity: clean(product.quantity),
    servingSize: clean(product.serving_size),
    ...(unit === 'g' ? { per100g } : { basisUnit: unit, per100: per100g }),
    kcalFromKj,
  };
}

const productUnit = (product) => product?.basisUnit ?? 'g';
const productValues = (product) => product?.per100 ?? product?.per100g ?? {};
const servingQuantity = (serving) => serving?.quantity ?? serving?.grams;
const measure = (quantity, unit) => `${quantity} ${unit === 'serving' && quantity !== 1 ? 'servings' : unit}`;

function scaleProduct(product, quantity) {
  return Object.fromEntries(['kcal', 'protein', 'carbs', 'fat', 'fiber'].map((key) => {
    const value = productValues(product)[key];
    return [key, value === undefined ? '' : String(Math.round(value * quantity) / 100)];
  }));
}

module.exports = { foodBarcodeDigits, lookupBarcode, readProduct, productPhotoUrl, scaleProduct, productUnit, productValues, servingQuantity, measure };
