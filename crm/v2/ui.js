let UNLOCKED = false;

/* ============================================================
   المستشار CRM v2 — الواجهة (الجزء الأول: كارت العميل + سجل الأكشن)
   ============================================================ */

function render() {
  if (window.DB2 && DB2.configured && DB2.configured() && (!DB2.token() || !DB2.user())) { renderLogin(); return; }
  if (lockOn()) { renderLock(); return; }
  if (VIEW.tab === 'team' && !canTeam()) VIEW.tab = 'today';
  const app = document.getElementById('app');
  if (VIEW.clientId) app.innerHTML = clientCardHTML(VIEW.clientId);
  else if (VIEW.tab === 'today') app.innerHTML = todayHTML();
  else if (VIEW.tab === 'team') app.innerHTML = teamHTML();
  else if (VIEW.tab === 'clients') app.innerHTML = clientsHTML();
  else app.innerHTML = reportsHTML();
  document.querySelectorAll('.tabbar button').forEach((b) => {
    b.classList.toggle('on', !VIEW.clientId && b.dataset.tab === VIEW.tab);
    if (b.dataset.tab === 'team') b.style.display = canTeam() ? '' : 'none';
    if (b.dataset.tab === 'today') {
      const n = alertCount();
      b.innerHTML = '<span class="i">◎</span>النهاردة' + (n ? '<span class="nbadge">' + n + '</span>' : '');
    }
  });
  window.scrollTo(0, 0);
}

function headerHTML(title, sub, back) {
  return '<div class="hdr">' +
    (back ? '<button class="iconbtn" onclick="back()">→</button>'
          : '<img class="brand" src="./assets/logo-160.png" alt="المستشار" width="34" height="34"/>') +
    '<div class="t"><h1>' + esc(title) + '</h1><div class="s">' + esc(sub || '') + '</div></div>' +
    '<span class="me-chip" onclick="accountSheet()">' + esc(S.me || '') + ' · ' + esc(ROLE_AR[(me() || {}).role] || '') + '</span>' +
    '<button class="iconbtn" onclick="newClient()">+</button></div>';
}

function todayHTML() {
  const all = visibleClients();
  const due = all.filter((c) => { const nf = nextFollowOf(c); return nf && new Date(nf) < new Date(); });
  const today = all.filter((c) => {
    const nf = nextFollowOf(c);
    return nf && new Date(nf) >= new Date() && new Date(nf).toDateString() === new Date().toDateString();
  });
  const waiting = all.filter((c) => c.stage === 'waiting');
  const fresh = all.filter((c) => !lastContactOf(c));
  const waitingLate = all.filter((c) => {
    if (c.stage !== 'waiting') return false;
    const nf = nextFollowOf(c);
    return nf && new Date(nf) < new Date();
  });
  let h = headerHTML('النهاردة', 'كل اللي محتاج منك دلوقتي');
  h += notifyCardHTML();
  h += installCardHTML();
  h += notifsHTML();
  h += '<div class="kpis">' +
    '<div class="kpi bad" onclick="goFiltered(\'due\',\'late\')"><div class="n">' + due.length + '</div><div class="l">متابعة متأخرة</div></div>' +
    '<div class="kpi warn" onclick="goFiltered(\'due\',\'today\')"><div class="n">' + today.length + '</div><div class="l">متابعة النهاردة</div></div>' +
    '<div class="kpi" onclick="goFiltered(\'stage\',\'waiting\')"><div class="n">' + waiting.length + '</div><div class="l">مستني رد</div></div>' +
    '<div class="kpi good" onclick="goFiltered(\'due\',\'none\')"><div class="n">' + fresh.length + '</div><div class="l">لسه ما اتواصلش</div></div></div>';
  h += replyRateHTML();
  if (waitingLate.length) h += '<div class="sec"><h2>مستني رد ومتأخر</h2><span class="c">' + waitingLate.length + ' · مردش في المهلة</span></div><div class="list">' + waitingLate.map(rowHTML).join('') + '</div>';
  if (due.length) {
    const shown = TODAY_EXPAND ? due : due.slice(0, 3);
    h += '<div class="sec"><h2>متأخر</h2><span class="c">' + due.length + '</span></div><div class="list">' + shown.map(rowHTML).join('') + '</div>';
    if (due.length > 3) {
      h += '<div class="list"><button class="more-btn" onclick="toggleToday()">' +
        (TODAY_EXPAND ? 'اقفل القايمة' : 'شوف الـ' + due.length + ' كلهم') + '</button></div>';
    }
  }
  if (today.length) h += '<div class="sec"><h2>النهاردة</h2><span class="c">' + today.length + '</span></div><div class="list">' + today.map(rowHTML).join('') + '</div>';
  if (fresh.length) h += '<div class="sec"><h2>لسه ما اتواصلش</h2><span class="c">' + fresh.length + '</span></div><div class="list">' + fresh.map(rowHTML).join('') + '</div>';
  if (!due.length && !today.length && !fresh.length) h += '<div class="empty">مفيش حاجة مستحقة. تمام.</div>';
  return h;
}

const NOTIF_AR = { late: 'متأخر', pull: 'عدّى المهلة', today: 'مستحق النهاردة', nofollow: 'من غير متابعة', pool: 'في البول' };

/* عدد التنبيهات اللي على التاب (المتأخر واللي عدّى المهلة) */
function alertCount() {
  return (S.notifs || []).filter((n) => n.kind === 'late' || n.kind === 'pull').length;
}

let TODAY_EXPAND = false;
function toggleToday() { TODAY_EXPAND = !TODAY_EXPAND; render(); }

/* معدل الرد: من سجل الأكشن في آخر ٣٠ يوم */
function replyRateHTML() {
  const since = Date.now() - 30 * 864e5;
  const mine = (S.actions || []).filter((a) => {
    if (a.type !== 'call' && a.type !== 'whatsapp') return false;
    const t = new Date(a.at).getTime();
    return !isNaN(t) && t >= since && visibleClients().some((c) => String(c.id) === String(a.clientId));
  });
  const total = mine.length;
  if (!total) return '';
  const replied = mine.filter((a) => a.result === 'رد' || a.result === 'مهتم').length;
  const pct = Math.round((replied / total) * 100);
  const notes = (S.actions || []).filter((a) => a.note && a.note.length > 15 && new Date(a.at).getTime() >= since &&
    visibleClients().some((c) => String(c.id) === String(a.clientId))).length;
  return '<div class="prog"><div class="pt"><span>معدل الرد — آخر ٣٠ يوم</span><span>' + pct + '%</span></div>' +
    '<div class="pbar"><div class="pfill" style="width:' + pct + '%"></div></div>' +
    '<div class="ps">' + replied + ' رد من ' + total + ' محاولة · ' + notes + ' ملاحظة مكتوبة</div></div>';
}

function notifRowHTML(n) {
  const click = n.client_id ? ' onclick="openClient(\'' + n.client_id + '\')" style="cursor:pointer"' : '';
  const when = n.when ? fmt(n.when) : '';
  const sub = [n.owner, when, n.late_min ? ('متأخر ' + n.late_min + ' دقيقة عمل') : ''].filter(Boolean).join(' · ');
  return '<div class="row notif"' + click + '><div class="main"><div class="nm" style="font-size:14px">' +
    esc(n.name || '') + '</div><div class="meta"><span>' + esc(sub) + '</span></div></div>' +
    '<span class="pill ' + (n.kind === 'late' || n.kind === 'pull' ? 'late' : n.kind === 'today' ? 'today' : '') + '">' +
    esc(NOTIF_AR[n.kind] || n.kind) + '</span></div>';
}

