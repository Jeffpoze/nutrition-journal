const { fold } = require('./foodSearch');
const { gramsIn } = require('./kitchenScale');
const { isSupplement } = require('./supplements');
const { packageKey } = require('./packageLabels');

const locations = ['Pantry', 'Fridge', 'Freezer'];
const tenths = (quantity) => Math.round(quantity * 10);

function parseStockAmount(input, unit, allowZero = false) {
  const text = input.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const quantity = tenths(Number(text) * (unit === 'kg' ? 1000 : 1)) / 10;
  return quantity >= (allowZero ? 0 : 0.1) && quantity <= 100_000 ? quantity : null;
}

function pantryStocks(items, moves, entries = []) {
  const balances = new Map();
  for (const { pantryId, delta } of moves) {
    if (Number.isFinite(delta)) balances.set(pantryId, (balances.get(pantryId) ?? 0) + tenths(delta));
  }
  for (const entry of entries) {
    const usage = entry.pantryUsage;
    if (!entry.hidden && usage?.quantity > 0 && Number.isFinite(usage.quantity)) {
      balances.set(usage.pantryId, (balances.get(usage.pantryId) ?? 0) - tenths(usage.quantity));
    }
  }
  return items.map((item) => {
    const balance = (balances.get(item.id) ?? 0) / 10;
    return { ...item, balance, quantity: Math.max(0, balance), low: balance <= item.threshold };
  });
}

function stockForBarcode(items, barcode, location) {
  const key = packageKey(barcode);
  return key ? items.find((item) => (location == null || location === item.location) && packageKey(item.barcode) === key) : undefined;
}

const normalized = (name) => fold(name).replace(/[^a-z0-9]+/g, ' ').trim();
const foodNames = (item) => [item.name, item.brand && `${item.brand} ${item.name}`, ...(item.shoppingAliases ?? [])]
  .map(normalized).filter(Boolean);

function simpleFood(name) {
  const words = normalized(name);
  if (!words) return null;
  if (/\b(?:eggs?|oeufs?)\b/.test(words) &&
    (!/\bwhite\b/.test(words) || /\bwhole\b|\bwhite eggs?\b/.test(words)) &&
    words.split(' ').every((word) =>
      /^(?:eggs?|oeufs?|large|extra|medium|small|jumbo|whole|chicken|fresh|raw|cooked|boiled|hard|soft|fried|scrambled|grade|a|organic|free|range|white|brown|shell|in|or|frozen|poached)$/.test(word))) return 'egg';
  if (/\b(?:broccoli|brocoli)\b/.test(words) &&
    words.split(' ').every((word) =>
      /^(?:broccoli|brocoli|florets?|flower|clusters?|chopped|cuts?|spears?|frozen|fresh|raw|cooked|boiled|steamed|drained|with|without|salt)$/.test(word))) return 'broccoli';
  return null;
}

