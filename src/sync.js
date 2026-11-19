// End-to-end encrypted sync between the user's phones. The pairing secret never leaves the phones;
// the server only stores opaque ids, timestamps and ciphertext.
const { xchacha20poly1305 } = require('@noble/ciphers/chacha.js');
const { hkdf } = require('@noble/hashes/hkdf.js');
const { hmac } = require('@noble/hashes/hmac.js');
const { sha256 } = require('@noble/hashes/sha2.js');

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBase64(bytes, alphabet = B64) {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const [a, b = 0, c = 0] = [bytes[index], bytes[index + 1], bytes[index + 2]];
    const n = (a << 16) | (b << 8) | c;
    out += alphabet[n >> 18 & 63] + alphabet[n >> 12 & 63];
    out += index + 1 < bytes.length ? alphabet[n >> 6 & 63] : '';
    out += index + 2 < bytes.length ? alphabet[n & 63] : '';
  }
  return out;
}

function fromBase64(text) {
  const clean = text.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let position = 0;
  for (const char of clean) {
    const index = B64.indexOf(char);
    if (index < 0) throw new Error('Invalid code');
    value = (value << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[position++] = (value >> bits) & 255;
    }
  }
  return bytes.slice(0, position);
}

const PREFIX = 'NJ1-';

// The pairing code shown as a QR code and text: a version prefix and 32 random bytes.
function pairingCode(secret) {
  return PREFIX + toBase64(secret);
}

function readPairingCode(code) {
  const text = String(code ?? '').trim();
  if (!text.startsWith(PREFIX)) throw new Error('This is not a Nutrition Journal pairing code.');
  const secret = fromBase64(text.slice(PREFIX.length));
  if (secret.length !== 32) throw new Error('This pairing code is incomplete.');
  return secret;
}

function deriveKeys(secret) {
  const derive = (info, length) => hkdf(sha256, secret, encoder.encode('nutrition-journal-sync'), encoder.encode(info), length);
  return { vault: toHex(derive('vault', 16)), token: toHex(derive('auth', 32)), enc: derive('encrypt', 32), ids: derive('ids', 32) };
}

// The server id hides what the record is: a keyed hash of its kind and local id.
const itemId = (keys, kind, id) => toHex(hmac(sha256, keys.ids, encoder.encode(kind + '\u0000' + id))).slice(0, 40);

function seal(keys, change, nonce) {
  const plaintext = encoder.encode(JSON.stringify({ kind: change.kind, id: change.id, body: change.body ?? null }));
  const ciphertext = xchacha20poly1305(keys.enc, nonce).encrypt(plaintext);
  const data = new Uint8Array(nonce.length + ciphertext.length);
  data.set(nonce);
  data.set(ciphertext, nonce.length);
  return { id: itemId(keys, change.kind, change.id), updated: change.updated, deleted: change.deleted ? 1 : 0, data: toBase64(data) };
}

function open(keys, item) {
  const data = fromBase64(item.data);
  const plaintext = xchacha20poly1305(keys.enc, data.slice(0, 24)).decrypt(data.slice(24));
  const { kind, id, body } = JSON.parse(decoder.decode(plaintext));
  if (itemId(keys, kind, id) !== item.id) throw new Error('Item id does not match its contents');
  return { kind, id, body, updated: item.updated, deleted: item.deleted === 1 };
}

// Push pending local changes, then pull everything newer than the cursor.
// `store` hides storage: pending(), build(change), acknowledge(changes), apply(change), cursor(), setCursor(rev).
async function runSync({ url, keys, store, fetchImpl = fetch, randomBytes, now = Date.now, chunkBytes = 3_000_000 }) {
  const headers = { 'content-type': 'application/json', 'x-vault': keys.vault, authorization: 'Bearer ' + keys.token };
  const call = async (path, options = {}) => {
    let response;
    try {
      response = await fetchImpl(url.replace(/\/$/, '') + path, { ...options, headers });
    } catch {
      throw new Error('Sync needs a connection. Changes are kept and will sync later.');
    }
    if (response.status === 401) throw new Error('This phone is no longer paired. Pair it again in Settings.');
    if (!response.ok) throw new Error('Sync is unavailable right now. Changes are kept and will sync later.');
    return response.json();
  };

  let pushed = 0;
  const pending = await store.pending();
  let batch = [];
  let size = 0;
  const flush = async () => {
    if (!batch.length) return;
    await call('/v1/push', { method: 'POST', body: JSON.stringify({ items: batch.map((entry) => entry.item) }) });
    await store.acknowledge(batch.map((entry) => entry.change));
    pushed += batch.length;
    batch = [];
    size = 0;
  };
  for (const change of pending) {
    const full = await store.build(change);
    const item = seal(keys, full, randomBytes(24));
    if (batch.length >= 400 || size + item.data.length > chunkBytes) await flush();
    batch.push({ item, change });
    size += item.data.length;
  }
  await flush();

  let pulled = 0;
  let since = await store.cursor();
  for (;;) {
    const page = await call(`/v1/pull?since=${since}&limit=300`);
    for (const item of page.items) {
      let change;
      try {
        change = open(keys, item);
      } catch {
        continue; // Not readable with this key; never applied.
      }
      if (await store.apply(change)) pulled++;
    }
    since = page.next;
    await store.setCursor(since);
    if (!page.more) break;
  }
  return { pushed, pulled, at: new Date(now()).toISOString() };
}

module.exports = { pairingCode, readPairingCode, deriveKeys, seal, open, itemId, runSync, toBase64, fromBase64 };
