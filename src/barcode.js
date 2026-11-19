export async function lookupBarcode(code) {
  if (!/^\d{8,14}$/.test(code)) throw new Error('Scan or enter an 8–14 digit food barcode.');
  const api = 'https://world.openfoodfacts.org/api/v2/product/';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let response;
  try {
    response = await fetch(api + code + '.json?fields=product_name,nutriments', {
      headers: { 'User-Agent': 'NutritionJournal/0.1 (personal food diary)' },
      signal: controller.signal,
    });
  } catch {
    throw new Error('Food lookup could not connect. Try again or log the food manually.');
  } finally {
    clearTimeout(timeout);
  }
  if (response.status === 404) throw new Error('Barcode unavailable. You can enter the food manually.');
  if (!response.ok) throw new Error('Food lookup is unavailable right now.');
  const { product } = await response.json();
  if (!product?.product_name) throw new Error('Barcode unavailable. You can enter the food manually.');
  return { name: product.product_name, nutrients: product.nutriments ?? {} };
}

export function scaleProduct(product, grams) {
  const fields = { kcal: 'energy-kcal', protein: 'proteins', carbs: 'carbohydrates', fat: 'fat', fiber: 'fiber' };
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => {
    const value = product.nutrients[field + '_100g'];
    return [key, typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? String(Math.round(value * grams) / 100)
      : ''];
  }));
}
