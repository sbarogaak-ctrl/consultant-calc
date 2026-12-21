/* ============================================================
   المستشار CRM v2 — النواة
   كل كتابة بتمر من DB.write. لما GATEWAY يتحط، القراءة والكتابة
   كلهم بيروحوا على بوابة Apps Script (مفيش كتابة خلايا مباشرة).
   ============================================================ */
const GATEWAY = 'https://script.google.com/macros/s/AKfycbzYflC5eehfuDnG0_6RN7wT7h-OkbS8DD37NKwUT9J26qcgM7gAvQdj1G0UDzt31Sk/exec';
const LS_KEY = 'consultant_crm_v2';

const AREAS = ['التجمع الخامس', 'العاصمة الإدارية', 'مستقبل سيتي', 'غير محدد'];
const STAGES = [
  { id: 'new', ar: 'جديد' },
  { id: 'contacted', ar: 'اتكلمت' },
  { id: 'meeting', ar: 'اجتماع' },
  { id: 'reserved', ar: 'محجوز' },
  { id: 'closed', ar: 'مقفول' },
  { id: 'lost', ar: 'ضايع' },
  { id: 'future', ar: 'مستقبل' },
  { id: 'waiting', ar: 'مستني رد' }
];
const ACT_TYPES = [
  { id: 'call', ar: 'مكالمة' },
  { id: 'whatsapp', ar: 'واتساب' },
  { id: 'note', ar: 'ملاحظة' },
  { id: 'meeting', ar: 'اجتماع' },
  { id: 'visit', ar: 'زيارة' },
  { id: 'transfer', ar: 'تحويل' },
  { id: 'stage', ar: 'تغيير مرحلة' }
];
const RESULTS = ['رد', 'مردش', 'مشغول', 'رقم غلط', 'مهتم', 'مش مهتم'];
const USERS = ['بيتر', 'أمير', 'عمر', 'آية', 'محمد'];
/* الأدوار: sales / tl / manager / admin — والبيانات بتحمل التيم والمدير */
const TEAMS = [{ id: 'A', name: 'تيم أ', manager: 'سارة' }, { id: 'B', name: 'تيم ب', manager: 'سارة' }];
const PEOPLE = [
  { name: 'بيتر', role: 'sales', team: 'A' },
  { name: 'أمير', role: 'sales', team: 'A' },
  { name: 'عمر', role: 'sales', team: 'B' },
  { name: 'آية', role: 'sales', team: 'B' },
  { name: 'محمد', role: 'sales', team: 'B' },
  { name: 'محمود', role: 'tl', team: 'A' },
  { name: 'سارة', role: 'manager', team: 'A' },
  { name: 'أدمن', role: 'admin', team: 'A' }
];
const ROLE_AR = { sales: 'سيلز', tl: 'تيم ليدر', manager: 'مدير مبيعات', admin: 'أدمن' };
const CURRENT_USER = 'بيتر';   // بيتبدل من مبدّل الدور (بروتوتايب)

const DB = {
  async read() {
    if (window.DB2 && DB2.configured() && DB2.token()) {
      const d = await DB2.pull();
      if (d) return hydrateMerge(d);
    }
    if (GATEWAY) {
      const r = await fetch(GATEWAY + '?action=read');
      if (!r.ok) throw new Error('gateway read failed: ' + r.status);
      return await r.json();
    }
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  },
  async write(state, op) {
    if (window.DB2 && DB2.configured() && DB2.token()) {
      localStorage.setItem(LS_KEY, JSON.stringify(state));   // نسخة محلية للطوارئ
      await DB2.flush();
      return { ok: true, queued: true };
    }
    if (GATEWAY) {
      const r = await fetch(GATEWAY, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ op: op, state: state })
      });
      if (!r.ok) throw new Error('gateway write failed: ' + r.status);
      return await r.json();
    }
    localStorage.setItem(LS_KEY, JSON.stringify(state));
    return { ok: true };
  }
};

let S = { clients: [], actions: [], campaigns: [], users: USERS.slice(), seq: 1 };

