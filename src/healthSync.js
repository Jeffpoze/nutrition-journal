// Reads new Apple Health data into the diary database. Used by the app and by the background task.
import { fetchHealthChanges, fetchMedicationDoses, healthSupported } from './health';
import * as storage from './storage';

export async function readHealthIntoDb(db, { ask = false } = {}) {
  if (!healthSupported) return { errors: {} };
  const settings = await storage.readSettings(db);
  if (!settings.healthConnected) return { errors: {} };
  const anchors = settings.healthAnchors ?? {};
  const changes = await fetchHealthChanges(anchors);
  const nextAnchors = { ...anchors };
  const errors = {};
  const importedAt = new Date().toISOString();
  await db.withExclusiveTransactionAsync(async (transaction) => {
    for (const [type, change] of Object.entries(changes)) {
      if (change.error) { errors[type] = change.error; continue; }
      await storage.applyHealthChanges(transaction, { ...change, records: change.records.map((record) => ({ ...record, importedAt })) });
      nextAnchors[type] = change.anchor;
    }
    await storage.writeSetting(transaction, 'healthAnchors', nextAnchors);
    await storage.writeSetting(transaction, 'healthLastSync', importedAt);
  });
  const doses = await fetchMedicationDoses({ ask });
  if (Array.isArray(doses)) {
    // Only new or changed doses are saved, so unchanged ones aren't uploaded again on every sync.
    const known = new Map((await storage.readRecords(db, 'doses')).map((dose) => [dose.id, JSON.stringify(dose)]));
    for (const dose of doses) if (known.get(dose.id) !== JSON.stringify(dose)) await storage.putRecord(db, 'doses', dose);
  }
  return { errors };
}
