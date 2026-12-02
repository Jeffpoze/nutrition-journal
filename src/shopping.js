const { fold } = require('./foodSearch');
const { gramsIn } = require('./kitchenScale');
const { packageKey } = require('./packageLabels');
const { validDay } = require('./diary');

const stores = ['Grocery store', 'Costco'];
const normalized = (name) => fold(String(name ?? '')).replace(/[^a-z0-9]+/g, ' ').trim();
const roundedUp = (value) => Math.ceil((value - 1e-9) * 10) / 10;

function names(item) {
  return [item.name, item.brand && `${item.brand} ${item.name}`, ...(item.shoppingAliases ?? [])]
    .map(normalized).filter(Boolean);
}

function shoppingKey(item) {
  return packageKey(item.barcode) ?? names(item)[0] ?? '';
}

function sameProduct(first, second) {
  const a = packageKey(first.barcode);
  const b = packageKey(second.barcode);
  if (a && b) return a === b;
  const aliases = names(second);
  return names(first).some((name) => aliases.includes(name));
}

function makePlan(meal, day, portions, id) {
  if (!validDay(day) || !meal?.items?.length || !Number.isInteger(portions) || portions < 1 || portions > 30) {
    throw new Error('Choose a saved meal, a date, and 1 to 30 portions.');
  }
  return { id, day, name: meal.name, items: meal.items, portions, done: false };
}

function ingredientAmount(food) {
  const weight = gramsIn(food.amount);
  if (weight > 0) return { unit: 'g', quantity: weight };
  const volume = String(food.amount ?? '').match(/^(\d+(?:[.,]\d+)?)\s*mL\b/i);
  if (volume && Number(volume[1].replace(',', '.')) > 0) return { unit: 'mL', quantity: Number(volume[1].replace(',', '.')) };
  const count = String(food.amount ?? '').match(/^(\d+(?:[.,]\d+)?)\s*(?:items?|cans?|bottles?|bars?|pieces?)\b/i);
  if (count && Number(count[1].replace(',', '.')) > 0) return { unit: 'item', quantity: Number(count[1].replace(',', '.')) };
  return { unit: null, quantity: null };
}

function activePurchases(movements) {
  const reversed = new Set(movements.filter((move) => move.undoOf).map((move) => move.undoOf));
  return movements.filter((move) => move.purchase && move.delta > 0 && !reversed.has(move.id));
}

function shoppingList({ stocks, plans, records, movements, today }) {
  const rows = new Map();
  const purchases = activePurchases(movements);
  const preferences = records.filter((record) => record.type === 'store');
  const manualItems = records.filter((record) => record.type === 'manual');
  const storeFor = (item) => (preferences.find((pref) => shoppingKey(pref) === shoppingKey(item))
    ?? preferences.find((pref) => sameProduct(pref, item)))?.store ?? item.store
    ?? manualItems.find((manual) => sameProduct(manual, item))?.store ?? stores[0];

  function add(item, unit) {
    const key = JSON.stringify([shoppingKey(item), unit]);
    if (!rows.has(key)) rows.set(key, {
      id: key, name: item.name, barcode: item.barcode, brand: item.brand, shoppingAliases: item.shoppingAliases,
      unit, restock: 0, shortfall: 0, planNames: new Set(), location: item.location, manualIds: [],
    });
    return rows.get(key);
  }

  for (const stock of stocks) {
    if (!stock.low) continue;
    const row = add(stock, stock.unit);
    row.restock += Math.max(0, stock.threshold + 1 - stock.balance);
  }

  const demands = plans.filter((plan) => !plan.done && plan.day >= today)
    .flatMap((plan) => plan.items.map((item) => ({ item, plan })))
    // Reserve exact barcode matches first so a generic ingredient can't use their stock twice.
    .sort((a, b) => Number(Boolean(packageKey(b.item.barcode))) - Number(Boolean(packageKey(a.item.barcode))) || a.plan.day.localeCompare(b.plan.day));
  const available = new Map(stocks.map((stock) => [stock.id, stock.quantity]));
  for (const { item, plan } of demands) {
    const { unit, quantity } = ingredientAmount(item);
    const matches = stocks.filter((stock) => sameProduct(stock, item));
    if (quantity == null) {
      if (!matches.some((stock) => stock.quantity > 0)) {
        const row = add(item, unit);
        row.unknown = true;
        row.planNames.add(plan.name);
      }
      continue;
    }
    const compatible = matches.filter((stock) => stock.unit === unit);
    let shortage = quantity * plan.portions;
    for (const stock of compatible) {
      const remaining = available.get(stock.id);
      const used = Math.min(remaining, shortage);
      available.set(stock.id, remaining - used);
      shortage -= used;
      if (shortage <= 0) break;
    }
    const uniqueProduct = new Set(compatible.map(shoppingKey)).size === 1 ? compatible[0] : null;
    const row = add(uniqueProduct ?? item, unit);
    row.shortfall += shortage;
    row.planNames.add(plan.name);
  }

  for (const row of rows.values()) row.quantity = Math.max(0, roundedUp(Math.max(row.restock, row.shortfall)));

  const needed = [...rows.values()].filter((row) => row.quantity > 0 || row.unknown);
  const checked = [];
  for (const manual of manualItems) {
    const purchased = purchases.some((move) => move.at > manual.since && sameProduct(move.purchase, manual));
    if (manual.checked || purchased) {
      checked.push({ ...manual, store: storeFor(manual), manualIds: [manual.id] });
      continue;
    }
    const match = needed.find((row) => sameProduct(row, manual));
    if (match) match.manualIds.push(manual.id);
    else needed.push({ ...manual, manualIds: [manual.id], planNames: new Set() });
  }

  const pickedUp = new Map();
  for (const move of purchases) {
    const item = move.purchase;
    if (move.day !== today || needed.some((row) => sameProduct(row, item)) || checked.some((row) => sameProduct(row, item))) continue;
    const id = shoppingKey(item);
    if (!pickedUp.has(id)) pickedUp.set(id, { id: 'purchase-' + id, ...item, store: storeFor(item), manualIds: [] });
  }

  return {
    needed: needed.map((row) => ({ ...row, planNames: [...row.planNames], store: storeFor(row) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    checked: [...checked.filter((item) => !needed.some((row) => sameProduct(row, item))), ...pickedUp.values()],
  };
}

module.exports = { stores, shoppingKey, sameProduct, makePlan, shoppingList };