function diaryQuantity(entry, stock, exactBarcode) {
  const { unit } = stock;
  const text = fold(entry.amount).trim();
  if (unit === 'g') return gramsIn(text.match(/\(([^()]*)\)$/)?.[1]) ?? gramsIn(text);
  if (unit === 'mL') {
    const volume = text.match(/^(\d+(?:[.,]\d+)?)\s*ml\b/) ?? text.match(/\((\d+(?:[.,]\d+)?)\s*ml\)$/);
    return volume ? Number(volume[1].replace(',', '.')) : null;
  }
  if (unit !== 'item') return null;
  const portion = text.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|×)\s+(.+)$/);
  const label = portion?.[2] ?? text;
  const multiplier = Number((portion?.[1] ?? '1').replace(',', '.'));
  const countPattern = /^(\d+(?:[.,]\d+)?)\s*(?:(?:extra large|large|medium|small|jumbo|whole)\s+)?(?:items?|eggs?|oeufs?|bars?|cans?|bottles?|pieces?|patt(?:y|ies)|breasts?|loins?|fillets?)\b/;
  const count = label.match(countPattern);
  const eggSize = simpleFood(entry.name) === 'egg' && label
    .match(/^(\d+(?:[.,]\d+)?)\s+(?:extra large|large|medium|small|jumbo)\s*(?:\(|$)/);
  const match = count || eggSize;
  if (match) return Number(match[1].replace(',', '.')) * multiplier;
  const serving = label.match(/^(\d+(?:[.,]\d+)?)\s+servings?\s*\((.*)$/);
  const servingCount = serving?.[2].match(countPattern);
  if (servingCount) return Number(servingCount[1].replace(',', '.')) * Number(serving[1].replace(',', '.')) * multiplier;
  const packageServing = fold(stock.product?.servingSize);
  const packageCount = packageServing.match(countPattern);
  const packageVolume = packageServing.match(/\((\d+(?:[.,]\d+)?)\s*ml\)$/);
  const volume = label.match(/^(\d+(?:[.,]\d+)?)\s*ml$/) ?? serving?.[2].match(/^(\d+(?:[.,]\d+)?)\s*ml\)/);
  if (packageCount && Number(packageVolume?.[1].replace(',', '.')) > 0 && volume) {
    const servings = Number((serving?.[1] ?? '1').replace(',', '.'));
    return Number(volume[1].replace(',', '.')) * servings * multiplier *
      Number(packageCount[1].replace(',', '.')) / Number(packageVolume[1].replace(',', '.'));
  }
  if (!exactBarcode) return null;
  const packageGrams = gramsIn(packageServing);
  const weight = text.match(/^(\d+(?:[.,]\d+)?)\s*(?:g|kg|lbs?|oz)$/);
  return packageCount && packageGrams > 0 && weight
    ? gramsIn(text) * Number(packageCount[1].replace(',', '.')) / packageGrams
    : null;
}

function diaryPantryUsage(entry, stocks, previous) {
  if (entry.source !== 'manual' || isSupplement(entry) || entry.pantryHandledByRecipe) return null;
  const barcode = packageKey(entry.barcode);
  const names = foodNames(entry);
  const simple = simpleFood(entry.name);
  const matches = stocks.flatMap((stock) => {
    const stockBarcode = packageKey(stock.barcode);
    const exactBarcode = barcode && barcode === stockBarcode;
    if (barcode && stockBarcode && !exactBarcode) return [];
    const rank = exactBarcode ? 3 : foodNames(stock).some((name) => names.includes(name)) ? 2
      : simple && simple === simpleFood(stock.name) ? 1 : 0;
    const quantity = tenths(diaryQuantity(entry, stock, exactBarcode) ?? 0) / 10;
    return rank && quantity > 0 && Number.isFinite(quantity) ? [{ pantryId: stock.id, quantity, rank }] : [];
  });
  const rank = matches.reduce((best, match) => Math.max(best, match.rank), 0);
  const best = matches.filter((match) => match.rank === rank);
  const chosen = best.find((match) => match.pantryId === previous?.pantryId) ?? (best.length === 1 ? best[0] : null);
  return chosen ? { pantryId: chosen.pantryId, quantity: chosen.quantity } : null;
}

function recipeWithdrawals(items, batch) {
  return items.flatMap((item, index) => item.pantryId
    ? [{ pantryId: item.pantryId, unit: 'g', delta: -tenths(Number(String(batch[index]).replace(',', '.'))) / 10 }]
    : []);
}

function validateMovements(stocks, movements) {
  const byId = new Map(stocks.map((item) => [item.id, item]));
  const changes = new Map();
  for (const { pantryId, delta, unit } of movements) {
    if (!byId.has(pantryId) || (unit && byId.get(pantryId).unit !== unit) || !Number.isFinite(delta) || tenths(delta) === 0) throw new Error('Check the pantry item, amount, and unit.');
    changes.set(pantryId, (changes.get(pantryId) ?? 0) + tenths(delta));
  }
  for (const [id, change] of changes) {
    const item = byId.get(id);
    if (change < 0 && tenths(item.balance) + change < 0) {
      throw new Error(`Only ${item.quantity} ${item.unit} of ${item.name} is left. Update the amount and try again.`);
    }
  }
}

module.exports = { locations, parseStockAmount, pantryStocks, stockForBarcode, diaryPantryUsage, recipeWithdrawals, validateMovements };
