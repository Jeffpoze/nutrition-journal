const { isSupplement } = require('./supplements');
const normalize = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase();
const nutrients = {
  kcal: ['energy (kcal)', 'calories (kcal)'],
  protein: ['protein (g)'],
  carbs: ['carbs (g)', 'carbohydrates (g)'],
  fat: ['fat (g)'],
  fiber: ['fiber (g)', 'fibre (g)'],
};

function localDay(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function numberOrNull(value) {
  const cleaned = String(value ?? '').trim();
  if (!cleaned) return null;
  // "1,234" and "1,234.5" use thousands separators. A single comma otherwise
  // is a decimal comma ("1,5", "0,125") as typed on French-Canadian keyboards.
  const thousands = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(cleaned);
  const decimalComma = /^\d+,\d+$/.test(cleaned);
  if (cleaned.includes(',') && !thousands && !decimalComma) throw new Error('Enter a non-negative number.');
  const number = Number(thousands ? cleaned.replaceAll(',', '') : cleaned.replace(',', '.'));
  if (!Number.isFinite(number) || number < 0) throw new Error('Enter a non-negative number.');
  return number;
}

function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(field);
      field = '';
      closed = false;
      if (char === ',') continue;
      rows.push(row);
      row = [];
      if (char === '\r' && source[i + 1] === '\n') i++;
    } else if (char === '"' && !field && !closed) {
      quoted = true;
    } else {
      if (closed || char === '"') throw new Error('The CSV contains invalid quotes.');
      field += char;
    }
  }
  if (quoted) throw new Error('The CSV contains an unfinished quote.');
  rows.push([...row, field]);
  return rows.filter((cells) => cells.some((cell) => cell.trim()));
}

function parseCronometer(text) {
  const [headers, ...rows] = parseCsv(text);
  if (!headers) throw new Error('This file is empty.');
  const columns = headers.map(normalize);
  const foodColumn = columns.indexOf('food name');
  const dayColumn = columns.findIndex((column) => column === 'day' || column === 'date');
  const summary = foodColumn < 0 && columns.includes('energy (kcal)');
  if (dayColumn < 0 || (foodColumn < 0 && !summary)) {
    throw new Error('Choose a Cronometer Servings or Daily Nutrition CSV.');
  }
  const counts = new Map();
  const items = [];
  let skipped = 0;
  for (const row of rows) {
    const read = (column) => (row[columns.indexOf(column)] ?? '').trim();
    const day = (row[dayColumn] ?? '').trim();
    const group = read('group');
    if (summary && columns.includes('group') && normalize(group) !== 'total') continue;
    const meal = summary ? 'Daily total' : group || 'Uncategorized';
    const name = summary ? 'Cronometer daily total' : (row[foodColumn] ?? '').trim();
    if (!validDay(day) || !name || row.length !== columns.length) {
      skipped++;
      continue;
    }
    const time = read('time');
    const amount = read('amount');
    const nutrition = {};
    try {
      for (const [key, aliases] of Object.entries(nutrients)) {
        nutrition[key] = numberOrNull(aliases.map(read).find(Boolean));
      }
    } catch {
      skipped++;
      continue;
    }
    if (summary && nutrition.kcal === null) {
      skipped++;
      continue;
    }
    const fingerprint = JSON.stringify([day, normalize(meal), normalize(time), normalize(name), normalize(amount)]);
    const occurrence = (counts.get(fingerprint) ?? 0) + 1;
    counts.set(fingerprint, occurrence);
    items.push({
      id: 'cronometer:' + fingerprint + ':' + (summary ? 1 : occurrence),
      source: summary ? 'summary' : 'cronometer',
      day, meal, name, time, amount, ...nutrition,
    });
  }
  return { items, skipped, summary };
}

function overlaps(a, b) {
  if (a.day !== b.day || isSupplement(a) || isSupplement(b)) return false;
  if (a.source === 'summary' || b.source === 'summary') return true;
  return normalize(a.name) === normalize(b.name)
    && (normalize(a.meal) === normalize(b.meal)
      || [a.meal, b.meal].some((meal) => normalize(meal) === 'uncategorized'));
}

function importPlan(items, existing) {
  const byId = new Map(existing.map((item) => [item.id, item]));
  const byDay = new Map();
  for (const item of existing) {
    if (item.hidden || isSupplement(item)) continue;
    const day = byDay.get(item.day) ?? [];
    day.push(item);
    byDay.set(item.day, day);
  }
  const seen = new Set();
  const updates = [];
  const additions = [];
  const review = [];
  let unchanged = 0;
  for (const item of items) {
    if (seen.has(item.id)) {
      unchanged++;
      continue;
    }
    seen.add(item.id);
    const previous = byId.get(item.id);
    if (previous) {
      // Sparse exports must not erase nutrients from richer exports.
      const changed = Object.keys(nutrients)
        .some((key) => item[key] !== null && item[key] !== previous[key]);
      if (!previous.hidden && changed) {
        updates.push({ ...item, ...Object.fromEntries(
          Object.keys(nutrients).map((key) => [key, item[key] ?? previous[key]]),
        ) });
      } else unchanged++;
      continue;
    }
    const matches = (byDay.get(item.day) ?? []).filter((other) => overlaps(item, other));
    if (matches.some((other) => other.source === 'summary' || item.source === 'summary')) {
      review.push({ item, reason: 'Daily total overlaps individual entries', canAdd: false });
    } else if (matches.some((other) => other.source === 'manual'
      || (other.source === 'cronometer' && (normalize(other.amount) !== normalize(item.amount)
        || (normalize(other.time) !== normalize(item.time) && (!other.time || !item.time)))))) {
      review.push({ item, reason: 'Similar entry already logged', canAdd: true });
    } else additions.push(item);
  }
  return { updates, additions, review, unchanged };
}

module.exports = { localDay, validDay, numberOrNull, parseCronometer, importPlan, overlaps, nutrients };
