/* ============================================================
   المستشار CRM — i18n
   العربية هي لغة المصدر في الكود، والإنجليزي طبقة فوقها.
   الاختيار بيتخزن على الجهاز، والواجهة بتقلب RTL/LTR معاه.
   بيانات المستخدم (أسماء العملاء، الملاحظات، المناطق اللي بيكتبها
   بإيده، نص الرسايل) مبتترجمش — الترجمة للواجهة بس.
   ============================================================ */

const LANG_KEY = 'crm.lang';
const AR = /[\u0600-\u06FF]/;
/* العربية هي الافتراضي على أي جهاز جديد — الإنجليزي اختيار صريح بيتخزن على الجهاز */
let lang = 'ar';
try { if (localStorage.getItem(LANG_KEY) === 'en') lang = 'en'; } catch (e) { /* وضع خاص */ }

export const getLang = () => lang;
export const isEn = () => lang === 'en';

const normKey = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

export function tr(s) {
    if (lang !== 'en') return s;
    const k = normKey(s);
    if (!k) return s;
    if (Object.prototype.hasOwnProperty.call(EN, k)) return EN[k];
    for (let i = 0; i < RULES.length; i++) {
        const m = RULES[i][0].exec(k);
        if (m) return RULES[i][1](m, k);
    }
    /* جمل مركبة بـ «·» — كل جزء بيترجم لوحده */
    if (k.indexOf(' · ') > -1) {
        const parts = k.split(' · ');
        return parts.map((x) => tr(x)).join(' · ');
    }
    if (AR.test(k)) noteMiss(k);
    return s;
}

/* ---------- plural ---------- */
const NOUN = {
    'وحدة': ['unit', 'units'], 'وحدات': ['unit', 'units'],
    'عميل': ['client', 'clients'], 'عملاء': ['client', 'clients'],
    'نشاط': ['activity', 'activities'], 'أنشطة': ['activity', 'activities'],
    'صف': ['row', 'rows'], 'صفوف': ['row', 'rows'],
    'ظاهر': ['shown', 'shown'], 'مؤرشف': ['archived', 'archived']
};

export function plural(n, one, two, few, many, zero) {
    const c = Number(n) || 0;
    if (lang !== 'en') {
        if (c === 0) return `مفيش ${zero || many}`;
        if (c === 1) return one;
        if (c === 2) return two;
        if (c >= 3 && c <= 10) return `${c} ${few}`;
        return `${c} ${many}`;
    }
    const pair = NOUN[many] || NOUN[zero] || [many, many];
    if (c === 0) return `no ${pair[1]}`;
    if (c === 1) return `1 ${pair[0]}`;
    return `${c} ${pair[1]}`;
}

/* ---------- dates ---------- */
export const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_EN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ---------- DOM ---------- */
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1 };

function translateNode(node) {
    const raw = node.nodeValue;
    if (!raw || !AR.test(raw)) return;
    const lead = raw.match(/^\s*/)[0];
    const trail = raw.match(/\s*$/)[0];
    const core = raw.slice(lead.length, raw.length - trail.length);
    const out = tr(core);
    if (out !== core) {
        if (node.__ar == null) node.__ar = raw;
        node.nodeValue = lead + out + trail;
    }
}

export function apply(root) {
    if (lang !== 'en') return;
    const scope = root || document.body;
    if (!scope) return;
    if (scope.nodeType === 3) { translateNode(scope); return; }
    if (scope.nodeType !== 1 && scope.nodeType !== 9 && scope.nodeType !== 11) return;

    const doc = scope.nodeType === 9 ? scope : scope.ownerDocument || document;
    const walker = doc.createTreeWalker(scope, 4 /* SHOW_TEXT */, null);
    const jobs = [];
    let n = walker.nextNode();
    while (n) {
        const p = n.parentNode;
        if (p && !SKIP[p.nodeName]) {
            if (!(p.closest && p.closest('[data-no-i18n]'))) jobs.push(n);
        }
        n = walker.nextNode();
    }
    for (let i = 0; i < jobs.length; i++) translateNode(jobs[i]);

    const els = scope.querySelectorAll ? scope.querySelectorAll('[placeholder],[aria-label],[title],[alt]') : [];
    for (let i = 0; i < els.length; i++) {
        const el = els[i];
        for (let a = 0; a < ATTRS.length; a++) {
            const v = el.getAttribute(ATTRS[a]);
            if (!v || !AR.test(v)) continue;
            const out = tr(v);
            if (out !== v) {
                if (el.dataset['ar' + a] == null) el.dataset['ar' + a] = v;
                el.setAttribute(ATTRS[a], out);
            }
        }
    }
}

/* ترجمة سريعة لأي نص جديد (توست مثلاً) قبل ما يتحط في الشاشة */
export const t = (s) => tr(s);

function setDir() {
    if (typeof document === 'undefined') return;
    const h = document.documentElement;
    h.setAttribute('lang', lang === 'en' ? 'en' : 'ar');
    h.setAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
    document.title = lang === 'en' ? 'The Consultant CRM' : 'المستشار CRM';
}

export function setLang(next) {
    lang = next === 'en' ? 'en' : 'ar';
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* وضع خاص */ }
    setDir();
}

/* عند الرجوع للعربي: نرجّع النصوص اللي اتغيرت، وأي حاجة اتولدت إنجليزي
   بترجع عربي من إعادة الرسم */
export function restoreArabic(root) {
    const scope = root || document.body;
    if (!scope) return;
    if (scope.nodeType === 3) { if (scope.__ar != null) { scope.nodeValue = scope.__ar; } return; }
    const doc = scope.nodeType === 9 ? scope : scope.ownerDocument || document;
    const walker = doc.createTreeWalker(scope, 4, null);
    let n = walker.nextNode();
    while (n) {
        if (n.__ar != null) { n.nodeValue = n.__ar; delete n.__ar; }
        n = walker.nextNode();
    }
    const els = scope.querySelectorAll ? scope.querySelectorAll('[data-ar0],[data-ar1],[data-ar2],[data-ar3]') : [];
    for (let i = 0; i < els.length; i++) {
        const el = els[i];
        ATTRS.forEach((a, idx) => {
            const v = el.dataset['ar' + idx];
            if (v != null) { el.setAttribute(a, v); delete el.dataset['ar' + idx]; }
        });
    }
}

/* ---------- observer: أي حاجة بتترسم بعد كده بتترجم لوحدها ---------- */
let mo = null;
export function observe() {
    if (mo || typeof MutationObserver === 'undefined') return;
    mo = new MutationObserver((records) => {
        if (lang !== 'en') return;
        for (let i = 0; i < records.length; i++) {
            const r = records[i];
            if (r.type === 'characterData') { translateNode(r.target); continue; }
            if (r.type === 'attributes') {
                const el = r.target;
                const a = r.attributeName;
                const v = el.getAttribute(a);
                if (v && AR.test(v)) {
                    const out = tr(v);
                    if (out !== v) { const idx = ATTRS.indexOf(a); if (idx > -1) el.dataset['ar' + idx] = v; el.setAttribute(a, out); }
                }
                continue;
            }
            for (let j = 0; j < r.addedNodes.length; j++) {
                const node = r.addedNodes[j];
                if (node.nodeType === 3) translateNode(node);
                else if (node.nodeType === 1) apply(node);
            }
        }
    });
    mo.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ATTRS
    });
}