/* أي حالة محفوظة من نسخة قديمة لازم تتظبط بدل ما تكسر الشاشة */
/* ---------- الصلاحيات: كل شاشة وكل حركة بتسأل هنا ---------- */
function me() { return (S.people || PEOPLE).find((p) => p.name === S.me) || PEOPLE[5]; }
function personOf(name) { return (S.people || PEOPLE).find((p) => p.name === name) || null; }
function teamsManagedBy(name) { return TEAMS.filter((t) => t.manager === name).map((t) => t.id); }
function scopeNames() {
  const m = me();
  const people = S.people || PEOPLE;
  if (m.role === 'admin') return people.map((p) => p.name);
  if (m.role === 'manager') { const ts = teamsManagedBy(m.name); return people.filter((p) => ts.indexOf(p.team) >= 0).map((p) => p.name); }
  if (m.role === 'tl') return people.filter((p) => p.team === m.team).map((p) => p.name);
  return [m.name];
}
function canSeeClient(c) {
  if (!c.owner) return me().role !== 'sales';      // البول مش للسيلز لوحده
  return scopeNames().indexOf(c.owner) >= 0;
}
function visibleClients() { return S.clients.filter(canSeeClient); }
function canTeam() { return ['tl', 'manager', 'admin'].indexOf(me().role) >= 0; }
function canPull() { return ['tl', 'manager', 'admin'].indexOf(me().role) >= 0; }
function canAssign() { return ['tl', 'manager', 'admin'].indexOf(me().role) >= 0; }
function canSettings() { return me().role === 'admin'; }

function normalize(st) {
  const s = st || {};
  s.clients = Array.isArray(s.clients) ? s.clients : [];
  s.actions = Array.isArray(s.actions) ? s.actions : [];
  s.campaigns = Array.isArray(s.campaigns) ? s.campaigns : [];
  s.users = (Array.isArray(s.users) && s.users.length) ? s.users : USERS.slice();
  s.blocked = s.blocked || {};
  s.people = (Array.isArray(s.people) && s.people.length) ? s.people : PEOPLE.slice();
  s.me = s.me || 'محمود';    // بروتوتايب: مفيش مصادقة حقيقية لسه
  return s;
}
let VIEW = { tab: 'today', clientId: null };

const uid = (p) => p + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
const nowISO = () => new Date().toISOString();
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: 'short' }) + ' · ' +
         d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
};
const money = (n) => (n == null || n === '') ? '—' : Number(n).toLocaleString('en-US');
const million = (n) => {
  if (n == null || n === '') return '';
  const v = Number(n);
  if (v >= 1e6) return (v / 1e6).toFixed(v % 1e6 === 0 ? 0 : 1).replace(/\.0$/, '') + ' مليون';
  if (v >= 1e3) return (v / 1e3).toFixed(0) + ' ألف';
  return String(v);
};
const stageOf = (id) => (STAGES.find((s) => s.id === id) || { ar: id }).ar;
const typeOf = (id) => (ACT_TYPES.find((t) => t.id === id) || { ar: id }).ar;

/* ---------- مشتقات: كلها من سجل الأكشن، مفيش تكرار ---------- */
function actionsOf(cid) {
  return S.actions.filter((a) => a.clientId === cid).sort((a, b) => b.at.localeCompare(a.at));
}
function lastContactOf(c) {
  const a = actionsOf(c.id).filter((x) => x.type !== 'stage')[0];
  return (a && a.at) || c.lastContact || null;
}
function nextFollowOf(c) {
  const a = actionsOf(c.id).filter((x) => x.nextFollow)[0];
  return (a && a.nextFollow) || c.nextFollow || null;
}
function followState(c) {
  const dl = c.dl;
  if (dl && dl.state) {
    if (dl.state === 'late' || dl.state === 'pull') return { cls: 'late', label: 'متأخر · ' + fmt(dl.next_follow) };
    if (dl.next_follow) {
      const d = new Date(dl.next_follow);
      if (d.toDateString() === new Date().toDateString()) return { cls: 'today', label: 'النهاردة · ' + fmt(dl.next_follow) };
      return { cls: '', label: fmt(dl.next_follow) };
    }
    return { cls: '', label: 'من غير متابعة' };
  }
  const nf = nextFollowOf(c);
  if (!nf) return { cls: '', label: 'من غير متابعة' };
  const d = new Date(nf), t = new Date();
  if (d < t) return { cls: 'late', label: 'متأخر · ' + fmt(nf) };
  if (d.toDateString() === t.toDateString()) return { cls: 'today', label: 'النهاردة · ' + fmt(nf) };
  return { cls: '', label: fmt(nf) };
}
function stagePill(c) {
  if (c.stage === 'waiting') return 'wait';
  if (c.stage === 'new') return 'new';
  return '';
}

