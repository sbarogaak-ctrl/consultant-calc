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

/* ---------- smart search (عربي وإنجليزي) ---------- */
const TYPE_WORDS = [
    ['apartment', ['شقه', 'شقق', 'سكني', 'سكنيه', 'ابارتمنت', 'apartment', 'apartments', 'flat', 'flats', 'residential']],
    ['chalet', ['شاليه', 'شاليهات', 'شاليهه', 'chalet', 'chalets']],
    ['villa', ['فيلا', 'فيلات', 'تاون هاوس', 'تاونهاوس', 'villa', 'villas', 'townhouse', 'town house']],
    ['office', ['مكتب', 'مكاتب', 'اداري', 'اداريه', 'اوفيس', 'office', 'offices']],
    ['shop', ['محل', 'محلات', 'تجاري', 'تجاريه', 'شوب', 'shop', 'shops', 'retail', 'commercial']],
    ['studio', ['استوديو', 'ستوديو', 'studio', 'studios']]
];

const AREA_WORDS = [
    ['التجمع الخامس', ['التجمع الخامس', 'التجمع', 'تجمع', 'القاهره الجديده', 'نيو كايرو', 'fifth settlement', '5th settlement', 'new cairo', 'tagamoa', 'tagamoa el khames', 'fifth district', 'fifth']],
    ['العاصمة الإدارية', ['العاصمه الاداريه', 'العاصمه الجديده', 'العاصمه', 'الاداريه', 'new capital', 'new administrative capital', 'administrative capital', 'admin capital', 'capital city', 'capital', 'acud']],
    ['المستقبل سيتي', ['مستقبل سيتي', 'المستقبل', 'مستقبل', 'mostakbal city', 'mostakbal', 'future city']],
    ['الشروق', ['الشروق', 'شروق', 'shorouk', 'shorooq']],
    ['مدينتي', ['مدينتي', 'madinaty']],
    ['الشيخ زايد', ['الشيخ زايد', 'زايد', 'sheikh zayed', 'zayed']],
    ['6 أكتوبر', ['6 اكتوبر', 'اكتوبر', '6th of october', '6 october', 'october city', 'october']],
    ['العين السخنة', ['العين السخنه', 'السخنه', 'ain sokhna', 'ain el sokhna', 'sokhna']],
    ['الساحل الشمالي', ['الساحل الشمالي', 'الساحل', 'north coast', 'northcoast', 'sahel']],
    ['المعادي', ['المعادي', 'maadi']],
    ['مصر الجديدة', ['مصر الجديده', 'heliopolis']]
];

/* التجمع والقاهرة الجديدة سوق واحد في الكلام اليومي: البحث بكلمة منهم بيجيب الاتنين */
const AREA_ALSO = { 'التجمع الخامس': ['القاهرة الجديدة'] };

const STATUS_WORDS = [
    ['متاح', ['متاح', 'متاحه', 'available', 'vacant']],
    ['محجوز', ['محجوز', 'محجوزه', 'reserved', 'booked']],
    ['مباع', ['مباع', 'مبيع', 'اتباع', 'sold', 'sold out']]
];

const MULT = {
    'مليون': 1e6, 'مليونين': 2e6, 'm': 1e6, 'million': 1e6, 'millions': 1e6,
    'الف': 1e3, 'الاف': 1e3, 'k': 1e3, 'thousand': 1e3
};

const MAX_WORDS = ['under', 'below', 'less than', 'up to', 'upto', 'max', 'maximum', 'at most', 'no more than', 'within',
    'تحت', 'اقل', 'لحد', 'حتي', 'حد اقصي', 'مش اكتر من', 'لا يزيد عن'];
const MIN_WORDS = ['over', 'above', 'more than', 'at least', 'starting from', 'from', 'فوق', 'اكتر', 'اكثر', 'اكبر', 'ابدا من', 'يبدا من'];