export function boot() {
    setDir();
    observe();
    apply(document.body);
}

/* ============================================================
   القاموس: عربي ← إنجليزي
   ============================================================ */
const EN = {
    /* ---------- البراند والتنقل ---------- */
    'المستشار': 'The Consultant',
    'المستشار CRM': 'The Consultant CRM',
    'عملاء · وحدات · متابعات': 'Clients · Units · Follow-ups',
    'الرئيسية': 'Home',
    'العملاء': 'Clients',
    'الوحدات': 'Units',
    'المطابقة': 'Matching',
    'البحث': 'Search',
    'الحاسبة': 'Calculator',
    'تقارير': 'Reports',
    'أرقام الشغل الحالية': 'Current numbers',
    'أنشطة': 'Activities',
    'عندهم متابعة': 'With follow-up',
    'محجوز ومباع': 'Reserved & sold',
    'التيم — العملاء حسب المرحلة': 'Team - clients by stage',
    'افتح الحاسبة': 'Open calculator',
    'كل المصادر': 'All sources',
    'كل المناطق': 'All areas',
    'زي ما هي': 'as is',
    'استيراد من ملف (CSV / Excel)': 'Import from file (CSV / Excel)',
    'استورد': 'Import',
    'أدوات': 'Tools',
    'حاسبة': 'Calculator',
    'الإعدادات': 'Settings',
    'إغلاق': 'Close',
    'رجوع': 'Back',
    'إلغاء': 'Cancel',
    'احفظ': 'Save',
    'حفظ': 'Save',
    'بيتحفظ…': 'Saving…',
    'تعديل': 'Edit',
    'مسح': 'Delete',
    'الكل': 'All',
    'أو': 'or',
    'من': 'From',
    'لحد': 'Up to',
    'فوق': 'Above',
    'اختياري': 'Optional',
    'مطلوب': 'Required',
    'خطأ': 'Error',
    'الملف': 'File',
    'الوقت': 'Time',
    'التاريخ': 'Date',
    'النتيجة': 'Result',
    'السبب': 'Reason',
    'تفاصيل': 'Details',
    'ملاحظات': 'Notes',
    'نشاط': 'Activity',
    'سجل النشاط': 'Activity log',
    'نقطة': 'pts',
    'سنة': 'years',
    'سنوات': 'years',
    'يوم': 'day',
    'أيام': 'days',
    'جنيه': 'EGP',
    'ج.م': 'EGP',
    'مليون': 'M',
    'اختياري — سيبه فاضي لو لسه مش متاح': 'Optional — leave it empty if not available yet',

    /* ---------- الحالة والمراحل والأنواع ---------- */
    'جديد': 'New',
    'تم التواصل': 'Contacted',
    'اجتماع': 'Meeting',
    'حجز': 'Reserved',
    'تعاقد': 'Closed',
    'مرفوض': 'Lost',
    'متاح': 'Available',
    'محجوز': 'Reserved',
    'مباع': 'Sold',
    'سكني': 'Residential',
    'استثماري': 'Investment',
    'تقسيط': 'Instalments',
    'كاش': 'Cash',
    'واتساب': 'WhatsApp',
    'اتصال': 'Call',
    'رسالة': 'Message',
    'ملاحظة': 'Note',
    'عرض': 'Offer',
    'شقة': 'Apartment',
    'شقق': 'Apartments',
    'فيلا': 'Villa',
    'فيلات': 'Villas',
    'شاليه': 'Chalet',
    'شاليهات': 'Chalets',
    'مكتب إداري': 'Office',
    'مكاتب': 'Offices',
    'محل تجاري': 'Retail',
    'محلات': 'Retail units',
    'استوديو': 'Studio',
    'تاون هاوس': 'Townhouse',

    /* ---------- المناطق ---------- */
    'التجمع الخامس': 'Fifth Settlement',
    'القاهرة الجديدة': 'New Cairo',
    'العاصمة الإدارية': 'New Capital',
    'المستقبل سيتي': 'Mostakbal City',
    'الشروق': 'Shorouk',
    'مدينتي': 'Madinaty',
    'الشيخ زايد': 'Sheikh Zayed',
    '6 أكتوبر': '6th of October',
    'العين السخنة': 'Ain Sokhna',
    'الساحل الشمالي': 'North Coast',
    'المعادي': 'Maadi',
    'مصر الجديدة': 'Heliopolis',
    'المنطقة': 'Area',
    'المناطق': 'Areas',
    'من غير مناطق': 'No areas set',
    'منطقة مختلفة': 'Different area',
    'نوع مختلف': 'Different type',

    /* ---------- الرئيسية ---------- */
    'النهاردة': 'Today',
    'بكرة': 'Tomorrow',
    'الأسبوع': 'This week',
    'المتابعات': 'Follow-ups',
    'حجز وقفل': 'Reserved & closed',
    'كل متابعة مستحقة، وكل عميل من غير تاريخ — في مكانه.': 'Every due follow-up, and every client without a date, in one place.',
    'مفيش عملاء لسه.': 'No clients yet.',
    'مفيش عملاء لسه — ابدأ بزرار «عميل جديد».': 'No clients yet — start with “New client”.',
    'كل العملاء عندهم تاريخ متابعة.': 'Every client has a follow-up date.',
    '＋ عميل جديد': '＋ New client',
    'عميل جديد': 'New client',
    'مفيش نشاط مسجل': 'No activity yet',
    'مفيش نشاط مسجل لسه.': 'No activity logged yet.',
    'مفيش نشاط بالفلتر ده.': 'No activity matches this filter.',
    'آخر نشاط': 'Last activity',
    'الجاي': 'Next',
    'مفيش متابعة': 'No follow-up',
    'بدون متابعة': 'No follow-up',
    'متأخر': 'Overdue',
    'ظهر من': 'Shown from',
    'ظاهر': 'shown',
    'مؤرشف': 'Archived',
    'رجعوا تاني': 'Came back',
    'دوس عشان تفتح': 'Tap to open',

    /* ---------- العملاء ---------- */
    'العميل': 'Client',
    'عميل': 'client',
    'عميل واحد': '1 client',
    'عميلين': '2 clients',
    'عملاء': 'clients',
    'الاسم': 'Name',
    'الموبايل': 'Mobile',
    'من غير رقم': 'No number',
    'الميزانية': 'Budget',
    'الميزانية من': 'Budget from',
    'الميزانية إلى': 'Budget to',
    'النوع': 'Type',
    'النوع المطلوب': 'Wanted type',
    'الغرض': 'Purpose',
    'طريقة الدفع': 'Payment method',
    'المرحلة': 'Stage',
    'متابعة في': 'Follow-up on',
    'تاريخ المتابعة': 'Follow-up date',
    'الخطوة الجاية': 'Next step',
    'اتصلح في البيانات': 'Data repaired',
    'أضف العميل': 'Add client',
    'احفظ التعديل': 'Save changes',
    'اتحفظ التعديل': 'Changes saved',
    'تعديل عميل': 'Edit client',
    'الاسم مطلوب.': 'Name is required.',
    'الموبايل فيه حروف — اكتب أرقام بس.': 'The mobile number has letters — digits only.',
    'رقم الموبايل قصير — 8 أرقام على الأقل.': 'Mobile number is too short — 8 digits at least.',
    'الميزانية من أكبر من الميزانية إلى.': 'Budget from is bigger than budget to.',
    'العميل اتضاف': 'Client added',
    'مفيش رقم مسجل، فمفيش واتساب ولا اتصال. ضيفه من «تعديل».': 'No number saved, so no WhatsApp or call. Add it from “Edit”.',
    'الاهتمامات': 'Interests',
    'المصدر': 'Source',
    'آخر عرض': 'Last offer',
    'سبب الأرشفة': 'Archive reason',
    'تاريخ الرجوع': 'Return date',
    'تاريخ الأرشفة': 'Archived on',
    'وقت الإنشاء': 'Created',
    'وقت التعديل': 'Updated',
    'مسح العميل': 'Delete client',
    'العميل اتمسح': 'Client deleted',
    'بيانات العميل ناقصة': 'Client data incomplete',
    'ناقص بيانات': 'Missing data',
    'صلّح البيانات': 'Repair data',
    'باقي البيانات زي ما هي. دوسة «صلّح البيانات» بترجّع الخانة لشكلها من غير ما تمسح حاجة.': 'The rest of the data stays as it is. “Repair data” puts the field back in shape without deleting anything.',
    'بمعلومات ناقصة': 'with incomplete data',

    /* ---------- الوحدات ---------- */
    'الوحدة': 'Unit',
    'وحدة': 'unit',
    'وحدة واحدة': '1 unit',
    'وحدتين': '2 units',
    'وحدات': 'Units',
    'وحدة جديدة': 'New unit',
    'تعديل وحدة': 'Edit unit',
    'المشروع': 'Project',
    'المطور': 'Developer',
    'السعر': 'Price',
    'المساحة': 'Area size',
    'الحالة': 'Status',
    'المقدم': 'Down payment',
    'الأوفر برايس': 'Overprice (premium)',
    'سنوات التقسيط': 'Instalment years',
    'سنة التسليم': 'Delivery year',
    'سنة الاستلام': 'Delivery year',
    'سنة الاستلام المطلوبة': 'Wanted delivery year',
    'التسليم': 'Delivery',
    'التقسيط': 'Instalments',
    'غير مسجل': 'Not set',
    'السعر عند التواصل': 'Price on request',
    'سعر غير مسجل': 'Price not set',
    'السعر غير مسجل': 'Price not set',
    'أضف الوحدة': 'Add unit',
    'اسم المشروع مطلوب.': 'Project name is required.',
    'السعر لازم يكون رقم أكبر من صفر، أو سيبه فاضي.': 'Price must be a number above zero, or leave it empty.',
    'سنوات التقسيط مطلوبة — أو خلي المقدم 100% لو الوحدة كاش.': 'Instalment years are required — or set the down payment to 100% for a cash unit.',
    'المساحة لازم تكون رقم أكبر من صفر.': 'Area size must be a number above zero.',
    'المقدم نسبة بين 0 و100%.': 'Down payment must be a percentage between 0 and 100.',
    'سنة التسليم بين 2024 و2040.': 'Delivery year must be between 2024 and 2040.',
    'الأوفر برايس رقم موجب.': 'Overprice must be a positive number.',
    'الوحدة اتضافت': 'Unit added',
    'مسح الوحدة': 'Delete unit',
    'الوحدة اتمسحت': 'Unit deleted',
    'مفيش وحدات لسه.': 'No units yet.',
    'مفيش وحدات لسه': 'No units yet',
    'املا من وحدة': 'Fill from a unit',
    'م²': 'm²',

    /* ---------- المطابقة ---------- */
    'مطابقة عملاء': 'Client matching',
    'ضيف عميل الأول عشان تعمل مطابقة.': 'Add a client first to run matching.',
    'ضيف وحدات الأول عشان تعمل مطابقة.': 'Add units first to run matching.',
    'ضيف وحدة الأول عشان تعمل مطابقة.': 'Add a unit first to run matching.',
    'ضيف عملاء الأول عشان تعمل مطابقة.': 'Add clients first to run matching.',
    'من العميل للوحدات، ومن الوحدة للعملاء. الوحدة اللي في منطقة أو نوع مختلف بتاخد خصم واضح.': 'From client to units, and from unit to clients. A unit in a different area or type gets a clear deduction.',
    'من العميل للوحدات': 'From client to units',
    'من الوحدة للعملاء': 'From unit to clients',
    'الترتيب بالأقرب لطلب العميل: المنطقة والنوع والميزانية والتسليم والحالة. «ابدأ بيه» بيطلع بس لما المنطقة والنوع يطابقوا.': 'Ranked by closeness to the client request: area, type, budget, delivery and status. “Start with it” only shows when area and type match.',
    'ابدأ بيه': 'Start with it',
    'قريب': 'Close',
    'ممكن': 'Maybe',
    'بعيد': 'Far',
    'أرخص من طلبه': 'Cheaper than requested',
    'فوق الميزانية': 'Over budget',
    'من الحاسبة': 'From the calculator',

    /* ---------- البحث الذكي ---------- */
    'البحث الذكي': 'Smart search',
    'ابحث': 'Search',
    'مش فاهم': 'Not understood',
    'فهمت': 'Got it',
    'مش لاقي في الجملة نوع ولا منطقة ولا سعر ولا سنة استلام ولا حالة.': 'I could not find a type, area, price, delivery year or status in that sentence.',
    'جرّب: «شقق التجمع تحت 6 مليون».': 'Try: “apartments in Fifth Settlement under 6 million”.',
    'اكتب طلب العميل بالعربي زي ما هو بيقولك، وهاتلاقي الوحدات من بياناتك.': 'Type the client request the way they said it, and you will find units from your data.',
    'بالعربي: النوع، المنطقة، السعر، سنة الاستلام، والحالة.': 'Type, area, price, delivery year and status.',
    'اضغط على أي جزء تعدله': 'Tap any part to edit it',
    'شيل الجزء ده من البحث': 'Remove this part from the search',
    'تعديل:': 'Edit:',
    'الاستلام': 'Delivery',
    'احفظ السعر': 'Save price',
    'مستلم في سنة': 'Delivered in',
    'شقق التجمع تحت 6 مليون مستلم 2027': 'Fifth Settlement apartments under 6M, delivered 2027',
    'شاليه العين السخنة تحت 5 مليون': 'Ain Sokhna chalets under 5M',
    'مكاتب العاصمة من 3 لـ 6 مليون': 'Capital offices from 3M to 6M',
    'محلات تجاري متاح': 'Retail units available',
    'فيلا المستقبل مستلم 2028': 'Mostakbal villa delivered 2028',

    /* ---------- الحاسبة ---------- */
    'نفس محرك المستشار بالحرف. الأرقام بتتحسب وانت بتكتب.': 'Exactly the same engine as the Consultant calculator. Numbers update as you type.',
    'بالجنيه': 'in EGP',
    'سعر الوحدة': 'Unit price',
    'طريقة المقدم': 'Down payment method',
    'مقدم': 'Down payment',
    'مقدم %': 'Down %',
    'مقدم مبلغ': 'Down amount',
    'نسبة المقدم': 'Down payment percentage',
    'مبلغ المقدم': 'Down payment amount',
    'مدة التقسيط': 'Instalment period',
    'التكرار': 'Frequency',
    'شهري': 'Monthly',
    'ربع سنوي': 'Quarterly',
    'دفعة التسليم': 'Delivery payment',
    'افتراضي: بدون': 'Default: none',
    'فايدة على الرصيد': 'Interest on the balance',
    'الفايدة السنوية': 'Annual interest',
    'زيادة سنوية على القسط': 'Yearly instalment increase',
    'نسبة الزيادة كل سنة': 'Yearly increase %',
    'الرسوم': 'Fees',
    'بتتضاف للسعر ومش بتتقسم': 'Added to the price and not split',
    'وديعة الصيانة': 'Maintenance deposit',
    'رسوم النادي': 'Club fees',
    'رسوم أخرى': 'Other fees',
    'الأرقام': 'The numbers',
    'كل رقم وازاي اتجاب': 'Every figure and how it was worked out',
    'كمّل الأرقام': 'Complete the numbers',
    'القسط الشهري': 'Monthly instalment',
    'القسط الربع سنوي': 'Quarterly instalment',
    'المبلغ المقسط': 'Financed amount',
    'عدد الأقساط': 'Number of instalments',
    'إجمالي الأقساط': 'Total instalments',
    'المدفوع قبل التسليم': 'Paid before delivery',
    'الرسوم الإضافية': 'Extra fees',
    'السعر شامل الرسوم': 'Price including fees',
    'الحاسبة مليانة من': 'Calculator filled from',
    'الحاسبة مليانة من ميزانية العميل': 'Calculator filled from the client budget',
    'اعمله عرض لعميل': 'Make an offer for a client',
    'الفايدة والزيادة': 'Interest & escalation',
    'آخر قسط': 'Last instalment',
    'قسط': 'instalments',

    /* ---------- الإعدادات والنسخ ---------- */
    'الإعدادات والنسخة': 'Settings & backup',
    'إصدار المخطط': 'Schema version',
    'التخزين': 'Storage',
    'آخر نسخة احتياطية': 'Last backup',
    'لسه مفيش': 'None yet',
    'قفل التطبيق': 'App lock',
    'بكود، بيتطلب كل مرة تفتح': 'Code required every time you open',
    'مفعّل': 'On',
    'مفعّلة': 'On',
    'مقفولة': 'Off',
    'فتح بالبصمة': 'Fingerprint unlock',
    'اختياري — البصمة جزء من قفل الشاشة، مش تشفير': 'Optional — fingerprint is part of the screen lock, not encryption',
    'الجهاز مش بيدعمها': 'Not supported on this device',
    'شيل البصمة': 'Remove fingerprint',
    'فعّل البصمة': 'Enable fingerprint',
    'اقفل دلوقتي': 'Lock now',
    'تغيير الكود': 'Change code',
    'تصدير JSON': 'Export JSON',
    'تصدير CSV': 'Export CSV',
    'نسخة احتياطية الآن': 'Back up now',
    'استرجاع نسخة': 'Restore a backup',
    'استيراد JSON': 'Import JSON',
    'سياسة الخصوصية': 'Privacy policy',
    'امسح كل البيانات': 'Erase all data',
    'النسخة الاحتياطية بتتخزن محليًا مع كل تعديل، وآخر 12 نسخة بتتحفظ.': 'A backup is stored on this device with every change, and the last 12 are kept.',
    'اتنزل ملف JSON': 'JSON file downloaded',
    'اتنزل ملف CSV': 'CSV file downloaded',
    'اتنزل ملف JSON في التنزيلات': 'JSON file downloaded to Downloads',
    'اتنزل ملف CSV في التنزيلات': 'CSV file downloaded to Downloads',
    'اختار مكان حفظ الملف من القائمة': 'Pick where to save the file',
    'اتعملت نسخة احتياطية': 'Backup created',
    'اختار النسخة اللي ترجع لها. البيانات الحالية بتتستبدل باللي في النسخة.': 'Pick the backup to restore. Current data is replaced with what is in that backup.',
    'مفيش نسخ احتياطية لسه.': 'No backups yet.',
    'اترجع النسخة': 'Restore this backup',
    'اترجع آخر نسخة احتياطية': 'Restore the last backup',
    'مفيش نسخة احتياطية على الجهاز': 'No backup on this device',
    'مسح كل البيانات': 'Erase all data',
    'ده بيمسح كل العملاء والوحدات وسجل النشاط من الجهاز. النسخ الاحتياطية بتفضل موجودة وتقدر ترجع منها.': 'This erases every client, unit and activity from this device. Backups stay and you can restore from them.',
    'أنا متأكد إن عايز أمسح': 'I am sure I want to erase',
    'امسح دلوقتي': 'Erase now',
    'اتمسحت البيانات — النسخة الاحتياطية موجودة': 'Data erased — the backup is still here',
    'الملف مش JSON صالح — مش ملف نسخة احتياطية.': 'That is not a valid JSON backup file.',
    'استيراد نسخة': 'Import a backup',
    'الملف سليم': 'File is valid',
    'لو أكملت، البيانات الحالية بتتستبدل باللي في الملف.': 'If you continue, current data is replaced with what is in the file.',
    'استبدل بالملف': 'Replace with this file',
    'تم الاستيراد': 'Imported',
    'الاستيراد مرفوض': 'Import rejected',
    'مقدرتش أحفظ الملف على الجهاز.': 'Could not save the file on this device.',
    'البيانات القديمة رجعت زي ما كانت، مفيش حاجة اتغيرت.': 'The old data came back as it was — nothing changed.',
    'البيانات الحالية زي ما هي، مفيش حاجة اتغيرت.': 'Current data is untouched — nothing changed.',
    'رجع تاني': 'Back again',
    'الملف مش JSON صالح': 'Not a valid JSON file',
    'الملف مش نسخة من المستشار CRM': 'Not a backup from The Consultant CRM',
    'مفيش رقم إصدار للمخطط': 'No schema version in the file',
    'النسخة دي أحدث من التطبيق الحالي': 'This backup is newer than the current app',
    'الملف مرفوض': 'File rejected',

    /* ---------- المزامنة ---------- */
    'مزامنة جوجل': 'Google sync',
    'محتاج إعداد': 'Needs setup',
    'متصل': 'Connected',
    'مش متصل': 'Not connected',
    'متصل ✓': 'Connected ✓',
    'كل جهاز بيربط حسابه هو. الملف بيتخزن في المساحة المخفية بتاعة التطبيق في درايفك (appDataFolder) ومش بيظهر في ملفاتك.': 'Each device links its own account. The file lives in the app’s hidden space in your Drive (appDataFolder) and never shows in your files.',
    'اربط جوجل': 'Connect Google',
    'افصل الحساب': 'Disconnect account',
    'اتفصل الحساب': 'Account disconnected',
    'لسه': 'Yet',
    'آخر خطأ': 'Last error',
    'اتحدث من الدرايف': 'Updated from Drive',
    'اتزامن مع الدرايف': 'Synced with Drive',
    'كله متزامن': 'Everything is in sync',
    'المزامنة فشلت:': 'Sync failed:',
    'مين يكسب؟': 'Which one wins?',
    'الجهاز والدرايف فيهم نسختين مختلفتين، والاتنين اتغيروا. مفيش دمج أوتوماتيك — اختار النسخة اللي تكسب.': 'This device and Drive hold two different copies and both changed. There is no automatic merge — pick the copy that wins.',
    'نسخة الجهاز': 'This device’s copy',
    'نسخة الدرايف': 'Drive copy',
    'نسخة الجهاز تكسب': 'Keep this device’s copy',
    'نسخة الدرايف تكسب': 'Keep the Drive copy',
    'نسخة الجهاز اتبعتت للدرايف': 'This device’s copy was sent to Drive',
    'فشل:': 'Failed:',
    'اتاخدت نسخة الدرايف': 'The Drive copy was taken',
    'اتصل بجوجل — بزامن دلوقتي': 'Connected to Google — syncing now',
    'محتاج Client ID في ملف الإعداد': 'A Client ID is needed in the config file',
    'مش قادر أفتح التخزين على الجهاز.': 'I cannot open storage on this device.',
    'اتقفلت نافذة جوجل': 'The Google window was closed',
    'تعذر تسجيل الدخول': 'Sign-in failed',
    'تعذر الاتصال بجوجل': 'Could not reach Google',
    'مفيش نسخة على درايف الحساب ده.': 'No backup on this account’s Drive.',
    'مفيش نسخة محفوظة على الحساب ده.': 'No backup saved on this account.',
    'اتأكد إنه نفس الحساب — البيانات رجعت': 'Same account confirmed — data is back',
    'البيانات رجعت — حدد كود جديد': 'Data is back — set a new code',
    'البيانات رجعت من درايف — حدد كود جديد.': 'Data restored from Drive — set a new code.',
    'حدد كود جديد، والبيانات زي ما هي.': 'Set a new code; your data stays as it is.',
    'تعذر الاسترجاع:': 'Restore failed:',

    /* ---------- القفل والاسترجاع ---------- */
    'أول مرة تفتح التطبيق — حدد كود تدخله كل مرة.': 'First time you open the app — set a code you enter every time.',
    'بعد الكود هتاخد كود استرجاع 8 خانات. من غيره مفيش طريقة ترجع لو نسيت الكود، غير نسخة درايف. وهذا قفل شاشة على الجهاز، مش تشفير للبيانات.': 'After the code you get an 8-character recovery code. Without it there is no way back if you forget the code, except a Drive backup. This is a screen lock on the device, not encryption of the data.',
    'التالي — كود الاسترجاع': 'Next — recovery code',
    'كود الاسترجاع — بيتعرض مرة واحدة بس.': 'Recovery code — shown once only.',
    'انسخ الكود': 'Copy the code',
    'صوّره': 'Screenshot it',
    'اكتبه في مكان آمن أو صوّره دلوقتي.': 'Write it somewhere safe or screenshot it now.',
    'حفظته — كمّل': 'Saved it — continue',
    'مش هيتعرض تاني، وبيتحفظ مشفّر زي كود الدخول.': 'It will not be shown again, and it is stored hashed like the unlock code.',
    'ارجع لحسابك — كود الاسترجاع الأول، وبعده جوجل.': 'Get back into your account — recovery code first, then Google.',
    'كود الاسترجاع': 'Recovery code',
    '8 خانات — بيشتغل أوفلاين': '8 characters — works offline',
    'تحقق وحدد كود جديد': 'Verify and set a new code',
    'ادخل بجوجل': 'Sign in with Google',
    'المسار ده محتاج الجهاز يكون مربوط بجوجل من الإعدادات الأول.': 'This route needs the device linked to Google from Settings first.',
    'بيتأكد إنه نفس الحساب المربوط على الجهاز، وبعدها تحدد كود جديد وبياناتك ترجع.': 'It checks it is the same account linked on this device, then you set a new code and your data comes back.',
    'احفظ الكود': 'Save the code',
    'الكود': 'Code',
    'افتح': 'Unlock',
    'افتح بالبصمة': 'Unlock with fingerprint',
    'استخدم الكود': 'Use the code',
    'افتح ببصمتك، أو استخدم الكود.': 'Unlock with your fingerprint, or use the code.',
    'ادخل الكود عشان تفتح.': 'Enter the code to unlock.',
    'نسيت الكود': 'Forgot the code',
    'الكود وكود الاسترجاع اتحفظوا': 'Code and recovery code saved',
    'ادخل الكود (أرقام).': 'Enter the code (digits).',
    'كود غلط 5 مرات — استنى 30 ثانية.': 'Wrong code 5 times — wait 30 seconds.',
    'كود الاسترجاع 8 خانات.': 'The recovery code is 8 characters.',
    'كود الاسترجاع غلط.': 'Wrong recovery code.',
    'اتنسخ': 'Copied',
    'اختار الكود وانسخه': 'Select the code and copy it',
    'تعذر الدخول بجوجل:': 'Google sign-in failed:',
    'ده بيمسح كل العملاء والوحدات وسجل النشاط من الجهاز، وكمان الكود وكود الاسترجاع. قبل المسح بتتعمل نسخة محلية على نفس الجهاز، فلو رجعت للتطبيق تقدر ترجع منها. وبرضه فيه نسخة درايف لو كنت رابط، وأي ملف صدّرته.': 'This erases every client, unit and activity from this device, plus the code and recovery code. Before erasing, a local backup is made on this device, so if you come back to the app you can restore from it. There is also a Drive copy if you were linked, and any file you exported.',
    'اكتب كلمة «مسح» للتأكيد': 'Type the word “erase” to confirm',
    'اكتب كلمة «مسح» بالظبط.': 'Type the word “erase” exactly.',
    'مسح البيانات والبدء من جديد': 'Erase the data and start over',
    'الجهاز ده مفيهوش بصمة متاحة للمتصفح': 'This device has no fingerprint available to the browser',
    'البصمة اتفعّلت': 'Fingerprint enabled',
    'مقدرتش أفعّل البصمة:': 'Could not enable fingerprint:',
    'البصمة اتشالت': 'Fingerprint removed',
    'الكود الحالي': 'Current code',
    'تأكيد الكود': 'Confirm code',
    'تأكيد الكود الجديد': 'Confirm the new code',
    'الكود الجديد': 'New code',
    'احفظ الكود الجديد': 'Save the new code',
    'الكود الحالي غلط.': 'The current code is wrong.',
    'الكود الجديد لازم 4 لـ 6 أرقام.': 'The new code must be 4 to 6 digits.',
    'الكودين الجداد مش زي بعض.': 'The two new codes do not match.',
    'الكود لازم يكون 4 لـ 6 أرقام.': 'The code must be 4 to 6 digits.',
    'الكودين مش زي بعض.': 'The two codes do not match.',
    'الكود اتغير': 'Code changed',
    '4 لـ 6 أرقام': '4 to 6 digits',
    'حافظ على كود الاسترجاع. لو ضاع الكود وكود الاسترجاع ونسخة درايف مع بعض، ساعتها بس مش هيكون فيه طريقة غير المسح.': 'Keep the recovery code safe. If the code, the recovery code and the Drive copy are all lost at once, only erasing will be left.',
    'استرجع نسختي من درايف': 'Restore my Drive backup',

    /* ---------- الأرشفة ---------- */
    'أرشيف': 'Archive',
    'أرشفه': 'Archive it',
    'يرجع بعد': 'Returns after',
    'مش مهتم دلوقتي': 'Not interested right now',
    'السعر عالي': 'Price too high',
    'لقى حاجة تانية': 'Found something else',
    'مش جاهز دلوقتي': 'Not ready yet',
    'مش بيرد': 'Not answering',
    'سبب تاني': 'Another reason',
    'بعد شهر': 'After a month',
    'بعد شهرين': 'After two months',
    'بعد 3 شهور': 'After 3 months',
    'بعد 6 شهور': 'After 6 months',
    'بعد سنة': 'After a year',
    'مفيش ميعاد': 'No date',
    'العميل بيتأرشف مش بيتمسح: تاريخه وسجل نشاطه وعروضه بيفضلوا. وبيرجع لوحده في «رجعوا تاني» بعد المدة اللي تختارها.': 'A client is archived, not deleted: their history, activity log and offers stay. They come back on their own under “Came back” after the period you choose.',
    'رجع من الأرشيف على نفس الكارت': 'Back from the archive on the same card',
    'رجع على نفس الكارت بتاريخه': 'Back on the same card with its history',
    'الرقم ده مسجل قبل كده': 'This number is already saved',
    'لو ده نفس العميل، رجّعه على الكارت ده: اهتمامه القديم بيفضل، والطلب الجديد بيتضاف جنبه.': 'If this is the same client, put them back on this card: the old interest stays and the new request is added beside it.',
    'رجّعه على نفس الكارت': 'Put them back on the same card',
    'افتح الكارت': 'Open the card',
    'لأ، ده عميل جديد': 'No, this is a new client',
    'رجع على نفس الكارت بطلب جديد': 'Back on the same card with a new request',
    'رجع على نفس الكارت — والطلب الجديد اتضاف': 'Back on the same card — the new request was added',
    'العميل اتضاف ككارت جديد': 'Client added as a new card',
    'رجوع النهاردة': 'Back today',

    /* ---------- التواصل والعروض ---------- */
    'تم التواصل النهاردة': 'Contacted today',
    'نوع التواصل': 'Contact type',
    'أجّل المتابعة 3 أيام': 'Postpone the follow-up 3 days',
    'سجّل': 'Log it',
    'اتسجل، والمتابعة اتأجلت 3 أيام': 'Logged, and the follow-up moved 3 days',
    'اتسجل في سجل النشاط': 'Logged in the activity log',
    'قالب رسالة': 'Message template',
    'عدّل الرسالة زي ما تحب، وبعدين انسخها أو ابعتها واتساب.': 'Edit the message as you like, then copy it or send it on WhatsApp.',
    'انسخ': 'Copy',
    'ابعتها واتساب': 'Send on WhatsApp',
    'اتنسخت': 'Copied',
    'اختار النص وانسخه': 'Select the text and copy it',
    'افتح واتساب': 'Open WhatsApp',
    'اتبعت': 'Sent',
    'اختار وحدة تانية': 'Pick another unit',
    'مفيش رقم للعميل ده — ضيفه من تعديل العميل.': 'This client has no number — add it from Edit client.',
    'مفيش رقم للعميل ده': 'This client has no number',
    'اتفتح واتساب — اضغط «اتبعت» لو الرسالة مشيت': 'WhatsApp opened — tap “Sent” if the message went out',
    'اتسجل إنك بعتله عرض': 'Offer logged as sent',
    'اعمله عرض لمين؟': 'Make an offer for whom?',
    'اختار وحدة مسجلة، أو ابعت العرض اللي في الحاسبة.': 'Pick a saved unit, or send the offer from the calculator.',
    'أي رقم في الرسالة جاي من الوحدة أو الحاسبة. لو السعر ناقص، الرسالة بتقول «السعر عند التواصل».': 'Every figure in the message comes from the unit or the calculator. If the price is missing, the message says “price on request”.',
    'الأرقام من الحاسبة.': 'Figures from the calculator.',
    'عرض من الحاسبة': 'Offer from the calculator',
    'مفيش عملاء لسه': 'No clients yet',

    /* ---------- رسائل التحقق في الاستيراد ---------- */
    'الصف مش كائن': 'the row is not an object',
    'مفيش معرّف': 'no id',
    'معرّف مكرر': 'duplicate id',
    'لازم تكون نص': 'must be text',
    'لازم تكون رقم': 'must be a number',
    'لازم تكون رقم وقت': 'must be a timestamp',
    'لازم تكون قائمة نصوص': 'must be a list of text',
    'لازم تكون قائمة': 'must be a list',
    'لازم تكون كائن': 'must be an object',
    'الاسم ناقص أو مش نص': 'the name is missing or not text',
    'اسم المشروع ناقص أو مش نص': 'the project name is missing or not text',
    'مفيش عميل': 'no client',
    'عميل من غير اسم': 'a client with no name',
    'وحدة من غير اسم': 'a unit with no name',
    'تاريخ المتابعة لازم يكون YYYY-MM-DD': 'the follow-up date must be YYYY-MM-DD',
    'تاريخ الرجوع لازم يكون YYYY-MM-DD': 'the return date must be YYYY-MM-DD',
    'اهتمام قديم': 'Old interest',
    'مش كائن': 'is not an object'
};

