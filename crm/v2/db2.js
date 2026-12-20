/* المستشار CRM — طبقة المزامنة مع بوابة Apps Script
   كل قراءة وكتابة تعدي من البوابة. الشغل بيشتغل أوفلاين ويفرّغ لما النت يرجع. */
(function (global) {
  'use strict';

  var CFG = {
    endpoint: '',                 // /exec URL — يتحدد بعد النشر
    tokenKey: 'crm2.token',
    cursorKey: 'crm2.cursor',
    snapKey: 'crm2.snap',
    queueKey: 'crm2.queue',
    userKey: 'crm2.user',
    timeoutMs: 45000
  };

  function configured() { return !!CFG.endpoint; }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function token() { return lsGet(CFG.tokenKey, null); }
  function user() { return lsGet(CFG.userKey, null); }

  function newId(prefix) {
    var rnd = (global.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    return prefix + '-' + rnd;
  }

  /* طلب واحد للبوابة: نص عادي عشان منعملش preflight */
  function call(body) {
    if (!configured()) return Promise.reject(new Error('not_configured'));
    var ctrl = (global.AbortController) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, CFG.timeoutMs) : null;
    return fetch(CFG.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) { return r.text(); }).then(function (txt) {
      if (timer) clearTimeout(timer);
      var d;
      try { d = JSON.parse(txt); } catch (e) { throw new Error('bad_response'); }
      if (!d || d.ok === false) throw new Error((d && d.error) || 'server');
      return d;
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  /* دخول: بيرجع توكن 12 ساعة */
  function login(name, pin, invite) {
    return call({ op: 'login', user: name, pin: pin, invite: invite || '' }).then(function (d) {
      lsSet(CFG.tokenKey, d.token);
      lsSet(CFG.userKey, d.user);
      return d.user;
    });
  }
  function logout() {
    try { localStorage.removeItem(CFG.tokenKey); localStorage.removeItem(CFG.userKey); } catch (e) {}
  }

  /* طابور الكتابة: كل عملية ليها id بيتولد على الموبايل قبل الإرسال */
  function queue() { return lsGet(CFG.queueKey, []); }
  function enqueue(type, payload) {
    var op = { id: newId('op'), type: type, payload: payload || {}, ts: new Date().toISOString() };
    var q = queue(); q.push(op); lsSet(CFG.queueKey, q);
    return op;
  }
  function dropApplied(ids) {
    var set = {}; ids.forEach(function (i) { set[i] = true; });
    lsSet(CFG.queueKey, queue().filter(function (op) { return !set[op.id]; }));
  }

  var flushing = null;
  /* تفريغ الطابور بالترتيب. إعادة المحاولة آمنة لأن البوابة بترفض تكرار الـ id */
  function flush() {
    if (flushing) return flushing;
    if (!configured() || !token()) return Promise.resolve({ applied: [], rejected: [], skipped: true });
    var q = queue();
    if (!q.length) return Promise.resolve({ applied: [], rejected: [] });
    flushing = call({ op: 'push', token: token(), ops: q }).then(function (d) {
      var applied = (d.applied || []).map(function (a) { return a.id; });
      dropApplied(applied);
      return d;
    }).finally(function () { flushing = null; });
    return flushing;
  }

  /* سحب كامل: بيتنادى عند الدخول — بيمسح الـ cursor عشان يجيب كل حاجة */
  function fullPull() {
    try { localStorage.removeItem(CFG.cursorKey); } catch (e) {}
    return pull();
  }

  /* سحب: من آخر cursor */
  function pull() {
    if (!configured() || !token()) return Promise.resolve(null);
    var since = lsGet(CFG.cursorKey, '');
    return call({ op: 'pull', token: token(), since: since }).then(function (d) {
      if (d.cursor) lsSet(CFG.cursorKey, d.cursor);
      return d;
    });
  }

  /* مزامنة كاملة: نفرّغ اللي عندنا الأول، بعدين نسحب */
  function sync() {
    return flush().then(function () { return pull(); });
  }

  function saveSnapshot(d) { try { localStorage.setItem(CFG.snapKey, JSON.stringify({ at: new Date().toISOString(), d: d })); } catch (e) {} }
  function lastSnapshot() { return lsGet(CFG.snapKey, null); }

  function pendingCount() { return queue().length; }

  global.DB2 = {
    configure: function (endpoint) { CFG.endpoint = endpoint; },
    configured: configured,
    login: login, logout: logout, user: user, token: token,
    enqueue: enqueue, flush: flush, pull: pull, fullPull: fullPull, sync: sync,
    pendingCount: pendingCount, newId: newId,
    saveSnapshot: saveSnapshot, lastSnapshot: lastSnapshot
  };
})(window);