/* كلمات مش بتتحسب في البحث: بتتشال من «اللي ما اتفهمش» */
const STOP = new Set([
    'في', 'فى', 'من', 'الى', 'ل', 'لـ', 'و', 'او', 'علي', 'على', 'مع', 'ب', 'ال', 'هو', 'هي',
    'عايز', 'عاوز', 'محتاج', 'مطلوب', 'وحده', 'وحدات', 'سعر', 'بسعر', 'جنيه', 'ج', 'م',
    'سنه', 'عام', 'مستلم', 'تسليم', 'استلام', 'باستلام', 'مليون', 'مليونين', 'الف', 'الاف',
    'اقل', 'اكتر', 'اكثر', 'اكبر', 'تحت', 'فوق', 'لحد', 'حتي', 'مش', 'لا', 'يزيد', 'عن', 'حد', 'اقصي',
    'the', 'a', 'an', 'in', 'at', 'of', 'for', 'with', 'and', 'or', 'to', 'unit', 'units', 'price', 'priced',
    'budget', 'around', 'about', 'egp', 'pound', 'pounds', 'delivered', 'delivery', 'handover', 'ready',
    'year', 'years', 'client', 'wants', 'want', 'looking', 'need', 'needs', 'is', 'are', 'on', 'by',
    'under', 'below', 'less', 'than', 'up', 'over', 'above', 'more', 'most', 'least', 'between',
    'from', 'starting', 'max', 'maximum', 'min', 'minimum', 'not', 'no', 'has', 'have', 'his', 'her',
    'their', 'that', 'this', 'it', 'till', 'until', 'and', 'or', 's', 't'
]);

const isLatin = (w) => /^[a-z0-9]/.test(w);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function toMoney(digits, unitWord) {
    const n = parseFloat(String(digits).replace(/,/g, '.'));
    if (!Number.isFinite(n)) return null;
    const mult = unitWord ? (MULT[unitWord] || 1) : (n < 1000 ? 1e6 : 1);
    return Math.round(n * mult);
}