/* ============================================================
   تركيبات: الجمل اللي بتتبني في الكود بمتغيرات جواها
   (أرقام، تواريخ، أسماء مناطق). القواعد دي بتشتغل على النص
   النهائي بعد ما يتركب، وبترجع تترجم الأجزاء اللي جواها.
   ============================================================ */
const RULES = [
    /* فلوس */
    [/^من ([\d,.]+) لـ ([\d,.]+) ج\.م$/, (m) => `EGP ${m[1]} – ${m[2]}`],
    [/^لحد ([\d,.]+) ج\.م$/, (m) => `Up to EGP ${m[1]}`],
    [/^من ([\d,.]+) ج\.م$/, (m) => `From EGP ${m[1]}`],
    [/^([\d,.]+) ج\.م$/, (m) => `EGP ${m[1]}`],
    [/^حوالي ([\d,.]+) جنيه$/, (m) => `About EGP ${m[1]}`],
    [/^([\d,.]+) جنيه$/, (m) => `EGP ${m[1]}`],

    /* ملايين في البحث */
    [/^من ([\d,.]+) لـ ([\d,.]+)$/, (m) => `From ${m[1]} to ${m[2]}`],
    [/^من ([\d,.]+)$/, (m) => `From ${m[1]}`],
    [/^لحد ([\d,.]+)$/, (m) => `Up to ${m[1]}`],
    [/^لحد ([\d,.]+) مليون$/, (m) => `Up to ${m[1]}M`],
    [/^من ([\d,.]+) لـ ([\d,.]+) مليون$/, (m) => `From ${m[1]}M to ${m[2]}M`],
    [/^([^·]+) — (.+)$/, (m) => `${tr(m[1])} — ${tr(m[2])}`],
    [/^فوق ([\d,.]+)$/, (m) => `Above ${m[1]}`],
    [/^([\d,.]+) مليون$/, (m) => `${m[1]}M`],

    /* أعداد */
    [/^(\d+) عميل · (\d+) وحدة$/, (m) => `${m[1]} ${m[1] === '1' ? 'client' : 'clients'} · ${m[2]} ${m[2] === '1' ? 'unit' : 'units'}`],
    [/^(\d+) عميل$/, (m) => `${m[1]} ${m[1] === '1' ? 'client' : 'clients'}`],
    [/^(\d+) وحدة$/, (m) => `${m[1]} ${m[1] === '1' ? 'unit' : 'units'}`],
    [/^(\d+) صف$/, (m) => `${m[1]} ${m[1] === '1' ? 'row' : 'rows'}`],
    [/^(\d+) سنة$/, (m) => `${m[1]} years`],
    [/^(\d+) يوم$/, (m) => `${m[1]} ${m[1] === '1' ? 'day' : 'days'}`],
    [/^متأخر (\d+) يوم$/, (m) => `${m[1]} ${m[1] === '1' ? 'day' : 'days'} late`],
    [/^متأخر يوم$/, () => '1 day late'],
    [/^متأخر يومين$/, () => '2 days late'],
    [/^متأخر (\d+) أيام$/, (m) => `${m[1]} days late`],
    [/^مستني من (\d+) يوم$/, (m) => `Waiting ${m[1]} days`],
    [/^مستني من يوم$/, () => 'Waiting 1 day'],
    [/^مستني من يومين$/, () => 'Waiting 2 days'],
    [/^مستني من (\d+) أيام$/, (m) => `Waiting ${m[1]} days`],
    [/^فوق الميزانية (.+)%$/, (m) => `${m[1]}% over budget`],
    [/^(\d+) مؤرشفين$/, (m) => `${m[1]} archived`],
    [/^(\d+) مؤرشف$/, (m) => `${m[1]} archived`],
    [/^(\d+) نقطة$/, (m) => `${m[1]} pts`],
    [/^(\d+) قسط$/, (m) => `${m[1]} instalments`],

    /* وحدات */
    [/^(.+) م² · مقدم (.+)% · (.+) سنة · تسليم (.+)$/, (m) => `${tr(m[1])} m² · ${m[2]}% down · ${m[3]} years · delivery ${m[4]}`],
    [/^(.+) · مقدم (.+)%$/, (m) => `${tr(m[1])} · ${m[2]}% down`],
    [/^(.+) م²$/, (m) => `${tr(m[1])} m²`],
    [/^(.+) · تسليم (.+)$/, (m) => `${tr(m[1])} · delivery ${m[2]}`],
    [/^تسليم (.+)$/, (m) => `Delivery ${m[1]}`],
    [/^مستلم (.+)$/, (m) => `Delivered ${m[1]}`],
    [/^(.+) سنة$/, (m) => `${tr(m[1])} years`],

    /* نصوص مركبة */
    [/^آخر نشاط: ([^·]+)$/, (m) => `Last activity: ${tr(m[1])}`],
    [/^الجاي: (.+)$/, (m) => `Next: ${tr(m[1])}`],
    [/^(.+) بالبحث ده$/, (m) => `${tr(m[1])} matching this search`],
    [/^ملاحظة: (.*)$/, (m) => `Note: ${m[1]}`],
    [/^مفيش متابعة (.+)\.$/, (m) => `No follow-ups ${tr(m[1])}.`],
    [/^متابعات (.+)$/, (m) => `Follow-ups · ${tr(m[1])}`],
    [/^(واتساب|اتصال|اجتماع|رسالة|ملاحظة|عرض)( — .+)?$/, (m) => `${tr(m[1])}${m[2] || ''}`],
    [/^عملاء · (.+)$/, (m) => `Clients · ${tr(m[1])}`],
    /* منطقة اتحادت من منطقتين: «التجمع الخامس + القاهرة الجديدة» */
    [/^([^+]+) \+ (.+)$/, (m) => `${tr(m[1].trim())} + ${tr(m[2].trim())}`],
    [/^(.+) · (\d+)$/, (m) => `${tr(m[1])} · ${m[2]}`],
    [/^مؤرشف — (.+)$/, (m) => `Archived — ${tr(m[1])}`],
    [/^اتأرشف ([^·]+)$/, (m) => `Archived ${tr(m[1])}`],
    [/^· يرجع بعد (\d+) يوم$/, (m) => `· returns in ${m[1]} days`],
    [/^· (.+) مؤرشف$/, (m) => `· ${tr(m[1])} archived`],
    [/^(.+) · بيتسجل صف في سجل النشاط، والمتابعة بتتأجل 3 أيام\.$/, (m) => `${tr(m[1])} · a row is logged in the activity log and the follow-up moves 3 days.`],
    [/^(.+) بمعلومات ناقصة$/, (m) => `${tr(m[1])} with incomplete data`],
    [/^بيانات «(.+)» فيها خانة بشكل غلط، فمقدرتش أعرضها\.$/, (m) => `The data for “${m[1]}” has a field in the wrong shape, so it could not be shown.`],
    [/^(.+): اكتب أرقام بس من غير حروف\.$/, (m) => `${tr(m[1])}: digits only, no letters.`],
    [/^(.+): الرقم مينفعش يكون سالب\.$/, (m) => `${tr(m[1])}: the number cannot be negative.`],
    [/^الحاسبة مليانة من (.+)$/, (m) => `Calculator filled from ${m[1]}`],
    [/^عرض لـ (.+)$/, (m) => `Offer for ${m[1]}`],
    [/^الموبايل (.+) على كارت «(.+)»(.*)$/, (m) => `Mobile ${m[1]} is on the card “${m[2]}”${m[3].replace(' — مؤرشف', ' — archived')}.`],
    [/^استنى (\d+) ثانية$/, (m) => `Wait ${m[1]} seconds`],
    [/^كود غلط — فاضل (\d+) محاولات قبل الانتظار\.$/, (m) => `Wrong code — ${m[1]} attempts left before the wait.`],

    /* الحاسبة */
    [/^(شهري|ربع سنوي) · (\d+) قسط · آخر قسط (.+)$/, (m) => `${tr(m[1])} · ${m[2]} instalments · last instalment ${m[3]}`],

    /* رسائل التحقق في الاستيراد */
    [/^عميل رقم (\d+)$/, (m) => `Client ${m[1]}`],
    [/^وحدة رقم (\d+)$/, (m) => `Unit ${m[1]}`],
    [/^نشاط رقم (\d+)$/, (m) => `Activity ${m[1]}`],
    [/^اهتمام قديم رقم (\d+)$/, (m) => `Old interest ${m[1]}`],
    [/^(.+): معرّف مكرر \((.+)\)$/, (m) => `${tr(m[1])}: duplicate id (${m[2]})`],
    [/^([^·]+): خانة «(.+)» ([^·]+)$/, (m) => `${tr(m[1])}: field “${tr(m[2])}” ${tr(m[3])}`],
    [/^([^·]+): ([^·]+)$/, (m) => `${tr(m[1])}: ${tr(m[2])}`],
    [/^الملف سليم: (.+)$/, (m) => `File is valid: ${m[1]}`],
    [/^هتمسح «(.+)» وكل نشاطه\. مش هينفع ترجع إلا من نسخة احتياطية\.$/, (m) => `“${m[1]}” and all its activity will be deleted. There is no way back except a backup.`],
    [/^هتمسح «(.+)» من الوحدات\.$/, (m) => `“${m[1]}” will be deleted from the units.`],
    [/^مفيش قائمة «(.+)» في الملف$/, (m) => `No “${tr(m[1])}” list in the file`]
];

