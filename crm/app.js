/* ============================================================
   المستشار CRM — app shell, screens, wiring
   vanilla JS · IndexedDB · offline PWA · RTL
   ============================================================ */
import * as DB from './db.js';
import { planCalc, num, isoDate } from '../calc-engine.js';
import * as SYNC from './sync.js';
import * as I18N from './i18n.js?v=r192167';
import {
    AREAS, TYPES, STAGES, UNIT_STATUS, PURPOSES, PAY_METHODS, TOUCH_TYPES,
    typeLabel, stageLabel, parseQuery, chipsFor, filterUnits, norm,
    matchUnitsForClient, matchClientsForUnit, bandFor, scoreUnitForClient, BANDS
} from './logic.js';

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const money = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? nf0.format(Math.round(Number(n))) : '—');
/* زي money بس الصفر بيتكتب 0 مش شرطة — المقدم 0% رقم حقيقي */
const money0 = (n) => (Number.isFinite(Number(n)) ? nf0.format(Math.round(Number(n))) : '—');
const pad = (n) => String(n).padStart(2, '0');
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

function pl(n, one, two, few, many, zero) {
    return I18N.plural(n, one, two, few, many, zero);
}

/* أرقام الموبايل: بنحوّل الأرقام العربي الأول وبعدين نشيل أي حاجة مش رقم.
   لو البحث مفيهوش ولا رقم، مفيش مطابقة موبايل خالص — مش مطابقة مع الكل. */
function digitsOnly(v) { return norm(String(v == null ? '' : v)).replace(/[^0-9]/g, ''); }

function phoneMatch(phone, q) {
    const needle = digitsOnly(q);
    if (!needle) return false;
    return digitsOnly(phone).includes(needle);
}

function budgetText(c) {
    const from = Number(c && c.budgetFrom) || 0;
    const to = Number(c && c.budgetTo) || 0;
    if (from > 0 && to > 0) return `من ${money(from)} لـ ${money(to)} ج.م`;
    if (to > 0) return `لحد ${money(to)} ج.م`;
    if (from > 0) return `من ${money(from)} ج.م`;
    return 'ميزانية مفتوحة';
}

/* صيغة عدد الأيام بالعربي: يوم / يومين / ٣ أيام / ١١ يوم */
const arDays = (n) => {
    const c = Number(n) || 0;
    if (c === 1) return 'يوم';
    if (c === 2) return 'يومين';
    if (c >= 3 && c <= 10) return `${c} أيام`;
    return `${c} يوم`;
};

