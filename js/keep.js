// A copy of the underlays (DXF line work and Land Registry parcels) in this browser, so they come back by
// themselves after a refresh or when an option is opened (Max, 23/12/2026). The option file keeps only
// { name, metresPerUnit, id }: the id is a hash of the content, so the same file has the same id on every computer,
// and a file of the same name from another project is never taken for it.
// IndexedDB "kca-massing-underlays": store "u" has the line work by id; store "m" what is known of each:
//   { id, size (bytes), used (ms), last (how it was last shown), looks { option name: how it was shown there } }
// Over LIMIT, those not used for longest are dropped.

const LIMIT = 600e6, MOST_LOOKS = 60;

// 53-bit hash (cyrb53) of bytes, with their number
export function hash(bytes) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i++) { const c = bytes[i]; a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}-${bytes.length.toString(36)}`;
}
export const idOf = (bytes, k) => `${hash(bytes)}@${k}`; // k: metres per unit, as the copy is in metres

// An underlay (snap.js) as plain data, and its size in bytes; new Underlay(name, pack, 1) makes it again
export function pack(u) {
  return {
    layers: u.layers.map(l => ({ ...l })), ignored: u.ignored, segs: u.segs, segLayer: u.segLayer, segColour: u.segColour,
    segEnt: u.segEnt, entClosed: u.entClosed, entElev: u.entElev, texts: u.texts, box: u.box, ...(u.parcels ? { parcels: u.parcels } : {}),
  };
}
export const sizeOf = d => ['segs', 'segLayer', 'segColour', 'segEnt', 'entElev'].reduce((s, k) => s + (d[k]?.byteLength || 0), 0)
  + (d.entClosed?.length || 0) * 2 + d.texts.length * 100 + (d.parcels ? d.segs.byteLength * 2 : 0);

// How an underlay is shown: on, colour, own (the drawing's colours) and its layers, one 1 or 0 each
export const lookOf = u => ({ on: u.on, colour: u.colour, own: u.own, layers: u.layers.map(l => (l.on ? 1 : 0)).join('') });
export function setLook(u, k) {
  if (!k) return;
  u.on = k.on !== false; u.own = !!k.own;
  if (/^#[0-9a-f]{6}$/i.test(k.colour)) u.colour = k.colour;
  if (k.layers?.length === u.layers.length) u.layers.forEach((l, i) => { l.on = k.layers[i] === '1'; });
}
// The ids to drop so the rest fits in limit: least recently used first, never those in keep
export function toDrop(metas, keep, limit = LIMIT) {
  let n = metas.reduce((s, m) => s + m.size, 0);
  const out = [];
  for (const m of [...metas].sort((a, b) => a.used - b.used)) { if (n <= limit) break; if (keep.has(m.id)) continue; out.push(m.id); n -= m.size; }
  return out;
}

// inUse(): the ids of the underlays of the option, never dropped
export function makeKeep(inUse = () => new Set()) {
  let conn = null;
  const db = () => (conn ||= new Promise((ok, no) => {
    const r = indexedDB.open('kca-massing-underlays', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('u'); r.result.createObjectStore('m', { keyPath: 'id' }); };
    r.onsuccess = () => { r.result.onclose = () => { conn = null; }; ok(r.result); };
    r.onerror = () => no(r.error);
  }).catch(e => { conn = null; throw e; }));
  // One transaction: f(stores) asks, and what its request gives is returned once all is written
  const run = async (mode, f) => {
    const t = (await db()).transaction(['u', 'm'], mode);
    return new Promise((ok, no) => {
      const box = {};
      t.oncomplete = () => ok(box.v); t.onabort = t.onerror = () => no(t.error || new Error('Not kept'));
      f(t.objectStore('u'), t.objectStore('m'), v => { box.v = v; });
    });
  };
  const trim = limit => run('readwrite', (u, m) => { m.getAll().onsuccess = e => { for (const id of toDrop(e.target.result, inUse(), limit)) { u.delete(id); m.delete(id); } }; });
  const write = (id, d, option, look) => run('readwrite', (u, m) => {
    u.put(d, id);
    m.get(id).onsuccess = e => { const old = e.target.result; m.put({ id, size: sizeOf(d), used: Date.now(), last: look, looks: { ...old?.looks, [option]: look } }); };
  });
  return {
    // Keeps u (with its id) and how it is shown; false when this browser could not
    async put(u, option) {
      const d = pack(u), look = lookOf(u);
      try {
        try { await write(u.id, d, option, look); } catch { await trim(LIMIT / 4); await write(u.id, d, option, look); } // full: room is made once
        await trim(LIMIT);
        if (window.showSaveFilePicker) navigator.storage?.persist?.(); // Chrome and Edge: asks nothing, and keeps it when the disk runs low
        return true;
      } catch { return false; }
    },
    // The copy and how option showed it: { d, look }; d null when only the look is wanted, null when there is no copy
    async get(id, option, lookOnly = false) {
      try {
        return await run('readwrite', (u, m, give) => {
          m.get(id).onsuccess = e => {
            const k = e.target.result;
            if (!k) return;
            m.put({ ...k, used: Date.now() });
            const look = k.looks?.[option] || k.last;
            if (lookOnly) return give({ d: null, look });
            u.get(id).onsuccess = q => { if (q.target.result) give({ d: q.target.result, look }); };
          };
        }) || null;
      } catch { return null; }
    },
    async look(u, option) {
      const look = lookOf(u);
      try {
        await run('readwrite', (_, m) => {
          m.get(u.id).onsuccess = e => {
            const k = e.target.result;
            if (!k) return;
            const looks = { ...k.looks }; delete looks[option]; // last in the list, the most recent
            looks[option] = look;
            for (const n of Object.keys(looks).slice(0, -MOST_LOOKS)) delete looks[n];
            m.put({ ...k, used: Date.now(), last: look, looks });
          };
        });
      } catch { /* not kept: the underlay shows as it is until the page is closed */ }
    },
  };
}