/* زيادات: نصوص كانت بتتجمّع في الكود فكانت بتفضل عربي في وضع الإنجليزي */
Object.assign(EN, {
    'آخر عرض اتبعت': 'Last offer sent',
    'تاريخ العرض': 'Offer date',
    'تفاصيل تقنية': 'Technical details',
    'امسح': 'Delete',
    'امسح البحث': 'Clear',
    'الأرقام من وحدة': 'Figures from the unit',
    'عدّل النص لو حابب، وبعدين افتح واتساب.': 'Edit the text if you like, then open WhatsApp.',
    'كود الاسترجاع اللي عندك بيفضل شغال.': 'Your recovery code keeps working.',
    'اكتب الكلمة بالإنجليزي': 'Type the word in English',
    'الكلمات دي ما اتفهمتش': 'These words were not understood',
    'مش محسوبة في البحث — شيلها أو اكتبها بطريقة تانية.': 'they are not counted in the search — remove them or write them differently.',
    'مفيش كلمة زيادة': 'Nothing left over',
    'من غير اسم': 'no name',
    'سعر عند التواصل': 'Price on request'
});

/* زيادات على القاموس (أجزاء بتتستخدم جوه التركيبات) */
Object.assign(EN, {
    'مستحقة النهاردة': 'due today',
    'مستحقة بكرة': 'due tomorrow',
    'في باقي الأسبوع': 'in the rest of the week',
    ' بالبحث ده': ' matching this search',
    'واحد مؤرشف': '1 archived',
    'اتنين مؤرشفين': '2 archived',
    'واحد ظاهر': '1 shown',
    'اتنين ظاهرين': '2 shown',
    'ظاهرين': 'shown',
    'القسط الشهري': 'Monthly instalment',
    'القسط الربع سنوي': 'Quarterly instalment',
    'من غير رقم': 'No number',
    'من غير نوع': 'No type',
    '· من غير ميعاد رجوع': '· no return date',
    '· يرجع بعد': '· returns in',
    'عميل من غير اسم': 'a client with no name',
    'وحدة من غير اسم': 'a unit with no name',
    'الملف سليم:': 'File is valid:',
    'خانة': 'field',
    'قائمة': 'list',
    'كائن': 'object',
    'رقم': 'number',
    'وقت': 'time',
    'نص': 'text'
});


