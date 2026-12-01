const { packageKey } = require('./packageLabels');

const locations = ['Pantry', 'Fridge', 'Freezer'];
const tenths = (quantity) => Math.round(quantity * 10);

function parseStockAmount(input, unit, allowZero = false) {
  const text = input.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const quantity = tenths(Number(text) * (unit === 'kg' ? 1000 : 1)) / 10;
  return quantity >= (allowZero ? 0 : 0.1) && quantity <= 100_000 ? quantity : null;
}

function pantryStocks(items, moves) {
  const balances = new Map();
  for (const { pantryId, delta } of moves) {
    if (Number.isFinite(delta)) balances.set(pantryId, (balances.get(pantryId) ?? 0) + tenths(delta));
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

module.exports = { locations, parseStockAmount, pantryStocks, stockForBarcode, recipeWithdrawals, validateMovements };
