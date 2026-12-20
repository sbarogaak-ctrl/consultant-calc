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

const isStr = (v) => typeof v === 'string';
const isNumish = (v) => v === null || v === undefined || v === ''
    || (typeof v === 'number' && Number.isFinite(v))
    || (typeof v === 'string' && /^-?[0-9]+([.,][0-9]+)?$/.test(v.trim()));
const isStrList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isDateish = (v) => v === null || v === undefined || v === ''
    || (typeof v === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v));
const FIELD_LABEL = {
    budgetFrom: 'الميزانية من', budgetTo: 'الميزانية إلى', deliveryBy: 'سنة الاستلام',
    areas: 'المناطق', types: 'النوع', purpose: 'الغرض', payMethod: 'طريقة الدفع',
    stage: 'المرحلة', archiveReason: 'سبب الأرشفة', returnAt: 'تاريخ الرجوع',
    nextFollowUp: 'تاريخ المتابعة', notes: 'ملاحظات',
    createdAt: 'وقت الإنشاء', updatedAt: 'وقت التعديل', archivedAt: 'تاريخ الأرشفة',
    lastOffer: 'آخر عرض', interests: 'الاهتمامات', source: 'المصدر',
    developer: 'المطور', area: 'المنطقة', type: 'النوع', status: 'الحالة',
    space: 'المساحة', price: 'السعر', overPrice: 'الأوفر برايس',
    down: 'المقدم', years: 'سنوات التقسيط', deliveryYear: 'سنة التسليم',
    clientId: 'العميل', at: 'التاريخ', date: 'التاريخ', ts: 'الوقت',
    result: 'النتيجة', nextStep: 'الخطوة الجاية'
};
const L = (f) => FIELD_LABEL[f] || f;
const isTs = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isFinite(v));

/* المراجعة بتتأكد من شكل كل خانة قبل أي استبدال.
   لو خانة واحدة غلط، الملف كله مرفوض ومفيش حاجة بتتغير على الجهاز. */