export function parseQuery(raw) {
    const q = String(raw || '').trim();
    let rest = norm(q);
    const f = {
        q, type: null, area: null, areaIn: null, priceMin: null, priceMax: null,
        delivery: null, status: null, chips: [], unknown: []
    };
    if (!rest) return finish(f);

    const cut = (start, len) => { rest = rest.slice(0, start) + ' ' + rest.slice(start + len); };

    /* بياخد أول مطابقة لـ re من الجملة ويشيلها، عشان اللي فاضل يبقى هو اللي ما اتفهمش */
    const take = (re) => {
        const m = re.exec(rest);
        if (!m) return null;
        cut(m.index, m[0].length);
        return m;
    };
    const takeWord = (w) => {
        if (!w) return false;
        if (isLatin(w)) {
            const re = new RegExp('(^|[^\\p{L}\\p{N}])' + escapeRe(w) + '(?=$|[^\\p{L}\\p{N}])', 'iu');
            return !!take(re);
        }
        /* العربي: الحد الأخير بس هو اللي بيتحقق، عشان «بالتجمع» و«للشقق» يشتغلوا،
           لكن «محل» جوه «محلات» ما يتحسبش مطابقة */
        const re = new RegExp(escapeRe(w) + '(?![\\p{L}])', 'u');
        return !!take(re);
    };
    /* بيمسح كل كلمات التصنيف اللي اتطابق (محلات + تجاري)، ويرجّع أول واحدة */
    const takeCategory = (words) => {
        let hit = null;
        for (const w of words) {
            if (takeWord(w) && !hit) hit = w;
        }
        return hit;
    };

    for (const [id, words] of TYPE_WORDS) {
        if (takeCategory(words)) { f.type = id; break; }
    }
    for (const [area, words] of AREA_WORDS) {
        if (takeCategory(words)) {
            f.area = area;
            /* «نيو كايرو» في الكلام اليومي معناها التجمع والقاهرة الجديدة مع بعض،
               فالشرائح لازم تقول الاتنين مش تخفي واحدة */
            f.areas = [area].concat(AREA_ALSO[area] || []);
            break;
        }
    }
    for (const [st, words] of STATUS_WORDS) {
        if (takeCategory(words)) { f.status = st; break; }
    }

    /* سنة الاستلام */
    let dm = take(/(?:مستلم|تسليم|استلام|باستلام|سنه|عام|سنة|delivered|delivery|handover|ready)\s*(?:في|in|by|on)?\s*(\d{4})(?![\d.,])/);
    if (!dm) dm = take(/(\d{4})(?![\d.,])/);
    if (dm) {
        const y = Number(dm[1]);
        if (y >= 2024 && y <= 2040) f.delivery = y;
    }

    /* السعر */
    const NUM = '(\\d[\\d.,]*)\\s*(million|millions|m|k|thousand|مليون|مليونين|الف|الاف)?';
    const rangeRe = new RegExp('(?:(?:between|from|من)\\s+)?' + NUM + '\\s*(?:to|and|till|until|ل|الي|و|-|–)\\s*' + NUM);
    const mr = take(rangeRe);
    if (mr) {
        const a = toMoney(mr[1], mr[2]);
        const b = toMoney(mr[3], mr[4]);
        if (a != null && b != null) {
            f.priceMin = Math.min(a, b);
            f.priceMax = Math.max(a, b);
        }
    }
    if (f.priceMin == null && f.priceMax == null) {
        const maxRe = new RegExp('(?:' + MAX_WORDS.join('|') + ')\\s*' + NUM);
        const minRe = new RegExp('(?:' + MIN_WORDS.join('|') + ')\\s*' + NUM);
        const xr = take(maxRe);
        if (xr) {
            const v = toMoney(xr[1], xr[2]);
            if (v != null) f.priceMax = v;
        }
        const nr = take(minRe);
        if (nr) {
            const v = toMoney(nr[1], nr[2]);
            if (v != null) f.priceMin = v;
        }
        if (f.priceMax == null && f.priceMin == null) {
            const bare = take(/(\d[\d.,]*)\s*(million|millions|m|k|thousand|مليون|مليونين|الف|الاف)/);
            if (bare) {
                const v = toMoney(bare[1], bare[2]);
                if (v != null) f.priceMax = v;
            }
        }
    }

    /* اللي فاضل: كلمات ما اتفهمتش — بتظهر للمستخدم بدل ما تختفي في صمت */
    const left = rest.split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w && w.length > 1 && !/^\d+$/.test(w) && !STOP.has(w));
    f.unknown = Array.from(new Set(left)).slice(0, 6);

    return finish(f);
}

const fmtM = (n) => {
    if (n == null) return '';
    const m = n / 1e6;
    const s = (Math.round(m * 100) / 100).toString();
    return `${s} مليون`;
};

export function chipsFor(f) {
    const chips = [];
    if (f.type) chips.push({ k: 'type', label: typeLabel(f.type) });
    if (f.area) chips.push({ k: 'area', label: (f.areas && f.areas.length > 1) ? f.areas.join(' + ') : f.area });
    if (f.priceMin != null && f.priceMax != null) chips.push({ k: 'price', label: `من ${fmtM(f.priceMin)} لـ ${fmtM(f.priceMax)}` });
    else if (f.priceMax != null) chips.push({ k: 'price', label: `لحد ${fmtM(f.priceMax)}` });
    else if (f.priceMin != null) chips.push({ k: 'price', label: `فوق ${fmtM(f.priceMin)}` });
    if (f.delivery) chips.push({ k: 'delivery', label: `مستلم ${f.delivery}` });
    if (f.status) chips.push({ k: 'status', label: f.status });
    return chips;
}

function finish(f) {
    if (f.area && !(f.areas && f.areas.length)) f.areas = [f.area];
    if (!f.area) f.areas = null;
    f.chips = chipsFor(f);
    f.understood = f.chips.length > 0;
    return f;
}

export function filterUnits(units, f) {
    return units.filter((u) => {
        if (f.type && u.type !== f.type) return false;
        const want = (f.areas && f.areas.length) ? f.areas : (f.area ? [f.area] : null);
        if (want && want.indexOf(u.area) === -1) return false;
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