/* ---------- تسطيب التطبيق على الموبايل (PWA) ---------- */
let INSTALL_PROMPT = null;
if (window.addEventListener) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    INSTALL_PROMPT = e;
    window.__crmInstallReady = true;
    try { render(); } catch (err) {}
  });
  window.addEventListener('appinstalled', () => { INSTALL_PROMPT = null; });
}
function isStandalone() {
  try {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  } catch (e) { return false; }
}
function installCardHTML() {
  if (isStandalone()) return '';
  return '<div class="ncard inst">' +
    '<div class="nc-t">سطّب التطبيق على موبايلك</div>' +
    '<div class="nc-s">أيقونة على الشاشة، بيفتح ملء الشاشة، وبيشتغل من غير نت على آخر بيانات.</div>' +
    '<div class="inst-row">' +
      '<button class="btn nc-b" onclick="doInstall()">تسطيب</button>' +
      '<button class="chip nc-mini" onclick="toggleSteps()">إزاي؟</button>' +
    '</div>' +
    '<div class="inst-steps" id="instSteps" style="display:none">' +
      '<div><b>أندرويد (كروم):</b> من الزرار اللي فوق، أو: قائمة ⋮ ← «إضافة إلى الشاشة الرئيسية» ← «تثبيت».</div>' +
      '<div><b>آيفون (سفاري):</b> زرار المشاركة ← «إضافة إلى الشاشة الرئيسية» ← «إضافة».</div>' +
      '<div>بعد التسطيب افتحه من الأيقونة، وفعّل الإشعارات من تاب «النهاردة».</div>' +
    '</div></div>';
}
function toggleSteps() {
  const el = document.getElementById('instSteps');
  if (el) el.style.display = (el.style.display === 'none' ? 'block' : 'none');
}
function doInstall() {
  if (INSTALL_PROMPT && INSTALL_PROMPT.prompt) {
    INSTALL_PROMPT.prompt();
    INSTALL_PROMPT = null;
    return;
  }
  toggleSteps();
}

/* ---------- إشعارات المتصفح ---------- */
function notifyCardHTML() {
  const p = (window.NOTIFY ? NOTIFY.permission() : 'unsupported');
  if (p === 'unsupported') {
    return '<div class="ncard"><div class="nc-t">الإشعارات مش مدعومة هنا</div>' +
      '<div class="nc-s">المتصفح ده مش بيدعم الإشعارات. افتح اللينك من كروم أو سفاري على الموبايل.</div></div>';
  }
  if (p === 'granted') {
    return '<div class="ncard on row-oneline"><div class="nc-t">الإشعارات مفعّلة</div>' +
      '<button class="chip nc-mini" onclick="testNotify()">جرّب إشعار</button></div>';
  }
  if (p === 'denied') {
    return '<div class="ncard bad"><div class="nc-t">الإشعارات مرفوضة</div>' +
      '<div class="nc-s">فعّلها من إعدادات الموقع في المتصفح: القفل اللي جنب اللينك ← الإشعارات ← السماح، وبعدها اعمل تحديث للصفحة.</div></div>';
  }
  return '<div class="ncard"><div class="nc-t">فعّل الإشعارات</div>' +
    '<div class="nc-s">عشان يوصلك تنبيه على الجهاز أول ما عميل يعدّي المهلة.</div>' +
    '<button class="btn nc-b" onclick="askNotify()">فعّل الإشعارات</button></div>';
}

async function askNotify() {
  if (!window.NOTIFY) return;
  const r = await NOTIFY.request();
  if (r === 'granted') await ensureSW();
  render();
  if (r === 'granted') NOTIFY.check(S.notifs || [], S.clients);
}

function testNotify() {
  if (!window.NOTIFY) return;
  const first = (S.notifs || [])[0];
  if (first) {
    NOTIFY.show(NOTIFY.titleOf(first), NOTIFY.bodyOf(first, S.clients), 'crm-test-' + Date.now(), './?c=' + first.client_id);
    NOTIFY.toast(NOTIFY.titleOf(first), NOTIFY.bodyOf(first, S.clients));
    return;
  }
  NOTIFY.show('تجربة إشعار — المستشار CRM', 'كده الإشعارات شغالة على الجهاز ده.', 'crm-test-' + Date.now(), './');
  NOTIFY.toast('تجربة إشعار — المستشار CRM', 'كده الإشعارات شغالة على الجهاز ده.');
}

async function ensureSW() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    return reg;
  } catch (e) { return null; }
}

function checkNotifs() {
  if (!window.NOTIFY || !S || !S.notifs) return;
  NOTIFY.check(S.notifs, S.clients).catch(() => {});
}

/* التنبيهات محسوبة على السيرفر وجاية مع كل سحب */
function notifsHTML() {
  const list = (S.notifs || []);
  if (!list.length) return '';
  const late = list.filter((n) => n.kind === 'late' || n.kind === 'pull');
  const rest = list.filter((n) => n.kind !== 'late' && n.kind !== 'pull');
  let h = '<div class="sec"><h2>تنبيهات</h2><span class="c">' + list.length + ' · من السيرفر</span></div><div class="list">';
  if (late.length) {
    h += '<div class="sec" style="padding:2px 2px 4px"><h2 style="font-size:11.5px;color:var(--bad)">مستنيك إنت</h2></div>';
    h += late.slice(0, 6).map(notifRowHTML).join('');
    if (rest.length) h += '<div class="sec" style="padding:6px 2px 4px"><h2 style="font-size:11.5px;color:var(--cream-3)">باقي التنبيهات</h2></div>';
  }
  h += rest.slice(0, 6).map(notifRowHTML).join('');
  if (list.length > 8) h += '<div class="empty">و' + (list.length - 8) + ' كمان — افتح «العملاء» وفلتر «متأخر».</div>';
  h += '</div>';
  return h;
}

function teamHTML() {
  const now = nowISO();
  let h = headerHTML('التيم', 'مين واقف فين دلوقتي');
  const scope = scopeNames();
  const rows = (S.people || []).filter((p) => scope.indexOf(p.name) >= 0).map((p) => {
    const u = p.name;
    const open = S.clients.filter((c) => c.owner === u && ['new','contacted','meeting','waiting'].indexOf(c.stage) >= 0);
    const late = open.filter((c) => ['late','pull'].indexOf(deadlineState(c).state) >= 0);
    const blocked = S.blocked && S.blocked[u] && S.blocked[u] > now;
    return { u: u, open: open.length, late: late.length, blocked: blocked, list: late };
  });
  h += '<div class="list">' + rows.map((r) =>
    '<div class="row"><div class="main"><div class="nm">' + esc(r.u) + (r.blocked ? ' · موقوف' : '') + '</div>' +
    '<div class="meta"><span>' + r.open + ' عميل مفتوح</span><span class="dot"></span><span>' + r.late + ' عدّى المهلة</span></div></div>' +
    '<span class="pill ' + (r.late ? 'late' : '') + '">' + (r.late ? 'متأخر' : 'تمام') + '</span></div>').join('') + '</div>';
  const lateAll = S.clients.filter((c) => c.owner && scope.indexOf(c.owner) >= 0 && ['late','pull'].indexOf(deadlineState(c).state) >= 0);
  h += '<div class="sec"><h2>عدّوا المهلة</h2><span class="c">' + lateAll.length + '</span></div>';
  h += '<div class="list">' + (lateAll.length ? lateAll.map((c) => {
    const st = deadlineState(c);
    return '<div class="row"><div class="main"><div class="nm">' + esc(c.name) + '</div>' +
      '<div class="meta"><span>' + esc(c.owner) + '</span><span class="dot"></span><span>' +
      (st.kind === 'first' ? 'أول تواصل' : st.kind === 'reply' ? 'رد مستحق' : 'متابعة') + ' · متأخر ' +
      (st.lateBy || 0) + ' دقيقة عمل</span></div></div>' +
      '<button class="pill late" onclick="pullToMe(\'' + c.id + '\')">اسحب</button></div>';
  }).join('') : '<div class="empty">مفيش حد عدّى المهلة.</div>') + '</div>';
  const pool = S.clients.filter((c) => !c.owner && ['new','contacted','meeting','waiting'].indexOf(c.stage) >= 0);
  if (me().role === 'manager' || me().role === 'admin') {
    h += '<div class="sec"><h2>التيمات</h2><span class="c">' + TEAMS.length + '</span></div><div class="list">' +
      TEAMS.map((t) => {
        const ppl = (S.people || []).filter((p) => p.team === t.id);
        const open = S.clients.filter((c) => ppl.some((p) => p.name === c.owner) && ['new','contacted','meeting','waiting'].indexOf(c.stage) >= 0).length;
        const late = S.clients.filter((c) => ppl.some((p) => p.name === c.owner) && ['late','pull'].indexOf(deadlineState(c).state) >= 0).length;
        return '<div class="row"><div class="main"><div class="nm">' + esc(t.name) + '</div>' +
          '<div class="meta"><span>' + ppl.length + ' أشخاص</span><span class="dot"></span><span>' + open + ' عميل مفتوح</span></div></div>' +
          '<span class="pill ' + (late ? 'late' : '') + '">' + (late ? late + ' متأخر' : 'تمام') + '</span></div>';
      }).join('') + '</div>';
  }
  h += '<div class="sec"><h2>البول</h2><span class="c">' + pool.length + '</span></div>';
  h += '<div class="list">' + (pool.length ? pool.map((c) =>
    '<div class="row"><div class="main"><div class="nm">' + esc(c.name) + '</div>' +
    '<div class="meta"><span>' + esc(c.area) + '</span><span class="dot"></span><span>' + esc(c.campaign || 'بدون كامبين') + '</span></div></div>' +
    '<button class="pill new" onclick="claimFromPool(\'' + c.id + '\')">خده</button></div>').join('')
    : '<div class="empty">البول فاضي.</div>') + '</div>';
  return h;
}

