/* ============================================================
   المستشار CRM — vocabulary, smart search, two-way matching
   ============================================================ */

export const AREAS = [
    'التجمع الخامس', 'القاهرة الجديدة', 'العاصمة الإدارية', 'المستقبل سيتي', 'الشروق',
    'مدينتي', 'الشيخ زايد', '6 أكتوبر', 'العين السخنة', 'الساحل الشمالي', 'المعادي', 'مصر الجديدة'
];

export const TYPES = [
    { id: 'apartment', label: 'شقة' },
    { id: 'villa', label: 'فيلا' },
    { id: 'chalet', label: 'شاليه' },
    { id: 'office', label: 'مكتب إداري' },
    { id: 'shop', label: 'محل تجاري' },
    { id: 'studio', label: 'استوديو' }
];

export const STAGES = [
    { id: 'new', label: 'جديد' },
    { id: 'contacted', label: 'تم التواصل' },
    { id: 'meeting', label: 'اجتماع' },
    { id: 'reserved', label: 'حجز' },
    { id: 'closed', label: 'تعاقد' },
    { id: 'lost', label: 'مرفوض' }
];

export const UNIT_STATUS = ['متاح', 'محجوز', 'مباع'];
export const PURPOSES = ['سكني', 'استثماري'];
export const PAY_METHODS = ['تقسيط', 'كاش'];
export const TOUCH_TYPES = ['واتساب', 'اتصال', 'اجتماع', 'رسالة', 'ملاحظة'];

export const typeLabel = (id) => (TYPES.find((t) => t.id === id) || {}).label || '—';
export const stageLabel = (id) => (STAGES.find((s) => s.id === id) || {}).label || '—';

