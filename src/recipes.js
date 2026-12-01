const { nutrients } = require('./diary');
const { dayTotals, reuseFood } = require('./foods');
const { fold, searchGeneric } = require('./foodSearch');
const { gramsIn } = require('./kitchenScale');
const { foodBarcodeDigits, lookupBarcode } = require('./barcode');
const { cookingSteps, ingredientCondition, nutritionState } = require('./recipeCooking');

const keys = Object.keys(nutrients);
const known = (value) => Number.isFinite(value) && value >= 0;
const round = (value) => Math.round(value * 10) / 10;
const comparable = (name) => fold(name).replace(/[^a-z0-9]+/g, ' ').trim();

function parseIngredients(text) {
  const list = text.split(/\n|;|(?<!\d),|,(?!\d)/).map((part) => part.trim()).filter(Boolean);
  if (!list.length || list.length > 10) throw new Error('Enter 1 to 10 ingredients, separated by commas or lines.');
  const seen = new Set();
  return list.map((part) => {
    const leading = part.match(/^(\d+(?:[.,]\d+)?)\s*g\s+(.+)$/i);
    const trailing = part.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*g$/i);
    const amount = leading?.[1] ?? trailing?.[2];
    const available = amount == null ? null : Number(amount.replace(',', '.'));
    if (available !== null && (!(available >= 0.1) || available > 10_000)) throw new Error('Enter available weights between 0.1 g and 10,000 g.');
    const name = (leading?.[2] ?? trailing?.[1] ?? part).trim();
    const key = comparable(name);
    if (!key) throw new Error('Enter a food name.');
    if (seen.has(key)) throw new Error(`Enter the total amount of ${name} on one line.`);
    seen.add(key);
    return { name, available, ...ingredientCondition(name) };
  });
}