const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseISO = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null; };
const addDays = (iso, n) => { const d = parseISO(iso) || new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
const addMonthsISO = (iso, n) => { const d = parseISO(iso) || new Date(); d.setMonth(d.getMonth() + n); return isoDate(d); };
const daysDiff = (a, b) => { const x = parseISO(a), y = parseISO(b); return x && y ? Math.round((x - y) / 86400000) : null; };
const monthName = (i) => (I18N.isEn() ? I18N.MONTHS_EN_SHORT[i] : AR_MONTHS[i]);
const fmtDate = (iso) => { const d = parseISO(iso); return d ? `${d.getDate()} ${monthName(d.getMonth())} ${d.getFullYear()}` : '—'; };
const fmtDateTime = (ts) => {
    const d = new Date(Number(ts) || Date.now());
    return `${d.getDate()} ${monthName(d.getMonth())} ${d.getFullYear()} — ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- state ---------- */
const S = {
    route: 'home',
    data: { clients: [], units: [], activities: [] },
    ui: {
        q: '', stage: 'all', dueTab: 'today', dueOnly: false,
        unitQ: '', unitStatus: 'all',
        matchMode: 'client', matchClientId: null, matchUnitId: null,
        searchQ: '', searchF: null
    },
    calc: {
        price: '', downMode: 'percent', down: '30', years: '5', freq: 'monthly',
        useInterest: false, interestPct: '10', useEsc: false, escalationPct: '10', balloon: '0', deliveryYear: '', deliveryExact: '',
        maintenancePct: '', clubFee: '0', otherFees: '0',
        contractDate: todayISO(), firstDate: addMonthsISO(todayISO(), 1), deliveryDate: addMonthsISO(todayISO(), 18)
    },
    meta: { lastBackupAt: null, schema: DB.SCHEMA },
    team: [], me: '',
    lock: { mode: 'loading', salt: null, hash: null, attempts: 0, until: 0, err: '' }
};

/* ---------- tiny ui bits ---------- */
function toast(msg) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = I18N.tr(msg);
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

let OPEN_SHEET = null;
function openSheet(title, bodyHtml) {
    OPEN_SHEET = { title, body: bodyHtml, reopen: null };
    const host = $('#sheet-host');
    host.innerHTML = `<div class="sheet-veil" data-act="closeSheet"></div>
      <section class="sheet open" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="sheet-grip"></div>
        <div class="sheet-head"><h2 class="sheet-title">${esc(title)}</h2><button class="sheet-close" data-act="closeSheet" aria-label="إغلاق">×</button></div>
        <div class="sheet-body">${bodyHtml}</div>
      </section>`;
    document.body.style.overflow = 'hidden';
    I18N.apply(host);
}
/* كل شيت بيتسجل معاه ازاي يتبني تاني من البيانات — عشان تبديل اللغة
   يعيد رسمه بالكامل (تواريخ وأرقام وعدّادات) مش يترجم نص قديم */
function sheetReopen(fn) {
    if (OPEN_SHEET) OPEN_SHEET.reopen = fn;
}

function closeSheet() {
    OPEN_SHEET = null;
    const host = $('#sheet-host');
    host.innerHTML = '';
    document.body.style.overflow = '';
}

function stageChip(id) {
    const cls = id === 'closed' ? 'good' : id === 'reserved' ? 'ok' : id === 'lost' ? 'bad' : id === 'meeting' ? 'ok' : 'neutral';
    return `<span class="chip ${cls}">${esc(stageLabel(id))}</span>`;
}
function statusChip(st) {
    const cls = st === 'متاح' ? 'good' : st === 'محجوز' ? 'warn' : 'bad';
    return `<span class="chip ${cls}">${esc(st || '—')}</span>`;
}
function bandChip(band) {
    return `<span class="chip ${band.cls}">${esc(band.label)}</span>`;
}

/* ---------- derived lists (one source for both counter and list) ---------- */
const DUE_TABS = [{ k: 'today', t: 'النهاردة' }, { k: 'tomorrow', t: 'بكرة' }, { k: 'week', t: 'الأسبوع' }];

const dueClients = (tab) => {
    const t = todayISO();
    const tomorrow = addDays(t, 1);
    const weekEnd = addDays(t, 7);
    const mode = tab || 'today';
    return S.data.clients
        .filter((c) => {
            if (c.archivedAt || !c.nextFollowUp || !canSee(c)) return false;
            if (mode === 'today') return c.nextFollowUp <= t;
            if (mode === 'tomorrow') return c.nextFollowUp === tomorrow;
            return c.nextFollowUp > tomorrow && c.nextFollowUp <= weekEnd;
        })
        .sort((a, b) => (a.nextFollowUp < b.nextFollowUp ? -1 : a.nextFollowUp > b.nextFollowUp ? 1 : 0));
};
const noFollowClients = () => S.data.clients.filter((c) => !c.archivedAt && !c.nextFollowUp && canSee(c));
const activeClients = () => S.data.clients.filter((c) => !c.archivedAt && canSee(c));
const archivedCount = () => S.data.clients.filter((c) => !!c.archivedAt).length;
const reservedCount = () => S.data.units.filter((u) => u.status === 'محجوز' || u.status === 'مباع').length;

/* ---------- header / tabbar ---------- */
const ICON = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/>',
    clients: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M16 8.2a2.8 2.8 0 0 1 0 5.4"/><path d="M17.5 15.2c2 .6 3 2.2 3 4.8"/>',
    units: '<path d="M4 20V6l8-3 8 3v14"/><path d="M9 20v-5h6v5"/><path d="M8 9h2M14 9h2M8 12h2M14 12h2"/>',
    match: '<path d="M4 8h11l-3-3"/><path d="M20 16H9l3 3"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7"/><path d="M8.5 12h1M12 12h1M15.5 12h.01M8.5 16h1M12 16h1M15.5 16h.01"/>'
};
const TABS = [
    { r: 'home', t: 'الرئيسية', i: 'home' },
    { r: 'clients', t: 'العملاء', i: 'clients' },
    { r: 'calc', t: 'الحاسبة', i: 'calc' },
    { r: 'reports', t: 'تقارير', i: 'calc' }
];

function headerHTML() {
    return `<header class="app-header">
      <img class="app-logo" src="./icons/icon-192.png" alt="المستشار" width="32" height="32" />
      <div class="app-brand">
        <span class="app-title">المستشار CRM</span>
        <span class="app-tag">${S.me ? esc(S.me) + ' · ' + esc(roleLabel(myRole())) : 'عملاء · وحدات · متابعات'}</span>
      </div>
      <div class="header-actions">
      <button class="icon-btn" data-nav="search" aria-label="البحث"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button>
      <button class="icon-btn lang-btn" data-act="toggleLang" aria-label="${I18N.isEn() ? 'Switch to Arabic' : 'Switch to English'}" title="${I18N.isEn() ? 'Switch to Arabic' : 'Switch to English'}">${I18N.isEn() ? 'ع' : 'EN'}</button>
      <button class="icon-btn" data-act="openSettings" aria-label="الإعدادات">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 4.6 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 11.5 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9 2 2 0 1 1 0 4 1.7 1.7 0 0 0-1 .5Z"/></svg>
      </button>
      </div>
    </header>`;
}
function tabbarHTML() {
    return `<nav class="tabbar"><div class="tabbar-inner">${TABS.map((t) => `
      <button class="tab" data-nav="${t.r}" ${(t.r === S.route || (t.r === 'clients' && ['units','match','search'].includes(S.route))) ? 'aria-current="page"' : ''}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">${ICON[t.i]}</svg><span>${t.t}</span>
      </button>`).join('')}</div></nav>`;
}

/* ---------- code lock + recovery ---------- */
const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
function randomBytes(n) {
    const a = new Uint8Array(n);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
    else for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
    return a;
}
function randomSalt() { return hex(randomBytes(16).buffer); }

const REC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genRecoveryCode() {
    const a = randomBytes(8);
    let s = '';
    for (let i = 0; i < 8; i++) s += REC_ALPHABET[a[i] % REC_ALPHABET.length];
    return s.slice(0, 4) + '-' + s.slice(4);
}
const normRecovery = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function hashCode(code, salt) {
    const text = `${salt}:${code}`;
    try {
        if (window.crypto && window.crypto.subtle) {
            const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
            return 'sha:' + hex(buf);
        }
    } catch (e) { /* fall through */ }
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return 'fb:' + (h >>> 0).toString(16);
}

const b64 = (buf) => btoa(String.fromCharCode.apply(null, new Uint8Array(buf)));
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

async function bioAvailable() {
    try {
        if (typeof window.PublicKeyCredential === 'undefined') return false;
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return false;
        return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (e) { return false; }
}

const RECOVERY_WARNING = 'حافظ على كود الاسترجاع. لو ضاع الكود وكود الاسترجاع ونسخة درايف مع بعض، ساعتها بس مش هيكون فيه طريقة غير المسح.';

/* كلمة التأكيد وزرار المسح بيتبعوا لغة الواجهة: «مسح» في العربي، erase في الإنجليزي */
const wipeWord = () => (I18N.isEn() ? 'erase' : 'مسح');

function lockHTML() {
    const m = S.lock.mode;
    const wait = Math.max(0, Math.ceil((S.lock.until - Date.now()) / 1000));
    const shell = (title, sub, body) => `<div class="lock-wrap">
      <img class="lock-logo" src="./icons/icon-192.png" alt="المستشار" width="72" height="72" />
      <h1 class="lock-title">المستشار CRM</h1>
      <p class="lock-sub">${sub}</p>
      <div class="lock-card">${body}</div>
      <button class="linkish lock-lang" data-act="toggleLang">${I18N.isEn() ? 'عربي' : 'English'}</button>
    </div>`;

    if (m === 'setup') {
        return shell('', 'أول مرة تفتح التطبيق — حدد كود تدخله كل مرة.', `
          <div class="field"><div class="field-top"><span class="field-label">الكود الجديد</span><span class="field-label">4 لـ 6 أرقام</span></div>
            <span class="input-wrap"><input class="num" id="lockCode" type="password" inputmode="numeric" maxlength="6" placeholder="••••" autocomplete="off"></span></div>
          <div class="field"><div class="field-top"><span class="field-label">تأكيد الكود</span></div>
            <span class="input-wrap"><input class="num" id="lockCode2" type="password" inputmode="numeric" maxlength="6" placeholder="••••" autocomplete="off"></span></div>
          <p class="err-line" id="lockErr" ${S.lock.err ? '' : 'hidden'}>${esc(S.lock.err || '')}</p>
          <button class="btn primary block" data-act="saveCode">التالي — كود الاسترجاع</button>
          <div class="warn-box">بعد الكود هتاخد كود استرجاع 8 خانات. من غيره مفيش طريقة ترجع لو نسيت الكود، غير نسخة درايف. وهذا قفل شاشة على الجهاز، مش تشفير للبيانات.</div>`);
    }

    if (m === 'recovery') {
        const code = (S.lock.pending && S.lock.pending.recCode) || '';
        return shell('', 'كود الاسترجاع — بيتعرض مرة واحدة بس.', `
          <div class="rec-code" id="recCodeBox">${esc(code)}</div>
          <div class="actions" style="margin:10px 0 0">
            <button class="btn gold" data-act="copyRecovery">انسخ الكود</button>
            <button class="btn ghost" data-act="printRecovery">صوّره</button>
          </div>
          <div class="warn-box">${RECOVERY_WARNING}<br>اكتبه في مكان آمن أو صوّره دلوقتي.</div>
          <button class="btn primary block" style="margin-top:10px" data-act="confirmRecovery">حفظته — كمّل</button>
          <p class="note">مش هيتعرض تاني، وبيتحفظ مشفّر زي كود الدخول.</p>`);
    }

    if (m === 'forgot') {
        const canGoogle = SYNC.configured() && !!S.lock.googleLinked;
        return shell('', 'ارجع لحسابك — كود الاسترجاع الأول، وبعده جوجل.', `
          <div class="field"><div class="field-top"><span class="field-label">كود الاسترجاع</span><span class="field-label">8 خانات — بيشتغل أوفلاين</span></div>
            <span class="input-wrap"><input class="num" id="recInput" type="text" inputmode="latin" maxlength="9" placeholder="XXXX-XXXX" autocomplete="off" style="direction:ltr;text-align:center;letter-spacing:2px"></span></div>
          <p class="err-line" id="lockErr" ${S.lock.err ? '' : 'hidden'}>${esc(S.lock.err || '')}</p>
          <button class="btn primary block" data-act="doRecover">تحقق وحدد كود جديد</button>
          <div class="divider"></div>
          <button class="btn ${canGoogle ? 'gold' : 'ghost'} block" data-act="recoverWithGoogle" ${canGoogle ? '' : 'disabled'}>ادخل بجوجل</button>
          <p class="note">${canGoogle ? 'بيتأكد إنه نفس الحساب المربوط على الجهاز، وبعدها تحدد كود جديد وبياناتك ترجع.' : 'المسار ده محتاج الجهاز يكون مربوط بجوجل من الإعدادات الأول.'}</p>
          <button class="btn ghost block" style="margin-top:8px" data-act="backToLock">رجوع</button>
          <button class="linkish" style="margin:10px 0 0" data-act="wipeFromLock">مسح البيانات والبدء من جديد</button>`);
    }

    if (m === 'reset') {
        return shell('', S.lock.fromDrive ? 'البيانات رجعت من درايف — حدد كود جديد.' : 'حدد كود جديد، والبيانات زي ما هي.', `
          <div class="field"><div class="field-top"><span class="field-label">الكود الجديد</span><span class="field-label">4 لـ 6 أرقام</span></div>
            <span class="input-wrap"><input class="num" id="lockCode" type="password" inputmode="numeric" maxlength="6" placeholder="••••" autocomplete="off"></span></div>
          <div class="field"><div class="field-top"><span class="field-label">تأكيد الكود</span></div>
            <span class="input-wrap"><input class="num" id="lockCode2" type="password" inputmode="numeric" maxlength="6" placeholder="••••" autocomplete="off"></span></div>
          <p class="err-line" id="lockErr" ${S.lock.err ? '' : 'hidden'}>${esc(S.lock.err || '')}</p>
          <button class="btn primary block" data-act="saveReset">احفظ الكود</button>`);
    }

    const bio = S.lock.bioOn && S.lock.bioAvailable;
    const codeForm = `
      <div class="field"><div class="field-top"><span class="field-label">الكود</span></div>
        <span class="input-wrap"><input class="num" id="lockCode" type="password" inputmode="numeric" maxlength="6" placeholder="••••" autocomplete="off"></span></div>
      <p class="err-line" id="lockErr" ${S.lock.err ? '' : 'hidden'}>${esc(S.lock.err || '')}</p>
      <button class="btn primary block" data-act="unlock" ${wait > 0 ? 'disabled' : ''}>${wait > 0 ? `استنى ${wait} ثانية` : 'افتح'}</button>`;
    const bioBlock = `
      <button class="btn primary block" data-act="bioUnlock">افتح بالبصمة</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="showCode">استخدم الكود</button>`;
    return shell('', bio && !S.lock.useCode ? 'افتح ببصمتك، أو استخدم الكود.' : 'ادخل الكود عشان تفتح.', `
      ${bio && !S.lock.useCode ? bioBlock : codeForm}
      ${bio && S.lock.useCode ? `<button class="btn gold block" style="margin-top:8px" data-act="bioUnlock">افتح بالبصمة</button>` : ''}
      <button class="btn ghost block" style="margin-top:8px" data-act="openForgot">نسيت الكود</button>
      ${SYNC.configured() ? `<button class="btn ghost block" style="margin-top:8px" data-act="restoreFromDrive">استرجع نسختي من درايف</button>` : ''}
      <p class="note">${RECOVERY_WARNING}</p>`);
}

async function saveCode() {
    const c1 = (($('#lockCode') || {}).value || '').trim();
    const c2 = (($('#lockCode2') || {}).value || '').trim();
    const err = $('#lockErr');
    if (!/^[0-9]{4,6}$/.test(c1)) { err.hidden = false; err.textContent = 'الكود لازم يكون 4 لـ 6 أرقام.'; return; }
    if (c1 !== c2) { err.hidden = false; err.textContent = 'الكودين مش زي بعض.'; return; }
    const salt = randomSalt();
    const recCode = genRecoveryCode();
    const recSalt = randomSalt();
    S.lock.pending = {
        salt, hash: await hashCode(c1, salt),
        recSalt, recHash: await hashCode(normRecovery(recCode), recSalt),
        recCode, fromDrive: false
    };
    S.lock.err = '';
    S.lock.mode = 'recovery';
    render();
}

async function confirmRecovery() {
    const p = S.lock.pending;
    if (!p) { S.lock.mode = 'setup'; render(); return; }
    await DB.setMeta('lockSalt', p.salt);
    await DB.setMeta('lockHash', p.hash);
    await DB.setMeta('recSalt', p.recSalt);
    await DB.setMeta('recHash', p.recHash);
    S.lock.salt = p.salt;
    S.lock.hash = p.hash;
    S.lock.recSalt = p.recSalt;
    S.lock.recHash = p.recHash;
    S.lock.pending = null;
    S.lock.mode = 'open';
    if (p.fromDrive) await loadData();
    else await loadData();
    render();
    toast('الكود وكود الاسترجاع اتحفظوا');
}

async function doUnlock() {
    if (Date.now() < S.lock.until) return;
    const code = (($('#lockCode') || {}).value || '').trim();
    if (!/^[0-9]{4,6}$/.test(code)) { S.lock.err = 'ادخل الكود (أرقام).'; render(); return; }
    const h = await hashCode(code, S.lock.salt);
    if (h === S.lock.hash) {
        S.lock.mode = 'open';
        setDeviceUnlocked(true);
        S.lock.err = '';
        S.lock.attempts = 0;
        S.lock.until = 0;
        await DB.setMeta('lockGuard', null);
        await loadData();
        render();
        return;
    }
    S.lock.attempts += 1;
    if (S.lock.attempts >= 5) {
        S.lock.until = Date.now() + 30000;
        S.lock.attempts = 0;
        S.lock.err = 'كود غلط 5 مرات — استنى 30 ثانية.';
    } else {
        S.lock.err = `كود غلط — فاضل ${5 - S.lock.attempts} محاولات قبل الانتظار.`;
    }
    await DB.setMeta('lockGuard', { n: S.lock.attempts, until: S.lock.until });
    render();
}

function openForgot() {
    S.lock.mode = 'forgot';
    S.lock.err = '';
    render();
}

async function doRecover() {
    const raw = (($('#recInput') || {}).value || '');
    const code = normRecovery(raw);
    if (code.length !== 8) { S.lock.err = 'كود الاسترجاع 8 خانات.'; render(); return; }
    const h = await hashCode(code, S.lock.recSalt);
    if (h !== S.lock.recHash) { S.lock.err = 'كود الاسترجاع غلط.'; render(); return; }
    S.lock.recovered = true;
    S.lock.err = '';
    S.lock.mode = 'reset';
    render();
}

async function saveReset() {
    const c1 = (($('#lockCode') || {}).value || '').trim();
    const c2 = (($('#lockCode2') || {}).value || '').trim();
    const err = $('#lockErr');
    if (!/^[0-9]{4,6}$/.test(c1)) { err.hidden = false; err.textContent = 'الكود لازم يكون 4 لـ 6 أرقام.'; return; }
    if (c1 !== c2) { err.hidden = false; err.textContent = 'الكودين مش زي بعض.'; return; }
    const salt = randomSalt();
    const recCode = genRecoveryCode();
    const recSalt = randomSalt();
    S.lock.pending = {
        salt, hash: await hashCode(c1, salt),
        recSalt, recHash: await hashCode(normRecovery(recCode), recSalt),
        recCode, fromDrive: !!S.lock.fromDrive
    };
    S.lock.mode = 'recovery';
    render();
}

async function copyRecovery() {
    const code = (S.lock.pending && S.lock.pending.recCode) || '';
    try {
        await navigator.clipboard.writeText(code);
        toast('اتنسخ');
    } catch (e) { toast('اختار الكود وانسخه'); }
}

function printRecovery() {
    window.print();
}

async function recoverWithGoogle() {
    if (!SYNC.configured()) return;
    try {
        const t = await SYNC.connect(true);
        const file = await SYNC.driveFind(t, SYNC.sync.fileName);
        if (!file) { S.lock.err = 'مفيش نسخة محفوظة على الحساب ده.'; S.lock.mode = 'forgot'; render(); return; }
        const remote = await SYNC.driveDownload(t, file.id);
        await DB.replaceAll(remote.data);
        await DB.setMeta('lastSyncAt', Date.now());
        await DB.setMeta('googleLinked', true);
        S.lock.googleLinked = true;
        S.lock.fromDrive = true;
        S.lock.err = '';
        S.lock.mode = 'reset';
        render();
        toast('اتأكد إنه نفس الحساب — البيانات رجعت');
    } catch (e) {
        S.lock.err = 'تعذر الدخول بجوجل: ' + ((e && e.message) || e);
        S.lock.mode = 'forgot';
        render();
    }
}

function wipeFromLock() {
    openSheet('مسح البيانات والبدء من جديد', `
      <p class="hint-line">ده بيمسح كل العملاء والوحدات وسجل النشاط من الجهاز، وكمان الكود وكود الاسترجاع. قبل المسح بتتعمل نسخة محلية على نفس الجهاز، فلو رجعت للتطبيق تقدر ترجع منها. وبرضه فيه نسخة درايف لو كنت رابط، وأي ملف صدّرته.</p>
      <div class="field"><div class="field-top"><span class="field-label">اكتب كلمة «مسح» للتأكيد</span></div>
        <span class="input-wrap"><input class="num txt-ar" id="wipeWord" type="text" autocomplete="off"></span></div>
      <p class="err-line" id="wipeErr" hidden></p>
      <button class="btn danger block" style="margin-top:8px" data-act="doWipeFromLock">${I18N.isEn() ? 'Erase' : 'امسح'}</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="closeSheet">إلغاء</button>`);
    sheetReopen(() => wipeFromLock());
}

async function doWipeFromLock() {
    const w = (($('#wipeWord') || {}).value || '').trim().toLowerCase();
    if (w !== wipeWord()) { const e = $('#wipeErr'); e.hidden = false; e.textContent = 'اكتب كلمة «مسح» بالظبط.'; return; }
    await DB.snapshot(S.data);
    await DB.clearAll();
    for (const k of ['lockSalt', 'lockHash', 'recSalt', 'recHash', 'googleLinked', 'bioOn', 'bioCredId']) await DB.setMeta(k, null);
    S.lock = { mode: 'setup', salt: null, hash: null, attempts: 0, until: 0, err: '', pending: null, bioOn: false, bioAvailable: S.lock.bioAvailable, useCode: false, googleLinked: false };
    S.data = { clients: [], units: [], activities: [] };
    closeSheet();
    render();
}

async function registerBio() {
    if (!S.lock.bioAvailable) { toast('الجهاز ده مفيهوش بصمة متاحة للمتصفح'); return; }
    try {
        const cred = await navigator.credentials.create({
            publicKey: {
                challenge: randomBytes(32),
                rp: { name: 'المستشار CRM', id: location.hostname },
                user: { id: randomBytes(16), name: 'crm-user', displayName: 'المستشار CRM' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
                authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
                timeout: 60000,
                attestation: 'none'
            }
        });
        const id = b64(cred.rawId);
        await DB.setMeta('bioCredId', id);
        await DB.setMeta('bioOn', true);
        S.lock.bioCredId = id;
        S.lock.bioOn = true;
        closeSheet();
        render();
        toast('البصمة اتفعّلت');
    } catch (e) {
        toast('مقدرتش أفعّل البصمة: ' + ((e && (e.name || e.message)) || 'خطأ'));
    }
}

async function removeBio() {
    await DB.setMeta('bioOn', false);
    await DB.setMeta('bioCredId', null);
    S.lock.bioOn = false;
    S.lock.bioCredId = null;
    closeSheet();
    render();
    toast('البصمة اتشالت');
}

async function bioUnlock() {
    if (!S.lock.bioCredId) return;
    try {
        const assertion = await navigator.credentials.get({
            publicKey: {
                challenge: randomBytes(32),
                timeout: 60000,
                userVerification: 'required',
                allowCredentials: [{ type: 'public-key', id: unb64(S.lock.bioCredId) }]
            }
        });
        if (!assertion) { S.lock.useCode = true; render(); return; }
        S.lock.mode = 'open';
        setDeviceUnlocked(true);
        S.lock.err = '';
        S.lock.useCode = false;
    const guard = await DB.getMeta('lockGuard', null);
    if (guard && typeof guard === 'object') {
        S.lock.attempts = Number(guard.n) || 0;
        S.lock.until = Number(guard.until) || 0;
    }
    const draft = await DB.getMeta('calcDraft', null);
    if (draft && typeof draft === 'object') S.calc = Object.assign(S.calc, draft);
        await loadData();
        render();
    } catch (e) {
        // cancelled or failed → straight back to the code, no lockout
        S.lock.useCode = true;
        S.lock.err = '';
        render();
    }
}

async function restoreFromDrive() {
    if (!SYNC.configured()) return;
    S.lock.err = '';
    S.lock.mode = 'locked';
    render();
    try {
        const t = await SYNC.connect(true);
        const file = await SYNC.driveFind(t, SYNC.sync.fileName);
        if (!file) { S.lock.err = 'مفيش نسخة على درايف الحساب ده.'; render(); return; }
        const remote = await SYNC.driveDownload(t, file.id);
        await DB.replaceAll(remote.data);
        await DB.setMeta('lastSyncAt', Date.now());
        S.lock.fromDrive = true;
        S.lock.mode = 'reset';
        S.lock.err = '';
        render();
        toast('البيانات رجعت — حدد كود جديد');
    } catch (e) {
        S.lock.err = 'تعذر الاسترجاع: ' + (e.message || e);
        S.lock.mode = 'locked';
        render();
    }
}

/* الجهاز بيفضل مفتوح بعد الـreload: علامة محلية على الجهاز بس.
   الكود لسه مطلوب على أي جهاز جديد، و«اقفل دلوقتي» بيمسح العلامة. */
const UNLOCK_KEY = 'crm.unlocked';
const isDeviceUnlocked = () => { try { return localStorage.getItem(UNLOCK_KEY) === '1'; } catch (e) { return false; } };
const setDeviceUnlocked = (on) => { try { if (on) localStorage.setItem(UNLOCK_KEY, '1'); else localStorage.removeItem(UNLOCK_KEY); } catch (e) { /* وضع خاص */ } };

/* الفلاتر اللي المستخدم ظبطها بتفضل زي ما هي بعد الـreload */
const UI_KEY = 'crm.ui';
const UI_KEEP = ['stage', 'dueOnly', 'lateOnly', 'dueTab', 'unitStatus', 'uArea', 'repUnitStatus', 'repUnitSort', 'repUnitArea'];
function saveUiState() {
    try {
        const out = {};
        UI_KEEP.forEach((k) => { if (S.ui[k] !== undefined) out[k] = S.ui[k]; });
        localStorage.setItem(UI_KEY, JSON.stringify(out));
    } catch (e) { /* وضع خاص */ }
}
function loadUiState() {
    try {
        const raw = localStorage.getItem(UI_KEY);
        if (!raw) return;
        const o = JSON.parse(raw);
        if (!o || typeof o !== 'object') return;
        UI_KEEP.forEach((k) => { if (o[k] !== undefined && o[k] !== null) S.ui[k] = o[k]; });
    } catch (e) { /* وضع خاص */ }
}

function lockNow() {
    setDeviceUnlocked(false);
    S.lock.mode = 'locked';
    S.lock.err = '';
    closeSheet();
    render();
}

function openChangeCode() {
    openSheet('تغيير الكود', `
      <div class="field"><div class="field-top"><span class="field-label">الكود الحالي</span></div>
        <span class="input-wrap"><input class="num" id="cc_old" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></span></div>
      <div class="field"><div class="field-top"><span class="field-label">الكود الجديد</span><span class="field-label">4 لـ 6 أرقام</span></div>
        <span class="input-wrap"><input class="num" id="cc_new" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></span></div>
      <div class="field"><div class="field-top"><span class="field-label">تأكيد الكود الجديد</span></div>
        <span class="input-wrap"><input class="num" id="cc_new2" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></span></div>
      <p class="err-line" id="ccErr" hidden></p>
      <button class="btn primary block" style="margin-top:8px" data-act="doChangeCode">احفظ الكود الجديد</button>
      <div class="warn-box" style="margin-top:10px"><span>كود الاسترجاع اللي عندك بيفضل شغال.</span> <span>${RECOVERY_WARNING}</span></div>`);
    sheetReopen(() => openChangeCode());
}

async function doChangeCode() {
    const oldC = (($('#cc_old') || {}).value || '').trim();
    const n1 = (($('#cc_new') || {}).value || '').trim();
    const n2 = (($('#cc_new2') || {}).value || '').trim();
    const err = $('#ccErr');
    if (await hashCode(oldC, S.lock.salt) !== S.lock.hash) { err.hidden = false; err.textContent = 'الكود الحالي غلط.'; return; }
    if (!/^[0-9]{4,6}$/.test(n1)) { err.hidden = false; err.textContent = 'الكود الجديد لازم 4 لـ 6 أرقام.'; return; }
    if (n1 !== n2) { err.hidden = false; err.textContent = 'الكودين الجداد مش زي بعض.'; return; }
    const salt = randomSalt();
    const hash = await hashCode(n1, salt);
    await DB.setMeta('lockSalt', salt);
    await DB.setMeta('lockHash', hash);
    S.lock.salt = salt;
    S.lock.hash = hash;
    closeSheet();
    render();
    toast('الكود اتغير');
}

/* ---------- router ---------- */
function go(route) {
    if (S.route === route) { render(); return; }
    S.route = route;
    window.scrollTo({ top: 0 });
    render();
}

let lockTimer = null;

function clearLockTimer() { if (lockTimer) { clearInterval(lockTimer); lockTimer = null; } }

/* العدّاد لازم يتجدد لوحده والا الزر يفضل مقفول على «استنى 26 ثانية» للأبد */
function tickLock() {
    const wait = Math.max(0, Math.ceil((S.lock.until - Date.now()) / 1000));
    const btn = document.querySelector('[data-act="unlock"]');
    if (!btn) { clearLockTimer(); return; }
    if (wait > 0) {
        btn.disabled = true;
        btn.textContent = `استنى ${wait} ثانية`;
        return;
    }
    btn.disabled = false;
    btn.textContent = 'افتح';
    if (S.lock.until) {
        S.lock.until = 0;
        S.lock.attempts = 0;
        S.lock.err = '';
        const err = $('#lockErr');
        if (err) { err.hidden = true; err.textContent = ''; }
        DB.setMeta('lockGuard', { n: 0, until: 0 }).catch(() => {});
    }
    clearLockTimer();
}

function ensureLockTimer() {
    if (lockTimer) return;
    if (!(S.lock.until > Date.now())) { tickLock(); return; }
    lockTimer = setInterval(tickLock, 500);
    tickLock();
}

function render() {
    try {
        saveUiState();
        renderScreen();
        osIdentify_();
        if (S.lock.mode === 'open') clearLockTimer();
        else ensureLockTimer();
    } catch (err) {
        showRescue(err);
    }
}

function renderScreen() {
    if (S.lock.mode !== 'open') { $('#app').innerHTML = lockHTML(); return; }
    if (needsIdentity()) { $('#app').innerHTML = identityHTML(); return; }
    const r = S.route;
    let body = '';
    if (r === 'home') body = homeHTML();
    else if (r === 'today') body = todayHTML();
    else if (r === 'team') body = teamHTML();
    else if (r === 'reports') body = reportsHTML();
    else if (r === 'clients') body = clientsHTML();
    else if (r === 'units') body = unitsHTML();
    else if (r === 'match') body = matchHTML();
    else if (r === 'search') body = searchHTML();
    else if (r === 'calc') body = calcHTML();
    else body = homeHTML();
    $('#app').innerHTML = headerHTML() + body + tabbarHTML();
    if (r === 'calc') { bindCalcToggles(); updateCalcOut(); }
    I18N.apply($('#app'));
}

/* لو الرسم نفسه وقع: التطبيق مايتقفلش على المستخدم ومايتطلبش المسح */
function rescueHTML(msg) {
    const text = String(msg && (msg.message || msg) || '').slice(0, 180);
    return `
    <header class="app-header">
      <img class="app-logo" src="./icons/icon-192.png" alt="المستشار" width="32" height="32" />
      <div class="app-brand">
        <span class="app-title">المستشار CRM</span>
        <span class="app-tag">إصلاح البيانات</span>
      </div>
    </header>
    <div class="screen-head">
      <h1 class="screen-title">في حاجة غلط في البيانات</h1>
      <p class="screen-sub">التطبيق فتح، بس مش قادر يعرض الشاشة دي. بياناتك لسه على الجهاز — تقدر ترجعها من نسخة احتياطية أو تصدّرها كملف.</p>
    </div>
    ${text ? `<details class="tech" style="margin:0 16px 10px"><summary>تفاصيل تقنية</summary><code>${esc(text)}</code></details>` : ''}
    <div class="actions" style="margin:12px 16px 0;display:block">
      <button class="btn primary block" data-act="rescueRestore">صلّح البيانات وافتح</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="rescueExport">صدّر بياناتي كملف JSON</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="rescueReload">جرّب تفتح تاني</button>
      <button class="btn danger block" style="margin-top:8px" data-act="openClear">امسح البيانات</button>
    </div>`;
}

function showRescue(err) {
    S.ui.rescue = String((err && (err.message || err)) || 'خطأ');
    try {
        $('#app').innerHTML = rescueHTML(err);
        I18N.apply($('#app'));
    } catch (e) {
        $('#app').innerHTML = '<div class="empty" style="margin-top:40px">في مشكلة في البيانات. اقفل التطبيق وافتحه تاني.</div>';
    }
}

async function repairDataNow() {
    const reopen = S.ui.repairOpen;
    S.ui.repairOpen = null;
    const fixed = await DB.repairAll();
    await loadData();
    closeSheet();
    render();
    /* بعد الإصلاح بنفتح الكارت نفسه عشان المستخدم يشوف إنه بقى شغال */
    if (reopen) { try { reopen(); } catch (e) { /* نسيبه على القائمة */ } }
    toast(fixed ? 'اتصلح في البيانات' : 'البيانات سليمة');
}

async function rescueRestore() {
    /* الأول بنصلّح الصفوف اللي شكلها غلط ونسيب باقي البيانات زي ما هي،
       وبعدين نجرّب آخر نسخة احتياطية لو الإصلاح ماكفاش */
    try {
        const fixed = await DB.repairAll();
        await loadData();
        S.route = 'home';
        S.ui.rescue = null;
        render();
        if (!S.ui.rescue) { toast(fixed ? 'اتصلح في البيانات' : 'البيانات سليمة — جرّب تفتح تاني'); return; }
    } catch (e) { /* نكمّل على النسخة الاحتياطية */ }
    const list = await DB.listBackups();
    if (!list.length) { toast('مفيش نسخة احتياطية على الجهاز'); return; }
    await DB.replaceAll(list[0].data);
    await loadData();
    S.route = 'home';
    S.ui.rescue = null;
    render();
    if (!S.ui.rescue) toast('اترجع آخر نسخة احتياطية');
}

/* ---------- home ---------- */
/* الخانات الأربعة أزرار: بتفتح الشاشة مفلترة جاهزة، وشكلها زي ما هو
   (نفس .stat بالظبط + سهم صغير على الطرف) */
const STAT_BTN = 'font:inherit;color:inherit;-webkit-appearance:none;appearance:none;cursor:pointer;display:block;width:100%;position:relative;text-align:start;';
const STAT_CHEV = 'position:absolute;inset-inline-end:10px;top:50%;transform:translateY(-50%);color:var(--gold-2);opacity:.62;font-size:16px;line-height:1;pointer-events:none;';
const STAT_SUB = 'display:block;margin-top:1px;font-size:10.5px;line-height:1.3;color:var(--cream-3);opacity:.8;';
/* الرقم الكبير لازم يطابق اللي المستخدم هيشوفه في الشاشة، والإجمالي بيفضل سطر صغير تحته */
function statBtn(kind, label, value, sub) {
    return `<button type="button" class="stat" data-gostat="${kind}" style="${STAT_BTN}"><span class="k">${label}</span><span class="v">${value}</span>${sub ? `<span style="${STAT_SUB}">${sub}</span>` : ''}<span aria-hidden="true" style="${STAT_CHEV}">‹</span></button>`;
}

/* كل خانة بتودّي لشاشتها مفلترة، والفلاتر التانية بتترجع لوضعها */
function statGo(kind) {
    if (kind === 'clients' || kind === 'due') {
        S.ui.q = '';
        S.ui.stage = 'all';
        S.ui.lateOnly = false;
        S.ui.assignOnly = false;
        S.ui.fSrc = 'all';
        S.ui.fArea = 'all';
        S.ui.dueOnly = kind === 'due';
        if (kind === 'due') S.ui.dueTab = 'today';
        go('clients');
        return;
    }
    S.ui.unitQ = '';
    S.ui.uArea = 'all';
    S.ui.unitStatus = kind === 'resclosed' ? 'reserved_closed' : 'all';
    go('units');
}

function homeHTML() {
    const tab = S.ui.dueTab || 'today';
    const due = dueClients(tab);
    const backList = returningClients();
    const none = noFollowClients();
    const q = S.ui.q.trim();
    const match = (c) => !q || norm(c.name || '').includes(norm(q)) || phoneMatch(c.phone, q);
    const dueShown = due.filter(match);
    const noneShown = none.filter(match);
    const today = todayISO();

    return `
    <div class="screen-head">
      <h1 class="screen-title">الرئيسية</h1>
      <p class="screen-sub">كل متابعة مستحقة، وكل عميل من غير تاريخ — في مكانه.</p>
    </div>

    <div class="stats">
      ${statBtn('clients', `العملاء${archivedCount() ? ` · ${archivedCount()} مؤرشف` : ''}`, activeClients().length)}
      <button type="button" class="stat gold" data-gostat="due" style="${STAT_BTN}"><span class="k">متابعات النهاردة</span><span class="v" data-out="dueCount">${dueClients('today').length}</span><span aria-hidden="true" style="${STAT_CHEV}">‹</span></button>
      ${statBtn('units', 'وحدات', S.data.units.filter(unitVisible).length, `من ${S.data.units.length}`)}
      ${statBtn('resclosed', 'حجز وقفل', S.data.units.filter((u) => unitVisible(u) && (u.status === 'محجوز' || u.status === 'مباع')).length, `من ${reservedCount()}`)}
    </div>
    ${syncStrip()}

    ${notifCard()}

    <div class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <input id="homeSearch" type="search" placeholder="دوّر باسم عميل أو موبايل" value="${esc(S.ui.q)}" autocomplete="off" />
    </div>

    ${backList.length ? `<section class="card">
      <div class="card-head"><h2 class="card-title">رجعوا تاني</h2><span class="card-hint">${pl(backList.length, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')}</span></div>
      <div class="list">${backList.map((c) => backRow(c, today)).join('')}</div>
    </section>` : ''}

    <section class="card">
      <div class="card-head"><h2 class="card-title">المتابعات</h2><span class="card-hint">${pl(dueShown.length, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')}</span></div>
      <div class="seg" style="margin-bottom:8px">
        ${DUE_TABS.map((x) => `<button type="button" data-duetab="${x.k}" aria-pressed="${tab === x.k}">${x.t} · ${dueClients(x.k).length}</button>`).join('')}
      </div>
      ${dueShown.length ? `<div class="list">${dueShown.map((c) => homeRow(c, today)).join('')}</div>`
        : `<p class="hint-line">${S.data.clients.length ? `مفيش متابعة ${tab === 'today' ? 'مستحقة النهاردة' : tab === 'tomorrow' ? 'مستحقة بكرة' : 'في باقي الأسبوع'}${q ? ' بالبحث ده' : ''}.` : 'مفيش عملاء لسه.'}</p>`}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">بدون متابعة</h2><span class="card-hint">${pl(noneShown.length, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')}</span></div>
      ${noneShown.length ? `<div class="list">${noneShown.map((c) => homeRow(c, today)).join('')}</div>`
        : `<p class="hint-line">${S.data.clients.length ? 'كل العملاء عندهم تاريخ متابعة.' : 'مفيش عملاء لسه — ابدأ بزرار «عميل جديد».'}</p>`}
    </section>

    <div class="actions">
      ${canEdit() ? `<button class="btn primary" data-act="newClient">＋ ${I18N.isEn() ? 'New client' : 'عميل جديد'}</button>` : ''}
      <button class="btn ghost" data-act="allActivity">${I18N.isEn() ? 'Activity log' : 'سجل النشاط'}</button>
    </div>`;
}

function lastTouchOf(clientId) {
    const list = S.data.activities.filter((a) => a.clientId === clientId);
    if (!list.length) return null;
    return list.reduce((a, b) => (a.ts > b.ts ? a : b));
}

function homeRow(c, today) {
    const late = c.nextFollowUp ? daysDiff(today, c.nextFollowUp) : null;
    const badge = c.nextFollowUp
        ? (late > 0 ? `<span class="chip bad">متأخر ${arDays(late)}</span>` : late === 0 ? `<span class="chip ok">النهاردة</span>` : `<span class="chip neutral">${esc(fmtDate(c.nextFollowUp))}</span>`)
        : `<span class="chip neutral">بدون متابعة</span>`;
    const interest = [
        (Number(c.budgetFrom) > 0 || Number(c.budgetTo) > 0) ? budgetText(c) : '',
        (c.areas || []).join(' · '),
        (c.types || []).map(typeLabel).join(' · ')
    ].filter(Boolean).join(' · ');
    const last = lastTouchOf(c.id);
    const comment = last
        ? `آخر نشاط: ${last.type}${last.result ? ' — ' + last.result : ''}${last.nextStep ? ' · الجاي: ' + last.nextStep : ''} · ${fmtDate(isoOf(last.ts))}`
        : (c.notes ? `ملاحظة: ${c.notes}` : 'مفيش نشاط مسجل');
    return `<button class="li" data-act="openClient" data-id="${c.id}">
      <span class="li-main">
        <span class="li-top"><span class="li-name">${esc(c.name)}</span>${badge}</span>
        <span class="li-sub">${esc(c.phone || 'من غير رقم')}${interest ? ' · ' + esc(interest) : ''}</span>
        <span class="li-sub li-last">${esc(comment)}</span>
      </span>
      <span class="li-side">‹</span>
    </button>`;
}

/* ---------- clients ---------- */

/* ================= الشكل الجديد: النهاردة · التيم · تقارير ================= */
/* ---------- إشعارات: الحالة الحقيقية مش إذن المتصفح لوحده ----------
   Brave (وأي متصفح بيمنع push) بيرجع Notification.permission = granted
   من غير أي subscription، فالمعيار هنا هو اشتراك OneSignal الفعّال. */
function isBraveBrowser() {
    try {
        if (navigator.brave && typeof navigator.brave.isBrave === 'function') return true;
        const br = navigator.userAgentData && navigator.userAgentData.brands;
        if (br && br.some((x) => /Brave/i.test((x && x.brand) || ''))) return true;
    } catch (e) {}
    return false;
}
function osApi() {
    try { return window.OneSignal && window.OneSignal.User && window.OneSignal.User.PushSubscription ? window.OneSignal : null; } catch (e) { return null; }
}
function osSubId() {
    const os = osApi();
    try { return os ? (os.User.PushSubscription.id || '') : ''; } catch (e) { return ''; }
}
function osOptedIn() {
    const os = osApi();
    if (!os) return false;
    try { return os.User.PushSubscription.optedIn === true && !!osSubId(); } catch (e) { return false; }
}
const NOTIF_BOOT = Date.now();
function notifState() {
    if (typeof Notification === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    /* Brave بيعمل اشتراك بمعرّف لكن مش بيوصّل push — فبنعتبره مقفول دايمًا */
    if (isBraveBrowser()) return 'brave';
    if (!osApi()) {
        /* الـSDK ممكن يتأخر أو يتحجب — منسيبش الكارت معلّق على «بنجهّز» */
        if (Date.now() - NOTIF_BOOT < 8000) return 'loading';
        return Notification.permission === 'granted' ? 'grantedNoSub' : 'off';
    }
    if (osOptedIn()) return 'on';
    if (Notification.permission === 'granted') return 'grantedNoSub';
    return 'off';
}
function notifGranted() { return notifState() === 'on'; }

function notifLine() {
    switch (notifState()) {
        case 'on': return 'الإشعارات شغالة على الجهاز ده.';
        case 'unsupported': return 'المتصفح ده مش بيدعم إشعارات النظام — افتح الـCRM من Chrome على الأندرويد.';
        case 'denied': return 'الإشعارات مرفوضة من المتصفح — فعّلها من إعدادات الموقع: القفل جنب اللينك ← الإشعارات ← السماح.';
        case 'brave': return 'Brave بيعمل اشتراك لكن مش بيوصّل الإشعارات فعليًا — افتح الـCRM من Chrome، أو شغّل «استخدام خدمات جوجل للدفع» من إعدادات Brave.';
        case 'grantedNoSub': return 'المتصفح مسموح بس مفيش اشتراك فعّال — دوس «فعّل الإشعارات» تاني، ولو فضلت كده افتح من Chrome.';
        case 'loading': return 'بنجهّز الإشعارات… استنى ثانية، ولو مظهرتش اعمل تحديث للصفحة.';
        default: return 'الإشعارات لسه ما اتفعلتش — دوس «فعّل الإشعارات» عشان توصلك المتابعات.';
    }
}

/* قيم خام للتشخيص — بتظهر في الإعدادات تحت «الإشعارات» */
function notifDiag() {
    let osOn = false, opted = null, subId = '';
    try {
        const os = osApi();
        osOn = !!os;
        if (os) {
            opted = os.User.PushSubscription.optedIn === true;
            subId = String(os.User.PushSubscription.id || '');
        }
    } catch (e) {}
    return {
        brave: isBraveBrowser(),
        os: osOn,
        opted: opted,
        sub: subId,
        perm: (typeof Notification !== 'undefined' ? Notification.permission : 'n/a'),
        sw: (typeof navigator !== 'undefined' && 'serviceWorker' in navigator),
        push: (typeof window !== 'undefined' && 'PushManager' in window),
        state: notifState()
    };
}

function notifDiagHTML() {
    const d = notifDiag();
    const yn = (v) => (v ? 'نعم' : 'لا');
    return `<div class="rows" style="margin-top:8px">
      <div class="row"><span class="lab">تشخيص الإشعارات</span><span class="val">${esc(d.state)}</span></div>
      <div class="row"><span class="lab">Brave</span><span class="val">${yn(d.brave)}</span></div>
      <div class="row"><span class="lab">OneSignal محمّل</span><span class="val">${yn(d.os)}</span></div>
      <div class="row"><span class="lab">optedIn</span><span class="val">${d.opted === null ? '—' : yn(d.opted)}</span></div>
      <div class="row"><span class="lab">معرّف الاشتراك</span><span class="val">${d.sub ? 'موجود' : 'مفيش'}</span></div>
      <div class="row"><span class="lab">إذن المتصفح</span><span class="val">${esc(d.perm)}</span></div>
      <div class="row"><span class="lab">Service Worker</span><span class="val">${yn(d.sw)}</span></div>
      <div class="row"><span class="lab">PushManager</span><span class="val">${yn(d.push)}</span></div>
    </div>`;
}

/* إشعار تجريبي: يبعت من البوابة للجهاز ده ويوري النتيجة بصراحة */
async function testNotifPush_() {
    const gw = gwGet('crm.gateway'), key = gwGet('crm.gateway.key');
    const save = (o) => { try { gwSet('crm.testPush', JSON.stringify(o)); } catch (e) {} };
    if (!gw || !key) { save({ at: Date.now(), ok: false, err: 'البوابة مش متظبطة على الجهاز ده' }); render(); toast('البوابة مش متظبطة على الجهاز ده'); return; }
    if (!osOptedIn()) { save({ at: Date.now(), ok: false, err: 'مفيش اشتراك إشعارات فعّال على الجهاز ده' }); render(); toast('مفيش اشتراك فعّال — فعّل الإشعارات الأول'); return; }
    const who = S.me || '';
    if (!who) { save({ at: Date.now(), ok: false, err: 'اسم الجهاز مش متحدد' }); render(); toast('حدد اسم الجهاز الأول'); return; }
    save({ at: Date.now(), pending: true });
    render();
    try {
        const p = new URLSearchParams({
            action: 'push.send', key: key,
            title: 'اختبار الإشعارات',
            body: 'لو وصلتك الرسالة دي، الإشعارات شغالة على الجهاز ده.',
            external_id: who,
            url: 'https://sbarogaak-ctrl.github.io/consultant-calc/crm/'
        });
        const r = await fetch(gw + '?' + p.toString(), { cache: 'no-store' });
        const j = await r.json();
        let recipients = null, nid = '';
        try { const inner = JSON.parse(j.resp || '{}'); recipients = (typeof inner.recipients === 'number' ? inner.recipients : null); nid = String(inner.id || ''); } catch (e) {}
        const ok = !!(j && j.ok);
        save({ at: Date.now(), ok: ok, recipients: recipients, nid: nid, err: ok ? '' : String((j && j.error) || ('HTTP ' + (j && j.status))) });
        render();
        toast(ok ? 'اتبعت — قوللي لو ظهرت على جهازك' : 'فشل الإرسال: ' + String((j && j.error) || ''));
    } catch (e) {
        save({ at: Date.now(), ok: false, err: String((e && e.message) || 'network') });
        render();
        toast('فشل الإرسال — اتأكد من النت');
    }
}

function testPushHTML() {
    let t = null;
    try { t = JSON.parse(gwGet('crm.testPush') || 'null'); } catch (e) { t = null; }
    let line = 'لسه ما اتبعتش.';
    if (t && t.pending) line = 'بيبعت…';
    else if (t && t.ok) {
        const n = (typeof t.recipients === 'number' ? t.recipients : null);
        line = 'اتبعت · OneSignal قبلها' + (n === null ? '' : ' لـ ' + n + ' جهاز') + ' · ' + fmtDateTime(t.at);
    } else if (t && t.ok === false) line = 'فشل: ' + (t.err || 'خطأ') + ' · ' + fmtDateTime(t.at);
    return `<button class="btn ghost block" style="margin:8px 0 0" data-act="testPush">اختبار الإشعارات</button>
      <p class="hint-line">بيبعت إشعار تجريبي للجهاز ده. «اتبعت» معناها إن OneSignal قبلت الطلب — مش إن الإشعار ظهر على الشاشة.</p>
      <div class="row"><span class="lab">آخر اختبار</span><span class="val">${esc(line)}</span></div>`;
}

function notifCard() {
    if (notifGranted()) return '';
    const st = notifState();
    const title = st === 'brave' ? 'الإشعارات مقفولة على Brave' : (st === 'denied' ? 'الإشعارات مرفوضة' : 'فعّل الإشعارات');
    const btn = (st === 'unsupported' || st === 'denied') ? '' : `<button class="btn primary block" style="margin:8px 0 0" data-act="enableNotif">فعّل الإشعارات</button>`;
    return `<section class="card" style="border-color:#6b5327">
      <div class="card-head"><h2 class="card-title">${title}</h2><span class="card-hint">عشان المتابعات توصلك</span></div>
      <p class="hint-line">${notifLine()}</p>
      ${btn}
    </section>`;
}

/* تفعيل الإشعارات: OneSignal هو المصدر، والاشتراك الفعّال هو شرط «مفعّلة». */
async function enableNotifications_() {
    const st = notifState();
    if (st === 'unsupported') { toast('المتصفح ده مش بيدعم الإشعارات — افتح الـCRM من Chrome على الأندرويد'); return; }
    if (st === 'denied') { toast('الإشعارات مرفوضة — فعّلها من إعدادات الموقع (القفل جنب اللينك ← الإشعارات ← السماح)'); return; }
    if (st === 'on') { toast('الإشعارات مفعّلة ✓'); return; }
    let granted = false;
    try {
        const os = osApi();
        if (os && os.Notifications && os.Notifications.requestPermission) granted = !!(await os.Notifications.requestPermission());
        else if (typeof Notification !== 'undefined' && Notification.requestPermission) granted = (await Notification.requestPermission()) === 'granted';
    } catch (e) { granted = false; }
    try {
        const os = osApi();
        if (os && os.User.PushSubscription.optIn) await os.User.PushSubscription.optIn();
    } catch (e) {}
    for (let i = 0; i < 12 && !osOptedIn(); i++) await new Promise((r) => setTimeout(r, 500));
    render();
    if (osOptedIn()) { toast('الإشعارات اتفعّلت ✓'); return; }
    if (isBraveBrowser()) toast('Brave بيقفل الإشعارات — افتح الـCRM من Chrome، أو شغّل «استخدام خدمات جوجل للدفع» من إعدادات Brave');
    else if (granted) toast('المتصفح مسموح بس مفيش اشتراك فعّال — جرّب من Chrome أو اعمل تحديث للصفحة');
    else toast('الإشعارات مرفوضة — فعّلها من إعدادات الموقع (القفل جنب اللينك ← الإشعارات ← السماح)');
}

/* أول ما الاشتراك يتغير (قبول الإذن، تسجيل الجهاز، إلغاء الاشتراك) الكارت يتحدّث */
function notifWatch() {
    const hook = (os) => {
        try { os.User.PushSubscription.addEventListener('change', () => render()); } catch (e) {}
        try { os.Notifications.addEventListener('permissionChange', () => render()); } catch (e) {}
        render();
    };
    try {
        if (window.OneSignal && window.OneSignal.User) hook(window.OneSignal);
        else if (window.OneSignalDeferred) window.OneSignalDeferred.push(hook);
        setTimeout(() => { try { render(); } catch (e) {} }, 8500);
    } catch (e) {}
}

function notifButton() {
    if (notifGranted()) return '';
    const st = notifState();
    if (st === 'unsupported' || st === 'denied') return '';
    return `<button class="btn primary block" style="margin:8px 0 0" data-act="enableNotif">فعّل الإشعارات</button>`;
}

function todayHTML() {
    const t = todayISO();
    const all = activeClients();
    const late = all.filter((c) => c.nextFollowUp && c.nextFollowUp < t);
    const dueToday = all.filter((c) => c.nextFollowUp === t);
    const waiting = all.filter((c) => (c.stage || '') === 'waiting');
    const fresh = all.filter((c) => !c.nextFollowUp);
    const rows = (arr) => arr.slice(0, 12).map((c) => homeRow(c, t)).join('');
    const block = (title, arr, hint) => arr.length ? `
    <section class="card">
      <div class="card-head"><h2 class="card-title">${title}</h2><span class="card-hint">${arr.length}${hint ? ' · ' + hint : ''}</span></div>
      <div class="list">${rows(arr)}</div>
    </section>` : '';
    return `
    <div class="screen-head">
      <h1 class="screen-title">النهاردة</h1>
      <p class="screen-sub">كل اللي محتاج منك دلوقتي</p>
    </div>
    <div class="stats">
      <div class="stat"><span class="k">متابعة متأخرة</span><span class="v">${late.length}</span></div>
      <div class="stat gold"><span class="k">متابعة النهاردة</span><span class="v">${dueToday.length}</span></div>
      <div class="stat"><span class="k">مستني رد</span><span class="v">${waiting.length}</span></div>
      <div class="stat"><span class="k">لسه ما اتواصلش</span><span class="v">${fresh.length}</span></div>
    </div>
    <section class="card">
      <div class="card-head"><h2 class="card-title">الإشعارات</h2><button class="linkish" data-act="openSettings">إعدادات الإشعارات</button></div>
      <p class="hint-line">${notifLine()}</p>
      ${notifButton()}
    </section>
    ${block('متابعة متأخرة', late)}
    ${block('متابعة النهاردة', dueToday)}
    ${block('مستني رد', waiting)}
    ${block('لسه ما اتواصلش', fresh)}
    ${(!late.length && !dueToday.length && !waiting.length && !fresh.length) ? '<section class="card"><p class="hint-line">مفيش عملاء لسه — ابدأ بزرار «عميل جديد».</p></section>' : ''}
    <section class="card">
      <div class="card-head"><h2 class="card-title">أدوات</h2></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn ghost" data-nav="units">الوحدات</button>
        <button class="btn ghost" data-nav="match">المطابقة</button>
      </div>
    </section>
    <div class="actions">
      <button class="btn primary" data-act="newClient">＋ عميل جديد</button>
      <button class="btn ghost" data-act="allActivity">سجل النشاط</button>
    </div>`;
}

function hubCards() {
    return `
    <section class="card">
      <div class="card-head"><h2 class="card-title">أدوات</h2></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${myRole() === 'lead' && unassignedList().length ? `<button class="btn ghost" data-act="assignSheet">توزيع (${unassignedList().length})</button>` : ''}
        <button class="btn ghost" data-nav="units">الوحدات</button>
        <button class="btn ghost" data-nav="match">المطابقة</button>
      </div>
    </section>`;
}

function teamHTML() {
    const all = activeClients();
    const counts = {};
    all.forEach((c) => { const k = c.stage || 'new'; counts[k] = (counts[k] || 0) + 1; });
    const rows = STAGES.map((s) => `<div class="row"><span class="lab">${esc(s.label)}</span><span class="val">${counts[s.id] || 0}</span></div>`).join('');
    return `
    <div class="screen-head">
      <h1 class="screen-title">التيم</h1>
      <p class="screen-sub">توزيع الشغل على المراحل</p>
    </div>
    <section class="card">
      <div class="card-head"><h2 class="card-title">العملاء حسب المرحلة</h2><span class="card-hint">${all.length} عميل</span></div>
      ${rows}
    </section>
    <section class="card">
      <div class="card-head"><h2 class="card-title">أدوار التيم</h2></div>
      <p class="hint-line">الأدوار (سيلز · تيم ليدر · مدير) ومتابعة أداء كل واحد بتتفعّل لما التطبيق يتوصل بالسيرفر.</p>
    </section>`;
}

function reportsHTML() {
    const all = activeClients();
    const acts = S.data.activities || [];
    const range = Number(S.ui.repRange || 30);
    const since = addDays(todayISO(), -range);
    const inRange = acts.filter((a) => isoOf(a.ts) >= since).length;
    const withFollow = all.filter((c) => c.nextFollowUp).length;
    const uStat = S.ui.repUnitStatus || 'all';
    const uSort = S.ui.repUnitSort || 'price-asc';
    const uAreaRep = S.ui.repUnitArea || 'all';
    const m2Of = (u) => (Number(u.space) > 0 && Number(u.price) > 0 ? Math.round(Number(u.price) / Number(u.space)) : 0);
    const repAreaKey = (u) => String(u.area || '').trim();
    /* نفس منطق تبويب الوحدات: المعروض بس (بدون صفوف ناقصة السعر أو المنطقة)،
       عشان أرقام التقارير تطابق أرقام الرئيسية والوحدات */
    const unitsVisibleAll = (S.data.units || []).filter(unitVisible);
    /* أعداد المناطق بتتحسب بعد فلتر الحالة، زي شاشة الوحدات بالظبط */
    const repBase = unitsVisibleAll.filter((u) => uStat === 'all' || u.status === uStat);
    const repCounts = {};
    repBase.forEach((u) => { const k = repAreaKey(u) || '__none__'; repCounts[k] = (repCounts[k] || 0) + 1; });
    const repAreas = Array.from(new Set(unitsVisibleAll.map(repAreaKey).filter(Boolean)))
        .sort((a, b) => (repCounts[b] || 0) - (repCounts[a] || 0));
    const repNone = repCounts['__none__'] || 0;
    const unitsShown = repBase
        .filter((u) => uAreaRep === 'all' || (uAreaRep === '__none__' ? !repAreaKey(u) : repAreaKey(u) === uAreaRep))
        .slice()
        .sort((a, b) => {
            if (uSort === 'price-desc') return Number(b.price || 0) - Number(a.price || 0);
            if (uSort === 'm2') return (m2Of(a) || 1e12) - (m2Of(b) || 1e12);
            if (uSort === 'delivery') return Number(a.deliveryYear || 9999) - Number(b.deliveryYear || 9999);
            return Number(a.price || 0) - Number(b.price || 0);
        });
    return `
    <div class="screen-head">
      <h1 class="screen-title">تقارير</h1>
      <p class="screen-sub">أرقام الشغل الحالية</p>
    </div>
    <div class="filters">
      ${[7, 30, 90].map((d) => `<button class="f" data-reprange="${d}" aria-pressed="${range === d}">${d} يوم</button>`).join('')}
    </div>
    <div class="stats">
      <div class="stat"><span class="k">عملاء</span><span class="v">${all.length}</span></div>
      <div class="stat gold"><span class="k">أنشطة</span><span class="v">${inRange}</span></div>
      <div class="stat"><span class="k">عندهم متابعة</span><span class="v">${withFollow}</span></div>
      <div class="stat"><span class="k">${I18N.isEn() ? 'Late' : 'متأخر'}</span><span class="v">${lateList().length}</span></div>
    </div>
    <section class="card">
      <div class="card-head"><h2 class="card-title">التيم — العملاء حسب المرحلة</h2><span class="card-hint">${all.length} عميل</span></div>
      ${STAGES.map((s) => `<div class="row"><span class="lab">${esc(s.label)}</span><span class="val">${all.filter((c) => (c.stage || 'new') === s.id).length}</span></div>`).join('')}
    </section>
    <section class="card">
      <div class="card-head"><h2 class="card-title">مخزون الوحدات</h2><span class="card-hint">${unitsShown.length} ${I18N.isEn() ? 'of' : 'من'} ${(S.data.units || []).length}</span></div>
      <div class="filters">
        <button class="f" data-repustatus="all" aria-pressed="${uStat === 'all'}">الكل</button>
        ${UNIT_STATUS.map((s) => `<button class="f" data-repustatus="${s}" aria-pressed="${uStat === s}">${s}</button>`).join('')}
      </div>
      <div class="filters">
        ${[['price-asc', 'الأرخص'], ['price-desc', 'الأغلى'], ['m2', 'سعر المتر'], ['delivery', 'التسليم']].map(([k, t]) => `<button class="f" data-repusort="${k}" aria-pressed="${uSort === k}">${t}</button>`).join('')}
      </div>
      <div class="filters">
        <button class="f" data-repuarea="all" aria-pressed="${uAreaRep === 'all'}">${I18N.isEn() ? 'All' : 'الكل'} · ${repBase.length}</button>
        ${repAreas.map((x) => `<button class="f" data-repuarea="${esc(x)}" aria-pressed="${uAreaRep === x}">${esc(x)} · ${repCounts[x] || 0}</button>`).join('')}
        ${repNone ? `<button class="f" data-repuarea="__none__" aria-pressed="${uAreaRep === '__none__'}">${I18N.isEn() ? 'Not set' : 'غير محدد'} · ${repNone}</button>` : ''}
      </div>
      ${unitsShown.length ? `<div class="list">${unitsShown.map((u) => {
        const m2 = m2Of(u);
        return `<button class="li" data-act="openUnit" data-id="${u.id}">
          <span class="li-main">
            <span class="li-top"><span class="li-name">${esc(u.project)}</span>${statusChip(u.status)}</span>
            <span class="li-sub">${esc(u.area)} · ${esc(typeLabel(u.type))} · ${esc(u.space || '—')} م² · تسليم ${esc(u.deliveryYear || '—')}</span>
            <span class="li-sub">${priceLine(u)}${m2 ? ` · المتر ${money(m2)} ج.م` : ''}</span>
          </span>
          <span class="li-end"><span class="li-num">${m2 ? money(m2) : '—'}</span><br><span class="li-sub">للمتر</span></span>
        </button>`;
      }).join('')}</div>` : `<div class="empty">${unitsVisibleAll.length ? 'مفيش وحدات بالفلتر ده.' : 'مفيش وحدات مسجلة.'}</div>`}
    </section>
    <section class="card">
      <div class="card-head"><h2 class="card-title">الحاسبة</h2></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn ghost" data-nav="calc">افتح الحاسبة</button>
      </div>
    </section>`;
}

/* ================= استيراد عملاء بالجملة (CSV / XLSX) ================= */
const IMP_FIELDS = [
    { k: 'name', ar: 'الاسم', en: 'Name', req: true, hint: ['اسم', 'name', 'client', 'عميل'] },
    { k: 'phone', ar: 'الموبايل', en: 'Mobile', req: true, hint: ['موبايل', 'تليفون', 'هاتف', 'رقم', 'phone', 'mobile', 'tel'] },
    { k: 'project', ar: 'المشروع', en: 'Project', hint: ['مشروع', 'project', 'كمبوند', 'compound'] },
    { k: 'unit', ar: 'الوحدة', en: 'Unit', hint: ['وحدة', 'unit'] },
    { k: 'price', ar: 'السعر', en: 'Price', hint: ['سعر', 'price', 'مبلغ'] },
    { k: 'source', ar: 'المصدر', en: 'Source', hint: ['مصدر', 'source', 'كامبين', 'campaign', 'اعلان', 'إعلان'] },
    { k: 'owner', ar: 'المسؤول', en: 'Owner', hint: ['مسؤول', 'owner', 'agent', 'سيلز', 'sales'] },
    { k: 'nextFollowUp', ar: 'تاريخ المتابعة', en: 'Follow-up date', hint: ['متابعة', 'follow', 'date', 'تاريخ'] },
    { k: 'notes', ar: 'ملاحظات', en: 'Notes', hint: ['ملاحظ', 'note', 'comment', 'تعليق'] }
];
const IMP = { rows: [], headers: [], map: {}, fileName: '', busy: false };
const IMP_T = (ar, en) => (I18N.isEn() ? en : ar);

function impReadFile(file) {
    const name = String(file.name || '').toLowerCase();
    if (name.endsWith('.csv') || name.endsWith('.txt')) return file.text().then((t) => impParseCsv(t));
    if (name.endsWith('.xlsx') || name.endsWith('.xls')) return impReadXlsx(file);
    return Promise.reject(new Error('الملف لازم يكون CSV أو Excel (xlsx)'));
}

function impParseCsv(text) {
    let t = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = t.split(/\r?\n/)[0] || '';
    const counts = [[',', (firstLine.match(/,/g) || []).length], [';', (firstLine.match(/;/g) || []).length], ['\t', (firstLine.match(/\t/g) || []).length]];
    counts.sort((a, b) => b[1] - a[1]);
    const sep = counts[0][1] > 0 ? counts[0][0] : ',';
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < t.length; i++) {
        const ch = t[i];
        if (q) {
            if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
            else cell += ch;
        } else if (ch === '"') q = true;
        else if (ch === sep) { row.push(cell); cell = ''; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (ch !== '\r') cell += ch;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

async function impInflate(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('المتصفح ده مش بيدعم فك ضغط xlsx — استخدم CSV');
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function impReadXlsx(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('الملف مش xlsx صالح');
    const total = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let n = 0; n < total; n++) {
        if (dv.getUint32(off, true) !== 0x02014b50) break;
        const method = dv.getUint16(off + 10, true);
        const csize = dv.getUint32(off + 20, true);
        const nameLen = dv.getUint16(off + 28, true);
        const extraLen = dv.getUint16(off + 30, true);
        const cmtLen = dv.getUint16(off + 32, true);
        const lho = dv.getUint32(off + 42, true);
        const name = new TextDecoder().decode(buf.subarray(off + 46, off + 46 + nameLen));
        files[name] = { method, csize, lho };
        off += 46 + nameLen + extraLen + cmtLen;
    }
    const readEntry = async (name) => {
        const f = files[name];
        if (!f) return null;
        const lnameLen = dv.getUint16(f.lho + 26, true);
        const lextraLen = dv.getUint16(f.lho + 28, true);
        const start = f.lho + 30 + lnameLen + lextraLen;
        const raw = buf.subarray(start, start + f.csize);
        const bytes = f.method === 0 ? raw : await impInflate(raw);
        return new TextDecoder().decode(bytes);
    };
    const shared = [];
    const ssXml = await readEntry('xl/sharedStrings.xml');
    if (ssXml) {
        const doc = new DOMParser().parseFromString(ssXml, 'application/xml');
        doc.querySelectorAll('si').forEach((si) => {
            shared.push(Array.from(si.querySelectorAll('t')).map((t) => t.textContent).join(''));
        });
    }
    const sheetName = Object.keys(files).find((n) => /^xl\/worksheets\/sheet1\.xml$/.test(n)) || Object.keys(files).find((n) => /^xl\/worksheets\/.*\.xml$/.test(n));
    if (!sheetName) throw new Error('مفيش شيت جوه الملف');
    const doc = new DOMParser().parseFromString(await readEntry(sheetName), 'application/xml');
    const rows = [];
    doc.querySelectorAll('row').forEach((r) => {
        const cells = [];
        r.querySelectorAll('c').forEach((c) => {
            const ref = c.getAttribute('r') || '';
            const col = ref.replace(/[0-9]/g, '');
            let idx = 0;
            for (let i = 0; i < col.length; i++) idx = idx * 26 + (col.charCodeAt(i) - 64);
            idx -= 1;
            const t = c.getAttribute('t');
            const v = c.querySelector('v');
            let val = '';
            if (t === 's' && v) val = shared[Number(v.textContent)] || '';
            else if (t === 'inlineStr') val = Array.from(c.querySelectorAll('t')).map((x) => x.textContent).join('');
            else if (v) val = v.textContent;
            while (cells.length < idx) cells.push('');
            cells[idx] = val;
        });
        if (cells.some((x) => String(x).trim() !== '')) rows.push(cells);
    });
    return rows;
}

function impGuessMap(headers) {
    const map = {}, used = {};
    IMP_FIELDS.forEach((f) => {
        for (let i = 0; i < headers.length; i++) {
            if (used[i]) continue;
            const h = norm(String(headers[i] || ''));
            if (!h) continue;
            if (f.hint.some((k) => h.indexOf(norm(k)) > -1)) { map[f.k] = i; used[i] = true; return; }
        }
    });
    return map;
}

function impNormPhone(v) {
    let d = digitsOnly(String(v || ''));
    if (!d) return '';
    if (d.indexOf('0020') === 0) d = d.slice(4);
    if (d.indexOf('20') === 0 && d.length > 10) d = '0' + d.slice(2);
    /* موبايل مصري بعد شيل 0020 بيرجع 1xxxxxxxxx — لازم يتقدم بصفر */
    if (d[0] === '1' && d.length >= 9 && d.length <= 10) d = '0' + d;
    return d;
}

function impNormDate(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if (m) {
        let y = Number(m[3]); if (y < 100) y += 2000;
        return y + '-' + String(Number(m[2])).padStart(2, '0') + '-' + String(Number(m[1])).padStart(2, '0');
    }
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return '';
}

function impAnalyze() {
    const body = IMP.rows.slice(1);
    const seen = {};
    const out = { ok: [], dup: [], bad: [] };
    S.data.clients.forEach((c) => { const p = impNormPhone(c.phone); if (p) seen[p] = c.name || 'موجود'; });
    body.forEach((r, i) => {
        const g = (k) => (IMP.map[k] != null ? String(r[IMP.map[k]] == null ? '' : r[IMP.map[k]]).trim() : '');
        const name = g('name');
        const phone = impNormPhone(g('phone'));
        const rec = { row: i + 2, name, phone, raw: r };
        if (!name || !phone) { rec.why = !name ? IMP_T('مفيش اسم', 'no name') : IMP_T('مفيش موبايل', 'no mobile'); out.bad.push(rec); return; }
        if (phone.length < 8) { rec.why = IMP_T('رقم قصير', 'number too short'); out.bad.push(rec); return; }
        if (seen[phone]) { rec.why = IMP_T('مكرر', 'duplicate') + ': ' + seen[phone]; out.dup.push(rec); return; }
        seen[phone] = name;
        out.ok.push(rec);
    });
    return out;
}

function impPreviewHtml(a) {
    return `
    <div class="rows" style="margin-top:10px">
      <div class="row"><span class="lab">${IMP_T('هيتضاف', 'Will be added')}</span><span class="val">${a.ok.length}</span></div>
      <div class="row"><span class="lab">${IMP_T('مكرر (مش هيتضاف)', 'Duplicate (skipped)')}</span><span class="val">${a.dup.length}</span></div>
      <div class="row"><span class="lab">${IMP_T('ناقص (مرفوض)', 'Incomplete (rejected)')}</span><span class="val">${a.bad.length}</span></div>
    </div>
    ${a.dup.length ? `<details style="margin-top:8px"><summary>${IMP_T('المكرر', 'Duplicates')} (${a.dup.length})</summary>${a.dup.slice(0, 30).map((d) => `<div class="li-sub">سطر ${d.row} · ${esc(d.name)} · ${esc(d.phone)} — ${esc(d.why)}</div>`).join('')}</details>` : ''}
    ${a.bad.length ? `<details style="margin-top:8px"><summary>${IMP_T('الصفوف المرفوضة', 'Rejected rows')} (${a.bad.length})</summary>${a.bad.slice(0, 30).map((d) => `<div class="li-sub">سطر ${d.row} · ${esc(d.name || '(بدون اسم)')} — ${esc(d.why)}</div>`).join('')}</details>` : ''}
    ${a.ok.length ? `<div style="margin-top:10px"><button class="btn primary block" data-act="impDo">${IMP_T('استورد', 'Import')} ${a.ok.length}</button></div>` : ''}`;
}

function impRender() {
    const box = $('#impOut');
    if (!box) return;
    const opts = (sel) => '<option value="">—</option>' + IMP.headers.map((h, i) => `<option value="${i}" ${Number(sel) === i ? 'selected' : ''}>${esc(h || ('عمود ' + (i + 1)))}</option>`).join('');
    box.innerHTML = `
      <div class="field-grid" style="margin-top:8px">
        ${IMP_FIELDS.map((f) => `<div class="field"><label class="field-label">${IMP_T(f.ar, f.en)}${f.req ? ' *' : ''}</label>
          <span class="input-wrap"><select class="sel" data-imp="${f.k}">${opts(IMP.map[f.k])}</select></span></div>`).join('')}
      </div>
      ${impPreviewHtml(impAnalyze())}`;
    box.querySelectorAll('[data-imp]').forEach((s) => {
        s.onchange = () => {
            IMP.map[s.dataset.imp] = s.value === '' ? null : Number(s.value);
            impRender();
        };
    });
}

function impOpen() {
    openSheet(IMP_T('استيراد عملاء', 'Import clients'), `
      <p class="hint-line">${IMP_T('CSV أو Excel من الجهاز. الأعمدة بتتطابق تلقائي — عدّلها قبل ما تستورد.', 'CSV or Excel from this device. Columns are matched automatically - adjust them before importing.')}</p>
      <div class="field"><label class="field-label">${IMP_T('الملف', 'File')}</label>
        <input type="file" id="impFile" accept=".csv,.xlsx,.xls,text/csv" /></div>
      <div class="field"><label class="field-label">${IMP_T('أو لينك Google Sheet', 'Or a Google Sheet link')}</label>
        <div style="display:flex;gap:8px"><input id="impSheetUrl" type="url" placeholder="https://docs.google.com/spreadsheets/d/..." style="flex:1" />
        <button class="btn ghost" data-act="impSheet">${IMP_T('اقرا', 'Read')}</button></div></div>
      <div class="divider"></div>
      <p class="hint-line">${IMP_T('أو هات المرفق من جيميل — أحدث ملف CSV أو Excel وصلك على البوابة.', 'Or pull the attachment from Gmail - the newest CSV or Excel sent to the gateway inbox.')}</p>
      <button class="btn ghost block" data-act="impGmail">${IMP_T('استورد من جيميل', 'Import from Gmail')}</button>
      <div id="impMail"></div>
      <div id="impOut"></div>`);
    setTimeout(() => {
        const inp = $('#impFile');
        if (!inp) return;
        inp.onchange = () => {
            const f = inp.files && inp.files[0];
            if (!f) return;
            const box = $('#impOut');
            box.innerHTML = '<p class="hint-line">' + IMP_T('بيقرا الملف…', 'Reading the file…') + '</p>';
            impReadFile(f).then((rows) => {
                if (!rows.length) { box.innerHTML = '<p class="hint-line">' + IMP_T('الملف فاضي.', 'The file is empty.') + '</p>'; return; }
                IMP.rows = rows;
                IMP.headers = rows[0].map((h) => String(h || '').trim());
                IMP.fileName = f.name;
                IMP.map = impGuessMap(IMP.headers);
                impRender();
            }).catch((e) => {
                box.innerHTML = '<p class="hint-line">' + esc((e && e.message) || IMP_T('مقدرتش أقرا الملف', 'Could not read the file')) + '</p>';
            });
        };
    }, 30);
}

async function impGmailList() {
    const gw = gwGet('crm.gateway'), key = gwGet('crm.gateway.key');
    const box = $('#impMail');
    if (!box) return;
    if (!gw || !key) { box.innerHTML = '<p class="hint-line">' + IMP_T('البوابة مش متظبطة — ظبطها من الإعدادات.', 'Gateway not set up - set it in Settings.') + '</p>'; return; }
    box.innerHTML = '<p class="hint-line">' + IMP_T('بيدور على مرفقات…', 'Looking for attachments…') + '</p>';
    try {
        const r = await fetch(gw + '?action=gmail.list&key=' + encodeURIComponent(key) + '&days=60', { cache: 'no-store' });
        const j = await r.json();
        if (!j || !j.ok) throw new Error((j && j.error) || 'gmail_list_failed');
        const items = j.items || [];
        if (!items.length) { box.innerHTML = '<p class="hint-line">' + IMP_T('مفيش مرفقات CSV أو Excel في آخر ٦٠ يوم.', 'No CSV or Excel attachments in the last 60 days.') + '</p>'; return; }
        box.innerHTML = items.map((it) => `<button class="btn ghost block" style="margin:6px 0;text-align:start" data-act="impGmailGet" data-id="${esc(it.msgId)}" data-name="${esc(it.name)}">
          <b>${esc(it.name)}</b><br><small>${esc(it.from || '')} · ${esc(new Date(Number(it.date || 0)).toLocaleDateString())}</small></button>`).join('');
    } catch (e) {
        box.innerHTML = '<p class="hint-line">' + esc((e && e.message) || 'error') + '</p>';
    }
}
async function impGmailGet(msgId, name) {
    const gw = gwGet('crm.gateway'), key = gwGet('crm.gateway.key');
    const box = $('#impMail');
    if (!gw || !key) return;
    box.innerHTML = '<p class="hint-line">' + IMP_T('بينزّل المرفق…', 'Downloading the attachment…') + '</p>';
    try {
        const r = await fetch(gw + '?action=gmail.get&key=' + encodeURIComponent(key) + '&msgId=' + encodeURIComponent(msgId) + '&name=' + encodeURIComponent(name), { cache: 'no-store' });
        const j = await r.json();
        if (!j || !j.ok) throw new Error((j && j.error) || 'gmail_get_failed');
        const bin = atob(String(j.b64 || ''));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const lower = String(name || j.name || '').toLowerCase();
        const rows = (lower.endsWith('.csv') || lower.endsWith('.txt'))
            ? impParseCsv(new TextDecoder('utf-8').decode(bytes))
            : await impReadXlsx(new Blob([bytes]));
        if (!rows.length) { box.innerHTML = '<p class="hint-line">' + IMP_T('الملف فاضي.', 'The file is empty.') + '</p>'; return; }
        IMP.rows = rows;
        IMP.headers = rows[0].map((h) => String(h || '').trim());
        IMP.fileName = name || j.name || 'gmail';
        IMP.map = impGuessMap(IMP.headers);
        box.innerHTML = '<p class="hint-line">' + esc(IMP.fileName) + '</p>';
        impRender();
    } catch (e) {
        box.innerHTML = '<p class="hint-line">' + esc((e && e.message) || 'error') + '</p>';
    }
}
function impSheetId_(url) {
    const m = String(url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    return m ? m[1] : '';
}
async function impFromSheet() {
    const box = $('#impOut');
    const inp = $('#impSheetUrl');
    const url = inp ? inp.value.trim() : '';
    const id = impSheetId_(url);
    let gw = '';
    try { gw = localStorage.getItem('crm.gateway') || ''; } catch (e) { gw = ''; }
    let gkey = '';
    try { gkey = localStorage.getItem('crm.gateway.key') || ''; } catch (e) { gkey = ''; }
    if (!gw) { box.innerHTML = '<p class="hint-line">' + IMP_T('مفيش بوابة مربوطة', 'No gateway configured') + '</p>'; return; }
    if (!id) { box.innerHTML = '<p class="hint-line">' + IMP_T('اللينك مش لينك شيت صحيح', 'That is not a Google Sheet link') + '</p>'; return; }
    box.innerHTML = '<p class="hint-line">' + IMP_T('بيقرا الشيت…', 'Reading the sheet…') + '</p>';
    try {
        const r = await fetch(gw + '?action=import.sheet&id=' + encodeURIComponent(id) + '&key=' + encodeURIComponent(gkey), { cache: 'no-store' });
        const j = await r.json();
        if (!j || !j.ok) throw new Error((j && j.error) || 'gateway_error');
        const rows = impParseCsv(j.csv);
        if (!rows.length) { box.innerHTML = '<p class="hint-line">' + IMP_T('الشيت فاضي.', 'The sheet is empty.') + '</p>'; return; }
        IMP.rows = rows;
        IMP.headers = rows[0].map((h) => String(h || '').trim());
        IMP.fileName = (j.title || 'sheet') + ' · ' + (j.tab || '');
        IMP.map = impGuessMap(IMP.headers);
        impRender();
    } catch (e) {
        box.innerHTML = '<p class="hint-line">' + esc(IMP_T('مقدرتش أقرا الشيت', 'Could not read the sheet')) + ': ' + esc((e && e.message) || '') + '</p>';
    }
}

async function impDo() {
    if (IMP.busy) return;
    const a = impAnalyze();
    if (!a.ok.length) { toast(IMP_T('مفيش صفوف صالحة', 'No valid rows')); return; }
    IMP.busy = true;
    if (a.ok.length >= 20) {
        const gw = gwGet('crm.gateway'), key = gwGet('crm.gateway.key');
        if (gw && key) {
            try { await fetch(gw + '?action=backup.now&key=' + encodeURIComponent(key) + '&tag=pre-import', { cache: 'no-store' }); } catch (e) {}
        }
    }
    const t0 = Date.now();
    let done = 0;
    for (const r of a.ok) {
        const g = (k) => (IMP.map[k] != null ? String(r.raw[IMP.map[k]] == null ? '' : r.raw[IMP.map[k]]).trim() : '');
        const obj = {
            id: uid('cl'), name: r.name, phone: r.phone, areas: [], types: [],
            budgetFrom: '', budgetTo: '',
            project: g('project'), unitName: g('unit'), price: g('price') ? digitsOnly(g('price')) : '',
            source: g('source'), notes: g('notes'), stage: 'new', owner: g('owner') || S.me || '',
            nextFollowUp: impNormDate(g('nextFollowUp')),
            assignedAt: Date.now(), createdAt: Date.now(), updatedAt: Date.now(), interests: []
        };
        try { await DB.put('clients', obj); S.data.clients.push(obj); done++; } catch (e) {}
    }
    IMP.busy = false;
    afterChange();
    render();
    closeSheet();
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    openSheet(IMP_T('نتيجة الاستيراد', 'Import result'), `
      <div class="rows">
        <div class="row"><span class="lab">${IMP_T('اتضاف', 'Added')}</span><span class="val">${done}</span></div>
        <div class="row"><span class="lab">${IMP_T('مكرر', 'Duplicates')}</span><span class="val">${a.dup.length}</span></div>
        <div class="row"><span class="lab">${IMP_T('مرفوض', 'Rejected')}</span><span class="val">${a.bad.length}</span></div>
        <div class="row"><span class="lab">${IMP_T('الوقت', 'Time')}</span><span class="val">${secs} ${IMP_T('ثانية', 's')}</span></div>
      </div>
      <p class="hint-line">${IMP_T('الملف', 'File')}: ${esc(IMP.fileName)}</p>
      ${unassignedList().length ? `<div class="verdict warn" style="margin-top:10px">
        <div class="verdict-head"><span class="verdict-title">${I18N.isEn() ? unassignedList().length + ' leads have no owner' : unassignedList().length + ' ليد من غير مسؤول'}</span></div>
        <p>${I18N.isEn() ? 'They will not appear for any seller until you distribute them.' : 'مش هيظهروا لأي بياع لحد ما توزعهم.'}</p>
        <button class="btn primary block" style="margin-top:8px" data-act="assignSheet">${I18N.isEn() ? 'Distribute now' : 'وزّعهم دلوقتي'}</button>
      </div>` : ''}`);
}

const unassignedList = () => activeClients().filter((c) => !String(c.owner || '').trim());
const sellersList = () => liveTeam().filter((m) => m.role === 'seller');
function assignSheet() {
    if (myRole() !== 'lead') { toast(I18N.isEn() ? 'Team lead only' : 'التيم ليدر بس'); return; }
    const list = unassignedList();
    const sellers = sellersList();
    openSheet(I18N.isEn() ? 'Distribute leads' : 'توزيع الليدز', `
      ${list.length ? `<p class="hint-line">${I18N.isEn() ? 'Pick the leads, then the seller.' : 'اختار الليدز، وبعدين البياع.'}</p>
      <div class="rows">${list.slice(0, 60).map((c) => `<label class="row" style="display:flex;gap:8px;align-items:center">
        <input type="checkbox" class="asg" value="${esc(c.id)}" checked />
        <span class="lab" style="flex:1">${esc(c.name)} <small>${esc(c.phone || '')}</small></span>
        <span class="val">${esc(c.source || '')}</span></label>`).join('')}</div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Seller' : 'البياع'}</label>
        <span class="input-wrap"><select class="sel" id="asg_owner">${sellers.length ? sellers.map((m) => `<option value="${esc(m.name)}">${esc(m.name)}</option>`).join('') : `<option value="">${I18N.isEn() ? 'No sellers yet' : 'مفيش بياعين مسجلين'}</option>`}</select></span></div>
      <button class="btn primary block" data-act="assignDo">${I18N.isEn() ? 'Distribute' : 'وزّع'}</button>`
      : `<p class="hint-line">${I18N.isEn() ? 'Every lead has an owner.' : 'كل الليدز ليها مسؤول.'}</p>`}`);
    sheetReopen(() => assignSheet());
}
async function assignDo() {
    if (myRole() !== 'lead') return;
    const owner = (($('#asg_owner') || {}).value || '').trim();
    if (!owner) { toast(I18N.isEn() ? 'Pick a seller first' : 'اختار بياع الأول'); return; }
    const ids = [...document.querySelectorAll('.asg')].filter((x) => x.checked).map((x) => x.value);
    let n = 0;
    for (const id of ids) {
        const c = S.data.clients.find((x) => x.id === id);
        if (!c) continue;
        c.owner = owner;
        c.assignedAt = Date.now();
        c.updatedAt = Date.now();
        c.fieldTimes = Object.assign({}, c.fieldTimes || {}, { owner: Date.now() });
        await DB.put('clients', c);
        n++;
    }
    toast(I18N.isEn() ? n + ' leads assigned to ' + owner : 'اتوزع ' + n + ' ليد على ' + owner);
    if (n) pushNotify_(owner, 'ليدز جديدة عليك', (n === 1 ? 'ليد جديد اتوزّع عليك' : n + ' ليد اتوزّعوا عليك'), '');
    syncNow({ quiet: true });
    closeSheet();
    render();
}

/* ── إشعارات التشغيل (OneSignal) ───────────────────────────────────────
   الإرسال بيتم من البوابة، مفتاح OneSignal مش موجود هنا خالص. */
window.__crmNotify = true;
let osIdent = '';
function pushNotify_(externalId, title, body) {
    try {
        const gw = gwGet('crm.gateway'), key = gwGet('crm.gateway.key');
        if (!gw || !key || !externalId) return;
        const p = new URLSearchParams({ action: 'push.send', key: key, title: title, body: body, external_id: externalId, url: 'https://sbarogaak-ctrl.github.io/consultant-calc/crm/' });
        fetch(gw + '?' + p.toString(), { method: 'GET' }).catch(function () {});
    } catch (e) {}
}
function osIdentify_() {
    try {
        if (!S.me || osIdent === S.me) return;
        osIdent = S.me;
        const me = S.me, role = myRole() || 'seller';
        const go = function (OneSignal) {
            try { OneSignal.login(me); OneSignal.User.addTags({ role: role, name: me }); } catch (e) {}
        };
        if (window.OneSignal && window.OneSignal.login) go(window.OneSignal);
        else if (window.OneSignalDeferred) window.OneSignalDeferred.push(go);
    } catch (e) {}
}

function clientsHTML() {
    const q = S.ui.q.trim();
    const stage = S.ui.stage;
    const fSrc = S.ui.fSrc || 'all';
    const fArea = S.ui.fArea || 'all';
    const srcList = Array.from(new Set(S.data.clients.map((c) => String(c.source || '').trim()).filter(Boolean)));
    const areaList = Array.from(new Set(S.data.clients.reduce((a, c) => a.concat(c.areas || []), [])));
    const rows = S.data.clients
        .filter((c) => canSee(c))
        .filter((c) => (stage === 'archived' ? !!c.archivedAt : !c.archivedAt))
        .filter((c) => (stage === 'all' || stage === 'archived' || c.stage === stage))
        .filter((c) => fSrc === 'all' || String(c.source || '').trim() === fSrc)
        .filter((c) => fArea === 'all' || (c.areas || []).indexOf(fArea) > -1)
        .filter((c) => !S.ui.lateOnly || isLate(c))
        .filter((c) => !S.ui.dueOnly || (c.nextFollowUp && c.nextFollowUp <= todayISO()))
        .filter((c) => !S.ui.assignOnly || !String(c.owner || '').trim())
        .filter((c) => !q || norm(c.name || '').includes(norm(q)) || phoneMatch(c.phone, q) || (c.areas || []).some((a) => norm(a).includes(norm(q))))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));

    return `
    <div class="screen-head">
      <h1 class="screen-title">العملاء</h1>
      <p class="screen-sub">${!S.data.clients.length ? 'مفيش عملاء لسه' : `${pl(activeClients().length, 'عميل واحد', 'عميلين', 'عملاء', 'عميل')}${archivedCount() ? ` · ${pl(archivedCount(), 'واحد مؤرشف', 'اتنين مؤرشفين', 'مؤرشفين', 'مؤرشف')}` : ''} · ${pl(rows.length, 'واحد ظاهر', 'اتنين ظاهرين', 'ظاهرين', 'ظاهر', 'ظاهر')}`}</p>
    </div>
    <div class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <input id="clientSearch" type="search" placeholder="اسم، موبايل، أو منطقة" value="${esc(S.ui.q)}" autocomplete="off" />
    </div>
    <div class="filters">
      <button class="f" data-stage="all" aria-pressed="${stage === 'all'}">الكل</button>
      ${STAGES.map((s) => `<button class="f" data-stage="${s.id}" aria-pressed="${stage === s.id}">${s.label}</button>`).join('')}
      <button class="f" data-stage="archived" aria-pressed="${stage === 'archived'}">مؤرشف</button>
      <button class="f" data-late="1" aria-pressed="${S.ui.lateOnly ? 'true' : 'false'}">${I18N.isEn() ? 'Late' : 'متأخر'} · ${lateList().length}</button>
      <button class="f" data-due="1" aria-pressed="${S.ui.dueOnly ? 'true' : 'false'}">${I18N.isEn() ? 'Due today' : 'فولو أب النهاردة'} · ${dueClients('today').length}</button>
      ${myRole() === 'lead' ? `<button class="f" data-unassigned="1" aria-pressed="${S.ui.assignOnly ? 'true' : 'false'}">${I18N.isEn() ? 'Needs owner' : 'محتاج توزيع'} · ${unassignedList().length}</button>` : ''}
    </div>
    ${srcList.length ? `<div class="filters">
      <button class="f" data-fsrc="all" aria-pressed="${fSrc === 'all'}">كل المصادر</button>
      ${srcList.map((x) => `<button class="f" data-fsrc="${esc(x)}" aria-pressed="${fSrc === x}">${esc(x)}</button>`).join('')}
    </div>` : ''}
    ${areaList.length ? `<div class="filters">
      <button class="f" data-farea="all" aria-pressed="${fArea === 'all'}">كل المناطق</button>
      ${areaList.map((x) => `<button class="f" data-farea="${esc(x)}" aria-pressed="${fArea === x}">${esc(x)}</button>`).join('')}
    </div>` : ''}
    ${rows.length ? `<section class="card"><div class="list">${rows.map(clientRow).join('')}</div></section>`
        : (S.data.clients.length
            ? (S.ui.dueOnly
                ? `<div class="empty">مفيش عملاء ميعاد متابعتهم النهاردة أو أقدم.<br>دوس «فولو أب النهاردة» تاني تشوف الكل.</div>`
                : `<div class="empty">مفيش عملاء بالفلتر ده.<br>جرّب «الكل» أو غيّر البحث.</div>`)
            : `<div class="empty">مفيش عملاء لسه.<br>ابدأ بزرار «عميل جديد» تحت.</div>`)}
    ${myRole() === 'lead' && unassignedList().length ? `<div class="actions" style="margin:10px 16px 0"><button class="btn ghost block" data-act="assignSheet">توزيع الليدز من غير مسؤول (${unassignedList().length})</button></div>` : ''}
    ${canEdit() ? `<button class="fab" data-act="newClient"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 5v14M5 12h14"/></svg>${I18N.isEn() ? 'New client' : 'عميل جديد'}</button>` : ''}`;
}

function clientRow(c) {
    const budget = budgetText(c);
    const areas = (c.areas || []).join(' · ') || 'من غير مناطق';
    const due = isLate(c) ? `<span class="chip bad">${I18N.isEn() ? 'Late' : 'متأخر'}</span>`
        : (c.nextFollowUp ? '' : `<span class="chip neutral">${I18N.isEn() ? 'No follow-up' : 'بدون متابعة'}</span>`);
    const sent = c.lastOffer ? `<span class="chip ok">اتبعتله عرض</span>` : '';
    const arch = c.archivedAt ? `<span class="chip warn">مؤرشف</span>` : '';
    const needOwner = (myRole() === 'lead' && !String(c.owner || '').trim() && !c.archivedAt) ? `<span class="chip bad">${I18N.isEn() ? 'Needs owner' : 'محتاج توزيع'}</span>` : '';
    return `<button class="li" data-act="openClient" data-id="${c.id}">
      <span class="li-main">
        <span class="li-top"><span class="li-name">${esc(c.name)}</span>${stageChip(c.stage)}${needOwner}${due}${sent}${arch}</span>
        <span class="li-sub">${esc(c.phone || 'من غير رقم')} · ${esc(budget)}</span>
        <span class="li-sub">${esc(areas)}</span>
      </span>
      <span class="li-side">‹</span>
    </button>`;
}

const chipSelect = (name, options, selected, labelFn) => `
    <div class="chips-row" data-multi="${name}">
      ${options.map((o) => {
        const v = typeof o === 'string' ? o : o.id;
        const t = typeof o === 'string' ? o : o.label;
        const on = (selected || []).includes(v);
        return `<button type="button" class="chip btn ${on ? 'ok' : 'neutral'}" data-pick="${name}" data-v="${esc(v)}" aria-pressed="${on}">${esc(t)}</button>`;
      }).join('')}
    </div>`;

function clientFormHTML(c) {
    const isNew = !c.id;
    return `
    <div class="field">
      <div class="field-top"><span class="field-label">الاسم</span></div>
      <span class="input-wrap"><input class="num txt-ar" id="f_name" type="text" value="${esc(c.name || '')}" placeholder="اسم العميل" autocomplete="off"></span>
    </div>
    <div class="field">
      <div class="field-top"><span class="field-label">الموبايل</span></div>
      <span class="input-wrap"><input class="num" id="f_phone" type="tel" inputmode="tel" value="${esc(c.phone || '')}" placeholder="010xxxxxxxx" autocomplete="off"></span>
    </div>
    <div class="field-grid">
      <div class="field"><div class="field-top"><span class="field-label">الميزانية من</span></div>
        <span class="input-wrap"><input class="num" id="f_budgetFrom" type="text" inputmode="decimal" value="${esc(c.budgetFrom || '')}" placeholder="0"><span class="suffix">ج.م</span></span></div>
      <div class="field"><div class="field-top"><span class="field-label">الميزانية إلى</span></div>
        <span class="input-wrap"><input class="num" id="f_budgetTo" type="text" inputmode="decimal" value="${esc(c.budgetTo || '')}" placeholder="0"><span class="suffix">ج.م</span></span></div>
    </div>
    <div class="field">
      <div class="field-top"><span class="field-label">المناطق</span></div>
      ${chipSelect('areas', AREAS, c.areas)}
    </div>
    <div class="field">
      <div class="field-top"><span class="field-label">النوع المطلوب</span></div>
      ${chipSelect('types', TYPES, c.types)}
    </div>
    <div class="field">
      <div class="field-top"><span class="field-label">الغرض</span></div>
      <div class="seg">${PURPOSES.map((p) => `<button type="button" data-seg="purpose" data-v="${p}" aria-pressed="${(c.purpose || 'سكني') === p}">${p}</button>`).join('')}</div>
    </div>
    <div class="field">
      <div class="field-top"><span class="field-label">طريقة الدفع</span></div>
      <div class="seg">${PAY_METHODS.map((p) => `<button type="button" data-seg="payMethod" data-v="${p}" aria-pressed="${(c.payMethod || 'تقسيط') === p}">${p}</button>`).join('')}</div>
    </div>
    <div class="field-grid">
      <div class="field"><div class="field-top"><span class="field-label">المرحلة</span></div>
        <span class="input-wrap"><select class="sel" id="f_stage">${STAGES.map((s) => `<option value="${s.id}" ${(c.stage || 'new') === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}</select></span></div>
      <div class="field"><div class="field-top"><span class="field-label">متابعة في</span></div>
        <span class="input-wrap"><input class="date" id="f_nextFollowUp" type="date" value="${esc(c.nextFollowUp || '')}"></span></div>
    </div>
    <div class="field"><div class="field-top"><span class="field-label">سنة الاستلام المطلوبة <span class="opt">اختياري</span></span></div>
      <span class="input-wrap"><input class="num" id="f_deliveryBy" type="number" min="2024" max="2040" value="${esc(c.deliveryBy || '')}" placeholder="2027"></span></div>
    <div class="field"><div class="field-top"><span class="field-label">ملاحظات</span></div>
      <textarea class="txt" id="f_notes" placeholder="أي حاجة تخص العميل">${esc(c.notes || '')}</textarea></div>
    <p class="err-line" id="formErr" hidden></p>
    <div class="actions" style="margin:10px 0 0">
      <button class="btn primary" data-act="saveClient" data-id="${c.id || ''}">${isNew ? 'أضف العميل' : 'احفظ التعديل'}</button>
      <button class="btn ghost" data-act="closeSheet">إلغاء</button>
    </div>
    ${isNew ? '' : `<button class="btn danger block" style="margin-top:9px" data-act="deleteClient" data-id="${c.id}">امسح العميل</button>`}`;
}

function openClientForm(id) {
    const c = id ? S.data.clients.find((x) => x.id === id) || {} : { stage: 'new', purpose: 'سكني', payMethod: 'تقسيط' };
    openSheet(id ? 'تعديل عميل' : 'عميل جديد', clientFormHTML(c));
    sheetReopen(() => openClientForm(id));
    bindPicks();
}

function bindPicks() {
    $$('[data-pick]').forEach((b) => {
        b.addEventListener('click', () => {
            const on = b.getAttribute('aria-pressed') === 'true';
            b.setAttribute('aria-pressed', String(!on));
            b.className = 'chip btn ' + (!on ? 'ok' : 'neutral');
        });
    });
}

function pickedValues(name) {
    return $$(`[data-pick="${name}"]`).filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.v);
}
function segValue(name, fallback) {
    const on = $(`[data-seg="${name}"][aria-pressed="true"]`);
    return on ? on.dataset.v : fallback;
}

function draftFromForm() {
    return {
        name: (($('#f_name') || {}).value || '').trim(),
        phone: (($('#f_phone') || {}).value || '').trim(),
        budgetFrom: num(($('#f_budgetFrom') || {}).value) || '',
        budgetTo: num(($('#f_budgetTo') || {}).value) || '',
        areas: pickedValues('areas'),
        types: pickedValues('types'),
        purpose: segValue('purpose', 'سكني'),
        payMethod: segValue('payMethod', 'تقسيط'),
        stage: ($('#f_stage') || {}).value || 'new',
        nextFollowUp: ($('#f_nextFollowUp') || {}).value || '',
        deliveryBy: num(($('#f_deliveryBy') || {}).value) || '',
        notes: ($('#f_notes') || {}).value || ''
    };
}

function rawVal(id) { const el = $('#' + id); return el ? String(el.value || '').trim() : ''; }
function looksNumeric(str) { return !/[^\d.,\-\s\u066B\u066C\u060C\u0660-\u0669\u06F0-\u06F9]/.test(String(str || '')); }

let savingNow = false;

/* دوسة تانية على الحفظ وهو بيحفظ ماتعملش عميل تاني */
function lockSaveButton(act, label) {
    const btn = document.querySelector(`[data-act="${act}"]`);
    if (!btn) return null;
    btn.disabled = true;
    btn.dataset.label = btn.textContent;
    btn.textContent = label || 'بيتحفظ…';
    return btn;
}

function unlockSaveButton(btn) {
    if (!btn || !document.contains(btn)) return;
    btn.disabled = false;
    btn.textContent = btn.dataset.label || 'احفظ';
}

async function saveClient(id, force) {
    if (savingNow) return;
    savingNow = true;
    const saveBtn = lockSaveButton('saveClient');
    try {
        await saveClientInner(id, force);
    } finally {
        savingNow = false;
        unlockSaveButton(saveBtn);
    }
}

async function saveClientInner(id, force) {
    const d = draftFromForm();
    const err = $('#formErr');
    const fail = (msg) => { err.hidden = false; err.textContent = msg; };
    if (!d.name) { fail('الاسم مطلوب.'); return; }
    const phoneRaw = rawVal('f_phone');
    if (phoneRaw && !looksNumeric(phoneRaw.replace(/[+\-()]/g, ''))) { fail('الموبايل فيه حروف — اكتب أرقام بس.'); return; }
    if (phoneRaw && digitsOnly(phoneRaw).length < 8) { fail('رقم الموبايل قصير — 8 أرقام على الأقل.'); return; }
    if (d.phone) d.phone = digitsOnly(d.phone);
    for (const [id, label] of [['f_budgetFrom', 'الميزانية من'], ['f_budgetTo', 'الميزانية إلى'], ['f_deliveryBy', 'سنة الاستلام']]) {
        const raw = rawVal(id);
        if (raw && !looksNumeric(raw)) { fail(`${label}: اكتب أرقام بس من غير حروف.`); return; }
        if (raw && num(raw) < 0) { fail(`${label}: الرقم مينفعش يكون سالب.`); return; }
    }
    if (d.budgetFrom && d.budgetTo && Number(d.budgetFrom) > Number(d.budgetTo)) { fail('الميزانية من أكبر من الميزانية إلى.'); return; }

    // the same phone number is the same person: never a second card
    if (!id && !force) {
        const dup = findByPhone(d.phone);
        if (dup) { openDuplicateSheet(dup, d); return; }
    }

    const prev = S.data.clients.find((x) => x.id === id) || null;
    const obj = Object.assign({}, prev || {}, d, {
        id: id || uid('cl'),
        createdAt: prev ? prev.createdAt : Date.now(),
        updatedAt: Date.now()
    });
    const CF = ['name','phone','project','unitName','price','source','owner','stage','nextFollowUp','notes'];
    obj.fieldTimes = Object.assign({}, (prev && prev.fieldTimes) || {});
    const nowTs = Date.now();
    for (const f of CF) {
        const before = prev ? String(prev[f] == null ? '' : prev[f]) : '';
        const after = String(obj[f] == null ? '' : obj[f]);
        if (!prev || before !== after) obj.fieldTimes[f] = nowTs;
    }
    if (prev) pushInterest(obj, d);
    else obj.interests = [{ at: Date.now(), areas: d.areas, types: d.types, purpose: d.purpose, payMethod: d.payMethod, budgetFrom: d.budgetFrom, budgetTo: d.budgetTo }];

    await DB.put('clients', obj);
    const i = S.data.clients.findIndex((x) => x.id === obj.id);
    if (i >= 0) S.data.clients[i] = obj; else S.data.clients.push(obj);
    afterChange();
    closeSheet();
    render();
    toast(id ? 'اتحفظ التعديل' : 'العميل اتضاف');
}

function clientDetailHTML(c) {
    const acts = S.data.activities.filter((a) => a.clientId === c.id).sort((a, b) => b.ts - a.ts);
    const hist = Array.isArray(c.interests) ? c.interests.slice(0, -1).reverse() : [];
    const budget = budgetText(c);
    const archiveBox = c.archivedAt ? `<div class="verdict warn">
        <div class="verdict-head"><span class="verdict-title">مؤرشف — ${esc(c.archiveReason || 'مش مهتم دلوقتي')}</span></div>
        <p>اتأرشف ${esc(fmtDate(isoOf(c.archivedAt)))} · ${c.returnAt ? `ميعاد الرجوع ${esc(fmtDate(c.returnAt))}` : 'مفيش ميعاد رجوع'}</p>
      </div>` : '';

    return `
    ${archiveBox}
    <div class="rows">
      <div class="row"><span class="lab">الموبايل</span><span class="val ltr">${esc(c.phone || '—')}</span></div>
      <div class="row"><span class="lab">الميزانية</span><span class="val money">${budget}</span></div>
      <div class="row"><span class="lab">المناطق</span><span class="val">${esc((c.areas || []).join(' · ') || '—')}</span></div>
      <div class="row"><span class="lab">النوع</span><span class="val">${esc((c.types || []).map(typeLabel).join(' · ') || '—')}</span></div>
      <div class="row"><span class="lab">الغرض</span><span class="val">${esc(c.purpose || '—')}</span></div>
      <div class="row"><span class="lab">طريقة الدفع</span><span class="val">${esc(c.payMethod || '—')}</span></div>
      <div class="row"><span class="lab">المرحلة</span><span class="val">${stageChip(c.stage)}</span></div>
      <div class="row"><span class="lab">متابعة في</span><span class="val">${esc(c.nextFollowUp ? fmtDate(c.nextFollowUp) : 'بدون متابعة')}</span></div>
      ${c.deliveryBy ? `<div class="row"><span class="lab">سنة الاستلام</span><span class="val">${esc(c.deliveryBy)}</span></div>` : ''}
      ${c.notes ? `<div class="row note-row"><span class="lab">ملاحظات</span><span class="val">${esc(c.notes)}</span></div>` : ''}
      ${hist.length ? hist.map((h) => `<div class="row"><span class="lab">اهتمام قديم <small>${esc(fmtDate(isoOf(h.at)))}</small></span><span class="val">${esc((h.areas || []).join(' · ') || '—')}${h.types && h.types.length ? ' · ' + esc(h.types.map(typeLabel).join(' · ')) : ''}</span></div>`).join('') : ''}
      ${c.lastOffer ? `<div class="row"><span class="lab">آخر عرض اتبعت</span><span class="val">${esc(c.lastOffer.unitName)} · ${money(c.lastOffer.price)} ج.م</span></div>
      <div class="row"><span class="lab">تاريخ العرض</span><span class="val">${esc(fmtDateTime(c.lastOffer.at))}</span></div>` : ''}
    </div>
    <div class="actions three" style="margin:12px 0 0">
      ${c.phone ? `<button class="btn ghost" data-act="waClient" data-id="${c.id}">واتساب</button>
      <button class="btn ghost" data-act="callClient" data-id="${c.id}">اتصال</button>
      <button class="btn ghost" data-act="msgClient" data-id="${c.id}">رسالة</button>` : ''}
      <button class="btn gold" data-act="calcClient" data-id="${c.id}">حاسبة</button>
      <button class="btn ghost" data-act="matchClient" data-id="${c.id}">مطابقة</button>
      <button class="btn ghost" data-act="editClient" data-id="${c.id}">تعديل</button>
    </div>
    ${c.phone ? '' : '<p class="note">مفيش رقم مسجل، فمفيش واتساب ولا اتصال. ضيفه من «تعديل».</p>'}
    ${c.archivedAt
        ? `<button class="btn primary block" style="margin-top:9px" data-act="unarchiveClient" data-id="${c.id}">رجّعه للاهتمام</button>`
        : `<button class="btn primary block" style="margin-top:9px" data-act="offerClient" data-id="${c.id}">عرض للعميل — يتبعت واتساب</button>
           <button class="btn ghost block" style="margin-top:8px" data-act="archiveClient" data-id="${c.id}">مش مهتم دلوقتي — أرشفه</button>`}
    ${c.archivedAt ? '' : `<button class="btn ghost block" style="margin-top:8px" data-act="touchClient" data-id="${c.id}">تم التواصل النهاردة</button>`}

    <div class="card-head" style="margin:16px 0 2px"><h3 class="card-title">سجل النشاط</h3><span class="card-hint">${pl(acts.length, 'صف واحد', 'صفين', 'صفوف', 'صف', 'صفوف')}</span></div>
    ${acts.length ? `<div class="list">${acts.map(activityRowHTML).join('')}</div>` : `<p class="hint-line">مفيش نشاط مسجل لسه.</p>`}`;
}

function openClient(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c) return;
    try {
        openSheet(c.name, clientDetailHTML(c));
        sheetReopen(() => openClient(id));
    } catch (err) {
        openBrokenCard('العميل', c.name, err, () => openClient(id));
    }
}

/* كارت بمعلومات مكسورة: بنقول للمستخدم بإيه ونعرض عليه الإصلاح بدل ما الزر يبقى ميت */
function openBrokenCard(kind, name, err, reopen) {
    S.ui.repairOpen = typeof reopen === 'function' ? reopen : null;
    const detail = String((err && (err.message || err)) || '').slice(0, 160);
    openSheet(`${kind} بمعلومات ناقصة`, `
      <div class="empty" style="margin:0">بيانات «${esc(name || 'من غير اسم')}» فيها خانة بشكل غلط، فمقدرتش أعرضها.</div>
      <p class="note">باقي البيانات زي ما هي. دوسة «صلّح البيانات» بترجّع الخانة لشكلها من غير ما تمسح حاجة.</p>
      ${detail ? `<details class="tech"><summary>تفاصيل تقنية</summary><code>${esc(detail)}</code></details>` : ''}
      <button class="btn primary block" style="margin-top:10px" data-act="repairData">صلّح البيانات</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="closeSheet">إلغاء</button>`);
    sheetReopen(() => openBrokenCard(kind, name, err, reopen));
}

function activityRowHTML(a) {
    const c = S.data.clients.find((x) => x.id === a.clientId);
    return `<div class="li" style="cursor:default">
      <span class="li-main">
        <span class="li-top"><span class="chip ok plain">${esc(a.type || 'ملاحظة')}</span>${c ? `<span class="li-name">${esc(c.name)}</span>` : ''}</span>
        <span class="li-sub">${esc(fmtDateTime(a.ts))}</span>
        ${a.result ? `<span class="li-sub">النتيجة: ${esc(a.result)}</span>` : ''}
        ${a.nextStep ? `<span class="li-sub">الخطوة الجاية: ${esc(a.nextStep)}</span>` : ''}
      </span>
    </div>`;
}

function openTouchForm(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    openSheet('تم التواصل النهاردة', `
      <p class="hint-line">${esc(c.name)} · بيتسجل صف في سجل النشاط، والمتابعة بتتأجل 3 أيام.</p>
      <div class="field"><div class="field-top"><span class="field-label">نوع التواصل</span></div>
        <div class="seg">${TOUCH_TYPES.map((t, i) => `<button type="button" data-seg="touchType" data-v="${t}" aria-pressed="${i === 0}">${t}</button>`).join('')}</div>
      </div>
      <div class="field"><div class="field-top"><span class="field-label">النتيجة</span></div>
        <span class="input-wrap"><input class="num txt-ar" id="t_result" type="text" placeholder="مثال: طلب يشوف أمورادا" autocomplete="off"></span></div>
      <div class="field"><div class="field-top"><span class="field-label">الخطوة الجاية</span></div>
        <span class="input-wrap"><input class="num txt-ar" id="t_next" type="text" placeholder="مثال: أبعت 3 وحدات" autocomplete="off"></span></div>
      <div class="toggle-row"><span class="t-label">أجّل المتابعة 3 أيام</span>
        <button type="button" class="switch" id="t_postpone" role="switch" aria-checked="true" aria-label="أجّل المتابعة"></button></div>
      <div class="actions" style="margin:10px 0 0">
        <button class="btn primary" data-act="saveTouch" data-id="${clientId}">سجّل</button>
        <button class="btn ghost" data-act="closeSheet">إلغاء</button>
      </div>`);
    sheetReopen(() => openTouchForm(clientId));
    bindPicks();
    const sw = $('#t_postpone');
    sw.addEventListener('click', () => sw.setAttribute('aria-checked', String(sw.getAttribute('aria-checked') !== 'true')));
}

async function saveTouch(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    const postpone = $('#t_postpone').getAttribute('aria-checked') === 'true';
    const row = {
        id: uid('ac'), clientId, type: segValue('touchType', 'واتساب'),
        ts: Date.now(),
        date: todayISO(),
        result: (($('#t_result') || {}).value || '').trim(),
        nextStep: (($('#t_next') || {}).value || '').trim()
    };
    await DB.put('activities', row);
    S.data.activities.push(row);
    if (postpone) {
        c.nextFollowUp = addDays(todayISO(), 3);
        if (c.stage === 'new') c.stage = 'contacted';
        c.updatedAt = Date.now();
        await DB.put('clients', c);
    }
    afterChange();
    closeSheet();
    render();
    openClient(clientId);
    toast(postpone ? 'اتسجل، والمتابعة اتأجلت 3 أيام' : 'اتسجل في سجل النشاط');
}

function waNumber(phone) {
    let d = String(phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('0')) d = '20' + d.slice(1);
    return d;
}

function templateText(c) {
    const areas = (c.areas || []).join(' أو ');
    const types = (c.types || []).map(typeLabel).join(' أو ');
    const budget = c.budgetTo ? `حوالي ${money(c.budgetTo)} جنيه` : '';
    const lines = [`أهلاً ${c.name}، معاك محمود من The Consultant.`];
    if (types || areas) lines.push(`شوفت إنك بتدور على ${types || 'وحدة'} في ${areas || 'منطقة تحبها'}${budget ? ' بميزانية ' + budget : ''}.`);
    lines.push('عندي كام اختيار قريب من اللي طلبته، تحب أبعتلك التفاصيل والأسعار؟');
    return lines.join('\n');
}

/* ---------- units ---------- */
/* العرض بيستبعد الوحدات الناقصة/غير المنطقية — الصفوف نفسها بتفضل في الشيت */
function unitVisible(u) {
    const area = String(u.area || '').trim();
    const price = Number(u.price || 0);
    const space = Number(u.space || 0);
    const name = String(u.project || '').trim();
    if (!area || !name) return false;
    if (/Sheet1|conflict/i.test(name)) return false;
    if (!(price > 0)) return false;
    if (price < 100000) return false;
    /* المساحة جزء من شرط الوضوح: وحدة من غير م² متتعرضش (الصف بيفضل في الشيت) */
    if (!(space > 0)) return false;
    if (price / space < 10000) return false;
    return true;
}

function unitsHTML() {
    const q = S.ui.unitQ.trim();
    const st = S.ui.unitStatus;
    const uArea = S.ui.uArea || 'all';
    const areaKey = (u) => String(u.area || '').trim();
    /* الأعداد جنب كل منطقة بتتحسب بعد الفلاتر التانية (الحالة والبحث) */
    const shown = S.data.units.filter(unitVisible);
    const stMatch = (u) => st === 'all' || (st === 'reserved_closed' ? (u.status === 'محجوز' || u.status === 'مباع') : u.status === st);
    const base = shown
        .filter(stMatch)
        .filter((u) => !q || [u.project, u.developer, u.area].some((v) => String(v || '').includes(q)));
    const counts = {};
    base.forEach((u) => { const k = areaKey(u) || '__none__'; counts[k] = (counts[k] || 0) + 1; });
    const uAreas = Array.from(new Set(shown.map(areaKey).filter(Boolean)))
        .sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
    const noneCount = counts['__none__'] || 0;
    const rows = base
        .filter((u) => uArea === 'all' || (uArea === '__none__' ? !areaKey(u) : areaKey(u) === uArea))
        .sort((a, b) => Number(a.price || 0) - Number(b.price || 0));

    return `
    <div class="screen-head">
      <h1 class="screen-title">الوحدات</h1>
      <p class="screen-sub">${pl(shown.length, 'وحدة واحدة', 'وحدتين', 'وحدات', 'وحدة', 'وحدات')} · ${pl(rows.length, 'واحدة ظاهرة', 'اتنين ظاهرين', 'ظاهرين', 'ظاهر', 'ظاهر')}</p>
    </div>
    <div class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <input id="unitSearch" type="search" placeholder="مشروع، مطور، أو منطقة" value="${esc(S.ui.unitQ)}" autocomplete="off" />
    </div>
    <div class="filters">
      <button class="f" data-ustatus="all" aria-pressed="${st === 'all'}">الكل</button>
      ${UNIT_STATUS.map((s) => `<button class="f" data-ustatus="${s}" aria-pressed="${st === s}">${s}</button>`).join('')}
      <button class="f" data-ustatus="reserved_closed" aria-pressed="${st === 'reserved_closed'}">${I18N.isEn() ? 'Reserved or sold' : 'محجوز أو مباع'} · ${shown.filter((u) => u.status === 'محجوز' || u.status === 'مباع').length}</button>
    </div>
    ${uAreas.length ? `<div class="filters">
      <button class="f" data-uarea="all" aria-pressed="${uArea === 'all'}">الكل · ${base.length}</button>
      ${uAreas.map((x) => `<button class="f" data-uarea="${esc(x)}" aria-pressed="${uArea === x}">${esc(x)} · ${counts[x] || 0}</button>`).join('')}
      ${noneCount ? `<button class="f" data-uarea="__none__" aria-pressed="${uArea === '__none__'}">غير محدد · ${noneCount}</button>` : ''}
    </div>` : ''}
    ${rows.length ? `<section class="card"><div class="list">${rows.map(unitRow).join('')}</div></section>`
        : (shown.length
            ? `<div class="empty">مفيش وحدات بالفلتر ده.<br>جرّب «الكل» أو غيّر البحث.</div>`
            : `<div class="empty">مفيش وحدات لسه.<br>ابدأ بزرار «وحدة جديدة» تحت.</div>`)}
    <button class="fab" data-act="newUnit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 5v14M5 12h14"/></svg>وحدة جديدة</button>`;
}

function unitRow(u) {
    return `<button class="li" data-act="openUnit" data-id="${u.id}">
      <span class="li-main">
        <span class="li-top"><span class="li-name">${esc(u.project)}</span>${statusChip(u.status)}</span>
        <span class="li-sub">${esc(u.developer || '—')} · ${esc(u.area || '—')} · ${u.type ? esc(typeLabel(u.type)) : '<span style="color:#C9A469">نوع غير محدد</span>'}</span>
        <span class="li-sub">${esc(u.space || '—')} م² · مقدم ${esc(u.down || '—')}% · ${esc(u.years || '—')} سنة · تسليم ${esc(u.deliveryYear || '—')}</span>
      </span>
      <span class="li-end">${Number(u.price) > 0 ? `<span class="li-num">${money(u.price)}</span><br><span class="li-sub">ج.م</span>` : `<span class="li-sub">السعر غير مسجل</span>`}</span>
    </button>`;
}

function unitFormHTML(u) {
    const isNew = !u.id;
    return `
    <div class="field"><div class="field-top"><span class="field-label">المشروع</span></div>
      <span class="input-wrap"><input class="num txt-ar" id="u_project" type="text" value="${esc(u.project || '')}" placeholder="اسم المشروع" autocomplete="off"></span></div>
    <div class="field"><div class="field-top"><span class="field-label">المطور</span></div>
      <span class="input-wrap"><input class="num txt-ar" id="u_developer" type="text" value="${esc(u.developer || '')}" placeholder="اسم المطور" autocomplete="off"></span></div>
    <div class="field-grid">
      <div class="field"><div class="field-top"><span class="field-label">المنطقة</span></div>
        <span class="input-wrap"><select class="sel" id="u_area">${AREAS.map((a) => `<option value="${a}" ${u.area === a ? 'selected' : ''}>${a}</option>`).join('')}</select></span></div>
      <div class="field"><div class="field-top"><span class="field-label">النوع</span></div>
        <span class="input-wrap"><select class="sel" id="u_type">${TYPES.map((t) => `<option value="${t.id}" ${u.type === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}</select></span></div>
    </div>
    <div class="field-grid">
      <div class="field"><div class="field-top"><span class="field-label">المساحة</span></div>
        <span class="input-wrap"><input class="num" id="u_space" type="number" min="0" value="${esc(u.space || '')}" placeholder="100"><span class="suffix">م²</span></span></div>
      <div class="field"><div class="field-top"><span class="field-label">سنة التسليم</span></div>
        <span class="input-wrap"><input class="num" id="u_deliveryYear" type="number" min="2024" max="2040" value="${esc(u.deliveryYear || '')}" placeholder="2027"></span></div>
    </div>
    <div class="field"><div class="field-top"><span class="field-label">السعر</span><span class="field-hint">اختياري — سيبه فاضي لو لسه مش متاح</span></div>
      <span class="input-wrap"><input class="num" id="u_price" type="text" inputmode="decimal" value="${esc(u.price || '')}" placeholder="3,000,000"><span class="suffix">ج.م</span></span></div>
    <div class="field"><div class="field-top"><span class="field-label">الأوفر برايس</span></div>
      <span class="input-wrap"><input class="num" id="u_overPrice" type="text" inputmode="decimal" value="${esc(u.overPrice || '')}" placeholder="0"><span class="suffix">ج.م</span></span></div>
    <div class="field-grid">
      <div class="field"><div class="field-top"><span class="field-label">المقدم</span></div>
        <span class="input-wrap"><input class="num" id="u_down" type="number" min="0" max="100" value="${esc(u.down || '')}" placeholder="10"><span class="suffix">%</span></span></div>
      <div class="field"><div class="field-top"><span class="field-label">سنوات التقسيط</span></div>
        <span class="input-wrap"><input class="num" id="u_years" type="number" min="0" max="20" value="${esc(u.years || '')}" placeholder="7"><span class="suffix">سنة</span></span></div>
    </div>
    <div class="field"><div class="field-top"><span class="field-label">الحالة</span></div>
      <div class="seg">${UNIT_STATUS.map((s) => `<button type="button" data-seg="ustatus" data-v="${s}" aria-pressed="${(u.status || 'متاح') === s}">${s}</button>`).join('')}</div></div>
    <div class="field"><div class="field-top"><span class="field-label">ملاحظات</span></div>
      <textarea class="txt" id="u_notes" placeholder="تشطيب، دور، إطلالة…">${esc(u.notes || '')}</textarea></div>
    <p class="err-line" id="uErr" hidden></p>
    <div class="actions" style="margin:10px 0 0">
      <button class="btn primary" data-act="saveUnit" data-id="${u.id || ''}">${isNew ? 'أضف الوحدة' : 'احفظ التعديل'}</button>
      <button class="btn ghost" data-act="closeSheet">إلغاء</button>
    </div>
    ${isNew ? '' : `<button class="btn danger block" style="margin-top:9px" data-act="deleteUnit" data-id="${u.id}">امسح الوحدة</button>`}`;
}

function openUnitForm(id) {
    const u = id ? S.data.units.find((x) => x.id === id) || {} : { status: 'متاح', area: AREAS[0], type: 'apartment' };
    openSheet(id ? 'تعديل وحدة' : 'وحدة جديدة', unitFormHTML(u));
    sheetReopen(() => openUnitForm(id));
    bindPicks();
}

async function saveUnit(id) {
    if (savingNow) return;
    savingNow = true;
    const saveBtn = lockSaveButton('saveUnit', 'بيتحفظ…');
    try {
        await saveUnitInner(id);
    } finally {
        savingNow = false;
        unlockSaveButton(saveBtn);
    }
}

async function saveUnitInner(id) {
    const project = (($('#u_project') || {}).value || '').trim();
    const err = $('#uErr');
    const fail = (msg) => { err.hidden = false; err.textContent = msg; };
    if (!project) { fail('اسم المشروع مطلوب.'); return; }
    const priceRaw = rawVal('u_price'), spaceRaw = rawVal('u_space'), downRaw = rawVal('u_down');
    const yearsRaw = rawVal('u_years'), yearRaw = rawVal('u_deliveryYear'), overRaw = rawVal('u_overPrice');
    /* السعر اختياري: الوحدة ممكن تتسجل من غير سعر وتتكتب «السعر عند التواصل».
       بس لو اتكتب رقم لازم يكون رقم موجب. */
    if (priceRaw && (!looksNumeric(priceRaw) || !(num(priceRaw) > 0))) { fail('السعر لازم يكون رقم أكبر من صفر، أو سيبه فاضي.'); return; }
    const isCash = String(num(downRaw)) === '100';
    if (!isCash && (!looksNumeric(yearsRaw) || !(num(yearsRaw) > 0))) { fail('سنوات التقسيط مطلوبة — أو خلي المقدم 100% لو الوحدة كاش.'); return; }
    if (spaceRaw && (!looksNumeric(spaceRaw) || num(spaceRaw) <= 0)) { fail('المساحة لازم تكون رقم أكبر من صفر.'); return; }
    if (downRaw && (!looksNumeric(downRaw) || num(downRaw) < 0 || num(downRaw) > 100)) { fail('المقدم نسبة بين 0 و100%.'); return; }
    if (yearRaw && (!looksNumeric(yearRaw) || num(yearRaw) < 2024 || num(yearRaw) > 2040)) { fail('سنة التسليم بين 2024 و2040.'); return; }
    if (overRaw && (!looksNumeric(overRaw) || num(overRaw) < 0)) { fail('الأوفر برايس رقم موجب.'); return; }
    const obj = {
        id: id || uid('un'),
        project,
        developer: (($('#u_developer') || {}).value || '').trim(),
        area: ($('#u_area') || {}).value || AREAS[0],
        type: ($('#u_type') || {}).value || 'apartment',
        space: num(($('#u_space') || {}).value) || '',
        price: num(($('#u_price') || {}).value) || '',
        overPrice: num(($('#u_overPrice') || {}).value) || '',
        down: num(($('#u_down') || {}).value) || '',
        years: num(($('#u_years') || {}).value) || '',
        deliveryYear: num(($('#u_deliveryYear') || {}).value) || '',
        status: segValue('ustatus', 'متاح'),
        notes: ($('#u_notes') || {}).value || '',
        createdAt: (S.data.units.find((x) => x.id === id) || {}).createdAt || Date.now(),
        updatedAt: Date.now()
    };
    await DB.put('units', obj);
    const i = S.data.units.findIndex((x) => x.id === id);
    if (i >= 0) S.data.units[i] = obj; else S.data.units.push(obj);
    afterChange();
    closeSheet();
    render();
    toast(id ? 'اتحفظ التعديل' : 'الوحدة اتضافت');
}

function unitDetailHTML(u) {
    return `
    <div class="rows">
      <div class="row"><span class="lab">المشروع</span><span class="val">${esc(u.project)}</span></div>
      <div class="row"><span class="lab">المطور</span><span class="val">${esc(u.developer || '—')}</span></div>
      <div class="row"><span class="lab">المنطقة</span><span class="val">${esc(u.area || '—')}</span></div>
      <div class="row"><span class="lab">النوع</span><span class="val">${esc(typeLabel(u.type))}</span></div>
      <div class="row"><span class="lab">المساحة</span><span class="val">${esc(u.space || '—')} م²</span></div>
      <div class="row"><span class="lab">السعر</span><span class="val money">${Number(u.price) > 0 ? money(u.price) + ' ج.م' : 'غير مسجل'}</span></div>
      <div class="row"><span class="lab">الأوفر برايس</span><span class="val money">${money(u.overPrice)} ج.م</span></div>
      <div class="row"><span class="lab">المقدم</span><span class="val">${esc(u.down || '—')}%${u.down && u.price ? ` · ${money(Number(u.price) * Number(u.down) / 100)} ج.م` : ''}</span></div>
      <div class="row"><span class="lab">التقسيط</span><span class="val">${esc(u.years || '—')} سنة</span></div>
      <div class="row"><span class="lab">التسليم</span><span class="val">${esc(u.deliveryYear || '—')}</span></div>
      <div class="row"><span class="lab">الحالة</span><span class="val">${statusChip(u.status)}</span></div>
      ${u.notes ? `<div class="row note-row"><span class="lab">ملاحظات</span><span class="val">${esc(u.notes)}</span></div>` : ''}
    </div>
    <div class="actions three" style="margin:12px 0 0">
      <button class="btn gold" data-act="matchUnit" data-id="${u.id}">مطابقة عملاء</button>
      <button class="btn ghost" data-act="calcUnit" data-id="${u.id}">حاسبة</button>
      <button class="btn ghost" data-act="editUnit" data-id="${u.id}">تعديل</button>
    </div>`;
}

function openUnit(id) {
    const u = S.data.units.find((x) => x.id === id);
    if (!u) return;
    try {
        openSheet(u.project, unitDetailHTML(u));
        sheetReopen(() => openUnit(id));
    } catch (err) {
        openBrokenCard('الوحدة', u.project, err, () => openUnit(id));
    }
}

/* ---------- matching ---------- */
function matchHTML() {
    const mode = S.ui.matchMode;
    const clients = S.data.clients.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
    const units = S.data.units.slice().sort((a, b) => String(a.project).localeCompare(String(b.project), 'ar'));

    let picker = '';
    let results = '';

    if (mode === 'client') {
        if (!S.ui.matchClientId && clients.length) S.ui.matchClientId = clients[0].id;
        const c = S.data.clients.find((x) => x.id === S.ui.matchClientId);
        picker = `<div class="field"><div class="field-top"><span class="field-label">العميل</span></div>
          <span class="input-wrap"><select class="sel" id="matchClient">${clients.map((x) => `<option value="${x.id}" ${x.id === S.ui.matchClientId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></span></div>`;
        if (!c) results = `<div class="empty">ضيف عميل الأول عشان تعمل مطابقة.</div>`;
        else if (!S.data.units.length) results = `<div class="empty">ضيف وحدات الأول عشان تعمل مطابقة.</div>`;
        else {
            const list = matchUnitsForClient(c, S.data.units);
            results = `<div class="list">${list.map((m) => matchUnitRow(m)).join('')}</div>`;
        }
    } else {
        if (!S.ui.matchUnitId && units.length) S.ui.matchUnitId = units[0].id;
        const u = S.data.units.find((x) => x.id === S.ui.matchUnitId);
        picker = `<div class="field"><div class="field-top"><span class="field-label">الوحدة</span></div>
          <span class="input-wrap"><select class="sel" id="matchUnit">${units.map((x) => `<option value="${x.id}" ${x.id === S.ui.matchUnitId ? 'selected' : ''}>${esc(x.project)} — ${esc(x.area)}</option>`).join('')}</select></span></div>`;
        if (!u) results = `<div class="empty">ضيف وحدة الأول عشان تعمل مطابقة.</div>`;
        else if (!S.data.clients.length) results = `<div class="empty">ضيف عملاء الأول عشان تعمل مطابقة.</div>`;
        else {
            const list = matchClientsForUnit(u, S.data.clients);
            results = `<div class="list">${list.map((m) => matchClientRow(m)).join('')}</div>`;
        }
    }

    return `
    <div class="screen-head">
      <h1 class="screen-title">المطابقة</h1>
      <p class="screen-sub">من العميل للوحدات، ومن الوحدة للعملاء. الوحدة اللي في منطقة أو نوع مختلف بتاخد خصم واضح.</p>
    </div>
    <div style="margin:10px 16px 0">
      <div class="seg">
        <button data-match="client" aria-pressed="${mode === 'client'}">من العميل للوحدات</button>
        <button data-match="unit" aria-pressed="${mode === 'unit'}">من الوحدة للعملاء</button>
      </div>
    </div>
    <section class="card">${picker}${results}</section>
    <p class="note">الترتيب بالأقرب لطلب العميل: المنطقة والنوع والميزانية والتسليم والحالة. «ابدأ بيه» بيطلع بس لما المنطقة والنوع يطابقوا.</p>`;
}

function priceLine(u) {
    return Number(u.price) > 0 ? `${money(u.price)} ج.م` : 'السعر عند التواصل';
}

function matchUnitRow(m) {
    const u = m.unit;
    return `<button class="li" data-act="openUnit" data-id="${u.id}">
      <span class="li-main">
        <span class="li-top"><span class="li-name">${esc(u.project)}</span>${bandChip(m.band)}</span>
        <span class="li-sub">${esc(u.area)} · ${esc(typeLabel(u.type))} · ${esc(u.space || '—')} م² · تسليم ${esc(u.deliveryYear || '—')}</span>
        <span class="li-sub">${priceLine(u)} · مقدم ${esc(u.down || '—')}%</span>
        ${(() => { const rs = m.reasons.filter((r) => r.k !== 'status'); return rs.length ? `<span class="chips-row" style="margin-top:5px">${rs.map((r) => `<span class="chip warn plain">${esc(r.t)}</span>`).join('')}</span>` : ''; })()}
        ${u.status !== 'متاح' ? `<span class="chips-row" style="margin-top:5px">${statusChip(u.status)}</span>` : ''}
      </span>
      <span class="li-end"><span class="li-num">${m.score}</span><br><span class="li-sub">نقطة</span></span>
    </button>`;
}

function matchClientRow(m) {
    const c = m.client;
    return `<button class="li" data-act="openClient" data-id="${c.id}">
      <span class="li-main">
        <span class="li-top"><span class="li-name">${esc(c.name)}</span>${bandChip(m.band)}${stageChip(c.stage)}</span>
        <span class="li-sub">${esc((c.areas || []).join(' · ') || 'من غير مناطق')} · ${esc((c.types || []).map(typeLabel).join(' · ') || 'من غير نوع')}</span>
        <span class="li-sub">${esc(budgetText(c))}</span>
        ${m.reasons.length ? `<span class="chips-row" style="margin-top:5px">${m.reasons.map((r) => `<span class="chip warn plain">${esc(r.t)}</span>`).join('')}</span>` : ''}
      </span>
      <span class="li-end"><span class="li-num">${m.score}</span><br><span class="li-sub">نقطة</span></span>
    </button>`;
}

/* مطابقة من جوه العميل: نفس منطق logic.js، على ريكوست العميل ده، وكل وحدة بتقول ليه طلعت مطابقة */
function matchWhyLine(m, c) {
    const u = m.unit;
    const out = [];
    if (m.areaMatch === true) out.push(`المنطقة مطابقة · ${u.area}`);
    else if (m.areaMatch === false) out.push(`منطقة مختلفة · ${u.area}`);
    else out.push('المنطقة مش محددة');
    if (m.typeMatch === true) out.push(`النوع مطابق · ${typeLabel(u.type)}`);
    else if (m.typeMatch === false) out.push(`نوع مختلف · ${typeLabel(u.type)}`);
    const to = Number(c.budgetTo) || 0;
    const price = Number(u.price) || 0;
    if (to > 0 && price > 0) out.push(price <= to ? `داخل الميزانية · ${money(price)}` : `فوق الميزانية · ${money(price)}`);
    else if (!(price > 0)) out.push('السعر مش مسجل');
    if (c.deliveryBy && u.deliveryYear) out.push(Number(u.deliveryYear) <= Number(c.deliveryBy) ? `التسليم مناسب · ${u.deliveryYear}` : `التسليم بعد طلبه · ${u.deliveryYear}`);
    out.push(u.status === 'متاح' ? 'متاح' : (u.status || 'حالة مش مسجلة'));
    return out;
}

function openClientMatch(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c) return;
    const units = S.data.units || [];
    let body;
    if (!units.length) body = '<div class="empty">ضيف وحدات الأول عشان تعمل مطابقة.</div>';
    else {
        const list = matchUnitsForClient(c, units).filter((m) => m.score > 0);
        body = list.length
            ? `<div class="list">${list.map((m) => {
                const u = m.unit;
                return `<button class="li" data-act="openUnit" data-id="${u.id}">
                  <span class="li-main">
                    <span class="li-top"><span class="li-name">${esc(u.project)}</span>${bandChip(m.band)}</span>
                    <span class="li-sub">${esc(u.area)} · ${esc(typeLabel(u.type))} · ${esc(u.space || '—')} م² · تسليم ${esc(u.deliveryYear || '—')}</span>
                    <span class="li-sub">${priceLine(u)} · مقدم ${esc(u.down || '—')}%</span>
                    <span class="chips-row" style="margin-top:5px">${matchWhyLine(m, c).map((w) => `<span class="chip neutral plain">${esc(w)}</span>`).join('')}</span>
                  </span>
                  <span class="li-end"><span class="li-num">${m.score}</span><br><span class="li-sub">نقطة</span></span>
                </button>`;
            }).join('')}</div>`
            : '<div class="empty">مفيش وحدات مطابقة للعميل ده.</div>';
    }
    openSheet('مطابقة الوحدات', `
      <p class="hint-line">${esc(c.name)} · ${esc((c.areas || []).join(' · ') || 'من غير مناطق')} · ${esc((c.types || []).map(typeLabel).join(' · ') || 'من غير نوع')} · ${esc(budgetText(c))}</p>
      ${body}
      <p class="note">الترتيب بالأقرب لطلب العميل، وكل وحدة مكتوب جنبها ليه طلعت مطابقة.</p>`);
    sheetReopen(() => openClientMatch(id));
}

/* ---------- smart search ---------- */
const EXAMPLES = [
    'شقق التجمع تحت 6 مليون مستلم 2027',
    'شاليه العين السخنة تحت 5 مليون',
    'مكاتب العاصمة من 3 لـ 6 مليون',
    'محلات تجاري متاح',
    'فيلا المستقبل مستلم 2028'
];

function searchHTML() {
    const f = S.ui.searchF;
    let out = '';
    if (!f) {
        out = `<p class="hint-line">اكتب طلب العميل بالعربي زي ما هو بيقولك، وهاتلاقي الوحدات من بياناتك.</p>
        <div class="chips-row" style="margin-top:8px">${EXAMPLES.map((e) => `<button class="chip neutral btn plain" data-example="${esc(e)}">${esc(e)}</button>`).join('')}</div>`;
    } else if (!f.understood) {
        out = `<div class="empty" style="margin:0"><strong>مش فاهم</strong><br>مش لاقي في الجملة نوع ولا منطقة ولا سعر ولا سنة استلام ولا حالة.<br>جرّب: «شقق التجمع تحت 6 مليون».</div>`;
    } else {
        const rows = filterUnits(S.data.units, f).sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        out = `<div class="card-head" style="margin-bottom:6px"><h2 class="card-title">فهمت</h2><span class="card-hint">اضغط على أي جزء تعدله</span></div>
        <div class="chips-row">${f.chips.map((c) => `<button class="chip ok btn" data-act="fixChip" data-k="${c.k}">${esc(c.label)}</button>`).join('')}
          <button class="chip neutral btn plain" data-act="resetSearch">امسح البحث</button></div>
        ${(f.unknown && f.unknown.length) ? `<div class="warn-box" style="margin-top:8px"><span>الكلمات دي ما اتفهمتش</span>: ${f.unknown.map((w) => `<b dir="auto" data-no-i18n>${esc(w)}</b>`).join(' · ')} — <span>مش محسوبة في البحث — شيلها أو اكتبها بطريقة تانية.</span></div>` : ''}
        <div class="divider"></div>
        <div class="card-head" style="margin-bottom:4px"><h2 class="card-title">النتيجة</h2><span class="card-hint">${pl(rows.length, 'وحدة واحدة', 'وحدتين', 'وحدات', 'وحدة', 'وحدات')}</span></div>
        ${rows.length ? `<div class="list">${rows.map(unitRow).join('')}</div>` : `<p class="hint-line">مفيش وحدة في بياناتك تطابق اللي فهمته. عدّل جزء من فوق أو ضيف وحدات.</p>`}`;
    }

    return `
    <div class="screen-head">
      <h1 class="screen-title">البحث الذكي</h1>
      <p class="screen-sub">بالعربي: النوع، المنطقة، السعر، سنة الاستلام، والحالة.</p>
    </div>
    <div class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <input id="smartQ" type="search" placeholder="شقق التجمع تحت 6 مليون مستلم 2027" value="${esc(S.ui.searchQ)}" autocomplete="off" />
    </div>
    <div class="actions" style="margin:9px 16px 0">
      <button class="btn primary wide" data-act="runSearch">ابحث</button>
    </div>
    <section class="card">${out}</section>`;
}

function openFix(k) {
    const f = S.ui.searchF;
    if (!f) return;
    let body = '';
    if (k === 'type') {
        body = `<div class="chips-row">${TYPES.map((t) => `<button class="chip ${f.type === t.id ? 'ok' : 'neutral'} btn plain" data-fix="type" data-v="${t.id}">${t.label}</button>`).join('')}</div>`;
    } else if (k === 'area') {
        body = `<div class="chips-row">${AREAS.map((a) => `<button class="chip ${f.area === a ? 'ok' : 'neutral'} btn plain" data-fix="area" data-v="${a}">${a}</button>`).join('')}</div>`;
    } else if (k === 'status') {
        body = `<div class="chips-row">${UNIT_STATUS.map((s) => `<button class="chip ${f.status === s ? 'ok' : 'neutral'} btn plain" data-fix="status" data-v="${s}">${s}</button>`).join('')}</div>`;
    } else if (k === 'price') {
        body = `<div class="field-grid">
          <div class="field"><div class="field-top"><span class="field-label">من</span></div>
            <span class="input-wrap"><input class="num" id="fx_min" type="text" inputmode="decimal" value="${f.priceMin != null ? f.priceMin : ''}" placeholder="0"><span class="suffix">ج.م</span></span></div>
          <div class="field"><div class="field-top"><span class="field-label">لحد</span></div>
            <span class="input-wrap"><input class="num" id="fx_max" type="text" inputmode="decimal" value="${f.priceMax != null ? f.priceMax : ''}" placeholder="0"><span class="suffix">ج.م</span></span></div>
        </div>
        <button class="btn primary block" style="margin-top:8px" data-act="savePriceFix">احفظ السعر</button>`;
    } else if (k === 'delivery') {
        body = `<div class="field"><div class="field-top"><span class="field-label">مستلم في سنة</span></div>
          <span class="input-wrap"><input class="num" id="fx_year" type="number" min="2024" max="2040" value="${f.delivery || ''}" placeholder="2027"></span></div>
          <button class="btn primary block" style="margin-top:8px" data-act="saveDeliveryFix">احفظ</button>`;
    }
    body += `<div class="divider"></div><button class="btn ghost block" data-act="clearChip" data-k="${k}">شيل الجزء ده من البحث</button>`;
    openSheet('تعديل: ' + (k === 'type' ? 'النوع' : k === 'area' ? 'المنطقة' : k === 'status' ? 'الحالة' : k === 'price' ? 'السعر' : 'الاستلام'), body);
    sheetReopen(() => openFix(k));
}

function refreshSearch() {
    const f = S.ui.searchF;
    if (f) f.chips = rebuildChips(f);
    render();
}

function rebuildChips(f) {
    const chips = chipsFor(f);
    f.understood = chips.length > 0;
    return chips;
}

const fmtMillions = (n) => {
    const m = Math.round((Number(n) / 1e6) * 100) / 100;
    return `${m} مليون`;
};

/* ---------- calculator (same engine as المستشار) ---------- */
function calcHTML() {
    const c = S.calc;
    return `
    <div class="screen-head">
      <h1 class="screen-title">الحاسبة</h1>
      <p class="screen-sub">نفس محرك المستشار بالحرف. الأرقام بتتحسب وانت بتكتب.</p>
    </div>

    <section class="hero" id="calcHero">
      <div class="hero-label">${c.freq === 'quarterly' ? 'القسط الربع سنوي' : 'القسط الشهري'}</div>
      <div class="hero-value"><span class="hero-num" id="calcInst">—</span><span class="hero-cur">ج.م</span></div>
      <div class="hero-sub" id="calcSub">—</div>
      <div class="hero-grid">
        <div><dt>المقدم</dt><dd id="calcDown">—</dd></div>
        <div><dt>إجمالي المدفوع</dt><dd id="calcTotal">—</dd></div>
      </div>
    </section>

    <div class="actions">
      <button class="btn gold" data-act="fillFromUnit">املا من وحدة</button>
      <button class="btn ghost" data-act="offerFromCalc">اعمله عرض لعميل</button>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الوحدة</h2><span class="card-hint">بالجنيه</span></div>
      <div class="field"><div class="field-top"><span class="field-label">سعر الوحدة</span></div>
        <span class="input-wrap"><input class="num" id="c_price" type="text" inputmode="decimal" value="${esc(c.price)}" placeholder="3,000,000"><span class="suffix">ج.م</span></span></div>
      <div class="field"><div class="field-top"><span class="field-label">طريقة المقدم</span></div>
        <div class="seg"><button type="button" data-seg="downMode" data-v="percent" aria-pressed="${c.downMode === 'percent'}">مقدم %</button><button type="button" data-seg="downMode" data-v="amount" aria-pressed="${c.downMode === 'amount'}">مقدم مبلغ</button></div></div>
      <div class="field-grid">
        <div class="field"><div class="field-top"><span class="field-label">${c.downMode === 'percent' ? 'نسبة المقدم' : 'مبلغ المقدم'}</span></div>
          <span class="input-wrap"><input class="num" id="c_down" type="text" inputmode="decimal" value="${esc(c.down)}" placeholder="${c.downMode === 'percent' ? '30' : '900000'}"><span class="suffix">${c.downMode === 'percent' ? '%' : 'ج.م'}</span></span></div>
        <div class="field"><div class="field-top"><span class="field-label">مدة التقسيط</span></div>
          <span class="input-wrap"><input class="num" id="c_years" type="number" min="0" max="20" step="0.5" value="${esc(c.years)}" placeholder="5"><span class="suffix">سنة</span></span></div>
      </div>
      <div class="field"><div class="field-top"><span class="field-label">التكرار</span></div>
        <div class="seg"><button type="button" data-seg="freq" data-v="monthly" aria-pressed="${c.freq === 'monthly'}">شهري</button><button type="button" data-seg="freq" data-v="quarterly" aria-pressed="${c.freq === 'quarterly'}">ربع سنوي</button></div></div>
      <div class="field-grid">
        <div class="field"><div class="field-top"><span class="field-label">دفعة التسليم <span class="opt">اختياري</span></span></div>
          <span class="input-wrap"><input class="num" id="c_balloon" type="text" inputmode="decimal" value="${esc(c.balloon)}" placeholder="0"><span class="suffix">ج.م</span></span></div>
        <div class="field"><div class="field-top"><span class="field-label">سنة التسليم <span class="opt">اختياري</span></span></div>
          <span class="input-wrap"><input class="num" id="c_deliveryYear" type="number" min="2024" max="2040" value="${esc(c.deliveryYear || '')}" placeholder="—"></span></div>
      </div>
      <div class="field"><div class="field-top"><span class="field-label">تاريخ تسليم محدد <span class="opt">اختياري — لو عندك التاريخ الفعلي</span></span></div>
        <span class="input-wrap"><input class="num" id="c_deliveryExact" type="date" value="${esc(c.deliveryExact || '')}"></span></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الفايدة والزيادة</h2><span class="card-hint">افتراضي: بدون</span></div>
      <div class="toggle-row"><span class="t-label">فايدة على الرصيد</span>
        <button type="button" class="switch" id="c_useInterest" role="switch" aria-checked="${!!c.useInterest}" aria-label="فايدة"></button></div>
      <div class="field" id="c_intWrap" ${c.useInterest ? '' : 'hidden'}><div class="field-top"><span class="field-label">الفايدة السنوية</span></div>
        <span class="input-wrap"><input class="num" id="c_int" type="number" min="0" max="40" step="0.5" value="${esc(c.interestPct)}" placeholder="10"><span class="suffix">%</span></span></div>
      <div class="toggle-row"><span class="t-label">زيادة سنوية على القسط</span>
        <button type="button" class="switch" id="c_useEsc" role="switch" aria-checked="${!!c.useEsc}" aria-label="زيادة سنوية"></button></div>
      <div class="field" id="c_escWrap" ${c.useEsc ? '' : 'hidden'}><div class="field-top"><span class="field-label">نسبة الزيادة كل سنة</span></div>
        <span class="input-wrap"><input class="num" id="c_esc" type="number" min="0" max="40" step="0.5" value="${esc(c.escalationPct)}" placeholder="10"><span class="suffix">%</span></span></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الرسوم</h2><span class="card-hint">بتتضاف للسعر ومش بتتقسم</span></div>
      <div class="field-grid">
        <div class="field"><div class="field-top"><span class="field-label">وديعة الصيانة</span></div>
          <span class="input-wrap"><input class="num" id="c_maint" type="number" min="0" max="10" step="0.5" value="${esc(c.maintenancePct || '')}" placeholder="0"><span class="suffix">%</span></span></div>
        <div class="field"><div class="field-top"><span class="field-label">رسوم النادي</span></div>
          <span class="input-wrap"><input class="num" id="c_club" type="text" inputmode="decimal" value="${esc(c.clubFee || '')}" placeholder="0"><span class="suffix">ج.م</span></span></div>
      </div>
      <div class="field"><div class="field-top"><span class="field-label">رسوم أخرى</span></div>
        <span class="input-wrap"><input class="num" id="c_other" type="text" inputmode="decimal" value="${esc(c.otherFees || '')}" placeholder="0"><span class="suffix">ج.م</span></span></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الأرقام</h2><span class="card-hint">كل رقم وازاي اتجاب</span></div>
      <div class="rows" id="calcRows"></div>
      <p class="note" id="calcRangeNote" hidden></p>
    </section>
    <div style="height:96px" aria-hidden="true"></div>`;
}

let calcDraftTimer = null;
function saveCalcDraft() {
    clearTimeout(calcDraftTimer);
    calcDraftTimer = setTimeout(() => { DB.setMeta('calcDraft', Object.assign({}, S.calc)).catch(() => {}); }, 400);
}

function readCalcForm() {
    const c = S.calc;
    const g = (id) => { const el = $('#' + id); return el ? el.value : ''; };
    c.price = g('c_price');
    c.down = g('c_down');
    c.years = g('c_years');
    c.balloon = g('c_balloon');
    c.deliveryYear = g('c_deliveryYear');
    c.deliveryExact = g('c_deliveryExact');
    c.maintenancePct = g('c_maint');
    c.clubFee = g('c_club');
    c.otherFees = g('c_other');
    c.interestPct = g('c_int');
    c.escalationPct = g('c_esc');
    return c;
}

function updateCalcOut() {
    const c = readCalcForm();
    /* سنة التسليم هي اللي بيحددها المستخدم — بنحوّلها لتاريخ التسليم (1 يناير) وبنستخدمها في الحساب */
    const dYear = Number(num(c.deliveryYear)) || 0;
    const exact = String(c.deliveryExact || '').trim();
    const yearOnly = !exact && dYear >= 2024 && dYear <= 2040;
    const deliveryDate = exact || (yearOnly ? `${dYear}-01-01` : c.deliveryDate);
    const deliveryEnd = exact ? exact : (yearOnly ? `${dYear}-12-31` : c.deliveryDate);
    c.deliveryDate = deliveryDate;
    const p = {
        price: c.price, downMode: c.downMode, down: c.down, years: c.years, freq: c.freq,
        useInterest: c.useInterest, interestPct: c.interestPct, useEsc: c.useEsc, escalationPct: c.escalationPct,
        balloon: c.balloon, maintenancePct: c.maintenancePct, clubFee: c.clubFee, otherFees: c.otherFees,
        contractDate: c.contractDate, firstDate: c.firstDate, deliveryDate: deliveryDate
    };
    const R = planCalc(p);
    const R2 = (deliveryEnd && deliveryEnd !== deliveryDate) ? planCalc(Object.assign({}, p, { deliveryDate: deliveryEnd })) : R;
    const rangeMoney = (a, b) => {
        const x = Math.round(Number(a) || 0);
        const y = Math.round(Number(b) || 0);
        if (x === y) return `${money(x)} ج.م`;
        return `من ${money(Math.min(x, y))} لـ ${money(Math.max(x, y))} ج.م`;
    };
    const inst = $('#calcInst');
    if (!inst) return;
    if (!R.ok) {
        inst.textContent = '—';
        $('#calcSub').textContent = R.errors[0] || 'كمّل الأرقام';
        $('#calcDown').textContent = money0(R.down);
        $('#calcTotal').textContent = '—';
        $('#calcRows').innerHTML = '';
        return;
    }
    inst.textContent = money(R.instalment);
    $('#calcSub').textContent = `${c.freq === 'monthly' ? 'شهري' : 'ربع سنوي'} · ${R.n} قسط · آخر قسط ${money(R.lastInstalment)}`;
    $('#calcDown').textContent = money0(R.down);
    $('#calcTotal').textContent = money(R.totalPaid);
    saveCalcDraft();
    $('#calcRows').innerHTML = [
        ['المقدم', money0(R.down) + ' ج.م'],
        ['المبلغ المقسط', money(R.financed) + ' ج.م'],
        ['عدد الأقساط', String(R.n)],
        ['إجمالي الأقساط', money(R.totalInstalments) + ' ج.م'],
        ...(R.interestTotal > 0 ? [['الفايدة والزيادة', money(R.interestTotal) + ' ج.م']] : []),
        ['إجمالي المدفوع', money(R.totalPaid) + ' ج.م'],
        ['تاريخ التسليم', exact ? fmtDate(isoOf(exact)) : (yearOnly ? `${dYear} — من يناير لـ ديسمبر` : (R.deliveryDate ? fmtDate(isoOf(R.deliveryDate)) : '—'))],
        ...(R.fees > 0 ? [
            [`الصيانة ${R.maintenancePct}%`, money0(R.maintenance) + ' ج.م'],
            ...(R.club > 0 ? [['النادي', money0(R.club) + ' ج.م']] : []),
            ...(R.other > 0 ? [['أخرى', money0(R.other) + ' ج.م']] : []),
            ['إجمالي الرسوم', money(R.fees) + ' ج.م'],
            ['إجمالي التعاقد شامل الرسوم', money(R.effectivePrice) + ' ج.م']
        ] : []),
        ['المدفوع لحد الاستلام', R.deliveryDate ? rangeMoney(R.paidBeforeDelivery, R2.paidBeforeDelivery) : '—'],
        ['المتبقي بعد الاستلام', R.deliveryDate ? rangeMoney(R.effectivePrice - R.paidBeforeDelivery, R2.effectivePrice - R2.paidBeforeDelivery) : '—']
    ].map(([k, v]) => `<div class="row"><span class="lab">${k}</span><span class="val money">${v}</span></div>`).join('');
    const note = $('#calcRangeNote');
    if (note) {
        note.hidden = !yearOnly;
        note.textContent = yearOnly ? `المدفوع لحد الاستلام والمتبقي معروضين كنطاق (يناير ← ديسمبر ${dYear}) لأن ميعاد التسليم الفعلي جوه السنة مش محدد. حدد «تاريخ تسليم محدد» لو عندك التاريخ من المطور.` : '';
    }
}

function fillCalcFromUnit(unitId) {
    const u = S.data.units.find((x) => x.id === unitId);
    if (!u) return;
    const c = S.calc;
    c.price = String(u.price || '');
    c.downMode = 'percent';
    c.down = String(u.down || '30');
    c.years = String(u.years || '5');
    c.freq = 'monthly';
    c.balloon = '0';
    c.contractDate = todayISO();
    c.firstDate = addMonthsISO(todayISO(), 1);
    c.deliveryYear = u.deliveryYear ? String(u.deliveryYear) : '';
    if (u.deliveryYear) c.deliveryDate = `${u.deliveryYear}-01-01`;
    closeSheet();
    S.route = 'calc';
    render();
    toast(`الحاسبة مليانة من ${u.project}`);
}

/* ---------- settings, export, import, backup ---------- */
/* ---------- المزامنة: الشيت مخزن، الجهاز كاش ---------- */
const CSYNC = { busy: false, lastAt: 0, lastErr: '', pushed: 0, pulled: 0 };
function srvNow() { const s = Number(gwGet('crm.skew') || 0); return Date.now() + (isFinite(s) ? s : 0); }
function teamKey() {
    return JSON.stringify((S.team || []).map((m) => [String(m.name || ''), String(m.phone || ''), String(m.role || ''), m.deleted ? '1' : '']));
}
function clientToRow(c) {
    return {
        id: c.id || '', name: c.name || '', phone: c.phone || '', project: c.project || '',
        unit: c.unitName || '', price: c.price || '', source: c.source || '', owner: c.owner || '',
        stage: c.stage || '', 'follow up': c.nextFollowUp || '', notes: c.notes || '',
        updatedAt: String(c.updatedAt || 0), deleted: c.deletedAt ? '1' : '',
        fieldTimes: JSON.stringify(c.fieldTimes || {})
    };
}
function rowToClient(r) {
    return {
        id: String(r.id || ''), name: String(r.name || ''), phone: String(r.phone || ''),
        project: String(r.project || ''), unitName: String(r.unit || ''), price: String(r.price || ''),
        source: String(r.source || ''), owner: String(r.owner || ''), stage: String(r.stage || 'new'),
        nextFollowUp: String(r['follow up'] || ''), notes: String(r.notes || ''),
        updatedAt: Number(r.updatedAt || 0), areas: [], types: [], interests: [],
        fieldTimes: (function (v) { try { return typeof v === 'string' && v ? JSON.parse(v) : (v || {}); } catch (e) { return {}; } })(r.fieldTimes),
        archivedAt: String(r.deleted || '') === '1' ? Date.now() : null
    };
}
const CFIELDS = ['name','phone','project','unitName','price','source','owner','stage','nextFollowUp','notes'];
function addConflict(c, field, localValue, remoteValue) {
    const key = c.id + '|' + field;
    const list = S.conflicts || (S.conflicts = []);
    const at = Date.now();
    const ex = list.find((x) => x.key === key);
    if (ex) { ex.localValue = localValue; ex.remoteValue = remoteValue; ex.at = at; }
    else list.push({ key: key, clientId: c.id, name: c.name || '', field: field, localValue: localValue, remoteValue: remoteValue, at: at });
    if (list.length > 200) list.splice(0, list.length - 200);
    DB.setMeta('conflicts', list);
}
function fieldLabel(f) {
    const m = { name: 'الاسم', phone: 'الموبايل', project: 'المشروع', unitName: 'الوحدة', price: 'السعر', source: 'المصدر', owner: 'المسؤول', stage: 'المرحلة', nextFollowUp: 'ميعاد المتابعة', notes: 'ملاحظات' };
    return m[f] || f;
}
async function resolveConflict(key, take) {
    const list = S.conflicts || [];
    const i = list.findIndex((x) => x.key === key);
    if (i < 0) return;
    const c = list[i];
    const cl = S.data.clients.find((x) => x.id === c.clientId);
    if (cl) {
        const val = take === 'remote' ? c.remoteValue : c.localValue;
        cl[c.field] = val;
        cl.fieldTimes = Object.assign({}, cl.fieldTimes || {}, { [c.field]: Date.now() });
        cl.updatedAt = Date.now();
        await DB.put('clients', cl);
    }
    list.splice(i, 1);
    await DB.setMeta('conflicts', list);
    syncNow({ quiet: true });
    conflictSheet();
    render();
}
function conflictSheet() {
    const list = (S.conflicts || []).slice().sort((a, b) => b.at - a.at);
    openSheet(I18N.isEn() ? 'Needs review' : 'محتاج مراجعة', list.length
        ? list.map((c) => `<div class="rows" style="margin-bottom:10px">
            <div class="row"><span class="lab">${esc(c.name || c.clientId)}</span><span class="val">${esc(fieldLabel(c.field))}</span></div>
            <div class="row"><span class="lab">${I18N.isEn() ? 'On this device' : 'على الجهاز ده'}</span><span class="val">${esc(c.localValue || '—')}</span></div>
            <div class="row"><span class="lab">${I18N.isEn() ? 'From the sheet' : 'من الشيت'}</span><span class="val">${esc(c.remoteValue || '—')}</span></div>
            <div style="display:flex;gap:8px;margin:6px 0 0">
              <button class="btn ghost" data-act="cfLocal" data-id="${esc(c.key)}">${I18N.isEn() ? 'Keep this device' : 'خلّي المحلي'}</button>
              <button class="btn ghost" data-act="cfRemote" data-id="${esc(c.key)}">${I18N.isEn() ? 'Take the sheet' : 'خد من الشيت'}</button>
            </div></div>`).join('')
        : `<p class="hint-line">${I18N.isEn() ? 'Nothing needs review.' : 'مفيش حاجة محتاجة مراجعة.'}</p>`);
    sheetReopen(() => conflictSheet());
}

/* الوحدات: تحويل بين صف الشيت والشكل اللي التطبيق بيستخدمه */
function unitToRow_(u) {
    return {
        id: u.id || '', project: u.project || '', developer: u.developer || '', area: u.area || '',
        type: u.type || '', space: u.space === '' || u.space == null ? '' : u.space,
        price: u.price === '' || u.price == null ? '' : u.price,
        overPrice: u.overPrice === '' || u.overPrice == null ? '' : u.overPrice,
        down: u.down === '' || u.down == null ? '' : u.down,
        years: u.years === '' || u.years == null ? '' : u.years,
        deliveryYear: u.deliveryYear === '' || u.deliveryYear == null ? '' : u.deliveryYear,
        status: u.status || 'متاح', notes: u.notes || '',
        updatedAt: String(u.updatedAt || 0), deleted: u.deletedAt ? '1' : ''
    };
}
function unitFromRow_(r) {
    const n = (v) => (v === '' || v == null ? '' : Number(v));
    return {
        id: String(r.id || ''), project: String(r.project || ''), developer: String(r.developer || ''),
        area: String(r.area || ''), type: String(r.type || ''),
        space: n(r.space), price: n(r.price), overPrice: n(r.overPrice),
        down: n(r.down), years: n(r.years), deliveryYear: n(r.deliveryYear),
        status: String(r.status || 'متاح'), notes: String(r.notes || ''),
        createdAt: Number(r.updatedAt || Date.now()), updatedAt: Number(r.updatedAt || 0)
    };
}

async function syncNow(opts) {
    const gw = gwGet('crm.gateway');
    const key = gwGet('crm.gateway.key');
    if (!gw || !key) return { skipped: 'not_configured' };
    if (CSYNC.busy) return { skipped: 'busy' };
    CSYNC.busy = true;
    let pushed = 0, pulled = 0, teamPushed = 0, teamMerged = 0, conflictsFound = 0;
    try {
        /* 1) الشيت الأول: نسحب ونعمل دمج على مستوى الخانة قبل أي رفع */
        const r2 = await fetch(gw + '?action=pull&key=' + encodeURIComponent(key), { cache: 'no-store' });
        const raw2 = await r2.text();
        let j2 = null;
        try { j2 = JSON.parse(raw2); } catch (e) { throw new Error('pull: HTTP ' + r2.status + ' — رد غير متوقع: ' + raw2.slice(0, 120)); }
        if (!j2 || !j2.ok) throw new Error('pull: HTTP ' + r2.status + ' — ' + ((j2 && (j2.error || j2.message)) || raw2.slice(0, 120)));
        for (const row of (j2.rows || [])) {
            const remote = rowToClient(row);
            if (!remote.id) continue;
            const local = S.data.clients.find((c) => c.id === remote.id);
            if (!local) { remote.syncedAt = Date.now(); await DB.put('clients', remote); S.data.clients.push(remote); pulled++; continue; }
            const lastSync = Number(local.syncedAt || 0);
            const lt = local.fieldTimes || {}, rt = remote.fieldTimes || {};
            let tookRemote = false, keepLocal = false;
            for (const f of CFIELDS) {
                const lv = String(local[f] == null ? '' : local[f]);
                const rv = String(remote[f] == null ? '' : remote[f]);
                const lft = Number(lt[f] || 0), rft = Number(rt[f] || 0);
                if (lv === rv) { if (rft > lft) local.fieldTimes = Object.assign({}, local.fieldTimes, { [f]: rft }); continue; }
                const localEdited = lft > lastSync, remoteEdited = rft > lastSync;
                if (localEdited && remoteEdited) {
                    /* تعارض حقيقي: الشيت بيفضل هو المرجع، والقيمة المحلية بتتحفظ في قائمة المراجعة */
                    addConflict(local, f, lv, rv);
                    conflictsFound++;
                    local[f] = remote[f];
                    local.fieldTimes = Object.assign({}, local.fieldTimes, { [f]: rft });
                    continue;
                }
                if (rft > lft) { local[f] = remote[f]; local.fieldTimes = Object.assign({}, local.fieldTimes, { [f]: rft }); tookRemote = true; }
                else { keepLocal = true; }
            }
            if (tookRemote) { local.updatedAt = Math.max(Number(local.updatedAt || 0), Number(remote.updatedAt || 0)); pulled++; }
            if (!keepLocal) local.syncedAt = Date.now();
            await DB.put('clients', local);
        }
        if (conflictsFound) {
            const leads = (S.team || []).filter(function (m) { return m.role === 'lead' && !m.deleted; }).map(function (m) { return m.name; });
            const targets = leads.length ? leads : (S.me ? [S.me] : []);
            for (const nm of targets) pushNotify_(nm, 'ليد محتاج مراجعة', conflictsFound + (conflictsFound === 1 ? ' تعارض محتاج مراجعة' : ' تعارضات محتاجة مراجعة'), '');
        }
        const srvT = Number(j2.serverTime || 0);
        if (srvT) { const sk = srvT - Date.now(); if (Math.abs(sk) > 60000) gwSet('crm.skew', String(sk)); }
        if (Array.isArray(j2.team) && j2.team.length) {
            for (const t of j2.team) {
                const nm = String(t.name || '').trim();
                if (!nm) continue;
                const ph = String(t.phone || ''), rl = String(t.role || 'seller');
                const del = String(t.deleted || '') === '1';
                const mine = S.team.find((m) => m.name === nm);
                if (!mine) { S.team.push({ name: nm, phone: ph, role: rl, deleted: del }); teamMerged++; }
                else if (mine.phone !== ph || mine.role !== rl || !!mine.deleted !== del) { mine.phone = ph; mine.role = rl; mine.deleted = del; teamMerged++; }
            }
            if (teamMerged) await DB.setMeta('team', S.team);
        }
        /* 1.5) الوحدات: سحب ودمج بالـid، الأحدث يكسب */
        let uPulled = 0, uPushed = 0;
        try {
            const ru = await fetch(gw + '?action=units.pull&key=' + encodeURIComponent(key), { cache: 'no-store' });
            const ju = await ru.json();
            if (ju && ju.ok) {
                const idx = {};
                S.data.units.forEach((u, i) => { idx[u.id] = i; });
                for (const row of (ju.rows || [])) {
                    const rid = String(row.id || '');
                    if (!rid) continue;
                    const rUp = Number(row.updatedAt || 0);
                    const li = idx[rid];
                    if (li == null) {
                        const u = unitFromRow_(row); u.syncedAt = Date.now();
                        await DB.put('units', u); S.data.units.push(u); idx[rid] = S.data.units.length - 1; uPulled++;
                    } else if (rUp > Number(S.data.units[li].updatedAt || 0)) {
                        const keepCreated = S.data.units[li].createdAt;
                        const u = unitFromRow_(row); u.createdAt = keepCreated || u.createdAt; u.syncedAt = Date.now();
                        S.data.units[li] = u; await DB.put('units', u); uPulled++;
                    }
                }
            }
        } catch (e) {}

        /* 2) بعد الدمج: نرفع اللي لسه محلي */
        const dirty = S.data.clients.filter((c) => !c.syncedAt || Number(c.updatedAt || 0) > Number(c.syncedAt || 0));
        const tKey = teamKey();
        const teamDirty = tKey !== String((await DB.getMeta('teamSyncedKey', '')) || '');
        if (dirty.length || teamDirty) {
            const rows = dirty.map(clientToRow);
            const payload = { action: 'push', key: key, rows: rows };
            if (teamDirty && S.team.length) payload.team = S.team.map((m) => ({ name: m.name || '', phone: m.phone || '', role: m.role || 'seller', updatedAt: String(m.updatedAt || Date.now()), deleted: m.deleted ? '1' : '' }));
            const r = await fetch(gw, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), cache: 'no-store' });
            const raw = await r.text();
            let j = null;
            try { j = JSON.parse(raw); } catch (e) { throw new Error('push: HTTP ' + r.status + ' — رد غير متوقع: ' + raw.slice(0, 120)); }
            if (!j || !j.ok) throw new Error('push: HTTP ' + r.status + ' — ' + ((j && (j.error || j.message)) || raw.slice(0, 120)));
            const now = Date.now();
            for (const c of dirty) { c.syncedAt = now; await DB.put('clients', c); }
            pushed = dirty.length;
            if (teamDirty) { await DB.setMeta('teamSyncedKey', tKey); teamPushed = payload.team ? payload.team.length : 0; }
        }
        const uDirty = S.data.units.filter((u) => !u.syncedAt || Number(u.updatedAt || 0) > Number(u.syncedAt || 0)).slice(0, 300);
        if (uDirty.length) {
            try {
                const rU = await fetch(gw, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'units.push', key: key, rows: uDirty.map(unitToRow_) }), cache: 'no-store' });
                const jU = await rU.json();
                if (jU && jU.ok) {
                    const nowU = Date.now();
                    for (const u of uDirty) { u.syncedAt = nowU; await DB.put('units', u); }
                    uPushed = uDirty.length;
                }
            } catch (e) {}
        }
        CSYNC.lastAt = Date.now();
        CSYNC.lastErr = '';
        CSYNC.pushed = pushed;
        CSYNC.pulled = pulled;
        gwSet('crm.syncAt', String(CSYNC.lastAt));
        gwSet('crm.syncErr', '');
        gwSet('crm.srvCount', String(Number(j2.count || 0)));
        if ((pulled || teamMerged || conflictsFound) && !opts?.quiet) { afterChange(); render(); }
        return { ok: true, pushed: pushed, pulled: pulled, conflicts: conflictsFound, teamUp: teamPushed, teamDown: teamMerged, unitsUp: uPushed, unitsDown: uPulled };
    } catch (e) {
        CSYNC.lastErr = (e && (e.message || e.name)) || 'sync_failed';
        try { gwSet('crm.syncErr', CSYNC.lastErr); } catch (e2) {}
        return { ok: false, error: CSYNC.lastErr };
    } finally { CSYNC.busy = false; }
}

