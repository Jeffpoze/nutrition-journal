// Food search across Health Canada's Canadian Nutrient File (bundled, offline) and Open Food Facts (online).
// Searching never saves anything: results become diary entries only when the user saves a portion.
const { readProduct, productValues } = require('./barcode');

const fold = (text) => String(text ?? '').toLowerCase().replace(/\u0153/g, 'oe').replace(/\u00e6/g, 'ae')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (text) => fold(text).split(/[^a-z0-9%]+/).filter(Boolean);

const stem = (word) => (word ?? '').replace(/(es|s)$/, '');
const built = {};
// Datasets load on first search so app start stays fast.
function load(origin, data) {
  if (built[origin] && !data.test) return built[origin];
  const foods = data.foods.map(([id, name, nameFr, kcal, protein, carbs, fat, fiber, servings]) => ({
    origin, id, name, nameFr, per100g: { kcal, protein, carbs, fat, fiber }, servings,
    haystack: ` ${words(name).join(' ')} | ${words(nameFr).join(' ')} `,
    first: words(name)[0] ?? '',
    // USDA and CNF share much of their data under slightly different names ("Bananas, raw" / "Banana, raw").
    twin: `${stem(words(name)[0])}|${kcal}|${protein}`,
  }));
  if (!data.test) built[origin] = foods;
  return foods;
}

function rank(foods, terms) {
  const hits = [];
  for (const food of foods) {
    if (!terms.every((term) => food.haystack.includes(' ' + term))) continue;
    let score = food.name.length;
    // Whole words beat prefixes ("egg" before "eggplant"), and the food's own name beats a dish containing it.
    for (const term of terms) if (food.haystack.includes(` ${term} `) || food.haystack.includes(` ${stem(term)} `)) score -= 30;
    const first = stem(food.first);
    if (first === stem(terms[0])) score -= 100;
    else if (first.startsWith(stem(terms[0]))) score -= 40;
    if (/\b(raw|whole)\b/i.test(food.name)) score -= 10;
    hits.push([score, food]);
  }
  return hits;
}

// Every query word must start a word in the English or French name. Closer, simpler names rank first.
// Canadian Nutrient File results win ties; USDA fills in foods CNF doesn't have.
function searchGeneric(query, { limit = 8, cnf, usda } = {}) {
  const terms = words(query);
  if (!terms.length) return [];
  const canadian = rank(load('cnf', cnf ?? require('./data/cnf.json')), terms);
  const twins = new Set(canadian.map(([, food]) => food.twin));
  const american = rank(load('usda', usda ?? require('./data/usda.json')), terms)
    .filter(([, food]) => !twins.has(food.twin)).map(([score, food]) => [score + 5, food]);
  return [...canadian, ...american].sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, food]) => toCandidate(food));
}

function toCandidate(food) {
  const per100g = Object.fromEntries(Object.entries(food.per100g).filter(([, value]) => value != null));
  return {
    key: `${food.origin}:${food.id}`, origin: food.origin, reference: { db: food.origin, id: food.id },
    name: food.name, otherNames: food.nameFr && fold(food.nameFr) !== fold(food.name) ? [food.nameFr] : [],
    brand: '', quantity: '', servingSize: '', per100g, kcalFromKj: false,
    servings: food.servings.map(([label, , grams]) => ({ label, grams })),
  };
}

const searchFields = ['code', 'product_name', 'product_name_en', 'product_name_fr', 'brands', 'quantity', 'serving_size',
  'serving_quantity', 'serving_quantity_unit', 'nutriments'];

// Open Food Facts search limited to products sold in Canada. Throws a readable error when offline.
async function searchPackaged(query, { signal, fetchImpl = fetch, limit = 12 } = {}) {
  const text = query.trim();
  if (text.length < 3) return [];
  const url = 'https://search.openfoodfacts.org/search?' + new URLSearchParams({
    q: `${text} countries_tags:"en:canada"`, page_size: String(limit), fields: searchFields.join(','),
  });
  let response;
  try {
    response = await fetchImpl(url, { headers: { 'User-Agent': 'NutritionJournal/0.3 (personal food diary)' }, signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('Product search needs a connection. Common foods still work offline.');
  }
  if (!response.ok) throw new Error('Product search is unavailable right now.');
  const { hits = [] } = await response.json();
  return hits.map((hit) => readProduct(hit, hit.code)).filter(Boolean)
    .filter((product) => Object.keys(productValues(product)).length > 0)
    .map((product) => ({ ...product, key: 'off:' + product.barcode, origin: 'off' }));
}

module.exports = { searchGeneric, searchPackaged, fold };
