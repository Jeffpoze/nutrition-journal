const { validDay, nutrients } = require('./diary');
const { sameScan } = require('./scans');
const { isSupplement, supplementUnits, validSupplementIngredients } = require('./supplements');

// 1: entries (v0.2.0). 2: favorites and settings. 3: workouts, doses and Apple Health samples (v0.3.0).
// Drinks and day notes (v0.4.0) are optional lists, so format 3 still describes them.
// Older formats still restore.
const FORMAT = 3;
// Sync state belongs to the phone that read Apple Health, so it never travels in a backup.
const deviceSettings = new Set(['healthAnchors', 'healthConnected', 'healthLastSync', 'healthCopiedFrom', 'syncCursor', 'syncLast']);
const sources = new Set(['manual', 'cronometer', 'summary']);
const text = (value) => value === undefined || typeof value === 'string';

function buildBackup(entries, { appVersion, schemaVersion, exportedAt = new Date().toISOString(), favorites = [], settings = {},
  workouts = [], doses = [], health = [], meals = [], drinks = [], notes = [], scans = [], pantry = [], pantryMoves = [], shopping = [], mealPlans = [] }) {
  return JSON.stringify({
    app: 'nutrition-journal',
    format: FORMAT,
    appVersion,
    schemaVersion,
    exportedAt,
    // Removed entries are kept as markers so a restore can't bring them back.
    entries: entries.map((entry) => ({ ...entry, hidden: Boolean(entry.hidden) })),
    favorites,
    settings: Object.fromEntries(Object.entries(settings).filter(([key]) => !deviceSettings.has(key))),
    workouts,
    doses,
    health,
    meals,
    drinks,
    notes,
    scans,
    pantry,
    pantryMoves,
    shopping,
    mealPlans,
  });
}

function validEntry(entry) {
  return entry && typeof entry === 'object'
    && typeof entry.id === 'string' && entry.id.length > 0
    && typeof entry.day === 'string' && validDay(entry.day)
    && typeof entry.name === 'string' && entry.name.trim().length > 0
    && sources.has(entry.source)
    && (!isSupplement(entry) || (entry.source === 'manual' && Number.isFinite(entry.servings) && entry.servings > 0
      && (entry.ingredients == null || validSupplementIngredients(entry.ingredients, entry.servings))
      && (entry.strength == null || (typeof entry.strength === 'number' && entry.strength > 0
        && Number.isFinite(entry.strength * entry.servings) && supplementUnits.includes(entry.unit)))))
    && text(entry.meal) && text(entry.amount) && text(entry.time)
    && Object.keys(nutrients).every((key) => entry[key] == null
      || (typeof entry[key] === 'number' && Number.isFinite(entry[key]) && entry[key] >= 0));
}

function readBackup(source) {
  let data;
  try {
    data = JSON.parse(source);
  } catch {
    throw new Error('Choose a Nutrition Journal backup file.');
  }
  if (data?.app !== 'nutrition-journal' || !Array.isArray(data.entries)) {
    throw new Error('Choose a Nutrition Journal backup file.');
  }
  if (data.format > FORMAT) throw new Error('This backup was made by a newer version. Update the app first.');
  const invalid = data.entries.filter((entry) => !validEntry(entry)).length;
  if (invalid) throw new Error(`This backup has ${invalid} unreadable entries. Nothing was restored.`);
  const favorites = Array.isArray(data.favorites) ? data.favorites : [];
  if (favorites.some((food) => !food || typeof food.key !== 'string' || typeof food.name !== 'string' || !food.name.trim())) {
    throw new Error('This backup has unreadable favorites. Nothing was restored.');
  }
  const settings = data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : {};
  const list = (name) => (Array.isArray(data[name]) ? data[name] : []);
  for (const name of ['workouts', 'doses', 'health', 'meals', 'drinks', 'notes', 'scans', 'pantry', 'pantryMoves', 'shopping', 'mealPlans']) {
    if (list(name).some((item) => !item || typeof item.id !== 'string' || typeof item.day !== 'string')) {
      throw new Error(`This backup has unreadable ${name}. Nothing was restored.`);
    }
  }
  return { ...data, favorites, settings, workouts: list('workouts'), doses: list('doses'), health: list('health'), meals: list('meals'),
    drinks: list('drinks'), notes: list('notes'), scans: list('scans'), pantry: list('pantry'), pantryMoves: list('pantryMoves'),
    shopping: list('shopping'), mealPlans: list('mealPlans') };
}