async function syncNowBtn() {
    let r = await syncNow({});
    if (r.skipped === 'busy') { await new Promise((x) => setTimeout(x, 1500)); r = await syncNow({}); }
    if (r.skipped === 'not_configured') { toast(I18N.isEn() ? 'Gateway not set up' : 'البوابة مش متظبطة'); openSettings(); return; }
    if (r.skipped === 'busy') { toast(I18N.isEn() ? 'Sync already running - try again in a second' : 'المزامنة شغالة بالفعل — استنى ثانية وجرب'); openSettings(); return; }
    if (r.ok) toast((I18N.isEn() ? 'Synced: ' : 'اتزامن: ') + (I18N.isEn() ? r.pushed + ' up, ' + r.pulled + ' down' : r.pushed + ' طالع، ' + r.pulled + ' نازل'));
    else toast((I18N.isEn() ? 'Sync failed: ' : 'المزامنة فشلت: ') + (r.error || 'خطأ غير معروف'));
    render();
    openSettings();
}

function gwGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function gwSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function gwBlockHTML() {
    const url = gwGet('crm.gateway');
    const key = gwGet('crm.gateway.key');
    const on = !!(url && key);
    return `
    <div class="rows">
      <div class="row"><span class="lab">${I18N.isEn() ? 'Google Sheet gateway' : 'بوابة Google Sheet'}</span><span class="val">${on ? (I18N.isEn() ? 'connected' : 'مربوطة') : (I18N.isEn() ? 'not set' : 'مش متظبطة')}</span></div>
    </div>
    <div class="field"><label class="field-label">${I18N.isEn() ? 'Gateway URL' : 'لينك البوابة'}</label><span class="input-wrap"><input class="num" id="gw_url" type="url" dir="ltr" value="${esc(url)}" placeholder="https://script.google.com/macros/s/.../exec"></span></div>
    <div class="row"><span class="lab">${I18N.isEn() ? 'Key' : 'المفتاح'}</span><span class="val" dir="ltr">${key ? esc(key.slice(0, 4) + '…' + key.slice(-5)) : (I18N.isEn() ? 'not set' : 'مش متظبط')}</span></div>
    <div class="field"><label class="field-label">${I18N.isEn() ? 'Key (hidden)' : 'المفتاح (مخفي)'}</label><span class="input-wrap"><input class="num" id="gw_key" type="password" dir="ltr" value="${esc(key)}" placeholder="••••" autocomplete="off"></span></div>
    <div style="display:flex;gap:8px">
      <button class="btn ghost" data-act="toggleKey">${I18N.isEn() ? 'Show key' : 'إظهار المفتاح'}</button>
      <button class="btn ghost" data-act="saveGw">${I18N.isEn() ? 'Save' : 'احفظ'}</button>
      <button class="btn ghost" data-act="testGw">${I18N.isEn() ? 'Test' : 'اختبر'}</button>
    </div>
    <p class="hint-line">${I18N.isEn() ? 'Kept on this device only - never in the app code.' : 'بتتخزن على الجهاز ده بس — مش في كود التطبيق.'}</p>`;
}
async function saveGw() {
    const u = ($('#gw_url') || {}).value ? $('#gw_url').value.trim() : '';
    const k = ($('#gw_key') || {}).value ? $('#gw_key').value.trim() : '';
    gwSet('crm.gateway', u);
    gwSet('crm.gateway.key', k);
    toast(I18N.isEn() ? 'Saved on this device' : 'اتحفظ على الجهاز');
    openSettings();
    /* أول ما البوابة تتظبط: اسحب فورًا بدل ما نستنى المؤقت */
    if (u && k) syncNow({ quiet: true }).then(() => { try { render(); openSettings(); } catch (e) {} }).catch(() => {});
}
async function testGw() {
    const u = gwGet('crm.gateway');
    const k = gwGet('crm.gateway.key');
    if (!u) { toast(I18N.isEn() ? 'Set the URL first' : 'حط اللينك الأول'); return; }
    try {
        const r = await fetch(u + '?action=ping&key=' + encodeURIComponent(k), { cache: 'no-store' });
        const j = await r.json();
        toast(j && j.ok ? (I18N.isEn() ? 'Gateway OK' : 'البوابة شغالة') : ((I18N.isEn() ? 'Refused: ' : 'مرفوض: ') + ((j && j.error) || '')));
    } catch (e) {
        toast((I18N.isEn() ? 'Failed: ' : 'فشل: ') + ((e && e.message) || ''));
    }
}

