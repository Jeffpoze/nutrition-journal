// Sync on the phone: the pairing secret lives in the iOS Keychain / Android Keystore, never in the
// database or backups. Everything else is in sync.js and syncStore.js.
import * as SecureStore from 'expo-secure-store';
import { getRandomBytes } from 'expo-crypto';
import { deriveKeys, pairingCode, readPairingCode, runSync } from './sync';
import { pendingCount, queueEverything, syncStore } from './syncStore';

const KEY = 'nutrition-journal.sync.secret';
export const syncUrl = require('../app.json').expo.extra?.syncUrl ?? '';

const encodeSecret = (secret) => pairingCode(secret);

export async function loadPairing() {
  const code = await SecureStore.getItemAsync(KEY);
  if (!code) return null;
  const secret = readPairingCode(code);
  return { code, keys: deriveKeys(secret) };
}

// Starts a new pair on this phone and queues everything it has.
export async function startPairing(db) {
  const code = encodeSecret(getRandomBytes(32));
  await SecureStore.setItemAsync(KEY, code, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  await queueEverything(db);
  return code;
}

// Joins the pair started on the other phone. Its data arrives on the next sync; this phone's data is uploaded too.
export async function joinPairing(db, code) {
  readPairingCode(code);
  await SecureStore.setItemAsync(KEY, code.trim(), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  await db.runAsync("DELETE FROM settings WHERE key = 'syncCursor'");
  await queueEverything(db);
}

// Stops syncing on this phone. Local data stays.
export async function leavePairing(db) {
  await SecureStore.deleteItemAsync(KEY);
  await db.runAsync("DELETE FROM settings WHERE key IN ('syncCursor', 'syncLast')");
}

// Removes the encrypted copy from the server for both phones, then stops syncing here.
export async function eraseServerCopy(db) {
  const pairing = await loadPairing();
  if (pairing && syncUrl) {
    const response = await fetch(syncUrl.replace(/\/$/, '') + '/v1/vault', {
      method: 'DELETE', headers: { 'x-vault': pairing.keys.vault, authorization: 'Bearer ' + pairing.keys.token },
    });
    if (!response.ok && response.status !== 401) throw new Error('Could not reach the sync service. Try again with a connection.');
  }
  await leavePairing(db);
}

export async function syncNow(db) {
  const pairing = await loadPairing();
  if (!pairing || !syncUrl) return null;
  try {
    const result = await runSync({ url: syncUrl, keys: pairing.keys, store: syncStore(db), randomBytes: getRandomBytes });
    await saveStatus(db, { ...result, error: null });
    return result;
  } catch (error) {
    await saveStatus(db, { at: new Date().toISOString(), error: error.message });
    throw error;
  }
}

async function saveStatus(db, status) {
  const previous = await db.getFirstAsync("SELECT value FROM settings WHERE key = 'syncLast'");
  const last = previous ? JSON.parse(previous.value) : {};
  const next = { ...last, ...status, ...(status.error ? {} : { ok: status.at }) };
  await db.runAsync("INSERT INTO settings (key, value) VALUES ('syncLast', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    JSON.stringify(next));
}

export { pendingCount };