const FILTER = { q: '', stage: '', area: '', campaign: '', owner: '', due: '', act: '' };

function filterMatch(c) {
  if (FILTER.q) {
    const q = FILTER.q.trim().toLowerCase();
    const hay = [c.name, c.phone, c.note, c.campaign, c.area, c.project, c.unit, c.price, c.owner]
      .join(' ').toLowerCase();
    const digits = q.replace(/\D+/g, '');
    const hit = hay.indexOf(q) >= 0 || (digits.length > 2 && String(c.phone || '').replace(/\D+/g, '').indexOf(digits) >= 0);
    if (!hit) return false;
  }
  if (FILTER.act) {
    const lc = lastContactOf(c);
    if (FILTER.act === 'none') { if (lc) return false; }
    else {
      const days = Number(FILTER.act);
      if (!lc) return false;
      if (Date.now() - new Date(lc).getTime() < days * 864e5) return false;
    }
  }
  if (FILTER.stage && c.stage !== FILTER.stage) return false;
  if (FILTER.area && (c.area || '') !== FILTER.area) return false;
  if (FILTER.campaign && (c.campaign || '') !== FILTER.campaign) return false;
  if (FILTER.owner && (c.owner || '') !== FILTER.owner) return false;
  if (FILTER.due === 'late') { const nf = nextFollowOf(c); if (!nf || new Date(nf) >= new Date()) return false; }
  if (FILTER.due === 'today') { const nf = nextFollowOf(c); if (!nf || new Date(nf).toDateString() !== new Date().toDateString()) return false; }
  if (FILTER.due === 'none') { if (nextFollowOf(c)) return false; }
  return true;
}

function filteredClients() {
  const rank = (c) => {
    const nf = (c.dl && c.dl.next_follow) || nextFollowOf(c);
    return nf ? new Date(nf).getTime() : Number.MAX_SAFE_INTEGER;
  };
  return visibleClients().filter(filterMatch).slice()
    .sort((a, b) => (rank(a) - rank(b)) || (a.name || '').localeCompare(b.name || '', 'ar'));
}

function uniq(list) { const o = {}; list.forEach((v) => { if (v) o[v] = true; }); return Object.keys(o); }