/* ---------- تحويل صفوف الشيت لشكل الشاشة ---------- */
function mapClient(r) {
  return {
    id: String(r.id), name: r.name || '', phone: r.mobile || '', area: r.area || '',
    budgetFrom: r.budget_min === '' ? null : Number(r.budget_min),
    budgetTo: r.budget_max === '' ? null : Number(r.budget_max),
    campaign: r.campaign || '', stage: r.stage || 'new', owner: r.owner || '',
    team: r.team || '', note: r.note || '', createdAt: r.created_at || null,
    project: r.project || '', unit: r.unit || '', price: r.price === '' ? null : Number(r.price),
    source: r.source || '',
    lastContact: null, nextFollow: null
  };
}
function mapAction(r) {
  return {
    id: String(r.id), clientId: String(r.client_id), type: r.kind || 'note',
    result: '', note: r.text || '', user: r.actor || '', at: r.ts || nowISO(),
    nextFollow: r.next_follow_up || null, auto: false
  };
}
/* دمج الفروق (pull بـ since) في الحالة الحالية — مش استبدال */
function hydrateMerge(d) {
  if (!d) return S;
  const clients = (S.clients || []).slice();
  (d.clients || []).map(mapClient).forEach((m) => {
    const i = clients.findIndex((x) => x.id === m.id);
    if (i >= 0) { m.lastContact = clients[i].lastContact; m.nextFollow = clients[i].nextFollow; clients[i] = m; }
    else clients.push(m);
  });
  const actions = (S.actions || []).slice();
  (d.actions || []).map(mapAction).forEach((m) => { if (!actions.find((x) => x.id === m.id)) actions.push(m); });
  const st = normalize({
    clients: clients, actions: actions, campaigns: S.campaigns, users: S.users, blocked: S.blocked,
    people: (d.scope && d.scope.users ? d.scope.users : S.people),
    me: (DB2.user() && DB2.user().name) || S.me
  });
  st.teams = (d.scope && d.scope.teams) || S.teams || TEAMS;
  applyServer(d, st);
  return st;
}

/* المهل والتنبيهات بتيجي محسوبة من السيرفر — بنعلّقها على العميل */
function applyServer(d, st) {
  const dl = {};
  ((d && d.deadlines) || []).forEach((x) => { dl[String(x.client_id)] = x; });
  st.clients.forEach((c) => { const x = dl[String(c.id)]; if (x) c.dl = x; });
  st.notifs = (d && d.notifs) || st.notifs || [];
  return st;
}

function hydrate(d) {
  const st = normalize({
    clients: (d.clients || []).map(mapClient),
    actions: (d.actions || []).map(mapAction),
    campaigns: [], users: [], blocked: {},
    people: (d.scope && d.scope.users ? d.scope.users : (S.people || PEOPLE)).map((u) => ({
      name: u.name, role: u.role, team: u.team, manager: u.manager
    })),
    me: (DB2.user() && DB2.user().name) || S.me
  });
  st.teams = (d.scope && d.scope.teams) || TEAMS;
  applyServer(d, st);
  return st;
}