function settingsHTML() {
    const b = S.meta.lastBackupAt ? fmtDateTime(S.meta.lastBackupAt) : 'لسه مفيش';
    return `
    <div class="rows">
      <div class="row"><span class="lab">الإشعارات</span><span class="val">${notifGranted() ? 'مفعّلة ✓' : (notifState() === 'denied' ? 'مرفوضة' : (notifState() === 'brave' ? 'مقفولة على Brave' : 'مقفولة'))}</span></div>
      <p class="hint-line">${notifLine()}</p>
      ${notifButton()}
      ${notifDiagHTML()}
      ${testPushHTML()}
    </div>
    <div class="divider"></div>
    ${gwBlockHTML()}
    <div class="rows">
      <div class="row"><span class="lab">${I18N.isEn() ? 'Last sync' : 'آخر مزامنة'}</span><span class="val">${CSYNC.lastAt ? fmtDateTime(CSYNC.lastAt) : (I18N.isEn() ? 'never' : 'لسه')}</span></div>
      ${CSYNC.lastErr ? `<div class="row"><span class="lab">${I18N.isEn() ? 'Last error' : 'آخر خطأ'}</span><span class="val">${esc(CSYNC.lastErr)}</span></div>` : ''}
      <button class="btn ghost block" style="margin:8px 0 0" data-act="syncNow2">${I18N.isEn() ? 'Sync now' : 'زامن دلوقتي'}</button>
      ${syncStrip()}
    </div>
    <div class="divider"></div>
    <div class="divider"></div>
    <div class="rows">
      <div class="row"><span class="lab">${I18N.isEn() ? 'This device' : 'الجهاز ده'}</span><span class="val">${esc(S.me || (I18N.isEn() ? 'not set' : 'مش متحدد'))}</span></div>
      <div class="row"><span class="lab">${I18N.isEn() ? 'Role' : 'الدور'}</span><span class="val">${esc(roleLabel(myRole()))}</span></div>
      ${(S.conflicts && S.conflicts.length) ? `<button class="btn ghost block" style="margin:8px 0 0" data-act="conflictSheet">${I18N.isEn() ? 'Needs review' : 'محتاج مراجعة'} (${S.conflicts.length})</button>` : ''}
      <button class="btn ghost block" style="margin:8px 0 0" data-act="teamSheet">${I18N.isEn() ? 'Team & roles' : 'الفريق والأدوار'}</button>
    </div>
    <div class="divider"></div>
    <div class="rows">
      <div class="row"><span class="lab">${I18N.isEn() ? 'Language' : 'اللغة / Language'}</span><span class="val">${I18N.isEn() ? 'English' : 'عربي'}</span></div>
      <button class="btn ghost block" style="margin:8px 0 0" data-act="toggleLang">${I18N.isEn() ? 'عربي' : 'English'}</button>
    </div>
    <div class="divider"></div>
    <div class="rows">
      <div class="row"><span class="lab">إصدار المخطط</span><span class="val">${DB.SCHEMA}</span></div>
      <div class="row"><span class="lab">التخزين</span><span class="val">IndexedDB</span></div>
      <div class="row"><span class="lab">العملاء</span><span class="val">${S.data.clients.length}</span></div>
      <div class="row"><span class="lab">الوحدات</span><span class="val">${S.data.units.length}</span></div>
      <div class="row"><span class="lab">سجل النشاط</span><span class="val">${S.data.activities.length}</span></div>
      <div class="row"><span class="lab">آخر نسخة احتياطية</span><span class="val">${esc(b)}</span></div>
    </div>
    <div class="divider"></div>
    <div class="row"><span class="lab">قفل التطبيق <small>بكود على الأجهزة الجديدة، والجهاز ده بيفضل مفتوح لحد ما تقفله</small></span><span class="val">مفعّل</span></div>
    ${S.lock.bioAvailable ? `<div class="row"><span class="lab">فتح بالبصمة <small>اختياري — البصمة جزء من قفل الشاشة، مش تشفير</small></span><span class="val">${S.lock.bioOn ? 'مفعّلة' : 'مقفولة'}</span></div>
      <button class="btn ${S.lock.bioOn ? 'ghost' : 'gold'} block" style="margin:8px 0 0" data-act="${S.lock.bioOn ? 'removeBio' : 'registerBio'}">${S.lock.bioOn ? 'شيل البصمة' : 'فعّل البصمة'}</button>`
    : `<div class="row"><span class="lab">فتح بالبصمة</span><span class="val">الجهاز مش بيدعمها</span></div>`}
    <div class="actions" style="margin:8px 0 0">
      <button class="btn ghost" data-act="lockNow">اقفل دلوقتي</button>
      <button class="btn ghost" data-act="openChangeCode">تغيير الكود</button>
    </div>
    <div class="divider"></div>
    <div class="actions" style="margin:0">
      <button class="btn gold" data-act="exportJson">تصدير JSON</button>
      <button class="btn ghost" data-act="exportCsv">تصدير CSV</button>
      <button class="btn ghost" data-act="snapshotNow">نسخة احتياطية الآن</button>
      <button class="btn ghost" data-act="openRestore">استرجاع نسخة</button>
      <button class="btn ghost wide" data-act="pickImport">استيراد JSON</button>
      <button class="btn ghost wide" data-act="impOpen">استيراد عملاء من ملف (CSV / Excel)</button>
    </div>
    <input type="file" id="importFile" accept="application/json,.json" hidden />
    <div class="divider"></div>
    ${syncSectionHTML()}
    <div class="divider"></div>
    <a class="btn ghost block" href="./privacy.html" target="_blank" rel="noopener" style="text-decoration:none">سياسة الخصوصية</a>
    <div class="divider"></div>
    <button class="btn danger block" data-act="openClear">امسح كل البيانات</button>
    <p class="note">النسخة الاحتياطية بتتخزن محليًا مع كل تعديل، وآخر ${12} نسخة بتتحفظ.</p>`;
}