export function validateBackup(obj) {
    const errs = [];
    const add = (msg) => { if (errs.length < 12) errs.push(msg); };
    if (!isObj(obj)) return ['الملف مش JSON صالح'];
    if (obj.app !== 'consultant-crm') add('الملف مش نسخة من المستشار CRM');
    if (typeof obj.schema !== 'number') add('مفيش رقم إصدار للمخطط');
    else if (obj.schema > SCHEMA) add('النسخة دي أحدث من التطبيق الحالي');
    const STORE_NAME = { clients: 'العملاء', units: 'الوحدات', activities: 'سجل النشاط' };
    for (const k of ['clients', 'units', 'activities']) {
        if (!Array.isArray(obj[k])) add(`مفيش قائمة «${STORE_NAME[k]}» في الملف`);
    }
    if (errs.length) return errs;

    const ids = new Set();

    obj.clients.forEach((c, i) => {
        const at = `عميل رقم ${i + 1}`;
        if (!isObj(c)) { add(`${at}: الصف مش كائن`); return; }
        if (!isStr(c.id) || !c.id) { add(`${at}: مفيش معرّف`); return; }
        if (ids.has(c.id)) add(`${at}: معرّف مكرر (${c.id})`);
        ids.add(c.id);
        if (!isStr(c.name) || !c.name.trim()) add(`${at}: الاسم ناقص أو مش نص`);
        if (c.phone != null && !isStr(c.phone)) add(`${at}: خانة «الموبايل» لازم تكون نص`);
        for (const f of ['budgetFrom', 'budgetTo', 'deliveryBy']) {
            if (!isNumish(c[f])) add(`${at}: خانة «${L(f)}» لازم تكون رقم`);
        }
        for (const f of ['areas', 'types']) {
            if (c[f] != null && !isStrList(c[f])) add(`${at}: خانة «${L(f)}» لازم تكون قائمة نصوص`);
        }
        for (const f of ['purpose', 'payMethod', 'stage', 'archiveReason', 'returnAt', 'nextFollowUp', 'notes', 'source']) {
            if (c[f] != null && !isStr(c[f])) add(`${at}: خانة «${L(f)}» لازم تكون نص`);
        }
        if (!isDateish(c.nextFollowUp)) add(`${at}: تاريخ المتابعة لازم يكون YYYY-MM-DD`);
        if (!isDateish(c.returnAt)) add(`${at}: تاريخ الرجوع لازم يكون YYYY-MM-DD`);
        for (const f of ['createdAt', 'updatedAt', 'archivedAt', 'lastOffer']) {
            if (f === 'lastOffer') { if (c.lastOffer != null && !isObj(c.lastOffer)) add(`${at}: خانة «${L('lastOffer')}» لازم تكون كائن`); continue; }
            if (!isTs(c[f])) add(`${at}: خانة «${L(f)}» لازم تكون رقم وقت`);
        }
        if (c.interests != null) {
            if (!Array.isArray(c.interests)) add(`${at}: خانة «${L('interests')}» لازم تكون قائمة`);
            else {
                c.interests.forEach((it, j) => {
                    const where = `${at}: اهتمام قديم رقم ${j + 1}`;
                    if (!isObj(it)) { add(`${where} مش كائن`); return; }
                    for (const f of ['areas', 'types']) {
                        if (it[f] != null && !isStrList(it[f])) add(`${where}: خانة «${L(f)}» لازم تكون قائمة نصوص`);
                    }
                    for (const f of ['budgetFrom', 'budgetTo']) {
                        if (!isNumish(it[f])) add(`${where}: خانة «${L(f)}» لازم تكون رقم`);
                    }
                    for (const f of ['purpose', 'payMethod']) {
                        if (it[f] != null && !isStr(it[f])) add(`${where}: خانة «${L(f)}» لازم تكون نص`);
                    }
                    if (!isTs(it.at)) add(`${where}: خانة «${L('at')}» لازم تكون رقم وقت`);
                });
            }
        }
    });

    obj.units.forEach((u, i) => {
        const at = `وحدة رقم ${i + 1}`;
        if (!isObj(u)) { add(`${at}: الصف مش كائن`); return; }
        if (!isStr(u.id) || !u.id) { add(`${at}: مفيش معرّف`); return; }
        if (ids.has(u.id)) add(`${at}: معرّف مكرر (${u.id})`);
        ids.add(u.id);
        if (!isStr(u.project) || !u.project.trim()) add(`${at}: اسم المشروع ناقص أو مش نص`);
        for (const f of ['developer', 'area', 'type', 'status', 'notes']) {
            if (u[f] != null && !isStr(u[f])) add(`${at}: خانة «${L(f)}» لازم تكون نص`);
        }
        for (const f of ['space', 'price', 'overPrice', 'down', 'years', 'deliveryYear']) {
            if (!isNumish(u[f])) add(`${at}: خانة «${L(f)}» لازم تكون رقم`);
        }
        for (const f of ['createdAt', 'updatedAt']) {
            if (!isTs(u[f])) add(`${at}: خانة «${L(f)}» لازم تكون رقم وقت`);
        }
    });

    obj.activities.forEach((a, i) => {
        const at = `نشاط رقم ${i + 1}`;
        if (!isObj(a)) { add(`${at}: الصف مش كائن`); return; }
        if (!isStr(a.id) || !a.id) { add(`${at}: مفيش معرّف`); return; }
        if (ids.has(a.id)) add(`${at}: معرّف مكرر (${a.id})`);
        ids.add(a.id);
        if (!isStr(a.clientId) || !a.clientId) add(`${at}: مفيش عميل`);
        for (const f of ['type', 'result', 'nextStep', 'at', 'date']) {
            if (a[f] != null && !isStr(a[f])) add(`${at}: خانة «${L(f)}» لازم تكون نص`);
        }
        if (!isTs(a.ts)) add(`${at}: وقت النشاط لازم يكون رقم وقت`);
    });

    return errs;
}

/* إصلاح في مكانه: لو صف وصله خانة بشكل غلط (مثلاً المناطق نص بدل قائمة)،
   بنرجّعها لشكلها ونحفظ الصف تاني بدل ما نرمي البيانات كلها. */
const asStr = (v, d) => (typeof v === 'string' ? v : (v === null || v === undefined ? (d || '') : String(v)));
const asNum = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const n = Number(String(v === null || v === undefined ? '' : v).replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) ? n : '';
};
/* خانة المفروض تكون قائمة ووصلت نص (مثلاً المناطق): بنحوّلها قائمة فعلًا
   بدل ما نفضّيها — «صلّح البيانات» بترجّع الخانة لشكلها من غير ما تمسح حاجة */