Object.assign(EN, {
    /* حقول ومسارح */
    'دوّر باسم عميل أو موبايل': 'Search by client name or mobile',
    'اسم، موبايل، أو منطقة': 'Name, mobile or area',
    'مشروع، مطور، أو منطقة': 'Project, developer or area',
    'دوّر في النتيجة أو اسم العميل': 'Search the result or the client name',
    'زامن دلوقتي': 'Sync now',
    'آخر مزامنة': 'Last sync',
    'لسه': 'Never',
    'مطابقة': 'Matching',
    'عرض للعميل — يتبعت واتساب': 'Offer for the client — sent on WhatsApp',
    'مش مهتم دلوقتي — أرشفه': 'Not interested right now — archive it',
    'إجمالي المدفوع': 'Total paid',
    'فايدة': 'Interest',
    'زيادة سنوية': 'Yearly increase',
    'اكتب سعر الوحدة بالجنيه.': 'Enter the unit price in EGP.',
    'المساحة الصافية أكبر من الإجمالي، راجع الأرقام.': 'The net area is bigger than the gross — check the numbers.',
    'اكتب المقدم.': 'Enter the down payment.',
    'المقدم أكبر من سعر الوحدة.': 'The down payment is bigger than the unit price.',
    'اكتب مدة التقسيط بالسنوات.': 'Enter the instalment period in years.',
    'المدة قصيرة جدًا على القسط اللي اخترته.': 'The period is too short for the instalment you picked.',
    'نسبة الزيادة السنوية لازم تكون أكبر من -100%.': 'The yearly increase must be above -100%.',
    'المقدم ودفعة التسليم بيغطّوا السعر كله، فمفيش مبلغ للتقسيط.': 'The down payment and delivery payment cover the whole price, so there is nothing to finance.',
    'اكتب تاريخ أول قسط.': 'Enter the first instalment date.',
    'اكتب تاريخ التعاقد.': 'Enter the contract date.',
    'سعر الوحدة جاي من صفحة خطة الدفع، اكتبه هناك الأول.': 'The unit price comes from the payment-plan page — enter it there first.',
    'اكتب الإيجار السنوي المتوقع.': 'Enter the expected yearly rent.',
    'اكتب سنة الخروج.': 'Enter the exit year.',
    '— ج.م': '—',
    'جارٍ': 'Loading',
    'من غير تاريخ': 'No date',
    'اختياري — سيبه فاضي': 'Optional — leave it empty'
});