function openSettings() {
    openSheet('الإعدادات والنسخة', settingsHTML());
    sheetReopen(() => openSettings());
    const inp = $('#importFile');
    if (inp) inp.addEventListener('change', onImportFile);
}

/* ---------- saving a file onto the phone ----------
   Chrome on Android has no download shelf inside the installed app, and a blob
   download started there can be dropped without a word. On Android the file goes
   to the share sheet instead, so he picks where it lands (Files, Drive, WhatsApp).
   Anywhere else, or when sharing is refused, it stays a plain download. */
function isAndroid() {
    return /Android/i.test(navigator.userAgent || '');
}

function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    /* the link stays in the page and the blob stays alive for a while: Android
       Chrome cancels a download whose link is pulled or revoked in the same tick */
    setTimeout(() => { try { a.remove(); } catch (e) {} }, 30000);
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 60000);
}

async function saveFile(blob, filename, title) {
    let file = null;
    try { file = new File([blob], filename, { type: blob.type || 'application/octet-stream' }); } catch (e) { file = null; }
    if (file && isAndroid() && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: title || filename });
            return 'shared';
        } catch (e) {
            if (e && e.name === 'AbortError') return 'cancelled';
        }
    }
    download(blob, filename);
    return 'downloaded';
}

function saveNote(res, kind) {
    if (res === 'shared') toast('اختار مكان حفظ الملف من القائمة');
    else if (res === 'downloaded') toast(kind === 'csv' ? 'اتنزل ملف CSV في التنزيلات' : 'اتنزل ملف JSON في التنزيلات');
}