const DUE_AR = { late: 'متأخر', today: 'النهاردة', none: 'من غير متابعة', '7': 'من غير نشاط ٧ أيام', '30': 'من غير نشاط ٣٠ يوم' };
const STAGE_LABEL = (v) => (key === 'stage' ? stageOf(v) : DUE_AR[v] || v);
function chipsRow(label, key, values) {
  const cur = FILTER[key];
  return '<div class="frow"><span class="flabel">' + esc(label) + '</span><div class="chips">' +
    '<button class="chip' + (cur ? '' : ' on') + '" onclick="setFilter(\'' + key + '\',\'\')">الكل</button>' +
    values.map((v) => '<button class="chip' + (cur === v ? ' on' : '') + '" onclick="setFilter(\'' + key + '\',\'' + esc(v).replace(/'/g, "\\'") + '\')">' + esc(key === 'stage' ? stageOf(v) : (DUE_AR[v] || v)) + '</button>').join('') +
    '</div></div>';
}

function setFilter(key, value) {
  FILTER[key] = FILTER[key] === value ? '' : value;
  render();
}

function clearFilters() {
  FILTER.q = ''; FILTER.stage = ''; FILTER.area = ''; FILTER.campaign = ''; FILTER.owner = ''; FILTER.due = ''; FILTER.act = '';
  render();
}

function isWide() { return window.innerWidth >= 1024; }

/* جدول العملاء على اللاب */
function clientsTableHTML(list) {
  if (!list.length) return '<div class="empty">مفيش عميل مطابق للفلتر.</div>';
  return '<table class="ctable"><thead><tr>' +
    ['الاسم', 'الموبايل', 'المنطقة', 'المشروع', 'الكامبين', 'المرحلة', 'المسؤول', 'المتابعة'].map((h) => '<th>' + h + '</th>').join('') +
    '</tr></thead><tbody>' + list.map((c) => {
      const fs = followState(c);
      return '<tr onclick="openClient(\'' + c.id + '\')">' +
        '<td class="nm">' + esc(c.name || 'بدون اسم') + '</td>' +
        '<td class="ltr">' + esc(c.phone || '—') + '</td>' +
        '<td>' + esc(c.area || '—') + '</td>' +
        '<td>' + esc(c.project || '—') + '</td>' +
        '<td>' + esc(c.campaign || '—') + '</td>' +
        '<td><span class="pill ' + stagePill(c) + '">' + esc(stageOf(c.stage)) + '</span></td>' +
        '<td>' + esc(c.owner || '—') + '</td>' +
        '<td><span class="pill ' + fs.cls + '">' + esc(fs.label) + '</span></td></tr>';
    }).join('') + '</tbody></table>';
}

function clientsHTML() {
  const all = visibleClients();
  const list = filteredClients();
  const active = ['q','stage','area','campaign','owner','due','act'].filter((k) => FILTER[k]).length;
  const areas = uniq(all.map((c) => c.area));
  const camps = uniq(all.map((c) => c.campaign));
  const owners = uniq(all.map((c) => c.owner));
  return headerHTML('العملاء', list.length + ' من ' + all.length + (active ? ' · ' + active + ' فلتر' : '')) +
    '<div class="filters">' +
      '<input id="q" value="' + esc(FILTER.q) + '" placeholder="دوّر بالاسم أو الرقم أو الكامبين" oninput="FILTER.q=this.value;renderListOnly()"/>' +
      chipsRow('المرحلة', 'stage', STAGES.map((s) => s.id).filter((id) => all.some((c) => c.stage === id))) +
      (areas.length > 1 ? chipsRow('المنطقة', 'area', areas) : '') +
      (camps.length > 1 ? chipsRow('الكامبين', 'campaign', camps) : '') +
      ((me().role === 'tl' || me().role === 'manager' || me().role === 'admin') && owners.length > 1 ? chipsRow('المسؤول', 'owner', owners) : '') +
      chipsRow('المتابعة', 'due', ['late', 'today', 'none']) +
      chipsRow('النشاط', 'act', ['7', '30', 'none']) +
      (active ? '<button class="chip clear" onclick="clearFilters()">مسح الفلاتر</button>' : '') +
      '<div class="frow" style="gap:8px;margin-top:6px">' +
        '<button class="chip" style="flex:1;justify-content:center" onclick="exportCSV()">تصدير CSV</button>' +
        '<button class="chip" style="flex:1;justify-content:center" onclick="exportPDF()">تصدير PDF</button>' +
        '<button class="chip" style="flex:1;justify-content:center" onclick="IMP.open()">استيراد ليدز</button>' +
      '</div>' +
    '</div>' +
    '<div class="list" id="rows">' + (isWide() ? clientsTableHTML(list) : (list.length ? list.map(rowHTML).join('') : '<div class="empty">مفيش عميل مطابق للفلتر.</div>')) + '</div>';
}

function filterLine() {
  const parts = [];
  if (FILTER.q) parts.push('بحث: ' + FILTER.q);
  if (FILTER.stage) parts.push('المرحلة: ' + stageOf(FILTER.stage));
  if (FILTER.area) parts.push('المنطقة: ' + FILTER.area);
  if (FILTER.campaign) parts.push('الكامبين: ' + FILTER.campaign);
  if (FILTER.owner) parts.push('المسؤول: ' + FILTER.owner);
  if (FILTER.due) parts.push('المتابعة: ' + (DUE_AR[FILTER.due] || FILTER.due));
  if (FILTER.act) parts.push('النشاط: ' + (DUE_AR[FILTER.act] || FILTER.act));
  const when = new Date().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' });
  return { text: (parts.length ? parts.join(' · ') : 'بدون فلتر'), when: when, who: S.me || '' };
}

function exportRows() {
  return filteredClients().map((c) => {
    const fs = followState(c);
    return [c.name || '', c.phone || '', c.area || '', c.campaign || '', stageOf(c.stage),
      (c.budgetFrom || c.budgetTo) ? (money(c.budgetFrom) + ' – ' + money(c.budgetTo)) : '',
      c.owner || '', c.project || '', c.unit || '', c.price ? money(c.price) : '',
      lastContactOf(c) ? fmt(lastContactOf(c)) : 'لسه ما اتواصلش', fs.label];
  });
}

const EXPORT_HEAD = ['الاسم', 'الموبايل', 'المنطقة', 'الكامبين', 'المرحلة', 'الميزانية', 'المسؤول', 'المشروع', 'الوحدة', 'السعر', 'آخر تواصل', 'المتابعة'];

function exportCSV() {
  const fl = filterLine();
  const rows = [EXPORT_HEAD].concat(exportRows());
  const csv = rows.map((r) => r.map((v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  const body = '\uFEFF' + csv + '\r\n\r\n' + '"الفلتر: ' + fl.text.replace(/"/g, '""') + ' · ' + fl.when + ' · ' + fl.who + '"\r\n';
  const blob = new Blob([body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'clients-' + new Date().toISOString().slice(0, 10) + '.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

function exportPDF() {
  const fl = filterLine();
  const rows = exportRows();
  const head = EXPORT_HEAD.map((h) => '<th>' + esc(h) + '</th>').join('');
  const body = rows.map((r) => '<tr>' + r.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('');
  const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/>' +
    '<title>عملاء — ' + esc(fl.when) + '</title><style>' +
    'body{font-family:"Segoe UI",Tahoma,sans-serif;padding:18px;color:#111}' +
    'h1{font-size:18px;margin:0 0 4px}.meta{font-size:11px;color:#555;margin-bottom:12px}' +
    'table{width:100%;border-collapse:collapse;font-size:10.5px}' +
    'th{background:#0A1621;color:#C9A469;padding:6px;text-align:right;font-weight:600}' +
    'td{border-bottom:1px solid #ddd;padding:6px}' +
    'tr:nth-child(even) td{background:#faf7f0}' +
    '@page{size:A4 landscape;margin:10mm}' +
    '</style></head><body>' +
    '<h1>قاعدة عملاء المستشار</h1>' +
    '<div class="meta">الفلتر: ' + esc(fl.text) + ' · ' + esc(fl.when) + ' · صدّرها: ' + esc(fl.who) + ' · ' + rows.length + ' عميل</div>' +
    '<table><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>' +
    '<script>window.onload=function(){setTimeout(function(){window.print();},300);}<\/script>' +
    '</body></html>';
  const w = window.open('', '_blank');
  if (!w) { alert('المتصفح منع فتح نافذة الطباعة'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

function renderListOnly() {
  const box = document.getElementById('rows');
  if (!box) { render(); return; }
  const list = filteredClients();
  box.innerHTML = isWide() ? clientsTableHTML(list) : (list.length ? list.map(rowHTML).join('') : '<div class="empty">مفيش عميل مطابق للفلتر.</div>');
  const sub = document.querySelector('.hdr .s');
  if (sub) sub.textContent = list.length + ' من ' + visibleClients().length;
}

function rowHTML(c) {
  const fs = followState(c);
  return '<div class="row" data-name="' + esc(c.name) + '" data-phone="' + esc(c.phone) + '" data-camp="' + esc(c.campaign) + '" onclick="openClient(\'' + c.id + '\')">' +
    '<div class="main"><div class="nm">' + esc(c.name || 'بدون اسم') + '</div>' +
    '<div class="meta"><span>' + esc(c.area || 'غير محدد') + '</span><span class="dot"></span><span>' + esc(c.campaign || 'بدون كامبين') + '</span></div></div>' +
    '<div style="display:grid;gap:4px;justify-items:end"><span class="pill ' + stagePill(c) + '">' + esc(stageOf(c.stage)) + '</span>' +
    '<span class="pill ' + fs.cls + '">' + esc(fs.label) + '</span></div></div>';
}

function clientCardHTML(id) {
  const c = S.clients.find((x) => x.id === id);
  if (!c) return headerHTML('مش موجود', '', 1) + '<div class="empty">العميل مش موجود.</div>';
  if (!canSeeClient(c)) {
    return headerHTML('مش من صلاحياتك', '', 1) +
      '<div class="empty">العميل ده مش تبع نطاقك.<br/>إنت ' + esc(ROLE_AR[me().role]) + ' ومش شايف غير عملاء نطاقك.</div>';
  }
  const acts = actionsOf(id);
  const nf = nextFollowOf(c), lc = lastContactOf(c), fs = followState(c);
  const budget = (c.budgetFrom || c.budgetTo) ? (million(c.budgetFrom) + ' – ' + million(c.budgetTo)).trim() : 'مفتوحة';
  let h = headerHTML('كارت العميل', c.phone, 1);
  h += '<div class="c-head"><h2 class="c-name">' + esc(c.name || 'بدون اسم') + '</h2>' +
    '<div class="c-stage"><span class="pill ' + stagePill(c) + '">' + esc(stageOf(c.stage)) + '</span>' +
    '<span class="pill">' + esc(c.owner || 'من غير مسؤول') + '</span>' +
    '<span class="pill ' + fs.cls + '">' + esc(fs.label) + '</span></div>' +
    '<div class="glance">' +
    '<div class="g"><div class="k">الموبايل</div><div class="v ltr">' + esc(c.phone || '—') + '</div></div>' +
    '<div class="g"><div class="k">المنطقة</div><div class="v">' + esc(c.area || 'غير محدد') + '</div></div>' +
    '<div class="g"><div class="k">الميزانية</div><div class="v ltr">' + esc(budget) + '</div></div>' +
    '<div class="g wide"><div class="k">الكامبين</div><div class="v">' + esc(c.campaign || 'بدون كامبين') + (c.source ? ' · مصدر: ' + esc(c.source) : '') + '</div></div>' +
    ((c.project || c.unit || c.price) ? '<div class="g"><div class="k">المشروع / الوحدة</div><div class="v">' + esc([c.project, c.unit].filter(Boolean).join(' · ') || '—') + '</div></div>' +
      '<div class="g"><div class="k">السعر</div><div class="v ltr">' + (c.price ? money(c.price) + ' جنيه' : '—') + '</div></div>' : '') +
    '<div class="g wide"><div class="k">آخر تواصل</div><div class="v">' + esc(lc ? fmt(lc) : 'لسه ما اتواصلش') + '</div></div>' +
    '<div class="g wide"><div class="k">المتابعة الجاية</div><div class="v">' + esc(nf ? fmt(nf) : 'من غير متابعة') + '</div></div>' +
    '</div></div>';
  h += '<div class="cd-grid"><div class="cd-left">';
  h += '<div class="actions">' +
    '<a class="big call" href="tel:' + esc(c.phone) + '" onclick="logCall(\'' + c.id + '\')">اتصل</a>' +
    '<button class="big wa" onclick="waClient(\'' + c.id + '\')">واتساب</button>' +
    '<button class="big log" onclick="openLog(\'' + c.id + '\')">أكشن</button></div>';
  h += '</div><div class="cd-right">';
  h += '<div class="sec"><h2>سجل الأكشن</h2><span class="c">' + acts.length + ' · مش بيتعدل ولا بيتمسح</span></div>' +
    '<div class="tl">' + (acts.length ? acts.map(actHTML).join('') : '<div class="empty">مفيش نشاط مسجل لسه.</div>') + '</div>';
  h += '</div></div>';
  return h;
}

function actHTML(a) {
  return '<div class="item ' + (a.auto ? 'auto' : '') + '">' +
    '<div class="t"><span>' + esc(typeOf(a.type)) + (a.result ? ' · ' + esc(a.result) : '') + '</span>' +
    '<span>' + esc(fmt(a.at)) + '</span></div>' +
    '<div class="b">' + esc(a.note || '') + '</div>' +
    (a.nextFollow ? '<div class="n">متابعة: ' + esc(fmt(a.nextFollow)) + '</div>' : '') +
    '<div class="who">' + esc(a.user || '') + (a.auto ? ' · سجّلها النظام' : '') + '</div></div>';
}

let REP = { days: 30 };

function setPeriod(d) { REP.days = d; render(); }

function inPeriod(iso) {
  if (!REP.days) return true;
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= Date.now() - REP.days * 864e5;
}

function actsOfClient(id) { return S.actions.filter((a) => a.clientId === id); }

function firstContactHours(c) {
  const acts = actsOfClient(c.id).slice().sort((a, b) => a.at.localeCompare(b.at));
  if (!acts.length || !c.createdAt) return null;
  const d = (new Date(acts[0].at) - new Date(c.createdAt)) / 36e5;
  return d >= 0 ? d : null;
}

function baseOfScope() {
  return visibleClients();
}

function repRow(label, value, opts) {
  opts = opts || {};
  const click = opts.onclick ? ' onclick="' + opts.onclick + '"' : '';
  const cls = opts.onclick ? ' style="cursor:pointer"' : '';
  return '<div class="row"' + cls + click + '><div class="main"><div class="nm" style="font-size:14px">' + esc(label) + '</div>' +
    (opts.sub ? '<div class="meta"><span>' + esc(opts.sub) + '</span></div>' : '') + '</div>' +
    '<div class="rep-n">' + esc(String(value)) + '</div></div>';
}

function repSection(title, note, rows) {
  return '<div class="sec"><h2>' + esc(title) + '</h2>' + (note ? '<span class="c">' + esc(note) + '</span>' : '') + '</div>' +
    '<div class="list">' + (rows.length ? rows.join('') : '<div class="empty">مفيش بيانات في الفترة دي.</div>') + '</div>';
}

function goFiltered(key, value, extra) {
  FILTER.q = ''; FILTER.stage = ''; FILTER.area = ''; FILTER.campaign = ''; FILTER.owner = ''; FILTER.due = '';
  if (key) FILTER[key] = value;
  if (extra) extra();
  VIEW.tab = 'clients'; VIEW.clientId = null; render();
}

function teamReports() {
  const people = (S.people || []).filter((p) => {
    const r = me().role;
    if (r === 'admin') return true;
    if (r === 'manager') return p.team === me().team || teamsManagedBy(me().name).indexOf(p.team) >= 0;
    if (r === 'tl') return p.team === me().team;
    return p.name === me().name;
  });
  const rows = people.map((p) => {
    const mine = baseOfScope().filter((c) => c.owner === p.name);
    const acts = S.actions.filter((a) => inPeriod(a.at) && mine.some((c) => c.id === a.clientId));
    const contacted = mine.filter((c) => actsOfClient(c.id).length).length;
    const noAnswer = acts.filter((a) => a.result === 'مردش').length;
    const late = mine.filter((c) => { const nf = nextFollowOf(c); return nf && new Date(nf) < new Date(); }).length;
    const meetings = mine.filter((c) => c.stage === 'meeting').length;
    const reserved = mine.filter((c) => c.stage === 'reserved').length;
    const closed = mine.filter((c) => c.stage === 'closed').length;
    return repRow(p.name + ' · ' + (ROLE_AR[p.role] || ''), mine.length, {
      sub: 'اتواصل ' + contacted + ' · مردش ' + noAnswer + ' · متأخر ' + late + ' · اجتماع ' + meetings + ' · حجز ' + reserved + ' · مقفول ' + closed,
      onclick: "goFiltered('owner','" + p.name + "')"
    });
  });
  return repSection('التيم — الفرد', 'اضغط أي اسم يفتح عملاءه', rows);
}

function groupReport(title, key, labeler) {
  const base = baseOfScope();
  const groups = {};
  base.forEach((c) => {
    const k = (key === 'budget' ? budgetBand(c) : (c[key] || 'غير محدد'));
    if (!groups[k]) groups[k] = [];
    groups[k].push(c);
  });
  const rows = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length).map((k) => {
    const arr = groups[k];
    const meeting = arr.filter((c) => ['meeting', 'reserved', 'closed'].indexOf(c.stage) >= 0).length;
    const pct = arr.length ? Math.round((meeting / arr.length) * 100) : 0;
    const clickKey = key === 'budget' ? null : key;
    return repRow(labeler ? labeler(k) : k, arr.length, {
      sub: 'وصل لاجتماع أو أبعد: ' + meeting + ' (' + pct + '%)',
      onclick: clickKey ? "goFiltered('" + clickKey + "','" + String(k).replace(/'/g, "\\'") + "')" : ''
    });
  });
  return repSection(title, 'العدد — والوصول', rows);
}

function budgetBand(c) {
  const v = Number(c.budgetTo || c.budgetFrom || 0);
  if (!v) return 'ميزانية مش محددة';
  if (v < 5e6) return 'أقل من 5 مليون';
  if (v < 1e7) return '5 – 10 مليون';
  if (v < 2e7) return '10 – 20 مليون';
  if (v < 5e7) return '20 – 50 مليون';
  return 'أكبر من 50 مليون';
}

function complianceReport() {
  const base = baseOfScope();
  const hours = base.map(firstContactHours).filter((x) => x != null);
  const avg = hours.length ? (hours.reduce((a, b) => a + b, 0) / hours.length) : 0;
  const late = base.filter((c) => { const nf = nextFollowOf(c); return nf && new Date(nf) < new Date(); }).length;
  const over = base.filter((c) => { const h = firstContactHours(c); return h != null && h > 30 / 60; }).length;
  return repSection('الالتزام', 'أول تواصل ومهل', [
    repRow('متوسط أول تواصل', hours.length ? (avg < 1 ? Math.round(avg * 60) + ' دقيقة' : avg.toFixed(1) + ' ساعة') : '—', { sub: 'محسوب على ' + hours.length + ' عميل' }),
    repRow('عدّوا مهلة المتابعة', late, { sub: 'دلوقتي', onclick: "goFiltered('due','late')" }),
    repRow('عدّوا مهلة أول تواصل (٣٠ دقيقة)', over, { sub: 'من إجمالي ' + base.length })
  ]);
}

function baseReports() {
  const base = baseOfScope();
  const never = base.filter((c) => !actsOfClient(c.id).length);
  const late = base.filter((c) => { const nf = nextFollowOf(c); return nf && new Date(nf) < new Date(); });
  const noFollow = base.filter((c) => !nextFollowOf(c));
  const cold = base.filter((c) => {
    const acts = actsOfClient(c.id).slice().sort((a, b) => b.at.localeCompare(a.at));
    const last = acts.length ? acts[0].at : c.createdAt;
    return last && (Date.now() - new Date(last).getTime()) > 14 * 864e5;
  });
  const added = base.filter((c) => inPeriod(c.createdAt)).length;
  const stageMoves = S.actions.filter((a) => a.type === 'stage' && inPeriod(a.at)).length;
  const transfers = S.actions.filter((a) => a.type === 'transfer' && inPeriod(a.at)).length;
  const closed = base.filter((c) => c.stage === 'closed').length;
  const pool = base.filter((c) => !c.owner).length;

  const dist = {};
  base.forEach((c) => { const k = c.owner || 'من غير مسؤول'; dist[k] = (dist[k] || 0) + 1; });
  const distRows = Object.keys(dist).sort((a, b) => dist[b] - dist[a]).map((k) => {
    const open = base.filter((c) => (c.owner || 'من غير مسؤول') === k && ['new', 'contacted', 'meeting', 'waiting'].indexOf(c.stage) >= 0).length;
    return repRow(k, dist[k], { sub: 'مفتوح: ' + open + (open > 25 ? ' · أكبر من الطاقة' : ''), onclick: k === 'من غير مسؤول' ? '' : "goFiltered('owner','" + k + "')" });
  });

  return repSection('حالة القاعدة', 'دلوقتي', [
    repRow('لسه ما اتواصلش معاهم', never.length, { sub: 'من ' + base.length, onclick: "goFiltered('due','none')" }),
    repRow('متأخرين عن المتابعة', late.length, { onclick: "goFiltered('due','late')" }),
    repRow('من غير متابعة محددة', noFollow.length, { sub: 'مفيش تاريخ متابعة' }),
    repRow('بقوا باردين (١٤ يوم بدون حركة)', cold.length, { sub: 'محتاجين إعادة تفعيل' }),
    repRow('في البول (من غير مسؤول)', pool, {})
  ]) +
  repSection('حركة القاعدة في الفترة', 'آخر ' + (REP.days || 'كل') + ' يوم', [
    repRow('عملاء جداد دخلوا', added, {}),
    repRow('تغييرات مرحلة', stageMoves, { sub: 'من سجل الأكشن' }),
    repRow('تحويلات/سحب', transfers, {}),
    repRow('مقفولين', closed, { onclick: "goFiltered('stage','closed')" })
  ]) +
  repSection('التوزيع على السيلز', 'مين شايل كام', distRows);
}

/* تصدير التقرير PDF — بنقرا الأقسام من الشاشة نفسها ونرسمها على canvas */
function exportReportPDF(which) {
  if (!window.PDFX) { alert('التصدير مش محمّل — اعمل تحديث للصفحة'); return; }
  const rootId = which === 'team' ? 'rep-team' : 'rep-base';
  const sections = PDFX.collect(rootId);
  if (!sections.length) { alert('مفيش بيانات في التقرير ده'); return; }
  const title = which === 'team' ? 'تقرير التيم' : 'تقرير قاعدة العملاء';
  const when = new Date().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' });
  const sub = 'المستشار · ' + (S.me || '') + ' · ' + (REP.days ? 'آخر ' + REP.days + ' يوم' : 'كل الفترة') + ' · ' + when;
  const blob = PDFX.render(title, sub, sections);
  PDFX.download(blob, (which === 'team' ? 'team-report-' : 'base-report-') + new Date().toISOString().slice(0, 10) + '.pdf');
}

function reportsHTML() {
  const base = baseOfScope();
  const periods = [[7, 'أسبوع'], [30, 'شهر'], [0, 'كل الفترة']];
  const head = headerHTML('تقارير', base.length + ' عميل في نطاقك') +
    '<div class="filters"><div class="frow"><span class="flabel">الفترة</span><div class="chips">' +
    periods.map(([d, ar]) => '<button class="chip' + (REP.days === d ? ' on' : '') + '" onclick="setPeriod(' + d + ')">' + ar + '</button>').join('') +
    '</div></div></div>';
  const team = canTeam() ? '<div id="rep-team">' + teamReports() + groupReport('التيم — الكامبين', 'campaign') + groupReport('التيم — المنطقة', 'area') + complianceReport() + '</div>' : '';
  const pdfBar = '<div class="filters"><div class="frow" style="gap:8px">' +
    (canTeam() ? '<button class="chip" style="flex:1;justify-content:center" onclick="exportReportPDF(\'team\')">تقرير التيم PDF</button>' : '') +
    '<button class="chip" style="flex:1;justify-content:center" onclick="exportReportPDF(\'base\')">تقرير القاعدة PDF</button>' +
    '</div></div>';
  return head + pdfBar + team +
    '<div id="rep-base"><div class="sec"><h2>قاعدة العملاء</h2><span class="c">مش أداء — العملاء نفسهم</span></div>' +
    groupReport('القاعدة — بالمنطقة', 'area') +
    groupReport('القاعدة — بالكامبين', 'campaign') +
    groupReport('القاعدة — بالمرحلة', 'stage', (k) => stageOf(k)) +
    groupReport('القاعدة — بشريحة الميزانية', 'budget') +
    baseReports() + '</div>';
}

/* ---------- أحداث ---------- */
function switchUser(name) {
  S.me = name;
  VIEW.clientId = null;
  if (!canTeam()) VIEW.tab = 'today';
  persist('me').then(render);
}

function setTab(t) { VIEW.tab = t; VIEW.clientId = null; render(); }
function openClient(id) { VIEW.clientId = id; render(); }
function back() { VIEW.clientId = null; render(); }

function filterRows(q) {
  q = (q || '').trim().toLowerCase();
  document.querySelectorAll('#rows .row').forEach((r) => {
    const hay = (r.dataset.name + ' ' + r.dataset.phone + ' ' + r.dataset.camp).toLowerCase();
    r.style.display = (!q || hay.indexOf(q) >= 0) ? '' : 'none';
  });
}

let LOG = { clientId: null, type: 'call', result: '', stage: '', nextFollow: '' };

function openLog(clientId) {
  const c = S.clients.find((x) => x.id === clientId);
  LOG = { clientId: clientId, type: 'call', result: '', stage: '', nextFollow: '' };
  const panel = document.getElementById('panel');
  panel.innerHTML = '<h3>أكشن — ' + esc(c.name) + '</h3>' +
    '<div class="field"><label>النوع</label><div class="chips" id="types">' +
    ACT_TYPES.filter((t) => t.id !== 'stage').map((t) => '<button class="chip' + (t.id === 'call' ? ' on' : '') + '" data-type="' + t.id + '">' + t.ar + '</button>').join('') +
    '</div></div>' +
    '<div class="field"><label>النتيجة</label><div class="chips" id="results">' +
    RESULTS.map((r) => '<button class="chip" data-result="' + r + '">' + r + '</button>').join('') + '</div></div>' +
    '<div class="field"><label>ملاحظة</label><textarea id="note" placeholder="كتب إيه بالظبط"></textarea></div>' +
    '<div class="field"><label>المتابعة الجاية</label><input id="nf" type="datetime-local"/></div>' +
    '<div class="field"><label>المرحلة بعد الأكشن</label><select id="stage">' +
    '<option value="">سيبه زي ما هو</option>' + STAGES.map((s) => '<option value="' + s.id + '">' + s.ar + '</option>').join('') + '</select></div>' +
    '<button class="btn" onclick="saveLog()">احفظ الأكشن</button>' +
    '<button class="btn ghost" onclick="closeSheet()">إلغاء</button>' +
    '<div class="note">الأكشن بيتسجل بوقتك واسمك، ومش بيتعدل بعد كده.</div>';
  panel.querySelectorAll('#types .chip').forEach((b) => b.onclick = () => {
    LOG.type = b.dataset.type;
    panel.querySelectorAll('#types .chip').forEach((x) => x.classList.toggle('on', x === b));
  });
  panel.querySelectorAll('#results .chip').forEach((b) => b.onclick = () => {
    LOG.result = b.dataset.result;
    panel.querySelectorAll('#results .chip').forEach((x) => x.classList.toggle('on', x === b));
  });
  document.getElementById('sheet').classList.add('open');
}

async function saveLog() {
  const note = document.getElementById('note').value.trim();
  const nfv = document.getElementById('nf').value;
  const picked = document.getElementById('stage').value;
  const isReply = LOG.result === 'رد';
  const stage = picked || (isReply ? 'contacted' : '');
  const nextFollow = nfv ? new Date(nfv).toISOString()
    : (isReply ? nextWorkdaySameTime(nowISO()) : null);
  await addAction(LOG.clientId, {
    type: LOG.type, result: LOG.result, note: note, stage: stage, nextFollow: nextFollow
  });
  closeSheet();
  render();
}

function closeSheet() { document.getElementById('sheet').classList.remove('open'); }

function logCall(id) {
  addAction(id, { type: 'call', result: '', note: 'اتصل من الكارت' }).then(render);
}

function waClient(id) {
  const c = S.clients.find((x) => x.id === id);
  const txt = waText(c);
  addAction(id, { type: 'whatsapp', result: '', note: txt, stage: 'waiting',
    nextFollow: new Date(Date.now() + 2 * 3600e3).toISOString() }).then(render);
  window.open('https://wa.me/2' + String(c.phone).replace(/^0/, '') + '?text=' + encodeURIComponent(txt), '_blank');
}

function newClient() {
  const panel = document.getElementById('panel');
  panel.innerHTML = '<h3>عميل جديد</h3>' +
    '<div class="field"><label>الاسم</label><input id="n_name"/></div>' +
    '<div class="field"><label>الموبايل</label><input id="n_phone" inputmode="tel"/></div>' +
    '<div class="field"><label>المنطقة</label><select id="n_area">' + AREAS.map((a) => '<option>' + a + '</option>').join('') + '</select></div>' +
    '<div class="field"><label>الميزانية من / إلى (من غير حد أقصى)</label>' +
    '<div style="display:flex;gap:8px"><input id="n_bf" inputmode="numeric" placeholder="من"/><input id="n_bt" inputmode="numeric" placeholder="إلى"/></div></div>' +
    '<div class="field"><label>المشروع / الوحدة / السعر (اختياري)</label>' +
    '<div style="display:flex;gap:8px;margin-bottom:8px"><input id="n_proj" placeholder="المشروع"/><input id="n_unit" placeholder="الوحدة"/></div>' +
    '<input id="n_price" inputmode="numeric" placeholder="السعر"/></div>' +
    '<div class="field"><label>الكامبين</label><input id="n_camp" list="camps"/><datalist id="camps">' +
    S.campaigns.map((x) => '<option>' + esc(x) + '</option>').join('') + '</datalist></div>' +
    '<button class="btn" onclick="saveNewClient()">أضف العميل</button>' +
    '<button class="btn ghost" onclick="closeSheet()">إلغاء</button>';
  document.getElementById('sheet').classList.add('open');
}

async function saveNewClient() {
  const name = document.getElementById('n_name').value.trim();
  const phone = document.getElementById('n_phone').value.trim();
  if (!name || !phone) { alert('الاسم والموبايل مطلوبين'); return; }
  const c = {
    id: uid('c'), name: name, phone: phone,
    area: document.getElementById('n_area').value,
    budgetFrom: Number(document.getElementById('n_bf').value) || null,
    budgetTo: Number(document.getElementById('n_bt').value) || null,
    campaign: document.getElementById('n_camp').value.trim(),
    stage: 'new', owner: '', lastContact: null, nextFollow: null, notes: '',
    project: (document.getElementById('n_proj') || {}).value || '',
    unit: (document.getElementById('n_unit') || {}).value || '',
    price: Number((document.getElementById('n_price') || {}).value) || null,
    createdAt: nowISO()
  };
  S.clients.push(c);
  if (c.campaign && S.campaigns.indexOf(c.campaign) < 0) S.campaigns.push(c.campaign);
  if (c.owner === '' && S.users.length) await autoAssign(c);
  queueOp('client.create', {
    id: c.id, name: c.name, mobile: c.phone, area: c.area,
    budget_min: c.budgetFrom, budget_max: c.budgetTo, campaign: c.campaign,
    stage: c.stage, owner: c.owner || (me() && me().name), team: (me() && me().team),
    project: c.project, unit: c.unit, price: c.price
  });
  await persist('addClient');
  closeSheet();
  openClient(c.id);
}

/* ---------- شاشة الدخول ---------- */
const ERR_AR = {
  blocked: 'المتصفح مش قادر يوصل للسيرفر. لو بتستخدم Brave، افتح الدروع (الشيلد) واسمح للموقع، أو افتح اللينك من كروم.',
  timeout: 'السيرفر اتأخر في الرد — جرّب تاني والنت أحسن.',
  bad_response: 'السيرفر رجّع رد مش مفهوم — جرّب تاني.',
  auth: 'الجلسة انتهت — ادخل تاني.',
  bad_credentials: 'الاسم أو الباسورد غلط',
  too_many_tries: 'محاولات كتير — استنى ربع ساعة',
  need_invite: 'أول دخول: اكتب كود الإعداد',
  pin_too_short: 'الباسورد لازم ٦ أرقام على الأقل',
  server: 'السيرفر رجّع خطأ — جرّب تاني.',
  not_configured: 'إعداد الاتصال ناقص.',
  no_storage: 'المتصفح بيمنع التخزين — فعّل الكوكيز للموقع.'
};
function errText(code) { return ERR_AR[code] || ('مش قادر أدخل: ' + code); }

/* ---------- قفل الشاشة بالبصمة (WebAuthn) + الباسورد كبديل ---------- */
const BIO_KEY = 'crm.bio.v1';
function b64url(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(str) { let t = String(str).replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; const bin = atob(t), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function bioRec() { try { return JSON.parse(localStorage.getItem(BIO_KEY) || 'null'); } catch (e) { return null; } }
function lockOn() { return !!bioRec() && !UNLOCKED; }
function bioSupported() { return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create); }
async function bioAvailable() { try { if (!bioSupported() || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return false; return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; } }
function bioToast(msg) { try { if (window.NOTIFY && NOTIFY.toast) { NOTIFY.toast('البصمة', msg); return; } } catch (e) {} alert(msg); }
function bioSheet(title, html) { const panel = document.getElementById('panel'); panel.innerHTML = '<h3>' + esc(title) + '</h3>' + html + '<button class="btn ghost wide" style="margin-top:8px" onclick="closeSheet()">إغلاق</button>'; document.getElementById('sheet').classList.add('open'); }
function logoutNow() { if (window.DB2) DB2.logout(); UNLOCKED = true; closeSheet(); renderLogin(); }
async function bioEnroll() {
  if (!bioSupported()) { bioToast('المتصفح ده مش بيدعم البصمة'); return; }
  const u = (window.DB2 && DB2.user()) || {};
  const nm = u.name || S.me || 'user';
  try {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'المستشار CRM', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: nm, displayName: nm },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000, attestation: 'none'
    }});
    localStorage.setItem(BIO_KEY, JSON.stringify({ id: b64url(cred.rawId), name: nm, at: Date.now() }));
    UNLOCKED = true; closeSheet(); render(); bioToast('البصمة اتفعّلت — هتفتح بيها المرة الجاية');
  } catch (e) { bioToast('مقدرتش أفعّل البصمة: ' + ((e && (e.name || e.message)) || 'خطأ')); }
}
async function bioAssert() {
  const r = bioRec(); if (!r) { renderLogin(); return; }
  try {
    const a = await navigator.credentials.get({ publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id: unb64url(r.id) }],
      userVerification: 'required', timeout: 60000
    }});
    if (a) { UNLOCKED = true; render(); return; }
  } catch (e) { bioToast('البصمة ما اتقبلتش — استخدم الباسورد'); }
}
function bioRemove() { localStorage.removeItem(BIO_KEY); UNLOCKED = true; closeSheet(); render(); bioToast('قفل البصمة اتشال'); }
function lockNow() { if (!bioRec()) { bioToast('فعّل البصمة الأول'); return; } UNLOCKED = false; closeSheet(); render(); }
function bioPasswordFallback() { if (window.DB2) DB2.logout(); UNLOCKED = true; renderLogin(); }
function renderLock() {
  const app = document.getElementById('app'); const r = bioRec() || {};
  app.innerHTML = '<div class="hdr"><img class="brand" src="./assets/logo-160.png" alt="المستشار" width="34" height="34"/><div class="t"><h1>مقفول</h1><div class="s">' + esc(r.name || '') + '</div></div></div>' +
    '<div class="card" style="text-align:center;padding:28px 16px"><div style="font-size:44px;line-height:1">🔒</div>' +
    '<h2 style="margin:10px 0 4px">افتح بالبصمة</h2>' +
    '<p class="mut" style="margin:0 0 16px">البصمة قفل للشاشة على الجهاز ده — الباسورد لسه هو اللي بيدخلك للسيرفر.</p>' +
    '<button class="btn gold wide" onclick="bioAssert()">افتح بالبصمة</button>' +
    '<button class="btn ghost wide" style="margin-top:8px" onclick="bioPasswordFallback()">الدخول بالباسورد</button></div>';
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.remove('on'));
}
function accountSheet() {
  const u = (window.DB2 && DB2.user()) || {}; const on = !!bioRec();
  bioSheet('حسابي', '<div class="kv"><span>الاسم</span><b>' + esc(u.name || S.me || '') + '</b></div>' +
    '<div class="kv"><span>الدور</span><b>' + esc(ROLE_AR[u.role] || '') + '</b></div>' +
    '<div class="kv"><span>قفل البصمة</span><b>' + (on ? 'مفعّل' : 'مقفول') + '</b></div>' +
    '<div class="hint" style="margin:10px 0">البصمة قفل للشاشة على الجهاز ده. لو مشتغلتش، الباسورد بيفتح عادي.</div>' +
    (on ? '<button class="btn ghost wide" onclick="lockNow()">اقفل دلوقتي</button><button class="btn ghost wide" style="margin-top:8px" onclick="bioRemove()">شيل البصمة</button>'
        : '<button class="btn gold wide" onclick="bioEnroll()">فعّل البصمة</button>') +
    '<button class="btn ghost wide" style="margin-top:8px" onclick="logoutNow()">خروج</button>');
}

function renderLogin(o) {
  o = o || {};
  const showInvite = o.err === 'need_invite' || o.showInvite;
  document.getElementById('tabbar').style.display = 'none';
  document.getElementById('app').innerHTML =
    '<div class="login">' +
      '<img class="lg-logo" src="./assets/logo-320.png" alt="The Consultant" width="96" height="96"/>' +
      '<div class="lg-t">المستشار CRM</div>' +
      '<div class="lg-s">ادخل باسمك والباسورد</div>' +
      '<div class="card">' +
      '<div class="field"><label>الاسم</label><input id="lg_u" autocomplete="username" placeholder="اسمك زي ما هو في الشيت" value="' + esc(o.name || '') + '"/></div>' +
      '<div class="field"><label>الباسورد (٦ أرقام على الأقل)</label><input id="lg_p" type="password" inputmode="numeric" autocomplete="current-password" value="' + esc(o.pin || '') + '"/></div>' +
      '<div class="field" id="lg_inv_wrap" style="display:' + (showInvite ? 'block' : 'none') + '"><label>كود الإعداد (أول مرة بس)</label><input id="lg_i" inputmode="numeric" value="' + esc(o.invite || '') + '"/></div>' +
      (o.err ? '<div class="lg-err">' + esc(errText(o.err)) + (o.detail ? '<div class="lg-det">تفاصيل: ' + esc(o.detail) + '</div>' : '') + '</div>' : '') +
      '<button class="btn" id="lg_go">دخول</button>' +
      '<button class="btn ghost" id="lg_diag">لو فيه مشكلة — تشخيص</button>' +
      '<div class="lg-diag" id="lg_diagbox" style="display:none"></div>' +
      '</div>' +
      '<div class="note">لو أول مرة، هتحتاج كود الإعداد من التيم ليدر.</div>' +
    '</div>';
  const go = document.getElementById('lg_go');
  go.onclick = doLogin;
  document.getElementById('lg_p').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  document.getElementById('lg_diag').onclick = runDiag;
  const u = document.getElementById('lg_u');
  if (!u.value) u.focus(); else document.getElementById('lg_p').focus();
}

function runDiag() {
  const box = document.getElementById('lg_diagbox');
  box.style.display = 'block';
  box.textContent = 'بيفحص…';
  const d = (window.DB2 && DB2.diag) ? DB2.diag() : {};
  const ping = (window.DB2) ? fetch(GATEWAY + '?action=ping', { cache: 'no-store' })
    .then((r) => r.text())
    .then((t) => 'ping: ' + (t ? t.slice(0, 40) : 'رد فاضي'))
    .catch((e) => 'ping: فشل (' + (e && e.name) + ')') : Promise.resolve('ping: مفيش اتصال');
  ping.then((p) => {
    box.textContent =
      'التخزين: ' + (d.storage || '?') + '\n' +
      'توكن محفوظ: ' + (d.hasToken ? 'أيوه' : 'لأ') + '\n' +
      'آخر ناقل اشتغل: ' + (d.transport || '—') + '\n' +
      'أونلاين: ' + (d.online ? 'أيوه' : 'لأ') + '\n' +
      p + '\n' +
      'المتصفح: ' + String(d.ua || '').slice(0, 90);
  });
}

async function doLogin() {
  const nameEl = document.getElementById('lg_u');
  const pinEl = document.getElementById('lg_p');
  const invEl = document.getElementById('lg_i');
  const name = nameEl.value.trim();
  const pin = pinEl.value.trim();
  const invite = (invEl || {}).value || '';
  if (!name || !pin) { renderLogin({ err: 'bad_credentials', name: name, pin: pin, invite: invite, detail: 'الاسم والباسورد مطلوبين' }); return; }
  const btn = document.getElementById('lg_go');
  btn.disabled = true; btn.textContent = 'بيدخل…';
  try {
    await DB2.login(name, pin, invite);
  } catch (e) {
    const code = String((e && e.code) || (e && e.message) || 'server');
    if (code === 'need_invite') {
      renderLogin({ err: 'need_invite', name: name, pin: pin, showInvite: true });
      const i = document.getElementById('lg_i');
      if (i) i.focus();
      return;
    }
    renderLogin({ err: code, name: name, pin: pin, invite: invite, showInvite: !!invite, detail: (e && (e.detail || e.message)) || '' });
    return;
  }
  const st = DB2.storageOK ? DB2.storageOK() : 'local';
  if (st === 'memory' && window.NOTIFY) {
    NOTIFY.toast('تحذير', 'المتصفح بيمنع التخزين — لو الصفحة اتعملت من جديد هتحتاج تدخل تاني.');
  }
  await startFromServer();
}

async function startFromServer() {
  try {
    const d = await DB2.fullPull();
    if (d) { S = hydrate(d); DB2.saveSnapshot(d); }
    document.getElementById('tabbar').style.display = '';
    const cp = new URLSearchParams(location.search).get('c');
    if (cp) VIEW.clientId = cp;
    render();
    checkNotifs();
    DB2.flush().then((r) => { if (r && r.applied && r.applied.length) DB2.pull().then((x) => { if (x) { S = hydrateMerge(x); render(); } }); }).catch(() => {});
  } catch (e) {
    const snap = DB2.lastSnapshot();
    if (snap && snap.d) {
      S = hydrate(snap.d);
      document.getElementById('tabbar').style.display = '';
      render();
      const when = new Date(snap.at).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' });
      const bar = document.createElement('div');
      bar.className = 'offline-bar';
      bar.textContent = 'الشبكة واقفة — دي بيانات آخر مرة (' + when + ')';
      document.body.appendChild(bar);
      return;
    }
    const code = String((e && e.code) || (e && e.message) || 'server');
    document.getElementById('app').innerHTML = '<div class="login">' +
      '<div class="lg-err">' + esc(errText(code)) +
      (e && (e.detail || e.message) ? '<div class="lg-det">تفاصيل: ' + esc(e.detail || e.message) + '</div>' : '') + '</div>' +
      '<button class="btn" onclick="startFromServer()">حاول تاني</button>' +
      '<button class="btn ghost" onclick="renderLogin()">رجوع للدخول</button></div>';
  }
}

/* ---------- الإقلاع ---------- */
(async function boot() {
  document.querySelectorAll('.tabbar button').forEach((b) => {
    b.onclick = () => setTab(b.dataset.tab);
  });
  document.getElementById('sheet').onclick = (e) => {
    if (e.target.id === 'sheet') closeSheet();
  };
  ensureSW().then((reg) => { if (reg) checkNotifs(); });
  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e.data || {};
      if (d.type === 'open' && d.url) {
        try {
          const u = new URL(d.url, location.href);
          const cid = u.searchParams.get('c');
          if (cid) { VIEW.clientId = cid; VIEW.tab = 'clients'; render(); }
        } catch (err) {}
      }
    });
  }
  setInterval(checkNotifs, 60000);
  let _rz = null;
  window.addEventListener('resize', () => {
    clearTimeout(_rz);
    _rz = setTimeout(() => { try { render(); } catch (e) {} }, 220);
  });
  if (window.DB2) DB2.configure(GATEWAY);
  if (window.DB2 && DB2.configured()) {
    if (!DB2.token() || !DB2.user()) { DB2.logout(); renderLogin(); return; }
    await startFromServer();
    return;
  }
  try {
    const st = await DB.read();
    if (st && st.clients) S = normalize(st);
    else { S = normalize(seed()); await persist('seed'); }
  } catch (e) {
    S = normalize(seed());
  }
  // روابط مباشرة: #t=clients أو #c=0 (ترتيب العميل)
  const hp = new URLSearchParams((location.hash || '').replace(/^#/, ''));
  if (hp.get('u')) S.me = hp.get('u');
  if (hp.get('t')) VIEW.tab = hp.get('t');
  const cq = hp.get('c');
  if (cq != null) {
    const cl = S.clients.find((x) => x.id === cq) || S.clients[Number(cq)];
    if (cl) VIEW.clientId = cl.id;
  }
  render();
  try { await runEngine(); render(); } catch (e) {}
  setInterval(async () => {
    try { const ch = await runEngine(); if (ch) render(); } catch (e) {}
  }, 60000);
  if (window.DB2 && DB2.configured() && DB2.token()) {
    setInterval(async () => {
      const sheetOpen = document.getElementById('sheet').classList.contains('open');
      if (sheetOpen || document.hidden) return;
      try {
        await DB2.flush();
        const d = await DB2.pull();
        if (d && ((d.clients || []).length || (d.actions || []).length)) { S = hydrateMerge(d); render(); checkNotifs(); }
      } catch (e) {}
    }, 90000);
  }
})();