const asList = (v) => {
    if (Array.isArray(v)) {
        return v.filter((x) => typeof x === 'string' || typeof x === 'number')
            .map((x) => String(x).trim())
            .filter(Boolean);
    }
    if (typeof v === 'string') {
        return v.split(/[،,;|/\n]+|\s+·\s+/).map((x) => x.trim()).filter(Boolean);
    }
    if (typeof v === 'number' && Number.isFinite(v)) return [String(v)];
    return [];
};
const asDate = (v) => (typeof v === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v) ? v : '');
const asTs = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number(v) || Date.now()));

export async function repairAll() {
    const clients = await getAll('clients');
    const units = await getAll('units');
    const activities = await getAll('activities');
    let fixed = 0;
    const C = clients.map((c) => {
        const o = Object.assign({}, c, {
            id: asStr(c.id) || ('cl_' + Math.random().toString(36).slice(2, 8)),
            name: asStr(c.name) || 'عميل من غير اسم',
            phone: asStr(c.phone),
            budgetFrom: asNum(c.budgetFrom), budgetTo: asNum(c.budgetTo), deliveryBy: asNum(c.deliveryBy),
            areas: asList(c.areas), types: asList(c.types),
            purpose: asStr(c.purpose), payMethod: asStr(c.payMethod), stage: asStr(c.stage) || 'new',
            nextFollowUp: asDate(c.nextFollowUp), returnAt: asDate(c.returnAt),
            notes: asStr(c.notes), archiveReason: asStr(c.archiveReason),
            createdAt: asTs(c.createdAt), updatedAt: asTs(c.updatedAt),
            interests: Array.isArray(c.interests)
                ? c.interests.filter((x) => x && typeof x === 'object').map((it) => Object.assign({}, it, {
                    at: asTs(it.at),
                    areas: asList(it.areas),
                    types: asList(it.types),
                    budgetFrom: asNum(it.budgetFrom),
                    budgetTo: asNum(it.budgetTo),
                    purpose: asStr(it.purpose),
                    payMethod: asStr(it.payMethod)
                }))
                : []
        });
        if (c.archivedAt !== null && c.archivedAt !== undefined && c.archivedAt !== '') o.archivedAt = asTs(c.archivedAt);
        else delete o.archivedAt;
        if (c.lastOffer === null || typeof c.lastOffer !== 'object') delete o.lastOffer;
        if (JSON.stringify(o) !== JSON.stringify(c)) fixed += 1;
        return o;
    });
    const U = units.map((u) => {
        const o = Object.assign({}, u, {
            id: asStr(u.id) || ('un_' + Math.random().toString(36).slice(2, 8)),
            project: asStr(u.project) || 'وحدة من غير اسم',
            developer: asStr(u.developer), area: asStr(u.area), type: asStr(u.type) || 'apartment',
            status: asStr(u.status) || 'متاح', notes: asStr(u.notes),
            space: asNum(u.space), price: asNum(u.price), overPrice: asNum(u.overPrice),
            down: asNum(u.down), years: asNum(u.years), deliveryYear: asNum(u.deliveryYear),
            createdAt: asTs(u.createdAt), updatedAt: asTs(u.updatedAt)
        });
        if (JSON.stringify(o) !== JSON.stringify(u)) fixed += 1;
        return o;
    });
    const A = activities.map((a) => {
        const o = Object.assign({}, a, {
            id: asStr(a.id) || ('ac_' + Math.random().toString(36).slice(2, 8)),
            clientId: asStr(a.clientId),
            type: asStr(a.type), result: asStr(a.result), nextStep: asStr(a.nextStep),
            ts: asTs(a.ts)
        });
        if (JSON.stringify(o) !== JSON.stringify(a)) fixed += 1;
        return o;
    });
    if (fixed) await replaceAll({ clients: C, units: U, activities: A });
    return fixed;
}

export async function replaceAll(data) {
    for (const s of ['clients', 'units', 'activities']) {
        await clearStore(s);
        await putMany(s, data[s] || []);
    }
    await setMeta('schema', SCHEMA);
    await setMeta('lastImportAt', Date.now());
}