/* ---------- Arabic normalisation ---------- */
export function norm(s) {
    return String(s == null ? '' : s)
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
        .replace(/[٬،]/g, ',')
        .replace(/٫/g, '.')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

/* ---------- smart search ---------- */
const TYPE_WORDS = [
    ['apartment', ['شقه', 'شقق', 'سكني', 'سكنيه', 'ابارتمنت', 'apartment']],
    ['chalet', ['شاليه', 'شاليهات', 'شاليهه', 'chalet']],
    ['villa', ['فيلا', 'فيلات', 'تاون هاوس', 'تاونهاوس', 'villa']],
    ['office', ['مكتب', 'مكاتب', 'اداري', 'اداريه', 'اوفيس', 'office']],
    ['shop', ['محل', 'محلات', 'تجاري', 'تجاريه', 'شوب', 'shop']],
    ['studio', ['استوديو', 'ستوديو', 'studio']]
];

const AREA_WORDS = [
    ['التجمع الخامس', ['التجمع', 'تجمع', 'التجمع الخامس', 'القاهره الجديده', 'نيو كايرو']],
    ['العاصمة الإدارية', ['العاصمه', 'العاصمه الاداريه', 'الاداريه', 'العاصمه الجديده']],
    ['المستقبل سيتي', ['المستقبل', 'مستقبل سيتي', 'مستقبل']],
    ['الشروق', ['الشروق', 'شروق']],
    ['مدينتي', ['مدينتي']],
    ['الشيخ زايد', ['زايد', 'الشيخ زايد']],
    ['6 أكتوبر', ['اكتوبر', '6 اكتوبر']],
    ['العين السخنة', ['السخنه', 'العين السخنه']],
    ['الساحل الشمالي', ['الساحل', 'الساحل الشمالي']],
    ['المعادي', ['المعادي']],
    ['مصر الجديدة', ['مصر الجديده']]
];

const MULT = { 'مليون': 1e6, 'مليونين': 2e6, 'الف': 1e3, 'الاف': 1e3, 'k': 1e3, 'm': 1e6 };

function toMoney(digits, unitWord) {
    const n = parseFloat(String(digits).replace(/,/g, '.'));
    if (!Number.isFinite(n)) return null;
    const mult = unitWord ? (MULT[unitWord] || 1) : (n < 1000 ? 1e6 : 1);
    return Math.round(n * mult);
}

export function parseQuery(raw) {
    const q = String(raw || '').trim();
    const t = norm(q);
    const f = { q, type: null, area: null, priceMin: null, priceMax: null, delivery: null, status: null, chips: [] };
    if (!t) return finish(f);

    for (const [id, words] of TYPE_WORDS) {
        if (words.some((w) => t.includes(w))) { f.type = id; break; }
    }
    for (const [area, words] of AREA_WORDS) {
        if (words.some((w) => t.includes(w))) { f.area = area; break; }
    }
    for (const s of ['متاح', 'محجوز', 'مباع']) {
        const words = s === 'مباع' ? ['مباع', 'مبيع', 'اتباع'] : [s];
        if (words.some((w) => t.includes(w))) { f.status = s; break; }
    }
    const dy = /(?:مستلم|تسليم|استلام|باستلام|سنه|عام|سنة)\s*(\d{4})/.exec(t) || /(\d{4})/.exec(t);
    if (dy) {
        const y = Number(dy[1]);
        if (y >= 2024 && y <= 2035) f.delivery = y;
    }

    let priceText = t;
    if (f.delivery) priceText = priceText.replace(String(f.delivery), ' ');
    priceText = priceText.replace(/(?:مستلم|تسليم|استلام|باستلام|سنه|عام|سنة)/g, ' ');

    const NUM = '(\\d[\\d.,]*)\\s*(مليونين|مليون|الاف|الف|k|m)?';
    const rangeRe = new RegExp('من\\s+' + NUM + '\\s*(?:ل|الي|و)\\s*' + NUM);
    const maxRe = new RegExp('(?:تحت|اقل|لحد|حتي|حد اقصي|مش اكتر من|لا يزيد عن)\\s*' + NUM);
    const minRe = new RegExp('(?:فوق|اكتر|اكثر|اكبر|ابدا من|يبدا من)\\s+' + NUM);

    const mr = rangeRe.exec(priceText);
    if (mr) {
        const unitA = mr[2] || mr[4];
        const unitB = mr[4] || mr[2];
        const a = toMoney(mr[1], unitA);
        const b = toMoney(mr[3], unitB);
        if (a != null && b != null) {
            f.priceMin = Math.min(a, b);
            f.priceMax = Math.max(a, b);
        }
    }
    if (f.priceMin == null && f.priceMax == null) {
        const xr = maxRe.exec(priceText);
        if (xr) {
            const v = toMoney(xr[1], xr[2]);
            if (v != null) f.priceMax = v;
        }
        const nr = minRe.exec(priceText);
        if (nr) {
            const v = toMoney(nr[1], nr[2]);
            if (v != null) f.priceMin = v;
        }
        if (f.priceMax == null && f.priceMin == null) {
            const bare = /(\d[\d.,]*)\s*(مليونين|مليون|الاف|الف|k|m)/.exec(priceText);
            if (bare) {
                const v = toMoney(bare[1], bare[2]);
                if (v != null) f.priceMax = v;
            }
        }
    }
    return finish(f);
}

const fmtM = (n) => {
    if (n == null) return '';
    const m = n / 1e6;
    const s = (Math.round(m * 100) / 100).toString();
    return `${s} مليون`;
};

function finish(f) {
    f.chips = [];
    if (f.type) f.chips.push({ k: 'type', label: typeLabel(f.type) });
    if (f.area) f.chips.push({ k: 'area', label: f.area });
    if (f.priceMin != null && f.priceMax != null) f.chips.push({ k: 'price', label: `من ${fmtM(f.priceMin)} لـ ${fmtM(f.priceMax)}` });
    else if (f.priceMax != null) f.chips.push({ k: 'price', label: `لحد ${fmtM(f.priceMax)}` });
    else if (f.priceMin != null) f.chips.push({ k: 'price', label: `فوق ${fmtM(f.priceMin)}` });
    if (f.delivery) f.chips.push({ k: 'delivery', label: `مستلم ${f.delivery}` });
    if (f.status) f.chips.push({ k: 'status', label: f.status });
    f.understood = f.chips.length > 0;
    return f;
}

export function filterUnits(units, f) {
    return units.filter((u) => {
        if (f.type && u.type !== f.type) return false;
        if (f.area && u.area !== f.area) return false;
        const price = Number(u.price);
        const hasPrice = Number.isFinite(price) && price > 0;
        const year = Number(u.deliveryYear);
        const hasYear = Number.isFinite(year) && year > 0;
        // a unit with no price or no delivery year cannot satisfy a price/delivery condition
        if (f.priceMax != null && !(hasPrice && price <= f.priceMax)) return false;
        if (f.priceMin != null && !(hasPrice && price >= f.priceMin)) return false;
        if (f.delivery && !(hasYear && year <= f.delivery)) return false;
        if (f.status && u.status !== f.status) return false;
        return true;
    });
}

/* ---------- two-way matching ---------- */
export const BANDS = [
    { min: 80, key: 'start', label: 'ابدأ بيه', cls: 'good' },
    { min: 65, key: 'near', label: 'قريب', cls: 'ok' },
    { min: 45, key: 'maybe', label: 'ممكن', cls: 'warn' },
    { min: 0, key: 'far', label: 'بعيد', cls: 'bad' }
];

export function scoreUnitForClient(client, unit) {
    const reasons = [];
    let score = 100;
    const hasAreas = Array.isArray(client.areas) && client.areas.length > 0;
    const hasTypes = Array.isArray(client.types) && client.types.length > 0;
    const hasBudget = Number(client.budgetFrom) > 0 || Number(client.budgetTo) > 0;
    if (!hasAreas && !hasTypes && !hasBudget) {
        return { score: 0, reasons: [{ k: 'empty', t: 'بيانات العميل ناقصة' }], areaMatch: null, typeMatch: null, band: { min: 0, key: 'none', label: 'ناقص بيانات', cls: 'neutral' } };
    }

    const clientAreas = Array.isArray(client.areas) ? client.areas : [];
    const areaMatch = clientAreas.length ? clientAreas.includes(unit.area) : null;
    if (areaMatch === false) { score -= 45; reasons.push({ k: 'area', t: 'منطقة مختلفة' }); }

    const clientTypes = Array.isArray(client.types) ? client.types : [];
    const typeMatch = clientTypes.length ? clientTypes.includes(unit.type) : null;
    if (typeMatch === false) { score -= 40; reasons.push({ k: 'type', t: 'نوع مختلف' }); }

    const price = Number(unit.price) || 0;
    const from = Number(client.budgetFrom) || 0;
    const to = Number(client.budgetTo) || 0;
    if (to > 0 && price > to) {
        const over = (price - to) / to;
        score -= Math.min(30, Math.round(over * 100));
        const shown = Math.round(over * 100);
        reasons.push({ k: 'budget', t: `فوق الميزانية ${shown > 300 ? '+300' : shown}%` });
    }
    if (price > 0 && from > 0 && price < from * 0.7) {
        score -= 12;
        reasons.push({ k: 'budget', t: 'أرخص من طلبه' });
    }
    if (client.deliveryBy && Number(unit.deliveryYear) > Number(client.deliveryBy)) {
        score -= 15;
        reasons.push({ k: 'delivery', t: `تسليم ${unit.deliveryYear}` });
    }
    if (!(price > 0)) { score -= 25; reasons.push({ k: 'price', t: 'سعر غير مسجل' }); }
    if (unit.status === 'مباع') { score -= 60; reasons.push({ k: 'status', t: 'مباع' }); }
    else if (unit.status === 'محجوز') { score -= 25; reasons.push({ k: 'status', t: 'محجوز' }); }

    score = Math.max(0, Math.min(100, score));
    return { score, reasons, areaMatch, typeMatch, band: bandFor(score, areaMatch, typeMatch) };
}

export function bandFor(score, areaMatch, typeMatch) {
    let b = BANDS.find((x) => score >= x.min) || BANDS[BANDS.length - 1];
    // a unit in another area or of another type can never be the "start with this" one
    if (areaMatch === false || typeMatch === false) {
        if (b.key === 'start') b = BANDS[1];
    }
    return b;
}

export function matchUnitsForClient(client, units) {
    return units
        .map((u) => Object.assign({ unit: u }, scoreUnitForClient(client, u)))
        .sort((a, b) => b.score - a.score || Number(a.unit.price) - Number(b.unit.price));
}

export function matchClientsForUnit(unit, clients) {
    return clients
        .map((c) => Object.assign({ client: c }, scoreUnitForClient(c, unit)))
        .sort((a, b) => b.score - a.score);
}
