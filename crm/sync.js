/* ============================================================
   المستشار CRM — Google sync (optional, local-first)
   Every device connects its own Google account. Nothing is shared
   between devices and no key or token lives in this file.
   ============================================================ */

export const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const API = 'https://www.googleapis.com';

export const sync = {
    token: null,
    expiresAt: 0,
    connected: false,
    status: 'idle',      // idle | working | ok | error | needs-config
    error: '',
    lastSyncAt: null,
    fileName: 'consultant-crm.json'
};

export function cfg() {
    return (typeof window !== 'undefined' && window.CRM_CONFIG) ? window.CRM_CONFIG : {};
}

export function configured() {
    const id = cfg().googleClientId;
    return !!(id && String(id).trim().length > 10);
}

export function localStamp(data) {
    let max = 0;
    const bump = (n) => { if (Number(n) > max) max = Number(n); };
    (data.clients || []).forEach((c) => bump(c.updatedAt || c.createdAt));
    (data.units || []).forEach((u) => bump(u.updatedAt || u.createdAt));
    (data.activities || []).forEach((a) => bump(a.ts));
    return max;
}

/* what to do with the two copies — no automatic merging, ever */
export function decide(localSavedAt, remoteSavedAt, lastSyncAt) {
    if (!remoteSavedAt) return 'push';
    if (remoteSavedAt === localSavedAt) return 'same';
    const localChanged = !lastSyncAt || localSavedAt > lastSyncAt;
    const remoteChanged = !lastSyncAt || remoteSavedAt > lastSyncAt;
    if (localChanged && remoteChanged) return 'conflict';
    if (localChanged) return 'push';
    if (remoteChanged) return 'pull';
    return 'same';
}

/* ---------- google identity services ---------- */
function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve(true);
    return new Promise((resolve, reject) => {
        const existing = document.querySelector('script[data-gis]');
        if (existing) {
            existing.addEventListener('load', () => resolve(true));
            existing.addEventListener('error', () => reject(new Error('gis-load-failed')));
            return;
        }
        const s = document.createElement('script');
        s.src = GIS_SRC;
        s.async = true;
        s.defer = true;
        s.dataset.gis = '1';
        s.onload = () => resolve(true);
        s.onerror = () => reject(new Error('gis-load-failed'));
        document.head.appendChild(s);
    });
}

export async function connect(interactive = true) {
    if (!configured()) { sync.status = 'needs-config'; throw new Error('needs-config'); }
    await loadGis();
    const clientId = String(cfg().googleClientId).trim();
    return new Promise((resolve, reject) => {
        let settled = false;
        const client = window.google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: SCOPE,
            callback: (resp) => {
                settled = true;
                if (resp && resp.access_token) {
                    sync.token = resp.access_token;
                    sync.expiresAt = Date.now() + ((Number(resp.expires_in) || 3600) - 60) * 1000;
                    sync.connected = true;
                    sync.status = 'ok';
                    sync.error = '';
                    resolve(sync.token);
                } else {
                    sync.status = 'error';
                    sync.error = (resp && resp.error) || 'تعذر تسجيل الدخول';
                    reject(new Error(sync.error));
                }
            },
            error_callback: (err) => {
                if (settled) return;
                sync.status = 'error';
                sync.error = (err && err.type) === 'popup_closed' ? 'اتقفلت نافذة جوجل' : 'تعذر الاتصال بجوجل';
                reject(new Error(sync.error));
            }
        });
        client.requestAccessToken({ prompt: interactive ? '' : 'none' });
    });
}

export function disconnect() {
    if (sync.token && window.google && window.google.accounts && window.google.accounts.oauth2) {
        try { window.google.accounts.oauth2.revoke(sync.token); } catch (e) { /* ignore */ }
    }
    sync.token = null;
    sync.expiresAt = 0;
    sync.connected = false;
    sync.status = 'idle';
    sync.error = '';
}

async function token(interactive) {
    if (sync.token && Date.now() < sync.expiresAt) return sync.token;
    return connect(interactive);
}

/* ---------- drive (appDataFolder only) ---------- */
const auth = (t) => ({ Authorization: 'Bearer ' + t });

export async function driveFind(t, name) {
    const q = encodeURIComponent(`name='${name}' and trashed=false`);
    const url = `${API}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc`;
    const res = await fetch(url, { headers: auth(t) });
    if (!res.ok) throw new Error('drive-list-' + res.status);
    const json = await res.json();
    return (json.files && json.files[0]) || null;
}

export async function driveDownload(t, fileId) {
    const res = await fetch(`${API}/drive/v3/files/${fileId}?alt=media`, { headers: auth(t) });
    if (!res.ok) throw new Error('drive-get-' + res.status);
    return res.json();
}

export async function driveSave(t, name, payload, fileId) {
    const body = JSON.stringify(payload);
    if (fileId) {
        const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
            method: 'PATCH',
            headers: Object.assign({ 'Content-Type': 'application/json' }, auth(t)),
            body
        });
        if (!res.ok) throw new Error('drive-update-' + res.status);
        return res.json();
    }
    const boundary = 'crm' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
    const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': `multipart/related; boundary=${boundary}` }, auth(t)),
        body: multipart
    });
    if (!res.ok) throw new Error('drive-create-' + res.status);
    return res.json();
}

/* ---------- one sync pass ---------- */
export async function syncNow(opts) {
    const { data, apply, onConflict, interactive = false, lastSyncAt = null } = opts || {};
    if (!configured()) { sync.status = 'needs-config'; return { action: 'needs-config' }; }
    sync.status = 'working';
    try {
        const t = await token(interactive);
        const file = await driveFind(t, sync.fileName);
        const localSavedAt = localStamp(data);
        let remote = null;
        if (file) remote = await driveDownload(t, file.id);
        const action = decide(localSavedAt, remote ? Number(remote.savedAt) || 0 : 0, lastSyncAt);

        if (action === 'same') { sync.status = 'ok'; sync.lastSyncAt = Date.now(); return { action, savedAt: localSavedAt }; }

        if (action === 'pull') {
            await apply(remote);
            sync.status = 'ok';
            sync.lastSyncAt = Date.now();
            return { action, savedAt: Number(remote.savedAt) };
        }

        if (action === 'conflict') {
            sync.status = 'idle';
            return { action, localSavedAt, remoteSavedAt: Number(remote.savedAt), remote, file };
        }

        const payload = { app: 'consultant-crm', savedAt: localSavedAt, device: cfg().deviceLabel || '', data };
        await driveSave(t, sync.fileName, payload, file ? file.id : null);
        sync.status = 'ok';
        sync.lastSyncAt = Date.now();
        return { action: 'push', savedAt: localSavedAt };
    } catch (err) {
        sync.status = 'error';
        sync.error = String((err && err.message) || err);
        return { action: 'error', error: sync.error };
    }
}

/* ---------- debounce after every edit ---------- */
let timer = null;
export function scheduleSync(pushFn, delay = 4000) {
    if (!sync.connected) return;
    clearTimeout(timer);
    timer = setTimeout(() => { try { pushFn(); } catch (e) { /* ignore */ } }, delay);
}

/* ---------- explicit choices from the conflict screen ---------- */
export async function pushForce(data, fileId) {
    const t = await token(true);
    const payload = { app: 'consultant-crm', savedAt: localStamp(data), device: cfg().deviceLabel || '', data };
    const r = await driveSave(t, sync.fileName, payload, fileId || null);
    sync.status = 'ok';
    sync.lastSyncAt = Date.now();
    return r;
}