// Restore merges into the diary and never deletes anything local:
// - entries missing here are added (removed ones as removal markers),
// - an entry removed in the backup is removed here too,
// - entries present in both keep the version on this phone,
// - a daily total and individual foods are never combined on one date.
function restorePlan(backup, existing) {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  const visible = new Map();
  const show = (entry) => visible.set(entry.day, [...(visible.get(entry.day) ?? []), entry]);
  const hide = [];
  for (const entry of backup.entries) {
    const local = byId.get(entry.id);
    if (local && entry.hidden && !local.hidden) hide.push(local);
  }
  const hidden = new Set(hide.map((entry) => entry.id));
  existing.filter((entry) => !entry.hidden && !isSupplement(entry) && !hidden.has(entry.id)).forEach(show);
  const add = [];
  const conflicts = [];
  let unchanged = 0;
  const seen = new Set();
  for (const entry of backup.entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (byId.has(entry.id)) {
      if (!hidden.has(entry.id)) unchanged++;
      continue;
    }
    if (!entry.hidden && !isSupplement(entry)) {
      const day = visible.get(entry.day) ?? [];
      if (day.some((other) => other.source === 'summary') || (entry.source === 'summary' && day.length)) {
        conflicts.push(entry);
        continue;
      }
      show(entry);
    }
    add.push(entry);
  }
  return { add, hide, unchanged, conflicts };
}

// Favorites missing here are added. Settings fill in only what this phone hasn't set.
function restoreExtras(backup, { favorites, settings, workouts = [], doses = [], meals = [], drinks = [], notes = [], scans = [], pantry = [], pantryMoves = [], shopping = [], mealPlans = [] }) {
  const known = new Set(favorites.map((food) => food.key));
  const ids = (items) => new Set(items.map((item) => item.id));
  const workoutIds = ids(workouts);
  const doseIds = ids(doses);
  const seenScans = [...scans];
  const pantryIds = ids(pantry);
  const movementIds = ids(pantryMoves);
  const shoppingIds = ids(shopping);
  const planIds = ids(mealPlans);
  return {
    favorites: backup.favorites.filter((food) => !known.has(food.key)),
    // Workouts and doses already here keep this phone's version. Health samples are copies of Apple Health, so they are refreshed.
    workouts: backup.workouts.filter((item) => !workoutIds.has(item.id)),
    doses: backup.doses.filter((item) => !doseIds.has(item.id)),
    meals: (backup.meals ?? []).filter((item) => !ids(meals).has(item.id)),
    drinks: (backup.drinks ?? []).filter((item) => !ids(drinks).has(item.id)),
    scans: (backup.scans ?? []).filter((item) => {
      if (seenScans.some((saved) => sameScan(saved, item))) return false;
      seenScans.push(item);
      return true;
    }),
    notes: (backup.notes ?? []).filter((item) => !ids(notes).has(item.id)),
    pantry: (backup.pantry ?? []).filter((item) => !pantryIds.has(item.id)),
    pantryMoves: (backup.pantryMoves ?? []).filter((item) => !movementIds.has(item.id)),
    shopping: (backup.shopping ?? []).filter((item) => !shoppingIds.has(item.id)),
    mealPlans: (backup.mealPlans ?? []).filter((item) => !planIds.has(item.id)),
    health: backup.health,
    settings: Object.fromEntries(Object.entries(backup.settings).filter(([key]) => !(key in settings))),
  };
}

module.exports = { buildBackup, readBackup, restorePlan, restoreExtras, validEntry };