async function exportJson() {
    const data = DB.buildExport(S.data);
    const res = await saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `crm-backup-${todayISO()}.json`, 'نسخة CRM');
    saveNote(res, 'json');
}

function csvCell(v) {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

async function exportCsv() {
    const en = I18N.isEn();
    const head = en
        ? ['Name', 'Mobile', 'Budget from', 'Budget to', 'Areas', 'Type', 'Purpose', 'Payment method', 'Stage', 'Follow-up date', 'Delivery year', 'Notes']
        : ['الاسم', 'الموبايل', 'الميزانية من', 'الميزانية إلى', 'المناطق', 'النوع', 'الغرض', 'طريقة الدفع', 'المرحلة', 'تاريخ المتابعة', 'سنة الاستلام', 'ملاحظات'];
    const rows = S.data.clients.map((c) => [
        c.name, c.phone, c.budgetFrom, c.budgetTo, (c.areas || []).join(' / '),
        (c.types || []).map((t) => I18N.tr(typeLabel(t))).join(' / '), I18N.tr(c.purpose), I18N.tr(c.payMethod), I18N.tr(stageLabel(c.stage)),
        c.nextFollowUp, c.deliveryBy, c.notes
    ]);
    const csv = '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const res = await saveFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `crm-clients-${todayISO()}.csv`, 'عملاء CRM');
    saveNote(res, 'csv');
}

async function snapshotNow() {
    await DB.snapshot(S.data);
    S.meta.lastBackupAt = await DB.getMeta('lastBackupAt', null);
    render();
    toast('اتعملت نسخة احتياطية');
}

async function openRestore() {
    const list = await DB.listBackups();
    openSheet('استرجاع نسخة', list.length ? `
      <p class="hint-line">اختار النسخة اللي ترجع لها. البيانات الحالية بتتستبدل باللي في النسخة.</p>
      <div class="list">${list.map((b) => `<button class="li" data-act="restoreBackup" data-id="${b.id}">
        <span class="li-main"><span class="li-top"><span class="li-name">${esc(fmtDateTime(b.at))}</span></span>
        <span class="li-sub">${pl(b.counts.clients, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')} · ${pl(b.counts.units, 'وحدة واحدة', 'وحدتين', 'وحدات', 'وحدة', 'وحدات')} · ${pl(b.counts.activities, 'نشاط واحد', 'نشاطين', 'أنشطة', 'نشاط', 'نشاط')}</span></span>
        <span class="li-side">‹</span></button>`).join('')}</div>` : `<div class="empty" style="margin:0">مفيش نسخ احتياطية لسه.</div>`);
    sheetReopen(() => openRestore());
}

async function restoreBackup(id) {
    const list = await DB.listBackups();
    const b = list.find((x) => x.id === id);
    if (!b) return;
    await DB.replaceAll(b.data);
    await loadData();
    closeSheet();
    render();
    toast('اترجع النسخة');
}

function openClear() {
    openSheet('مسح كل البيانات', `
      <p class="hint-line">ده بيمسح كل العملاء والوحدات وسجل النشاط من الجهاز. النسخ الاحتياطية بتفضل موجودة وتقدر ترجع منها.</p>
      <div class="toggle-row"><span class="t-label">أنا متأكد إن عايز أمسح</span>
        <button type="button" class="switch" id="clearOk" role="switch" aria-checked="false" aria-label="تأكيد المسح"></button></div>
      <button class="btn danger block" style="margin-top:10px" data-act="doClear" id="clearBtn" disabled>امسح دلوقتي</button>`);
    sheetReopen(() => openClear());
    const sw = $('#clearOk');
    sw.addEventListener('click', () => {
        const on = sw.getAttribute('aria-checked') !== 'true';
        sw.setAttribute('aria-checked', String(on));
        $('#clearBtn').disabled = !on;
    });
}

async function doClear() {
    await DB.snapshot(S.data);
    await DB.clearAll();
    S.data = { clients: [], units: [], activities: [] };
    S.ui.matchClientId = null;
    S.ui.matchUnitId = null;
    S.ui.searchF = null;
    closeSheet();
    render();
    toast('اتمسحت البيانات — النسخة الاحتياطية موجودة');
}

function pickImport() {
    const inp = $('#importFile');
    if (inp) inp.click();
}

function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        let obj;
        try { obj = JSON.parse(String(reader.result)); } catch (err) {
            openSheet('الملف مرفوض', `<div class="empty" style="margin:0">الملف مش JSON صالح — مش ملف نسخة احتياطية.</div>
              <p class="note">البيانات الحالية زي ما هي، مفيش حاجة اتغيرت.</p>`);
            return;
        }
        const errs = DB.validateBackup(obj);
        if (errs.length) {
            openSheet('الملف مرفوض', `<div class="empty" style="margin:0">${errs.slice(0, 5).map(esc).join('<br>')}</div>
              <p class="note">البيانات الحالية زي ما هي، مفيش حاجة اتغيرت.</p>`);
            return;
        }
        openSheet('استيراد نسخة', `
          <p class="hint-line">الملف سليم: ${pl(obj.clients.length, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')} · ${pl(obj.units.length, 'وحدة واحدة', 'وحدتين', 'وحدات', 'وحدة', 'وحدات')} · ${pl(obj.activities.length, 'نشاط واحد', 'نشاطين', 'أنشطة', 'نشاط', 'نشاط')}.</p>
          <p class="hint-line">لو أكملت، البيانات الحالية بتتستبدل باللي في الملف.</p>
          <button class="btn primary block" style="margin-top:10px" data-act="doImport" data-id="pending">استبدل بالملف</button>`);
        S.ui.pendingImport = obj;
    };
    reader.readAsText(file);
}

async function doImport() {
    const obj = S.ui.pendingImport;
    if (!obj) return;
    const before = { clients: S.data.clients.slice(), units: S.data.units.slice(), activities: S.data.activities.slice() };
    await DB.snapshot(S.data);
    try {
        await DB.replaceAll(obj);
        await loadData();
        S.ui.pendingImport = null;
        closeSheet();
        render();
        toast('تم الاستيراد');
    } catch (e) {
        try { await DB.replaceAll(before); await loadData(); render(); } catch (e2) { /* النسخة المحلية لسه موجودة */ }
        S.ui.pendingImport = null;
        openSheet('الاستيراد مرفوض', `<div class="empty" style="margin:0">مقدرتش أحفظ الملف على الجهاز.</div>
          <p class="note">البيانات القديمة رجعت زي ما كانت، مفيش حاجة اتغيرت.</p>`);
    }
}

/* ---------- client lifecycle: archive, return date, phone match, interests ---------- */
const isoOf = (ts) => { const d = new Date(Number(ts) || Date.now()); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function returningClients() {
    const t = todayISO();
    return S.data.clients
        .filter((c) => c.archivedAt && c.returnAt && c.returnAt <= t)
        .sort((a, b) => (a.returnAt < b.returnAt ? -1 : a.returnAt > b.returnAt ? 1 : 0));
}

function backRow(c, today) {
    const late = daysDiff(today, c.returnAt);
    const badge = late > 0 ? `<span class="chip warn">مستني من ${arDays(late)}</span>` : `<span class="chip ok">رجوع النهاردة</span>`;
    return `<button class="li" data-act="openClient" data-id="${c.id}">
      <span class="li-main">
        <span class="li-top"><span class="li-name">${esc(c.name)}</span>${badge}</span>
        <span class="li-sub">${esc(c.phone || 'من غير رقم')} · ${esc(c.archiveReason || 'مؤرشف')}</span>
      </span>
      <span class="li-side">‹</span>
    </button>`;
}

function normPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('20')) d = '0' + d.slice(2);
    return d.slice(-10);
}

