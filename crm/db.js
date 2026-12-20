/* ============================================================
   المستشار CRM — storage
   IndexedDB (not localStorage), versioned schema, automatic local snapshots
   ============================================================ */

export const SCHEMA = 2;
const DB_NAME = 'consultant-crm';
const DB_VER = 1;
const STORES = ['clients', 'units', 'activities', 'backups', 'meta'];
const MAX_BACKUPS = 12;

let _dbp = null;

export function openDB() {
    if (_dbp) return _dbp;
    _dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('clients')) db.createObjectStore('clients', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('units')) db.createObjectStore('units', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('activities')) db.createObjectStore('activities', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    return _dbp;
}

function run(store, mode, fn) {
    return openDB().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const os = tx.objectStore(store);
        let out;
        try { out = fn(os); } catch (e) { reject(e); return; }
        tx.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    }));
}

const wrap = (req) => ({ __req: req });

export const getAll = (store) => run(store, 'readonly', (os) => wrap(os.getAll()));
export const put = (store, obj) => run(store, 'readwrite', (os) => { os.put(obj); return obj; });
export const remove = (store, id) => run(store, 'readwrite', (os) => { os.delete(id); return id; });
export const clearStore = (store) => run(store, 'readwrite', (os) => { os.clear(); return true; });

export async function putMany(store, list) {
    return run(store, 'readwrite', (os) => { list.forEach((o) => os.put(o)); return list.length; });
}

export async function clearAll() {
    // data only: the automatic backups stay so the user can always roll back
    for (const s of ['clients', 'units', 'activities']) await clearStore(s);
}

export async function getMeta(k, fallback) {
    const rec = await run('meta', 'readonly', (os) => wrap(os.get(k)));
    if (rec === undefined || rec === null) return fallback;
    return Object.prototype.hasOwnProperty.call(rec, 'value') ? rec.value : rec;
}
export const setMeta = (k, value) => put('meta', { k, value });

/* ---------- automatic snapshots ---------- */
let snapTimer = null;

export function scheduleSnapshot(data) {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => { snapshot(data).catch(() => {}); }, 700);
}

export async function snapshot(data) {
    const at = Date.now();
    const rec = {
        id: 'bk_' + at.toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        at,
        schema: SCHEMA,
        counts: { clients: data.clients.length, units: data.units.length, activities: data.activities.length },
        data: {
            clients: data.clients,
            units: data.units,
            activities: data.activities
        }
    };
    await put('backups', rec);
    const all = await getAll('backups');
    all.sort((a, b) => b.at - a.at);
    const extra = all.slice(MAX_BACKUPS);
    for (const e of extra) await remove('backups', e.id);
    await setMeta('lastBackupAt', at);
    return rec;
}

export async function listBackups() {
    const all = await getAll('backups');
    all.sort((a, b) => b.at - a.at);
    return all;
}

/* ---------- backup file shape (export / import) ---------- */
export function buildExport(data) {
    return {
        app: 'consultant-crm',
        schema: SCHEMA,
        exportedAt: new Date().toISOString(),
        counts: { clients: data.clients.length, units: data.units.length, activities: data.activities.length },
        clients: data.clients,
        units: data.units,
        activities: data.activities
    };
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function validateBackup(obj) {
    const errs = [];
    if (!isObj(obj)) return ['الملف مش JSON صالح'];
    if (obj.app !== 'consultant-crm') errs.push('الملف مش نسخة من المستشار CRM');
    if (typeof obj.schema !== 'number') errs.push('مفيش رقم إصدار للمخطط');
    else if (obj.schema > SCHEMA) errs.push('النسخة دي أحدث من التطبيق الحالي');
    for (const k of ['clients', 'units', 'activities']) {
        if (!Array.isArray(obj[k])) { errs.push(`مفيش قائمة ${k}`); continue; }
        for (const row of obj[k]) {
            if (!isObj(row) || typeof row.id !== 'string' || !row.id) { errs.push(`${k}: صف من غير معرّف`); break; }
        }
        if (k === 'clients') {
            for (const c of obj.clients) {
                if (!isObj(c)) continue;
                if (typeof c.name !== 'string' || !c.name.trim()) { errs.push('عميل من غير اسم'); break; }
            }
        }
        if (k === 'units') {
            for (const u of obj.units) {
                if (!isObj(u)) continue;
                if (typeof u.project !== 'string' || !u.project.trim()) { errs.push('وحدة من غير مشروع'); break; }
            }
        }
        if (k === 'activities') {
            for (const a of obj.activities) {
                if (!isObj(a)) continue;
                if (typeof a.clientId !== 'string' || !a.clientId) { errs.push('نشاط من غير عميل'); break; }
            }
        }
    }
    return errs;
}

export async function replaceAll(data) {
    for (const s of ['clients', 'units', 'activities']) {
        await clearStore(s);
        await putMany(s, data[s] || []);
    }
    await setMeta('schema', SCHEMA);
    await setMeta('lastImportAt', Date.now());
}
