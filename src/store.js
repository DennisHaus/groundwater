// What was read from the servers once stays in the browser for a while.
const NAME = 'groundwater', KEEP = 14;
let base = null;
const open = () => (base ??= new Promise((resolve) => {
  try { const q = indexedDB.open(NAME, 1); q.onupgradeneeded = () => q.result.createObjectStore('data'); q.onsuccess = () => resolve(q.result); q.onerror = q.onblocked = () => resolve(null); } catch { resolve(null); }
}));
const ask = async (mode, fn) => { const db = await open(); if (!db) return undefined; return new Promise((resolve) => { try { const q = fn(db.transaction('data', mode).objectStore('data')); q.onsuccess = () => resolve(q.result); q.onerror = () => resolve(undefined); } catch { resolve(undefined); } }); };

/** hours: how old the entry may be. */
export async function recall(key, hours) { const r = await ask('readonly', (s) => s.get(key)); return r && Date.now() - r.at < hours * 36e5 ? r.value : undefined; }
export async function keep(key, value) {
  await ask('readwrite', (s) => s.put({ at: Date.now(), value }, key));
  const keys = (await ask('readonly', (s) => s.getAllKeys())) ?? []; if (keys.length <= KEEP) return;
  const ages = await Promise.all(keys.map(async (k) => [k, (await ask('readonly', (s) => s.get(k)))?.at ?? 0]));
  ages.sort((a, b) => a[1] - b[1]); for (const [k] of ages.slice(0, keys.length - KEEP)) await ask('readwrite', (s) => s.delete(k));
}