Object.assign(EN, {
    'اسم العميل': 'Client name',
    'أي حاجة تخص العميل': 'Anything about this client',
    'مثال: طلب يشوف أمورادا': 'e.g. asked to see Amorada',
    'مثال: أبعت 3 وحدات': 'e.g. send 3 units',
    'مثال: قال السعر فوق ميزانيته': 'e.g. said the price is over his budget',
    'اسم المشروع': 'Project name',
    'اسم المطور': 'Developer name',
    'تشطيب، دور، إطلالة…': 'Finishing, floor, view…',
    'أجّل المتابعة': 'Postpone the follow-up',
    'تأكيد المسح': 'Confirm erasing',
    'امسح العميل': 'Delete client',
    'امسح الوحدة': 'Delete unit',
    'مفيش وحدة في بياناتك تطابق اللي فهمته. عدّل جزء من فوق أو ضيف وحدات.': 'No unit in your data matches what I understood. Edit a part above or add units.'
});


Object.assign(EN, {
    'إصلاح البيانات': 'Data repair',
    'البيانات سليمة': 'Data is intact',
    'البيانات سليمة — جرّب تفتح تاني': 'Data is intact — try opening again',
    'في حاجة غلط في البيانات': 'Something is wrong with the data',
    'التطبيق فتح، بس مش قادر يعرض الشاشة دي. بياناتك لسه على الجهاز — تقدر ترجعها من نسخة احتياطية أو تصدّرها كملف.': 'The app opened but cannot show this screen. Your data is still on this device — restore a backup or export it as a file.',
    'في مشكلة في البيانات. اقفل التطبيق وافتحه تاني.': 'There is a problem with the data. Close the app and open it again.',
    'صلّح البيانات وافتح': 'Repair the data and open',
    'صدّر بياناتي كملف JSON': 'Export my data as a JSON file',
    'جرّب تفتح تاني': 'Try opening again',
    'امسح البيانات': 'Erase the data',
    'اتأرشف من غير ميعاد رجوع': 'Archived with no return date',
    'اتبعتله عرض': 'Offer sent',
    'مفيش ميعاد رجوع': 'No return date',
    'ميزانية مفتوحة': 'Open budget',
    'دي الأرقام اللي حسبتها لك:': 'Here are the figures I worked out for you:',
    'دي تفاصيل الوحدة اللي كلمتك عنها:': 'Here are the details of the unit we spoke about:',
    'وقت النشاط لازم يكون رقم وقت': 'the activity time must be a timestamp',
    'مخزون الوحدات': 'Unit inventory',
    'الأرخص': 'Lowest price',
    'الأغلى': 'Highest price',
    'سعر المتر': 'Price per m²',
    'للمتر': 'per m²'
});

/* النصوص اللي عدت من غير ترجمة — بتتستخدم في فحص التغطية */
export const misses = [];
export function noteMiss(s) {
    if (misses.indexOf(s) === -1 && misses.length < 400) misses.push(s);
}