function ingredientMatches(name, recent) {
  const query = comparable(name);
  const logged = recent.filter((item) => gramsIn(item.amount) > 0 && known(item.kcal) &&
    [item.name, [item.brand, item.name].filter(Boolean).join(' ')].some((value) => comparable(value) === query));
  const plain = name.replace(/\b(frozen|fresh|thawed)\s+/ig, '').trim();
  const queries = new Set([name, plain]);
  if (/\b(beef (?:patties|patty|burgers?))\b/i.test(plain)) queries.add('ground beef raw');
  const state = ingredientCondition(name).cooked ? 'cooked' : 'raw';
  const plainBreast = /\bchicken breasts?\b/i.test(plain) && !/\b(bone[- ]in|skin[- ]on|with skin)\b/i.test(plain);
  const generic = [...queries].flatMap((queryText) => searchGeneric(queryText, { limit: 8 }))
    .filter((item) => known(item.per100g.kcal));
  const preferred = (item) => {
    const actual = nutritionState(item.name);
    return (actual === state ? 5 : actual == null ? 0 : -5)
      + (plainBreast && /\bskinless\b/i.test(item.name) && /\bboneless\b/i.test(item.name) ? 1 : 0)
      - (/\b(stuffing|stuffed|breaded|battered)\b/i.test(item.name) && !/\b(stuffing|stuffed|breaded|battered)\b/i.test(name) ? 10 : 0);
  };
  const matches = [...logged, ...generic.sort((a, b) => preferred(b) - preferred(a))
    .map((item) => ({ name: item.name, reference: item.reference, amount: '100 g', ...item.per100g }))];
  const seen = new Set();
  return matches.filter((item) => {
    const key = [item.name, item.brand, item.reference?.id].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 5);
}

async function barcodeIngredient(input, recent, lookup = lookupBarcode) {
  const code = foodBarcodeDigits(input);
  if (!code) throw new Error('Scan or enter an 8–14 digit food barcode.');
  const canonical = code.padStart(14, '0');
  const saved = recent.find((food) => {
    const barcode = foodBarcodeDigits(food.barcode ?? (food.reference?.db === 'off' ? food.reference.id : null));
    return barcode?.padStart(14, '0') === canonical && gramsIn(food.amount) > 0 && known(food.kcal);
  });
  const product = saved ?? await lookup(code).catch((problem) => {
    if (/barcode unavailable/i.test(problem.message)) {
      throw new Error('No product matched this barcode. Type the ingredient name to use a food database match.');
    }
    throw problem;
  });
  if (!saved && !product.per100g) throw new Error('Recipes use ingredient weights. Enter a nutrition label with a serving weight in grams.');
  const food = saved ? { ...saved, barcode: saved.barcode ?? code }
    : { name: product.name, brand: product.brand, barcode: product.barcode ?? code, reference: product.reference,
      amount: '100 g', ...product.per100g, directions: product.directions };
  const name = [food.brand && !comparable(food.name).includes(comparable(food.brand)) ? food.brand : '', food.name]
    .filter(Boolean).join(' ');
  const condition = ingredientCondition(name);
  const state = nutritionState(name);
  const protein = roleOf(name) === 'protein';
  // A package described as grilled can still require cooking. Ask about the package unless the label is explicit.
  const clearlyCooked = /\b(fully cooked|ready to eat|canned)\b/.test(comparable(name)) && state !== 'raw';
  const cooked = protein ? (state === 'raw' ? false : clearlyCooked ? true : null) : condition.cooked;
  return { id: 'barcode-' + canonical, name, available: null, storage: condition.storage, cooked, food, matches: [] };
}

function remainingTargets(goals, totals) {
  return Object.fromEntries(keys.filter((key) => goals[key] > 0 && !totals[key]?.missing)
    .map((key) => [key, Math.max(0, round(goals[key] - (totals[key]?.value ?? 0)))]));
}

function recipeBudget(remaining, meal, kind) {
  const share = kind === 'Snack' ? 0.3 : ({ Breakfast: 0.35, Lunch: 0.5, Dinner: 1, Snacks: 1 }[meal] ?? 0.5);
  return Object.fromEntries(Object.entries(remaining).map(([key, value]) => [key, round(value * share)]));
}

function roleOf(name) {
  const text = comparable(name);
  if (/\b(yogurt|yoghurt|yogourt|cottage cheese|skyr)\b/.test(text)) return 'dairy';
  if (/\b(tilapia|salmon|cod|fish|tuna|trout|chicken|poulet|turkey|beef|pork|eggs?|tofu|shrimp)\b/.test(text)) return 'protein';
  if (/\b(lentils?|beans?|chickpeas?|edamame|rice|quinoa|couscous|potato(?:es)?|pasta|tortillas?|bread|oats?)\b/.test(text)) return 'base';
  if (/\b(guacamole|avocado|hummus|oil|salsa|butter|dressing)\b/.test(text)) return 'topping';
  if (/\b(spinach|broccoli|brocoli|carrots?|cucumber|zucchini|peppers?|kale|lettuce|tomato(?:es)?|cauliflower)\b/.test(text)) return 'vegetable';
  if (/\b(berries|blueberries|strawberries|raspberries|mango|bananas?|apples?|grapes?|peaches?|fruit|prunes?)\b/.test(text)) return 'fruit';
  return 'other';
}

function recentIngredients(foods) {
  return [...new Set(foods.filter((food) => gramsIn(food.amount) > 0 && roleOf(food.name) !== 'other')
    .map((food) => [food.brand, food.name].filter(Boolean).join(' ').replace(/[,;\n]/g, ' ')))].slice(0, 4);
}

function weightsFor(role, snack) {
  const portions = { protein: [90, 130, 170], base: [70, 110, 150], vegetable: [60, 100, 150],
    dairy: [100, 150, 200], fruit: [60, 100, 140], topping: [10, 20, 35] };
  return (portions[role] ?? [30, 50, 80]).map((amount) => snack ? Math.round(amount * 0.65) : amount);
}

function fitScore(totals, budget) {
  const weights = { kcal: 2, protein: 2.5, fiber: 1.4, carbs: 0.6, fat: 0.6 };
  const scales = { kcal: 250, protein: 25, fiber: 8, carbs: 30, fat: 15 };
  return Object.keys(weights).reduce((score, key) => {
    const goal = budget[key];
    if (goal == null) return score;
    const actual = totals[key];
    if (actual.missing) return score - weights[key];
    const delta = actual.value - goal;
    const penalty = delta > 0 && (key === 'protein' || key === 'fiber') ? 0 : Math.abs(delta);
    return score - weights[key] * penalty / Math.max(goal, scales[key]);
  }, 0);
}

function buildRecipe(items, { batch, servings, day, meal, makeId }) {
  if (!Number.isInteger(servings) || servings < 1 || servings > 12 || !items.length) throw new Error('Choose 1 to 12 servings.');
  return items.map((item, index) => {
    const grams = Number(String(batch[index] ?? '').trim().replace(',', '.'));
    if (!(grams >= 0.1) || grams > 10_000 || (item.available != null && grams > item.available)) {
      throw new Error(`Check the weight available for ${item.food.name}.`);
    }
    return reuseFood(item.food, { id: makeId(), day, meal, weightGrams: grams / servings });
  });
}

function suggestRecipes(ingredients, { goals, totals, meal, kind, method, servings }) {
  const items = ingredients.filter((item) => item.food && (item.available == null || item.available >= 0.1)).map((item) => {
    const role = roleOf(item.name);
    return { ...item, role: role === 'other' ? roleOf(item.food.name) : role };
  });
  const byRole = (role) => items.filter((item) => item.role === role);
  const snack = kind === 'Snack';
  const budget = recipeBudget(remainingTargets(goals, totals), meal, kind);
  // Use familiar combinations and try three per-ingredient weights within the available stock.
  const combinations = [];
  for (const main of [...byRole('protein'), ...byRole('base')]) {
    for (const side of [...byRole('vegetable'), ...byRole('base'), ...byRole('topping')]) {
      if (main === side || (main.role === 'base' && side.role === 'base')) continue;
      const topping = side.role === 'topping' ? null : byRole('topping')[0];
      const vegetable = side.role === 'base' ? byRole('vegetable')[0] : null;
      combinations.push({ kind: 'Bowl', items: [main, side, vegetable, topping].filter(Boolean) });
    }
  }
  for (const dairy of byRole('dairy')) {
    for (const fruit of byRole('fruit')) combinations.push({ kind: 'Yogurt bowl', items: [dairy, fruit] });
  }
  for (const fruit of byRole('fruit')) {
    combinations.push({ kind: 'Fruit plate', items: [fruit] });
  }
  if (!combinations.length && items.length === 1) combinations.push({ kind: 'Simple serving', items });
  const seen = new Set();
  return combinations.flatMap((option) => {
    const id = JSON.stringify(option.items.map((item) => item.id).sort());
    if (seen.has(id)) return [];
    seen.add(id);
    const portions = option.items.map((item) => [...new Set(weightsFor(item.role, snack).map((grams) =>
      Math.min(grams * servings, item.available ?? Infinity)))]);
    let best = null;
    const candidates = portions.reduce((plans, choices) => plans.flatMap((plan) => choices.map((weight) => [...plan, weight])), [[]]);
    for (const batch of candidates) {
      const entries = buildRecipe(option.items, { batch, servings, meal, makeId: () => 'preview' });
      // Scores use the exact same rounded values that will land in the diary.
      const score = fitScore(dayTotals(entries), budget) + option.items.length * 0.2
        + (snack && option.kind !== 'Bowl' ? 1 : 0);
      if (!best || score > best.score) best = { batch, score };
    }
    const name = option.kind === 'Bowl' ? `${option.items[0].name} & ${option.items[1].name} bowl`
      : option.kind === 'Yogurt bowl' ? `${option.items[0].name} with ${option.items[1].name}` : option.items[0].name;
    const steps = cookingSteps(option.items, method, servings);
    return [{ id, name, items: option.items, steps, ...best }];
  }).sort((a, b) => b.score - a.score).slice(0, 3);
}

module.exports = { parseIngredients, ingredientMatches, barcodeIngredient, recentIngredients, remainingTargets, recipeBudget, suggestRecipes, buildRecipe };
