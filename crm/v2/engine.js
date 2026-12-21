/* ============================================================
   المستشار CRM v2 — محرك التوزيع والمهل (الجزء التاني)
   ساعات العمل: ١١:٠٠–١٩:٠٠، السبت–الخميس. كل العدادات بتشتغل
   جوه الساعات دي بس. كل حركة بيسجلها النظام بتتكتب كأكشن auto.
   ============================================================ */
const WORK = { start: 11, end: 19, days: [6, 0, 1, 2, 3, 4] };  // الجمعة=5 مقفول
const RULES = {
  firstContactMin: 30,     // أول تواصل
  replyMin: 120,           // الرد على ليد رد
  escalateMin: 60,         // زيادة قبل السحب
  maxTransfers: 3,         // بعدها راحة
  restDays: 30,
  poolDays: 14,
  coldAttempts: 3
};

function inWork(d) { return WORK.days.indexOf(d.getDay()) >= 0; }

/* بكرة: نفس الميعاد لو جوّه مواعيد الشغل، وإلا أول الشغل */
function nextWorkdaySameTime(fromISO) {
  const d = new Date(fromISO);
  d.setDate(d.getDate() + 1);
  let guard = 0;
  while (!inWork(d) && guard++ < 14) d.setDate(d.getDate() + 1);
  if (d.getHours() < WORK.start) d.setHours(WORK.start, 0, 0, 0);
  else if (d.getHours() >= WORK.end) {
    d.setDate(d.getDate() + 1);
    while (!inWork(d) && guard++ < 28) d.setDate(d.getDate() + 1);
    d.setHours(WORK.start, 0, 0, 0);
  }
  return d.toISOString();
}

