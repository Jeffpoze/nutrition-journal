// Nutrition Journal sync relay. It stores opaque, end-to-end encrypted items per vault and hands
// them back in order. It never sees names, values, dates or the key: phones encrypt before upload.
//
// Item: { id: hex string (keyed hash of the record id), updated: ms since epoch, deleted: 0|1, data: base64 ciphertext }
// Auth: X-Vault (hex) and Authorization: Bearer <token>. The first request for a vault registers the
// token's SHA-256; later requests must present the same token.

const MAX_ITEMS = 500;
const MAX_DATA = 1_000_000;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});
const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

async function authorize(request, db) {
  const vault = request.headers.get('x-vault') ?? '';
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  if (!/^[0-9a-f]{32}$/.test(vault) || !/^[0-9a-f]{64}$/.test(token)) return null;
  const hash = await sha256(token);
  const row = await db.prepare('SELECT token_hash FROM vaults WHERE id = ?').bind(vault).first();
  if (!row) {
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO vaults (id, token_hash, created) VALUES (?, ?, ?)').bind(vault, hash, Date.now()),
      db.prepare('INSERT OR IGNORE INTO counters (vault, rev) VALUES (?, 0)').bind(vault),
    ]);
    const stored = await db.prepare('SELECT token_hash FROM vaults WHERE id = ?').bind(vault).first();
    return stored && same(stored.token_hash, hash) ? vault : null;
  }
  return same(row.token_hash, hash) ? vault : null;
}

function validItem(item) {
  return item && typeof item.id === 'string' && /^[0-9a-f]{16,64}$/.test(item.id)
    && Number.isSafeInteger(item.updated) && item.updated > 0
    && (item.deleted === 0 || item.deleted === 1)
    && typeof item.data === 'string' && item.data.length > 0 && item.data.length <= MAX_DATA;
}

// Writes items in one transaction. Each accepted write gets the next revision number, so pulls
// can resume from the last revision they saw. An older write never replaces a newer one.
async function push(db, vault, items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS || !items.every(validItem)) {
    return json({ error: 'Invalid items' }, 400);
  }
  const statements = [db.prepare('UPDATE counters SET rev = rev + ? WHERE vault = ?').bind(items.length, vault)];
  items.forEach((item, index) => {
    statements.push(db.prepare(`INSERT INTO items (vault, id, rev, updated, deleted, data)
      VALUES (?1, ?2, (SELECT rev FROM counters WHERE vault = ?1) - ?3, ?4, ?5, ?6)
      ON CONFLICT (vault, id) DO UPDATE SET rev = excluded.rev, updated = excluded.updated, deleted = excluded.deleted, data = excluded.data
      WHERE excluded.updated >= items.updated`)
      .bind(vault, item.id, items.length - 1 - index, item.updated, item.deleted, item.data));
  });
  await db.batch(statements);
  const { rev } = await db.prepare('SELECT rev FROM counters WHERE vault = ?').bind(vault).first();
  return json({ ok: true, rev });
}

async function pull(db, vault, url) {
  const since = Math.max(0, Number.parseInt(url.searchParams.get('since') ?? '0', 10) || 0);
  const limit = Math.min(500, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '200', 10) || 200));
  const { results } = await db.prepare('SELECT id, rev, updated, deleted, data FROM items WHERE vault = ? AND rev > ? ORDER BY rev LIMIT ?')
    .bind(vault, since, limit).all();
  const next = results.length ? results[results.length - 1].rev : since;
  return json({ items: results, next, more: results.length === limit });
}

async function erase(db, vault) {
  await db.batch([
    db.prepare('DELETE FROM items WHERE vault = ?').bind(vault),
    db.prepare('DELETE FROM counters WHERE vault = ?').bind(vault),
    db.prepare('DELETE FROM vaults WHERE id = ?').bind(vault),
  ]);
  return json({ ok: true });
}

export async function handle(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/v1/health') return json({ ok: true });
  const vault = await authorize(request, env.DB);
  if (!vault) return json({ error: 'Unauthorized' }, 401);
  try {
    if (request.method === 'POST' && url.pathname === '/v1/push') {
      const length = Number(request.headers.get('content-length') ?? 0);
      if (length > 20_000_000) return json({ error: 'Too large' }, 413);
      const body = await request.json().catch(() => null);
      return await push(env.DB, vault, body?.items);
    }
    if (request.method === 'GET' && url.pathname === '/v1/pull') return await pull(env.DB, vault, url);
    if (request.method === 'DELETE' && url.pathname === '/v1/vault') return await erase(env.DB, vault);
    return json({ error: 'Not found' }, 404);
  } catch {
    return json({ error: 'Server error' }, 500);
  }
}