function findByPhone(phone) {
    const k = normPhone(phone);
    if (!k) return null;
    return S.data.clients.find((c) => normPhone(c.phone) === k) || null;
}

const ARCHIVE_REASONS = ['السعر عالي', 'لقى حاجة تانية', 'مش جاهز دلوقتي', 'مش بيرد', 'سبب تاني'];
const RETURN_PERIODS = [{ v: '30', t: 'بعد شهر' }, { v: '60', t: 'بعد شهرين' }, { v: '90', t: 'بعد 3 شهور' }, { v: '180', t: 'بعد 6 شهور' }, { v: '365', t: 'بعد سنة' }, { v: '0', t: 'مفيش ميعاد' }];

function openArchive(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    openSheet('مش مهتم دلوقتي', `
      <p class="hint-line">العميل بيتأرشف مش بيتمسح: تاريخه وسجل نشاطه وعروضه بيفضلوا. وبيرجع لوحده في «رجعوا تاني» بعد المدة اللي تختارها.</p>
      <div class="field"><div class="field-top"><span class="field-label">السبب</span></div>
        <div class="seg">${ARCHIVE_REASONS.map((r, i) => `<button type="button" data-seg="archReason" data-v="${r}" aria-pressed="${i === 0}">${r}</button>`).join('')}</div></div>
      <div class="field"><div class="field-top"><span class="field-label">تفاصيل <span class="opt">اختياري</span></span></div>
        <span class="input-wrap"><input class="num txt-ar" id="a_note" type="text" placeholder="مثال: قال السعر فوق ميزانيته" autocomplete="off"></span></div>
      <div class="field"><div class="field-top"><span class="field-label">يرجع بعد</span></div>
        <span class="input-wrap"><select class="sel" id="a_days">${RETURN_PERIODS.map((r) => `<option value="${r.v}" ${r.v === '30' ? 'selected' : ''}>${r.t}</option>`).join('')}</select></span></div>
      <div class="actions" style="margin:10px 0 0">
        <button class="btn primary" data-act="doArchive" data-id="${c.id}">أرشفه</button>
        <button class="btn ghost" data-act="closeSheet">إلغاء</button>
      </div>`);
    sheetReopen(() => openArchive(clientId));
}

async function doArchive(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    const reason = segValue('archReason', ARCHIVE_REASONS[0]);
    const note = (($('#a_note') || {}).value || '').trim();
    const days = Number(($('#a_days') || {}).value || 0);
    const ts = Date.now();
    c.archivedAt = ts;
    c.archiveReason = note ? `${reason} — ${note}` : reason;
    c.returnAfterDays = days;
    c.returnAt = days > 0 ? addDays(todayISO(), days) : '';
    c.stageBeforeArchive = c.stage;
    c.updatedAt = ts;
    await DB.put('clients', c);
    const row = { id: uid('ac'), clientId, type: 'أرشيف', ts, date: todayISO(), result: c.archiveReason + (days > 0 ? ` · يرجع بعد ${days} يوم` : ' · من غير ميعاد رجوع'), nextStep: '' };
    await DB.put('activities', row);
    S.data.activities.push(row);
    afterChange();
    closeSheet();
    render();
    toast(days > 0 ? `اتأرشف — هيرجع في «رجعوا تاني» بعد ${days} يوم` : 'اتأرشف من غير ميعاد رجوع');
}

async function unarchiveClient(clientId, silent) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    c.archivedAt = null;
    c.archiveReason = '';
    c.returnAt = '';
    c.returnAfterDays = 0;
    c.stage = c.stageBeforeArchive || 'contacted';
    delete c.stageBeforeArchive;
    if (!c.nextFollowUp) c.nextFollowUp = addDays(todayISO(), 3);
    c.updatedAt = Date.now();
    await DB.put('clients', c);
    if (!silent) {
        const row = { id: uid('ac'), clientId, type: 'رجع تاني', ts: Date.now(), date: todayISO(), result: 'رجع من الأرشيف على نفس الكارت', nextStep: '' };
        await DB.put('activities', row);
        S.data.activities.push(row);
    }
    afterChange();
    closeSheet();
    render();
    openClient(clientId);
    toast('رجع على نفس الكارت بتاريخه');
}

function pushInterest(c, d) {
    const cur = {
        areas: d.areas || [], types: d.types || [], purpose: d.purpose, payMethod: d.payMethod,
        budgetFrom: d.budgetFrom, budgetTo: d.budgetTo
    };
    c.interests = Array.isArray(c.interests) ? c.interests.slice() : [];
    if (!c.interests.length && ((c.areas || []).length || (c.types || []).length)) {
        c.interests.push(Object.assign({ at: c.createdAt || Date.now() }, {
            areas: c.areas || [], types: c.types || [], purpose: c.purpose, payMethod: c.payMethod,
            budgetFrom: c.budgetFrom, budgetTo: c.budgetTo
        }));
    }
    const last = c.interests[c.interests.length - 1];
    const changed = !last
        || JSON.stringify(last.areas) !== JSON.stringify(cur.areas)
        || JSON.stringify(last.types) !== JSON.stringify(cur.types);
    if (changed) c.interests.push(Object.assign({ at: Date.now() }, cur));
    else Object.assign(last, cur);
    Object.assign(c, cur);
}

function openDuplicateSheet(existing, draft) {
    const acts = S.data.activities.filter((a) => a.clientId === existing.id).length;
    openSheet('الرقم ده مسجل قبل كده', `
      <p class="hint-line">الموبايل ${esc(draft.phone)} على كارت «${esc(existing.name)}»${existing.archivedAt ? ' — مؤرشف' : ''}.</p>
      <div class="rows">
        <div class="row"><span class="lab">المرحلة</span><span class="val">${stageChip(existing.stage)}</span></div>
        <div class="row"><span class="lab">متابعة في</span><span class="val">${esc(existing.nextFollowUp ? fmtDate(existing.nextFollowUp) : 'بدون متابعة')}</span></div>
        <div class="row"><span class="lab">سجل النشاط</span><span class="val">${pl(acts, 'صف واحد', 'صفين', 'صفوف', 'صف', 'صفوف')}</span></div>
        ${existing.archivedAt ? `<div class="row"><span class="lab">سبب الأرشفة</span><span class="val">${esc(existing.archiveReason || '—')}</span></div>` : ''}
      </div>
      <p class="hint-line">لو ده نفس العميل، رجّعه على الكارت ده: اهتمامه القديم بيفضل، والطلب الجديد بيتضاف جنبه.</p>
      <button class="btn primary block" style="margin-top:10px" data-act="mergeInto" data-id="${existing.id}">رجّعه على نفس الكارت</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="openClient" data-id="${existing.id}">افتح الكارت</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="forceNewClient">لأ، ده عميل جديد</button>`);
    sheetReopen(() => openDuplicateSheet(existing, draft));
    S.ui.dupDraft = draft;
}

const keepOld = (nv, ov) => {
    if (Array.isArray(nv)) return nv.length ? nv : ov;
    if (typeof nv === 'string') return nv.trim() ? nv : ov;
    if (typeof nv === 'number') return nv > 0 ? nv : ov;
    return nv == null ? ov : nv;
};

async function mergeInto(existingId) {
    const existing = S.data.clients.find((x) => x.id === existingId);
    const d = S.ui.dupDraft;
    if (!existing || !d) return;
    // anything the new form left empty keeps the old value — the card is never blanked
    const merged = {
        areas: keepOld(d.areas, existing.areas || []),
        types: keepOld(d.types, existing.types || []),
        purpose: keepOld(d.purpose, existing.purpose),
        payMethod: keepOld(d.payMethod, existing.payMethod),
        budgetFrom: keepOld(d.budgetFrom, existing.budgetFrom),
        budgetTo: keepOld(d.budgetTo, existing.budgetTo),
        deliveryBy: keepOld(d.deliveryBy, existing.deliveryBy)
    };
    pushInterest(existing, merged);
    Object.assign(existing, merged);
    if (d.notes) existing.notes = existing.notes ? existing.notes + '\n' + d.notes : d.notes;
    const wasArchived = !!existing.archivedAt;
    existing.archivedAt = null;
    existing.archiveReason = '';
    existing.returnAt = '';
    existing.returnAfterDays = 0;
    if (wasArchived) { existing.stage = existing.stageBeforeArchive || 'contacted'; delete existing.stageBeforeArchive; }
    existing.updatedAt = Date.now();
    await DB.put('clients', existing);
    const row = { id: uid('ac'), clientId: existing.id, type: 'رجع تاني', ts: Date.now(), date: todayISO(), result: 'رجع على نفس الكارت بطلب جديد', nextStep: '' };
    await DB.put('activities', row);
    S.data.activities.push(row);
    S.ui.dupDraft = null;
    afterChange();
    closeSheet();
    render();
    openClient(existing.id);
    toast('رجع على نفس الكارت — والطلب الجديد اتضاف');
}

async function forceNewClient() {
    const d = S.ui.dupDraft;
    if (!d) return;
    const obj = Object.assign({}, d, {
        id: uid('cl'), createdAt: Date.now(), updatedAt: Date.now(),
        interests: [{ at: Date.now(), areas: d.areas, types: d.types, purpose: d.purpose, payMethod: d.payMethod, budgetFrom: d.budgetFrom, budgetTo: d.budgetTo }]
    });
    await DB.put('clients', obj);
    S.data.clients.push(obj);
    S.ui.dupDraft = null;
    afterChange();
    closeSheet();
    render();
    toast('العميل اتضاف ككارت جديد');
}

/* ---------- google sync wiring ---------- */
function afterChange() {
    DB.scheduleSnapshot(S.data);
    SYNC.scheduleSync(() => runSync({ auto: true }));
    schedulePush();
}

/* أي تغيير محلي يترفع للسيرفر فورًا بدل ما نستنى مؤقت الدقيقتين */
let pushTimer = null;
function schedulePush() {
    try { clearTimeout(pushTimer); } catch (e) {}
    pushTimer = setTimeout(() => {
        syncNow({ quiet: true }).then((r) => { try { if (r && r.ok) render(); } catch (e) {} }).catch(() => {});
    }, 1200);
}

function syncStrip() {
    const gw = gwGet('crm.gateway');
    const at = Number(gwGet('crm.syncAt') || 0);
    const err = gwGet('crm.syncErr') || '';
    const srv = Number(gwGet('crm.srvCount') || 0);
    const n = S.data.clients.filter((c) => !c.archivedAt).length;
    const fix = `<b data-act="syncNow2" style="text-decoration:underline;cursor:pointer">زامن دلوقتي</b>`;
    if (!gw) return `<div class="warn-box" style="margin:10px 0 0">البوابة مش متظبطة على الجهاز ده — اللي بتكتبه هنا محفوظ في المتصفح ده بس.</div>`;
    if (err) return `<div class="warn-box" style="margin:10px 0 0">آخر مزامنة فشلت (${esc(err)}) — بياناتك على الجهاز ده. ${fix}</div>`;
    const pending = S.data.clients.filter((c) => !c.syncedAt || Number(c.updatedAt || 0) > Number(c.syncedAt || 0)).length;
    if (pending) return `<div class="warn-box" style="margin:10px 0 0">${pending} تغيير على الجهاز ده لسه ما اترفعش للسيرفر. ${fix}</div>`;
    if (!at) return `<div class="warn-box" style="margin:10px 0 0">لسه ما اتزامنش من الجهاز ده. ${fix}</div>`;
    return `<p class="hint-line" style="margin:8px 2px 0">محفوظ على السيرفر · ${n} عميل · آخر مزامنة ${at ? esc(fmtDateTime(at)) : 'لسه'}</p>`;
}

const countOf = (d) => ({
    clients: (d.clients || []).length, units: (d.units || []).length, activities: (d.activities || []).length
});

function syncSectionHTML() {
    const configured = SYNC.configured();
    const st = SYNC.sync;
    const status = !configured ? 'محتاج إعداد' : st.connected ? 'متصل' : 'مش متصل';
    return `
    <div class="divider"></div>
    <div class="card-head" style="margin-bottom:4px"><h2 class="card-title">مزامنة جوجل</h2><span class="card-hint">${status}</span></div>
    <p class="hint-line">كل جهاز بيربط حسابه هو. الملف بيتخزن في المساحة المخفية بتاعة التطبيق في درايفك (appDataFolder) ومش بيظهر في ملفاتك.</p>
    ${configured ? `
      <div class="actions" style="margin:8px 0 0">
        <button class="btn ${st.connected ? 'ghost' : 'gold'}" data-act="syncConnect">${st.connected ? 'متصل ✓' : 'اربط جوجل'}</button>
        <button class="btn ghost" data-act="syncNowBtn" ${st.connected ? '' : 'disabled'}>زامن دلوقتي</button>
      </div>
      ${st.connected ? `<button class="btn ghost block" style="margin-top:8px" data-act="syncDisconnect">افصل الحساب</button>` : ''}
      <p class="note">آخر مزامنة: ${st.lastSyncAt ? esc(fmtDateTime(st.lastSyncAt)) : 'لسه'}${st.error ? ` · آخر خطأ: ${esc(st.error)}` : ''}</p>`
    : `<div class="warn-box">زرار «اربط جوجل» معطّل لحد ما يتحط Client ID في ملف الإعداد <span class="ltr">crm/config.js</span>. التصدير والاستيراد شغالين عادي من غير مزامنة.</div>
       <button class="btn ghost block" style="margin-top:8px" disabled>اربط جوجل — محتاج الإعداد</button>`}`;
}

async function runSync(opts) {
    const { interactive = false, auto = false } = opts || {};
    if (!SYNC.configured()) return;
    const lastSyncAt = await DB.getMeta('lastSyncAt', null);
    const res = await SYNC.syncNow({
        data: S.data, lastSyncAt, interactive,
        apply: async (remote) => { await DB.replaceAll(remote.data); await loadData(); }
    });
    if (res.action === 'conflict') { openConflict(res); return; }
    if (res.action === 'pull') { await loadData(); render(); if (!auto) toast('اتحدث من الدرايف'); }
    else if (res.action === 'push' && !auto) toast('اتزامن مع الدرايف');
    else if (res.action === 'same' && !auto) toast('كله متزامن');
    else if (res.action === 'error' && !auto) toast('المزامنة فشلت: ' + (SYNC.sync.error || ''));
    if (res.action !== 'conflict') await DB.setMeta('lastSyncAt', SYNC.sync.lastSyncAt || lastSyncAt);
    if (!auto) render();
}

function openConflict(res) {
    S.ui.conflict = res;
    const l = countOf(S.data);
    const r = countOf(res.remote.data);
    openSheet('مين يكسب؟', `
      <p class="hint-line">الجهاز والدرايف فيهم نسختين مختلفتين، والاتنين اتغيروا. مفيش دمج أوتوماتيك — اختار النسخة اللي تكسب.</p>
      <div class="rows">
        <div class="row"><span class="lab">نسخة الجهاز <small>${esc(fmtDateTime(res.localSavedAt))}</small></span><span class="val">${pl(l.clients, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')} · ${pl(l.units, 'وحدة واحدة', 'وحدتين', 'وحدات', 'وحدة', 'وحدات')}</span></div>
        <div class="row"><span class="lab">نسخة الدرايف <small>${esc(fmtDateTime(res.remoteSavedAt))}</small></span><span class="val">${pl(r.clients, 'عميل واحد', 'عميلين', 'عملاء', 'عميل', 'عملاء')} · ${pl(r.units, 'وحدة واحدة', 'وحدتين', 'وحدات', 'وحدة', 'وحدات')}</span></div>
      </div>
      <div class="actions" style="margin:10px 0 0">
        <button class="btn primary" data-act="syncTakeLocal">نسخة الجهاز تكسب</button>
        <button class="btn ghost" data-act="syncTakeRemote">نسخة الدرايف تكسب</button>
      </div>`);
    sheetReopen(() => openConflict(res));
}

async function syncTakeLocal() {
    const res = S.ui.conflict;
    if (!res) return;
    try {
        await SYNC.pushForce(S.data, res.file ? res.file.id : null);
        await DB.setMeta('lastSyncAt', Date.now());
        closeSheet();
        render();
        toast('نسخة الجهاز اتبعتت للدرايف');
    } catch (e) { toast('فشل: ' + (e.message || e)); }
}

async function syncTakeRemote() {
    const res = S.ui.conflict;
    if (!res) return;
    await DB.replaceAll(res.remote.data);
    await loadData();
    await DB.setMeta('lastSyncAt', Date.now());
    closeSheet();
    render();
    toast('اتاخدت نسخة الدرايف');
}

/* ---------- events ---------- */
function onClick(e) {
    const nav = e.target.closest('[data-nav]');
    if (nav) { go(nav.dataset.nav); return; }

    const gostat = e.target.closest('[data-gostat]');
    if (gostat) { statGo(gostat.dataset.gostat); return; }

    const seg = e.target.closest('[data-seg]');
    if (seg) {
        const k = seg.dataset.seg;
        if (k === 'downMode' || k === 'freq') {
            S.calc[k] = seg.dataset.v;
            render();
            return;
        }
        $$(`[data-seg="${k}"]`).forEach((x) => x.setAttribute('aria-pressed', 'false'));
        seg.setAttribute('aria-pressed', 'true');
        return;
    }

    const actType = e.target.closest('[data-acttype]');
    if (actType) { S.ui.actType = actType.dataset.acttype; openAllActivity(); return; }

    const dueTab = e.target.closest('[data-duetab]');
    if (dueTab) { S.ui.dueTab = dueTab.dataset.duetab; render(); return; }

    const stageBtn = e.target.closest('[data-stage]');
    if (stageBtn) { S.ui.stage = stageBtn.dataset.stage; render(); return; }

    const lateBtn = e.target.closest('[data-late]');
    if (lateBtn) { S.ui.lateOnly = !S.ui.lateOnly; render(); return; }

    const dueBtn = e.target.closest('[data-due]');
    if (dueBtn) { S.ui.dueOnly = !S.ui.dueOnly; render(); return; }

    const fSrc = e.target.closest('[data-fsrc]');
    if (fSrc) { S.ui.fSrc = fSrc.dataset.fsrc; render(); return; }

    const fArea = e.target.closest('[data-farea]');
    if (fArea) { S.ui.fArea = fArea.dataset.farea; render(); return; }

    const ustat = e.target.closest('[data-ustatus]');
    if (ustat) { S.ui.unitStatus = ustat.dataset.ustatus; render(); return; }

    const uarea = e.target.closest('[data-uarea]');
    if (uarea) { S.ui.uArea = uarea.dataset.uarea; render(); return; }

    const reprange = e.target.closest('[data-reprange]');
    if (reprange) { S.ui.repRange = Number(reprange.dataset.reprange); render(); return; }

    const repust = e.target.closest('[data-repustatus]');
    if (repust) { S.ui.repUnitStatus = repust.dataset.repustatus; render(); return; }

    const repusort = e.target.closest('[data-repusort]');
    if (repusort) { S.ui.repUnitSort = repusort.dataset.repusort; render(); return; }

    const repuarea = e.target.closest('[data-repuarea]');
    if (repuarea) { S.ui.repUnitArea = repuarea.dataset.repuarea; render(); return; }

    const mm = e.target.closest('[data-match]');
    if (mm) { S.ui.matchMode = mm.dataset.match; render(); return; }

    const ex = e.target.closest('[data-example]');
    if (ex) {
        S.ui.searchQ = ex.dataset.example;
        S.ui.searchF = parseQuery(S.ui.searchQ);
        render();
        return;
    }

    const fix = e.target.closest('[data-fix]');
    if (fix) {
        const f = S.ui.searchF;
        if (!f) return;
        const k = fix.dataset.fix;
        f[k] = fix.dataset.v;
        if (k === 'area') f.areas = [fix.dataset.v];
        if (k === 'type' || k === 'area' || k === 'status') {
            f.chips = rebuildChips(f);
            closeSheet();
            render();
        }
        return;
    }

    const act = e.target.closest('[data-act]');
    if (!act) return;
    const id = act.dataset.id;
    if (READONLY_ACTS.indexOf(act.dataset.act) > -1 && !canEdit()) {
        toast(I18N.isEn() ? 'Read only account - no editing' : 'حساب قراءة بس — مفيش تعديل');
        return;
    }
    switch (act.dataset.act) {
        case 'closeSheet': closeSheet(); break;
        case 'toggleLang': toggleLang(); break;
        case 'openSettings': openSettings(); break;
        case 'enableNotif': enableNotifications_(); break;
        case 'testPush': testNotifPush_(); break;
        case 'toggleKey': {
            const inp = $('#gw_key');
            if (inp) {
                const show = inp.type === 'password';
                inp.type = show ? 'text' : 'password';
                const btn = e.target && e.target.closest ? e.target.closest('[data-act="toggleKey"]') : null;
                if (btn) btn.textContent = show ? (I18N.isEn() ? 'Hide key' : 'إخفاء المفتاح') : (I18N.isEn() ? 'Show key' : 'إظهار المفتاح');
            }
            break;
        }
        case 'teamSheet': teamSheet(); break;
        case 'saveGw': saveGw(); break;
        case 'testGw': testGw(); break;
        case 'syncNow2': syncNowBtn(); break;
        case 'teamAdd': teamAdd(); break;
        case 'teamDel': teamDel(id); break;
        case 'pickMe': pickMe(id); break;
        case 'conflictSheet': conflictSheet(); break;
        case 'assignSheet': assignSheet(); break;
        case 'assignDo': assignDo(); break;
        case 'cfLocal': resolveConflict(id, 'local'); break;
        case 'cfRemote': resolveConflict(id, 'remote'); break;
        case 'claimLead': claimLead(); break;
        case 'setMe': setMe(id); break;
        case 'impOpen': impOpen(); break;
        case 'impDo': impDo(); break;
        case 'impSheet': impFromSheet(); break;
        case 'impGmail': impGmailList(); break;
        case 'impGmailGet': impGmailGet(id, act.dataset.name); break;
        case 'saveCode': saveCode(); break;
        case 'confirmRecovery': confirmRecovery(); break;
        case 'copyRecovery': copyRecovery(); break;
        case 'printRecovery': printRecovery(); break;
        case 'openForgot': openForgot(); break;
        case 'doRecover': doRecover(); break;
        case 'saveReset': saveReset(); break;
        case 'backToLock': S.lock.mode = 'locked'; S.lock.err = ''; render(); break;
        case 'restoreFromDrive': restoreFromDrive(); break;
        case 'recoverWithGoogle': recoverWithGoogle(); break;
        case 'wipeFromLock': wipeFromLock(); break;
        case 'doWipeFromLock': doWipeFromLock(); break;
        case 'bioUnlock': bioUnlock(); break;
        case 'showCode': S.lock.useCode = true; render(); break;
        case 'registerBio': registerBio(); break;
        case 'removeBio': removeBio(); break;
        case 'unlock': doUnlock(); break;
        case 'lockNow': lockNow(); break;
        case 'syncConnect': syncConnect(); break;
        case 'syncNowBtn': runSync({ interactive: true }); break;
        case 'syncDisconnect': SYNC.disconnect(); render(); toast('اتفصل الحساب'); break;
        case 'syncTakeLocal': syncTakeLocal(); break;
        case 'syncTakeRemote': syncTakeRemote(); break;
        case 'openChangeCode': openChangeCode(); break;
        case 'doChangeCode': doChangeCode(); break;
        case 'newClient': openClientForm(null); break;
        case 'editClient': openClientForm(id); break;
        case 'saveClient': saveClient(id); break;
        case 'deleteClient': confirmDeleteClient(id); break;
        case 'reallyDeleteClient': reallyDeleteClient(id); break;
        case 'openClient': openClient(id); break;
        case 'touchClient': openTouchForm(id); break;
        case 'archiveClient': openArchive(id); break;
        case 'doArchive': doArchive(id); break;
        case 'unarchiveClient': unarchiveClient(id); break;
        case 'mergeInto': mergeInto(id); break;
        case 'forceNewClient': forceNewClient(); break;
        case 'offerClient': openOffer(id); break;
        case 'offerPickUnit': offerPickUnit(id, act.dataset.unit); break;
        case 'offerOpen': offerOpen(id); break;
        case 'offerSent': offerSent(id); break;
        case 'offerFromCalc': offerFromCalc(); break;
        case 'offerFromCalcFor': openOfferCompose(id, payloadFromCalc()); break;
        case 'offerPickClient': offerPickClient(id); break;
        case 'saveTouch': saveTouch(id); break;
        case 'newUnit': openUnitForm(null); break;
        case 'editUnit': openUnitForm(id); break;
        case 'saveUnit': saveUnit(id); break;
        case 'deleteUnit': confirmDeleteUnit(id); break;
        case 'reallyDeleteUnit': reallyDeleteUnit(id); break;
        case 'openUnit': openUnit(id); break;
        case 'allActivity': openAllActivity(); break;
        case 'runSearch': runSearch(); break;
        case 'fixChip': openFix(act.dataset.k); break;
        case 'resetSearch': S.ui.searchF = null; S.ui.searchQ = ''; render(); break;
        case 'savePriceFix': savePriceFix(); break;
        case 'saveDeliveryFix': saveDeliveryFix(); break;
        case 'clearChip': clearChip(act.dataset.k); break;
        case 'fillFromUnit': openUnitPicker(); break;
        case 'pickUnit': fillCalcFromUnit(id); break;
        case 'calcUnit': fillCalcFromUnit(id); break;
        case 'matchClient': openClientMatch(id); break;
        case 'matchUnit': S.ui.matchMode = 'unit'; S.ui.matchUnitId = id; closeSheet(); go('match'); break;
        case 'calcClient': calcFromClient(id); break;
        case 'waClient': waClient(id); break;
        case 'callClient': callClient(id); break;
        case 'msgClient': msgClient(id); break;
        case 'copyMsg': copyMsg(); break;
        case 'sendMsg': sendMsg(id); break;
        case 'exportJson': exportJson(); break;
        case 'exportCsv': exportCsv(); break;
        case 'snapshotNow': snapshotNow(); break;
        case 'openRestore': openRestore(); break;
        case 'restoreBackup': restoreBackup(id); break;
        case 'rescueRestore': rescueRestore(); break;
        case 'repairData': repairDataNow(); break;
        case 'rescueExport': exportJson(); break;
        case 'rescueReload': location.reload(); break;
        case 'pickImport': pickImport(); break;
        case 'doImport': doImport(); break;
        case 'openClear': openClear(); break;
        case 'doClear': doClear(); break;
        default: break;
    }
}

function onInput(e) {
    const t = e.target;
    if (t.id === 'lockCode' || t.id === 'lockCode2') return;
    if (t.id === 'homeSearch' || t.id === 'clientSearch') { S.ui.q = t.value; renderKeep(t.id); return; }
    if (t.id === 'unitSearch') { S.ui.unitQ = t.value; renderKeep(t.id); return; }
    if (t.id === 'smartQ') { S.ui.searchQ = t.value; return; }
    if (t.id === 'actSearch') { S.ui.actQ = t.value; openAllActivity(); const el = $('#actSearch'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } return; }
    if (['c_price', 'c_down', 'c_years', 'c_balloon', 'c_int', 'c_esc', 'c_deliveryYear', 'c_deliveryExact', 'c_maint', 'c_club', 'c_other'].includes(t.id)) { updateCalcOut(); return; }
}

function bindCalcToggles() {
    const wi = $('#c_useInterest');
    if (wi) wi.addEventListener('click', () => {
        S.calc.useInterest = wi.getAttribute('aria-checked') !== 'true';
        wi.setAttribute('aria-checked', String(S.calc.useInterest));
        $('#c_intWrap').hidden = !S.calc.useInterest;
        updateCalcOut();
    });
    const we = $('#c_useEsc');
    if (we) we.addEventListener('click', () => {
        S.calc.useEsc = we.getAttribute('aria-checked') !== 'true';
        we.setAttribute('aria-checked', String(S.calc.useEsc));
        $('#c_escWrap').hidden = !S.calc.useEsc;
        updateCalcOut();
    });
}

function onChange(e) {
    const t = e.target;
    if (t.id === 'matchClient') { S.ui.matchClientId = t.value; render(); return; }
    if (t.id === 'matchUnit') { S.ui.matchUnitId = t.value; render(); return; }
}

function renderKeep(id) {
    const val = ($('#' + id) || {}).value || '';
    render();
    const el = $('#' + id);
    if (el) { el.value = val; el.focus(); el.setSelectionRange(val.length, val.length); }
}

function runSearch() {
    const q = ($('#smartQ') || {}).value || '';
    S.ui.searchQ = q;
    S.ui.searchF = parseQuery(q);
    render();
}

function savePriceFix() {
    const f = S.ui.searchF;
    if (!f) return;
    f.priceMin = num(($('#fx_min') || {}).value) || null;
    f.priceMax = num(($('#fx_max') || {}).value) || null;
    f.chips = rebuildChips(f);
    closeSheet();
    render();
}

function saveDeliveryFix() {
    const f = S.ui.searchF;
    if (!f) return;
    f.delivery = num(($('#fx_year') || {}).value) || null;
    f.chips = rebuildChips(f);
    closeSheet();
    render();
}

function clearChip(k) {
    const f = S.ui.searchF;
    if (!f) return;
    if (k === 'type') f.type = null;
    if (k === 'area') { f.area = null; f.areas = null; }
    if (k === 'status') f.status = null;
    if (k === 'delivery') f.delivery = null;
    if (k === 'price') { f.priceMin = null; f.priceMax = null; }
    f.chips = rebuildChips(f);
    closeSheet();
    render();
}