/* دقايق العمل بين وقتين */
function workMinutesBetween(fromISO, toISO) {
  const from = new Date(fromISO), to = new Date(toISO);
  if (to <= from) return 0;
  let mins = 0;
  const cur = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 0, 0, 0, 0);
  while (cur <= to) {
    if (inWork(cur)) {
      const s = new Date(cur); s.setHours(WORK.start, 0, 0, 0);
      const e = new Date(cur); e.setHours(WORK.end, 0, 0, 0);
      const a = from > s ? from : s;
      const b = to < e ? to : e;
      if (b > a) mins += (b - a) / 60000;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return Math.round(mins);
}

/* إضافة دقايق عمل على وقت */
function addWorkMinutes(fromISO, mins) {
  const d = new Date(fromISO);
  let left = mins;
  let guard = 0;
  while (left > 0 && guard++ < 400) {
    if (!inWork(d)) { d.setDate(d.getDate() + 1); d.setHours(WORK.start, 0, 0, 0); continue; }
    const s = new Date(d), e = new Date(d);
    s.setHours(WORK.start, 0, 0, 0); e.setHours(WORK.end, 0, 0, 0);
    if (d < s) d.setTime(s.getTime());
    if (d >= e) { d.setDate(d.getDate() + 1); d.setHours(WORK.start, 0, 0, 0); continue; }
    const avail = (e - d) / 60000;
    if (avail >= left) { d.setTime(d.getTime() + left * 60000); left = 0; }
    else { left -= avail; d.setDate(d.getDate() + 1); d.setHours(WORK.start, 0, 0, 0); }
  }
  return d.toISOString();
}

/* موعد الاستحقاق لعميل */
function deadlineOf(c) {
  const acts = actionsOf(c.id);
  const firstContact = acts.filter((a) => a.type !== 'stage').slice(-1)[0];
  const lastWa = acts.filter((a) => a.type === 'whatsapp')[0];
  if (c.stage === 'waiting' && lastWa) {
    return { kind: 'reply', base: lastWa.at, due: addWorkMinutes(lastWa.at, RULES.replyMin) };
  }
  if (!firstContact) {
    const base = c.assignedAt || c.createdAt;
    return { kind: 'first', base: base, due: addWorkMinutes(base, RULES.firstContactMin) };
  }
  const nf = nextFollowOf(c);
  if (nf) return { kind: 'follow', base: nf, due: nf };
  return null;
}

/* حالة العميل بالنسبة للمهل */
function deadlineState(c) {
  if (c.dl && c.dl.state) {                       // السيرفر حسبها — دي الحقيقة
    const s = c.dl.state;
    if (s === 'none') return { state: 'none' };
    if (s === 'pool') return { state: 'pool' };
    if (s === 'late' || s === 'pull') return { state: s, due: c.dl.next_follow, lateBy: c.dl.late_min || 0, kind: 'follow' };
    return { state: 'ok', due: c.dl.next_follow || undefined };
  }
  if (['closed', 'lost', 'future', 'reserved'].indexOf(c.stage) >= 0) return { state: 'none' };
  if (!c.owner) return { state: 'pool' };
  const dl = deadlineOf(c);
  if (!dl) return { state: 'ok' };
  const now = nowISO();
  if (now <= dl.due) return { state: 'ok', due: dl.due };
  const lateBy = workMinutesBetween(dl.due, now);
  if (lateBy >= RULES.escalateMin) return { state: 'pull', due: dl.due, lateBy: lateBy, kind: dl.kind };
  return { state: 'late', due: dl.due, lateBy: lateBy, kind: dl.kind };
}

function openCountOf(name) {
  return S.clients.filter((c) => c.owner === name && ['new', 'contacted', 'meeting', 'waiting'].indexOf(c.stage) >= 0).length;
}

/* التوزيع: الأقل شغل، مع وزن الخبرة، وبعيد عن الموقوفين */
function pickOwner() {
  const now = nowISO();
  const avail = S.users.filter((u) => !(S.blocked && S.blocked[u] && S.blocked[u] > now));
  const list = avail.length ? avail : S.users.slice();
  const weighted = list.map((u) => ({ u: u, n: openCountOf(u) + (S.weights && S.weights[u] ? S.weights[u] : 0) }));
  weighted.sort((a, b) => a.n - b.n);
  return weighted.length ? weighted[0].u : '';
}

async function autoAssign(c) {
  const owner = pickOwner();
  if (!owner) return;
  c.owner = owner;
  c.assignedAt = nowISO();
  S.actions.push({
    id: uid('a'), clientId: c.id, type: 'stage', result: '', note: 'اتوزّع على ' + owner,
    user: 'النظام', at: nowISO(), nextFollow: addWorkMinutes(nowISO(), RULES.firstContactMin), auto: true
  });
  c.nextFollow = addWorkMinutes(nowISO(), RULES.firstContactMin);
}

/* المحرك: بيشتغل عند الفتح وكل دقيقة */
async function runEngine() {
  let changed = false;
  const now = nowISO();
  for (const c of S.clients) {
    const st = deadlineState(c);
    if (st.state === 'pull') {
      const from = c.owner;
      c.transfers = (c.transfers || 0) + 1;
      if (!S.blocked) S.blocked = {};
      S.blocked[from] = addWorkMinutes(now, 16 * 60);
      if (c.transfers > RULES.maxTransfers) {
        c.stage = 'future';
        c.restUntil = new Date(Date.now() + RULES.restDays * 864e5).toISOString();
        S.actions.push({ id: uid('a'), clientId: c.id, type: 'stage', result: '',
          note: 'اتحوّل ' + c.transfers + ' مرات — راح «مستقبل» ' + RULES.restDays + ' يوم',
          user: 'النظام', at: now, nextFollow: c.restUntil, auto: true });
      } else {
        const to = pickOwner();
        c.owner = to;
        c.assignedAt = now;
        S.actions.push({ id: uid('a'), clientId: c.id, type: 'transfer', result: '',
          note: 'اتسحب من ' + from + ' واتحوّل لـ' + to + ' بعد ما عدّى المهلة',
          user: 'النظام', at: now, nextFollow: addWorkMinutes(now, RULES.firstContactMin), auto: true });
      }
      changed = true;
    }
  }
  if (changed) await persist('engine');
  return changed;
}

function claimFromPool(id) {
  const c = S.clients.find((x) => x.id === id);
  if (!c) return;
  c.owner = CURRENT_USER;
  c.assignedAt = nowISO();
  c.poolUntil = new Date(Date.now() + RULES.poolDays * 864e5).toISOString();
  S.actions.push({ id: uid('a'), clientId: c.id, type: 'stage', result: '', note: 'اتاخد من البول',
    user: CURRENT_USER, at: nowISO(), nextFollow: addWorkMinutes(nowISO(), RULES.firstContactMin), auto: false });
  queueOp('client.update', { id: c.id, owner: CURRENT_USER });
  queueOp('action.add', { id: uid('a'), client_id: c.id, kind: 'stage', text: 'اتاخد من البول' });
  persist('claim').then(render);
}

function pullToMe(id) {
  const c = S.clients.find((x) => x.id === id);
  if (!c) return;
  const from = c.owner;
  c.owner = CURRENT_USER;
  c.assignedAt = nowISO();
  c.transfers = (c.transfers || 0) + 1;
  S.actions.push({ id: uid('a'), clientId: c.id, type: 'transfer', result: '',
    note: 'اتسحب من ' + from + ' بيد التيم ليدر', user: CURRENT_USER, at: nowISO(),
    nextFollow: addWorkMinutes(nowISO(), RULES.firstContactMin), auto: false });
  queueOp('client.pull', { client_id: c.id, action_id: uid('a') });
  persist('pull').then(render);
}