/* ---------- بيانات تجريبية للعرض فقط ---------- */
function seed() {
  const t = Date.now(), H = 3600e3;
  const mk = (o) => Object.assign({
    id: uid('c'), name: '', phone: '', area: '', budgetFrom: null, budgetTo: null,
    campaign: '', stage: 'new', owner: '', lastContact: null, nextFollow: null,
    notes: '', createdAt: new Date(t - 6 * 24 * H).toISOString()
  }, o);
  const clients = [
    mk({ name: 'أحمد سمير', phone: '01001234567', area: 'التجمع الخامس', budgetFrom: 6000000, budgetTo: 8000000,
      campaign: 'كامبين التجمع — ديسمبر', stage: 'contacted', owner: 'بيتر',
      nextFollow: new Date(t - 1 * H).toISOString(), notes: 'بيدور على ٣ غرف.' }),
    mk({ name: 'منى عبد الرحمن', phone: '01122334455', area: 'العاصمة الإدارية', budgetFrom: 4500000, budgetTo: 6000000,
      campaign: 'كامبين العاصمة — ديسمبر', stage: 'meeting', owner: 'أمير',
      nextFollow: new Date(t + 3 * H).toISOString() }),
    mk({ name: 'كريم فؤاد', phone: '01233445566', area: 'مستقبل سيتي', budgetFrom: 9000000, budgetTo: 12000000,
      campaign: 'كامبين مستقبل سيتي', stage: 'waiting', owner: 'عمر',
      nextFollow: new Date(t + 2 * H).toISOString() }),
    mk({ name: 'سارة حسن', phone: '01555667788', area: 'التجمع الخامس', budgetFrom: 5000000, budgetTo: 7000000,
      campaign: 'كامبين التجمع — ديسمبر', stage: 'new', owner: '',
      nextFollow: new Date(t + 30 * 60e3).toISOString() })
  ];
  const actions = [
    { id: uid('a'), clientId: clients[0].id, type: 'call', result: 'رد', note: 'اتكلمنا، عايز يشوف أونلاين.',
      user: 'بيتر', at: new Date(t - 2 * H).toISOString(), nextFollow: new Date(t - 1 * H).toISOString(), auto: false },
    { id: uid('a'), clientId: clients[0].id, type: 'whatsapp', result: '', note: 'بعته بروشور المشروع والأسعار.',
      user: 'بيتر', at: new Date(t - 2 * H + 120e3).toISOString(), nextFollow: new Date(t - 1 * H).toISOString(), auto: false },
    { id: uid('a'), clientId: clients[1].id, type: 'meeting', result: 'مهتم', note: 'اجتماع في المكتب بكرة.',
      user: 'أمير', at: new Date(t - 26 * H).toISOString(), nextFollow: new Date(t + 3 * H).toISOString(), auto: false },
    { id: uid('a'), clientId: clients[2].id, type: 'whatsapp', result: '', note: 'بعته العرض، مستني رد.',
      user: 'عمر', at: new Date(t - 3 * H).toISOString(), nextFollow: new Date(t + 2 * H).toISOString(), auto: false },
    { id: uid('a'), clientId: clients[2].id, type: 'stage', result: '', note: 'المرحلة اتغيرت لـ«مستني رد»',
      user: 'النظام', at: new Date(t - 3 * H).toISOString(), nextFollow: null, auto: true }
  ];
  return { clients: clients, actions: actions, campaigns: ['كامبين التجمع — ديسمبر', 'كامبين العاصمة — ديسمبر', 'كامبين مستقبل سيتي'], seq: 1 };
}

/* ---------- الكتابة ---------- */
function queueOp(type, payload) {
  if (!(window.DB2 && DB2.configured() && DB2.token())) return null;
  return DB2.enqueue(type, payload);
}

async function persist(op) {
  try { await DB.write(S, op); }
  catch (e) { alert('مش قادر أحفظ: ' + e.message); }
}

async function addAction(clientId, data) {
  const a = {
    id: uid('a'), clientId: clientId, type: data.type, result: data.result || '',
    note: data.note || '', user: CURRENT_USER, at: nowISO(),
    nextFollow: data.nextFollow || null, auto: false
  };
  S.actions.push(a);
  const c = S.clients.find((x) => x.id === clientId);
  if (c) {
    if (data.stage) c.stage = data.stage;
    if (data.nextFollow) c.nextFollow = data.nextFollow;
    c.lastContact = a.at;
    if (data.type === 'whatsapp' && !data.stage) c.stage = 'waiting';
  }
  if (data.stage) queueOp('client.update', { id: clientId, stage: data.stage });
  queueOp('action.add', {
    id: a.id, client_id: clientId, kind: a.type,
    text: a.note || a.result || '', next_follow_up: a.nextFollow || '',
    ts: a.at
  });
  await persist('addAction');
  return a;
}

function waText(c) {
  return 'أهلاً ' + (c.name || '') + '،\nمعاك ' + CURRENT_USER + ' من المستشار.\n' +
    (c.area ? 'بخصوص ' + c.area + '\n' : '') +
    (c.budgetTo ? 'في حدود ' + money(c.budgetFrom) + ' – ' + money(c.budgetTo) + ' جنيه\n' : '') +
    'تحب أبعتلك التفاصيل والأسعار؟';
}