function openUnitPicker() {
    openSheet('املا من وحدة', S.data.units.length ? `<div class="list">${S.data.units.map((u) => `
      <button class="li" data-act="pickUnit" data-id="${u.id}">
        <span class="li-main"><span class="li-top"><span class="li-name">${esc(u.project)}</span>${statusChip(u.status)}</span>
        <span class="li-sub">${esc(u.area)} · ${esc(typeLabel(u.type))} · ${priceLine(u)}</span></span>
        <span class="li-side">‹</span></button>`).join('')}</div>` : `<div class="empty" style="margin:0">مفيش وحدات لسه.</div>`);
    sheetReopen(() => openUnitPicker());
}

function calcFromClient(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c) return;
    if (c.budgetTo) S.calc.price = String(c.budgetTo);
    closeSheet();
    go('calc');
    toast('الحاسبة مليانة من ميزانية العميل');
}

function activityList() {
    const q = norm(S.ui.actQ || '');
    const type = S.ui.actType || 'all';
    return S.data.activities
        .filter((a) => type === 'all' || a.type === type)
        .filter((a) => {
            if (!q) return true;
            const c = S.data.clients.find((x) => x.id === a.clientId) || {};
            return norm(a.result || '').includes(q) || norm(a.nextStep || '').includes(q) || norm(c.name || '').includes(q);
        })
        .sort((a, b) => b.ts - a.ts);
}

function openAllActivity() {
    const types = ['all', ...Array.from(new Set(S.data.activities.map((a) => a.type)))];
    const acts = activityList();
    openSheet('سجل النشاط', `
      <div class="search" style="margin:0 0 8px">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
        <input id="actSearch" type="search" placeholder="دوّر في النتيجة أو اسم العميل" value="${esc(S.ui.actQ || '')}" autocomplete="off" />
      </div>
      <div class="filters" style="padding:0 0 8px">
        ${types.map((t) => `<button class="f" data-acttype="${t}" aria-pressed="${(S.ui.actType || 'all') === t}">${t === 'all' ? 'الكل' : esc(t)}</button>`).join('')}
      </div>
      ${acts.length ? `<div class="list">${acts.map(activityRowHTML).join('')}</div>`
        : `<div class="empty" style="margin:0">${S.data.activities.length ? 'مفيش نشاط بالفلتر ده.' : 'مفيش نشاط مسجل لسه.'}</div>`}`);
    sheetReopen(() => openAllActivity());
}

function waClient(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c) return;
    const n = waNumber(c.phone);
    if (!n) { toast('مفيش رقم للعميل ده'); return; }
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(templateText(c))}`, '_blank', 'noopener');
}

function callClient(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c || !c.phone) { toast('مفيش رقم للعميل ده'); return; }
    window.location.href = 'tel:' + String(c.phone).replace(/\s/g, '');
}

function msgClient(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c) return;
    openSheet('قالب رسالة', `
      <p class="hint-line">عدّل الرسالة زي ما تحب، وبعدين انسخها أو ابعتها واتساب.</p>
      <textarea class="txt" id="msgBox" style="min-height:150px">${esc(templateText(c))}</textarea>
      <div class="actions" style="margin:10px 0 0">
        <button class="btn ghost" data-act="copyMsg">انسخ</button>
        <button class="btn primary" data-act="sendMsg" data-id="${c.id}">ابعتها واتساب</button>
      </div>`);
    sheetReopen(() => msgClient(id));
}

async function copyMsg() {
    const box = $('#msgBox');
    if (!box) return;
    try {
        await navigator.clipboard.writeText(box.value);
        toast('اتنسخت');
    } catch (err) {
        box.select();
        toast('اختار النص وانسخه');
    }
}

function sendMsg(id) {
    const box = $('#msgBox');
    const c = S.data.clients.find((x) => x.id === id);
    if (!box || !c) return;
    const n = waNumber(c.phone);
    if (!n) { toast('مفيش رقم للعميل ده'); return; }
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(box.value)}`, '_blank', 'noopener');
}

function confirmDeleteClient(id) {
    const c = S.data.clients.find((x) => x.id === id);
    if (!c) return;
    openSheet('مسح العميل', `
      <p class="hint-line">هتمسح «${esc(c.name)}» وكل نشاطه. مش هينفع ترجع إلا من نسخة احتياطية.</p>
      <button class="btn danger block" style="margin-top:10px" data-act="reallyDeleteClient" data-id="${id}">امسح</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="closeSheet">إلغاء</button>`);
    sheetReopen(() => confirmDeleteClient(id));
}

function confirmDeleteUnit(id) {
    const u = S.data.units.find((x) => x.id === id);
    if (!u) return;
    openSheet('مسح الوحدة', `
      <p class="hint-line">هتمسح «${esc(u.project)}» من الوحدات.</p>
      <button class="btn danger block" style="margin-top:10px" data-act="reallyDeleteUnit" data-id="${id}">امسح</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="closeSheet">إلغاء</button>`);
    sheetReopen(() => confirmDeleteUnit(id));
}

async function reallyDeleteClient(id) {
    await DB.remove('clients', id);
    const acts = S.data.activities.filter((a) => a.clientId === id);
    for (const a of acts) await DB.remove('activities', a.id);
    S.data.clients = S.data.clients.filter((x) => x.id !== id);
    S.data.activities = S.data.activities.filter((a) => a.clientId !== id);
    if (S.ui.matchClientId === id) S.ui.matchClientId = null;
    afterChange();
    closeSheet();
    render();
    toast('العميل اتمسح');
}

async function reallyDeleteUnit(id) {
    await DB.remove('units', id);
    S.data.units = S.data.units.filter((x) => x.id !== id);
    if (S.ui.matchUnitId === id) S.ui.matchUnitId = null;
    afterChange();
    closeSheet();
    render();
    toast('الوحدة اتمسحت');
}

async function syncConnect() {
    try {
        await SYNC.connect(true);
        await DB.setMeta('googleLinked', true);
        S.lock.googleLinked = true;
        toast('اتصل بجوجل — بزامن دلوقتي');
        await runSync({ interactive: true });
    } catch (e) {
        toast(e.message === 'needs-config' ? 'محتاج Client ID في ملف الإعداد' : 'تعذر الاتصال بجوجل');
        render();
    }
}

/* ---------- language ---------- */
/* بناخد اللي المستخدم كتبه في الشيت قبل ما نعيد رسمه، عشان تبديل اللغة
   ما يضيّعش أي بيانات مكتوبة في الفورم */
function sheetFormState() {
    const host = $('#sheet-host');
    if (!host) return null;
    const st = { fields: {}, picks: {}, segs: {}, switches: {} };
    $$('[id]', host).forEach((el) => {
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
            st.fields[el.id] = el.type === 'checkbox' ? el.checked : el.value;
        }
    });
    $$('[data-pick]', host).forEach((el) => { st.picks[el.dataset.pick + '\u0001' + el.dataset.v] = el.getAttribute('aria-pressed') === 'true'; });
    $$('[data-seg]', host).forEach((el) => { st.segs[el.dataset.seg + '\u0001' + el.dataset.v] = el.getAttribute('aria-pressed') === 'true'; });
    $$('[role="switch"]', host).forEach((el) => { if (el.id) st.switches[el.id] = el.getAttribute('aria-checked') === 'true'; });
    return st;
}

function applySheetFormState(st) {
    const host = $('#sheet-host');
    if (!host || !st) return;
    Object.keys(st.fields).forEach((id) => {
        const el = $('#' + id);
        if (!el) return;
        if (el.type === 'checkbox') el.checked = !!st.fields[id];
        else el.value = st.fields[id];
    });
    Object.keys(st.picks).forEach((k) => {
        const p = k.split('\u0001');
        const el = $$('[data-pick="' + p[0] + '"]', host).find((x) => x.dataset.v === p[1]);
        if (el) {
            el.setAttribute('aria-pressed', String(st.picks[k]));
            el.className = 'chip btn ' + (st.picks[k] ? 'ok' : 'neutral');
        }
    });
    Object.keys(st.segs).forEach((k) => {
        const p = k.split('\u0001');
        const el = $$('[data-seg="' + p[0] + '"]', host).find((x) => x.dataset.v === p[1]);
        if (el) el.setAttribute('aria-pressed', String(st.segs[k]));
    });
    Object.keys(st.switches).forEach((id) => {
        const el = $('#' + id);
        if (el) el.setAttribute('aria-checked', String(st.switches[id]));
    });
}

/* التبديل بيعيد رسم الصفحة كلها والشيت اللي مفتوح معاها، فاللغة والاتجاه
   بيفضلوا متطابقين — والبيانات المكتوبة في الفورم بتفضل زي ما هي */
function toggleLang() {
    const sheet = OPEN_SHEET;
    const state = sheet ? sheetFormState() : null;
    I18N.setLang(I18N.isEn() ? 'ar' : 'en');
    I18N.restoreArabic(document.body);
    render();
    if (sheet) {
        if (typeof sheet.reopen === 'function') sheet.reopen();
        else openSheet(sheet.title, sheet.body);
        applySheetFormState(state);
        const inp = $('#importFile');
        if (inp) inp.addEventListener('change', onImportFile);
    }
    I18N.apply(document.body);
}

/* ---------- boot ---------- */
async function loadData() {
    const [clients, units, activities] = await Promise.all([
        DB.getAll('clients'), DB.getAll('units'), DB.getAll('activities')
    ]);
    S.data = { clients, units, activities };
    S.meta.lastBackupAt = await DB.getMeta('lastBackupAt', null);
    S.team = (await DB.getMeta('team', [])) || [];
    S.conflicts = (await DB.getMeta('conflicts', [])) || [];
    S.me = (await DB.getMeta('me', '')) || '';
}

/* ---------- الفريق والأدوار ----------
   lead: يشوف ويعدّل كل حاجة · seller: يشوف ليدزه هو بس ويعدّل عليهم
   ops: يشوف الكل للقراءة بس. الأسماء بتيجي كبيانات (اسم + دور + رقم). */
const ROLES = [
    { id: 'lead', ar: 'تيم ليدر', en: 'Team lead' },
    { id: 'seller', ar: 'بياع', en: 'Seller' },
    { id: 'ops', ar: 'أوبرشنز', en: 'Operations' }
];
const roleLabel = (id) => { const r = ROLES.find((x) => x.id === id); return r ? (I18N.isEn() ? r.en : r.ar) : String(id || ''); };
const meRec = () => S.team.find((m) => m.name === S.me && !m.deleted) || null;
const myRole = () => { const m = meRec(); return m ? m.role : 'seller'; };
const canEdit = () => myRole() !== 'ops';
function canSee(c) {
    if (myRole() !== 'seller') return true;
    return String(c && c.owner || '') === String(S.me || '');
}
/* ---------- المواعيد النهائية (قاعدة محمود) ----------
   أول مكالمة: ٣٠ دقيقة من لحظة التوزيع على السيلز.
   بعد كده: كل ٢٤ ساعة من آخر متابعة. */
const FIRST_CALL_MS = 30 * 60 * 1000;
const FOLLOWUP_MS = 24 * 60 * 60 * 1000;
function deadlineOf(c) {
    const acts = S.data.activities.filter((a) => a.clientId === c.id);
    if (!acts.length) {
        const base = Number(c.assignedAt || c.createdAt || 0);
        return base ? base + FIRST_CALL_MS : null;
    }
    const last = acts.reduce((a, b) => (a.ts > b.ts ? a : b), acts[0]);
    return Number(last.ts) + FOLLOWUP_MS;
}
function isLate(c) { const d = deadlineOf(c); return d ? srvNow() > d : false; }
function lateList() { return activeClients().filter(isLate); }

const READONLY_ACTS = ['newClient', 'saveClient', 'deleteClient', 'reallyDeleteClient', 'editClient', 'impOpen', 'impDo', 'impSheet', 'impGmail', 'impGmailGet', 'newUnit', 'saveUnit', 'deleteUnit', 'openLog', 'saveLog', 'waClient', 'callClient', 'msgClient'];

/* ---------- مين انت؟ أول تشغيل على أي جهاز ---------- */
const liveTeam = () => (S.team || []).filter((m) => !m.deleted);
function needsIdentity() {
    const live = liveTeam();
    if (!live.length) return true;                 /* مفيش فريق لسه: لازم يتسجل أول عضو */
    return !S.me || !live.some((m) => m.name === S.me);
}
function identityHTML() {
    const live = liveTeam();
    const list = live.length
        ? `<p class="hint-line">${I18N.isEn() ? 'Pick your name - it decides what this device can see.' : 'اختار اسمك — ده اللي بيحدد الجهاز ده يشوف إيه.'}</p>
           <div class="rows">${live.map((m) => `<button class="btn ghost block" style="margin:0 0 8px;text-align:start" data-act="pickMe" data-id="${esc(m.name)}">
             <b>${esc(m.name)}</b> <small>${esc(roleLabel(m.role))}</small>${m.phone ? ' · ' + esc(m.phone) : ''}</button>`).join('')}</div>`
        : `<p class="hint-line">${I18N.isEn() ? 'No team members yet. Register yourself first - this device becomes the team lead.' : 'مفيش أعضاء فريق لسه. سجّل نفسك الأول — الجهاز ده هيبقى تيم ليدر.'}</p>`;
    const boot = live.length ? '' : `
      <div class="divider"></div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Your name' : 'اسمك'}</label><span class="input-wrap"><input class="num txt-ar" id="id_name" type="text" autocomplete="off"></span></div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Mobile' : 'الموبايل'}</label><span class="input-wrap"><input class="num" id="id_phone" type="tel" inputmode="tel" autocomplete="off"></span></div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Role' : 'الدور'}</label>
        <span class="input-wrap"><select class="sel" id="id_role"><option value="seller">${roleLabel('seller')}</option><option value="lead">${roleLabel('lead')}</option></select></span></div>
      <button class="btn primary block" data-act="claimLead">${I18N.isEn() ? 'Register this device' : 'سجّل الجهاز ده'}</button>
      <p class="hint-line">${I18N.isEn() ? 'Default is seller (limited). Team lead only if this is the owner device.' : 'الافتراضي سيلز (صلاحية محدودة). تيم ليدر بس لو ده جهاز صاحب الشغل.'}</p>`;
    return `
      <div class="wrap" style="padding:24px 16px 40px">
        <div class="brand" style="margin-bottom:6px"><b>The Consultant CRM</b></div>
        <h1 style="font-size:22px;margin:0 0 4px">${I18N.isEn() ? 'Who is this device?' : 'الجهاز ده لمين؟'}</h1>
        ${list}${boot}
      </div>`;
}

function teamSheet() {
    const live = S.team.filter((m) => !m.deleted);
    const rows = live.length
        ? live.map((m) => `<div class="row"><span class="lab">${esc(m.name)} <small>${esc(m.phone || '')}</small></span><span class="val">${esc(roleLabel(m.role))}${m.name === S.me ? ' · ' + (I18N.isEn() ? 'this device' : 'الجهاز ده') : ''}</span></div>
            <button class="btn ghost block" style="margin:0 0 6px" data-act="setMe" data-id="${esc(m.name)}">${I18N.isEn() ? 'Use this device as' : 'استخدم الجهاز ده باسم'} ${esc(m.name)}</button>
            <button class="btn ghost block" style="margin:0 0 10px" data-act="teamDel" data-id="${esc(m.name)}">${I18N.isEn() ? 'Remove' : 'شيل من الفريق'}</button>`).join('')
        : `<p class="hint-line">${I18N.isEn() ? 'No team members yet.' : 'مفيش أعضاء فريق لسه.'}</p>`;
    openSheet(I18N.isEn() ? 'Team & roles' : 'الفريق والأدوار', `
      <div class="rows">${rows}</div>
      <div class="divider"></div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Name' : 'الاسم'}</label><span class="input-wrap"><input class="num txt-ar" id="tm_name" type="text" autocomplete="off"></span></div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Phone' : 'الموبايل'}</label><span class="input-wrap"><input class="num" id="tm_phone" type="tel" inputmode="tel" autocomplete="off"></span></div>
      <div class="field"><label class="field-label">${I18N.isEn() ? 'Role' : 'الدور'}</label>
        <span class="input-wrap"><select class="sel" id="tm_role">${ROLES.map((r) => `<option value="${r.id}">${esc(roleLabel(r.id))}</option>`).join('')}</select></span></div>
      <button class="btn primary block" data-act="teamAdd">${I18N.isEn() ? 'Add member' : 'أضف عضو'}</button>`);
    sheetReopen(() => teamSheet());
}
async function teamAdd() {
    if (myRole() !== 'lead') { toast(I18N.isEn() ? 'Team lead only' : 'التيم ليدر بس'); return; }
    const name = ($('#tm_name') || {}).value ? $('#tm_name').value.trim() : '';
    const phone = ($('#tm_phone') || {}).value ? $('#tm_phone').value.trim() : '';
    const role = ($('#tm_role') || {}).value || 'seller';
    if (!name) { toast(I18N.isEn() ? 'Name is required' : 'الاسم مطلوب'); return; }
    if (S.team.some((m) => m.name === name)) { toast(I18N.isEn() ? 'Name already exists' : 'الاسم موجود بالفعل'); return; }
    S.team.push({ name: name, phone: phone, role: role, updatedAt: Date.now() });
    await DB.setMeta('team', S.team);
    if (!S.me) { S.me = name; await DB.setMeta('me', name); }
    toast(I18N.isEn() ? 'Member added' : 'العضو اتضاف');
    syncNow({ quiet: true });
    teamSheet();
    render();
}
async function pickMe(name) {
    const m = liveTeam().find((x) => x.name === name);
    if (!m) return;
    S.me = m.name;
    await DB.setMeta('me', S.me);
    render();
    toast(I18N.isEn() ? 'This device is now ' + S.me : 'الجهاز ده بقى باسم ' + S.me);
}
async function claimLead() {
    const nm = (($('#id_name') || {}).value || '').trim();
    const ph = (($('#id_phone') || {}).value || '').trim();
    if (!nm) { toast(I18N.isEn() ? 'Name is required' : 'الاسم مطلوب'); return; }
    const role = (($('#id_role') || {}).value) === 'lead' ? 'lead' : 'seller';
    S.team.push({ name: nm, phone: ph, role: role, updatedAt: Date.now() });
    S.me = nm;
    await DB.setMeta('team', S.team);
    await DB.setMeta('me', S.me);
    syncNow({ quiet: true });
    render();
}
async function teamDel(name) {
    if (myRole() !== 'lead') { toast(I18N.isEn() ? 'Team lead only' : 'التيم ليدر بس'); return; }
    const m = S.team.find((x) => x.name === name);
    if (!m) return;
    m.deleted = true;
    m.updatedAt = Date.now();
    await DB.setMeta('team', S.team);
    if (S.me === name) { S.me = ''; await DB.setMeta('me', ''); }
    toast(I18N.isEn() ? 'Member removed' : 'العضو اتشال');
    syncNow({ quiet: true });
    teamSheet();
    render();
}
async function setMe(name) {
    S.me = String(name || '');
    await DB.setMeta('me', S.me);
    closeSheet();
    render();
    toast(I18N.isEn() ? 'This device is now ' + S.me : 'الجهاز ده بقى باسم ' + S.me);
}

async function init() {
    I18N.boot();
    try {
        await DB.openDB();
        await DB.setMeta('schema', DB.SCHEMA);
    } catch (err) {
        $('#app').innerHTML = `<div class="empty" style="margin-top:40px">مش قادر أفتح التخزين على الجهاز.<br>${esc(err && err.message)}</div>`;
        return;
    }
    const salt = await DB.getMeta('lockSalt', null);
    const hash = await DB.getMeta('lockHash', null);
    const recSalt = await DB.getMeta('recSalt', null);
    const recHash = await DB.getMeta('recHash', null);
    loadUiState();
    if (!salt || !hash) { S.lock.mode = 'setup'; }
    else {
        S.lock.salt = salt;
        S.lock.hash = hash;
        S.lock.recSalt = recSalt;
        S.lock.recHash = recHash;
        /* الجهاز اللي اتفتح قبل كده بيدخل على طول — الكود على الأجهزة الجديدة بس */
        S.lock.mode = isDeviceUnlocked() ? 'open' : 'locked';
        if (S.lock.mode === 'open') await loadData();
    }
    S.lock.googleLinked = !!(await DB.getMeta('googleLinked', false));
    S.lock.bioOn = !!(await DB.getMeta('bioOn', false));
    S.lock.bioCredId = await DB.getMeta('bioCredId', null);
    S.lock.bioAvailable = await bioAvailable();
    S.lock.useCode = false;
    const guard = await DB.getMeta('lockGuard', null);
    if (guard && typeof guard === 'object') {
        S.lock.attempts = Number(guard.n) || 0;
        S.lock.until = Number(guard.until) || 0;
    }
    const draft = await DB.getMeta('calcDraft', null);
    if (draft && typeof draft === 'object') S.calc = Object.assign(S.calc, draft);
    render();
    notifWatch();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { try { syncNow({ quiet: true }); } catch (e) {} } });
    window.addEventListener('pagehide', () => { try { syncNow({ quiet: true }); } catch (e) {} });
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    // المزامنة: أول ما يفتح، وكل دقيقتين، وأول ما النت يرجع
    const autoSync = () => {
        if (!gwGet('crm.gateway') || !gwGet('crm.gateway.key')) return;
        syncNow({ quiet: true }).then((r) => { if (r && r.ok) render(); }).catch(() => {});
    };
    setTimeout(autoSync, 2500);
    setInterval(autoSync, 120000);
    window.addEventListener('online', autoSync);
    // expose a tiny read-only hook for the automated checks
    window.__crm = { state: S, DB, sync: SYNC, csync: CSYNC, syncNow: syncNow, impParseCsv: impParseCsv, impReadXlsx: impReadXlsx, impGmailGet: impGmailGet, impAnalyze: impAnalyze };
}

/* the service worker must be registered even if the app boots after the load event */
function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    const go = () => navigator.serviceWorker.register('./sw.js').catch(() => {});
    if (document.readyState === 'complete') go();
    else window.addEventListener('load', go, { once: true });
}

registerSW();
init();

/* ---------- offers: a ready WhatsApp quote straight from the client card ---------- */
function intlPhone(phone) {
    let d = String(phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('0')) d = '20' + d.slice(1);
    return d;
}

function planFromUnit(u) {
    const price = Number(u.price) || 0;
    const years = Number(u.years) || 0;
    const downPct = Number(u.down) || 0;
    const out = { price, years, downPct, downAmount: price > 0 ? Math.round(price * downPct / 100) : 0, instalment: 0 };
    if (price > 0 && years > 0) {
        const R = planCalc({
            price: String(price), downMode: 'percent', down: String(downPct), years: String(years), freq: 'monthly',
            useInterest: false, useEsc: false, interestPct: '0', escalationPct: '0', balloon: '0',
            maintenancePct: '', clubFee: '0', otherFees: '0',
            contractDate: todayISO(), firstDate: addMonthsISO(todayISO(), 1),
            deliveryDate: u.deliveryYear ? `${u.deliveryYear}-01-01` : addMonthsISO(todayISO(), 18)
        });
        if (R.ok) out.instalment = R.instalment;
    }
    return out;
}

function payloadFromUnit(u) {
    const p = planFromUnit(u);
    return {
        source: 'unit', unitId: u.id, unitName: u.project, project: u.project, freq: 'monthly',
        area: u.area || '', typeLabel: u.type ? typeLabel(u.type) : '', space: u.space || '',
        price: p.price, overPrice: Number(u.overPrice) || 0, downPct: p.downPct, downAmount: p.downAmount,
        years: p.years, instalment: p.instalment, deliveryYear: Number(u.deliveryYear) || 0
    };
}

function payloadFromCalc() {
    const c = S.calc;
    const R = planCalc({
        price: c.price, downMode: c.downMode, down: c.down, years: c.years, freq: c.freq,
        useInterest: c.useInterest, interestPct: c.interestPct, useEsc: c.useEsc, escalationPct: c.escalationPct,
        balloon: c.balloon, maintenancePct: c.maintenancePct, clubFee: c.clubFee, otherFees: c.otherFees,
        contractDate: c.contractDate, firstDate: c.firstDate,
        deliveryDate: (Number(num(c.deliveryYear)) >= 2024 && Number(num(c.deliveryYear)) <= 2040) ? `${Number(num(c.deliveryYear))}-01-01` : c.deliveryDate
    });
    const chosenYear = Number(num(c.deliveryYear)) || 0;
    const deliveryYear = chosenYear >= 2024 && chosenYear <= 2040 ? chosenYear : 0;
    return {
        source: 'calc', unitId: '', unitName: 'عرض من الحاسبة', project: '', area: '', typeLabel: '', space: '', freq: c.freq,
        price: R.ok ? R.price : (num(c.price) || 0),
        overPrice: 0,
        downPct: R.ok ? Math.round(R.downPct * 1000) / 10 : 0,
        downAmount: R.ok ? R.down : 0,
        years: R.ok ? Math.round(R.years * 10) / 10 : 0,
        instalment: R.ok ? R.instalment : 0,
        deliveryYear
    };
}

/* every number in this text comes from the unit record or the calculator — nothing is typed in */
function offerText(client, p) {
    const L = [];
    L.push(`أهلاً ${client.name}،`);
    L.push('معاك محمود من The Consultant.');
    L.push(p.project || p.unitName !== 'عرض من الحاسبة' ? 'دي تفاصيل الوحدة اللي كلمتك عنها:' : 'دي الأرقام اللي حسبتها لك:');
    if (p.project) L.push(`• المشروع: ${p.project}`);
    if (p.area) L.push(`• المنطقة: ${p.area}`);
    if (p.typeLabel) L.push(`• النوع: ${p.typeLabel}${p.space ? ` — ${p.space} م²` : ''}`);
    else if (p.space) L.push(`• المساحة: ${p.space} م²`);
    L.push(p.price > 0 ? `• السعر: ${money(p.price)} جنيه` : '• السعر: عند التواصل');
    if (p.overPrice > 0) L.push(`• الأوفر برايس: ${money(p.overPrice)} جنيه`);
    if (p.downAmount > 0) L.push(`• المقدم: ${p.downPct > 0 ? p.downPct + '% ' : ''}(${money(p.downAmount)} جنيه)`);
    if (p.instalment > 0 && p.years > 0) L.push(`• القسط: ${money(p.instalment)} جنيه ${p.freq === 'quarterly' ? 'كل 3 شهور' : 'شهريًا'} على ${p.years} سنة`);
    if (p.deliveryYear) L.push(`• التسليم: ${p.deliveryYear}`);
    L.push('');
    L.push('لو حابب نرتب معاينة أو نظبط خطة السداد، قولي وأنا جاهز.');
    return L.join('\n');
}

function openOffer(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    const units = S.data.units.slice().sort((a, b) => String(a.project).localeCompare(String(b.project), 'ar'));
    openSheet(`عرض لـ ${c.name}`, `
      <p class="hint-line">اختار وحدة مسجلة، أو ابعت العرض اللي في الحاسبة.</p>
      <button class="btn gold block" style="margin-bottom:6px" data-act="offerFromCalcFor" data-id="${clientId}">من الحاسبة</button>
      ${units.length ? `<div class="list">${units.map((u) => `
        <button class="li" data-act="offerPickUnit" data-id="${clientId}" data-unit="${u.id}">
          <span class="li-main"><span class="li-top"><span class="li-name">${esc(u.project)}</span>${statusChip(u.status)}</span>
          <span class="li-sub">${esc(u.area || '—')} · ${esc(typeLabel(u.type))} · ${priceLine(u)}</span></span>
          <span class="li-side">‹</span></button>`).join('')}</div>`
        : `<div class="empty" style="margin:0">مفيش وحدات مسجلة. استخدم الحاسبة أو ضيف وحدة.</div>`}
      <p class="note">أي رقم في الرسالة جاي من الوحدة أو الحاسبة. لو السعر ناقص، الرسالة بتقول «السعر عند التواصل».</p>`);
    sheetReopen(() => openOffer(clientId));
}

function offerPickUnit(clientId, unitId) {
    const u = S.data.units.find((x) => x.id === unitId);
    if (!u) return;
    openOfferCompose(clientId, payloadFromUnit(u));
}

function offerFromCalc() {
    const clients = S.data.clients.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
    if (!clients.length) { toast('مفيش عملاء لسه'); return; }
    openSheet('اعمله عرض لمين؟', `<div class="list">${clients.map((c) => `
      <button class="li" data-act="offerPickClient" data-id="${c.id}">
        <span class="li-main"><span class="li-top"><span class="li-name">${esc(c.name)}</span></span>
        <span class="li-sub">${esc(c.phone || 'من غير رقم')}</span></span>
        <span class="li-side">‹</span></button>`).join('')}</div>`);
    sheetReopen(() => offerFromCalc());
}

function offerPickClient(clientId) {
    openOfferCompose(clientId, payloadFromCalc());
}

function openOfferCompose(clientId, p) {
    const c = S.data.clients.find((x) => x.id === clientId);
    if (!c) return;
    S.ui.offer = { clientId, payload: p, text: offerText(c, p) };
    openSheet(`عرض لـ ${c.name}`, `
      <p class="hint-line">${p.source === 'calc' ? '<span>الأرقام من الحاسبة.</span>' : `<span>الأرقام من وحدة</span> <bdi data-no-i18n>«${esc(p.unitName)}»</bdi>.`} <span>عدّل النص لو حابب، وبعدين افتح واتساب.</span></p>
      <textarea class="txt" id="offerBox" style="min-height:230px">${esc(S.ui.offer.text)}</textarea>
      <p class="err-line" id="offerErr" hidden></p>
      <div class="actions" style="margin:10px 0 0">
        <button class="btn primary" data-act="offerOpen" data-id="${clientId}">افتح واتساب</button>
        <button class="btn gold" data-act="offerSent" data-id="${clientId}">اتبعت</button>
      </div>
      <button class="btn ghost block" style="margin-top:8px" data-act="offerClient" data-id="${clientId}">اختار وحدة تانية</button>`);
    sheetReopen(() => openOfferCompose(clientId, p));
}

function offerOpen(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    const box = $('#offerBox');
    if (!c || !box) return;
    const n = intlPhone(c.phone);
    if (!n) {
        const err = $('#offerErr');
        if (err) { err.hidden = false; err.textContent = 'مفيش رقم للعميل ده — ضيفه من تعديل العميل.'; }
        return;
    }
    if (S.ui.offer) S.ui.offer.text = box.value;
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(box.value)}`, '_blank', 'noopener');
    toast('اتفتح واتساب — اضغط «اتبعت» لو الرسالة مشيت');
}

async function offerSent(clientId) {
    const c = S.data.clients.find((x) => x.id === clientId);
    const box = $('#offerBox');
    if (!c) return;
    const p = (S.ui.offer && S.ui.offer.payload) || {};
    const ts = Date.now();
    const row = {
        id: uid('ac'), clientId, type: 'عرض', ts, date: todayISO(),
        result: `${p.unitName || 'عرض'} · ${p.price > 0 ? money(p.price) + ' ج.م' : 'سعر عند التواصل'}`,
        nextStep: '', unitId: p.unitId || '', price: p.price || 0,
        text: box ? box.value : (S.ui.offer ? S.ui.offer.text : '')
    };
    await DB.put('activities', row);
    S.data.activities.push(row);
    c.lastOffer = { at: ts, unitName: p.unitName || 'عرض', price: p.price || 0, unitId: p.unitId || '' };
    if (c.stage === 'new') c.stage = 'contacted';
    c.updatedAt = ts;
    await DB.put('clients', c);
    afterChange();
    S.ui.offer = null;
    closeSheet();
    render();
    openClient(clientId);
    toast('اتسجل إنك بعتله عرض');
}
