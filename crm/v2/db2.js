/* المستشار CRM — طبقة المزامنة مع بوابة Apps Script
   كل قراءة وكتابة تعدي من البوابة. الشغل بيشتغل أوفلاين ويفرّغ لما النت يرجع.

   ملاحظات مهمة (بعد مشكلة Brave على موبايل محمود):
   - التخزين مش معتمد على localStorage لوحده: بنجرب localStorage → sessionStorage → cookie → الذاكرة.
   - كل فشل في الطلب بيرجع كود مفهوم (blocked / timeout / bad_response / auth / server) عشان الشاشة تقوله.
   - لو fetch فشل بنجرب XMLHttpRequest، وبعدها JSONP للقراءة بس. */
(function (global) {
  'use strict';

  var CFG = {
    endpoint: '',
    tokenKey: 'crm2.token',
    cursorKey: 'crm2.cursor',
    snapKey: 'crm2.snap',
    queueKey: 'crm2.queue',
    userKey: 'crm2.user',
    timeoutMs: 45000
  };

  var MEM = {};

  /* ---------- تخزين متعدد الطبقات ---------- */
  function cookieSet(k, v) {
    try {
      document.cookie = k + '=' + encodeURIComponent(v) + ';path=/;max-age=' + (60 * 60 * 24 * 30) + ';SameSite=Lax' + (location.protocol === 'https:' ? ';Secure' : '');
      return true;
    } catch (e) { return false; }
  }
  function cookieGet(k) {
    try {
      var m = document.cookie.match(new RegExp('(^|; )' + k.replace(/\./g, '\\.') + '=([^;]*)'));
      return m ? decodeURIComponent(m[2]) : null;
    } catch (e) { return null; }
  }
  function cookieDel(k) { try { document.cookie = k + '=;path=/;max-age=0'; } catch (e) {} }

  var ST = {
    set: function (k, v) {
      var s = JSON.stringify(v), ok = false;
      try { localStorage.setItem(k, s); ok = true; } catch (e) {}
      try { sessionStorage.setItem(k, s); ok = true; } catch (e) {}
      if (cookieSet(k, s)) ok = true;
      MEM[k] = s;
      return ok;
    },
    get: function (k, d) {
      var s = null;
      try { s = localStorage.getItem(k); } catch (e) {}
      if (s === null || s === '') { try { s = sessionStorage.getItem(k); } catch (e) {} }
      if (s === null || s === '') { s = cookieGet(k); }
      if (s === null || s === '') { s = MEM[k] || null; }
      if (s === null) return d;
      try { return JSON.parse(s); } catch (e) { return d; }
    },
    del: function (k) {
      try { localStorage.removeItem(k); } catch (e) {}
      try { sessionStorage.removeItem(k); } catch (e) {}
      cookieDel(k);
      delete MEM[k];
    },
    works: function () {
      try { localStorage.setItem('__crmt', '1'); localStorage.removeItem('__crmt'); return 'local'; } catch (e) {}
      try { sessionStorage.setItem('__crmt', '1'); sessionStorage.removeItem('__crmt'); return 'session'; } catch (e) {}
      return cookieSet('__crmt', '1') ? 'cookie' : 'memory';
    }
  };

  function configured() { return !!CFG.endpoint; }
  function lsGet(k, d) { return ST.get(k, d); }
  function lsSet(k, v) { return ST.set(k, v); }
  function token() { return lsGet(CFG.tokenKey, null); }
  function user() { return lsGet(CFG.userKey, null); }

  function newId(prefix) {
    var rnd = (global.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    return prefix + '-' + rnd;
  }

  /* ---------- أخطاء مفهومة ---------- */
  function mkErr(code, extra) {
    var e = new Error(code);
    e.code = code;
    if (extra) e.detail = extra;
    return e;
  }
  function mapErr(err) {
    if (!err) return mkErr('server');
    if (err.code) return err;
    var n = err.name || '';
    if (n === 'AbortError') return mkErr('timeout', err.message);
    if (n === 'TypeError') return mkErr('blocked', err.message);
    return mkErr(String(err.message || 'server'));
  }
  function parseText(txt) {
    var d;
    try { d = JSON.parse(txt); } catch (e) { throw mkErr('bad_response'); }
    if (!d || d.ok === false) throw mkErr((d && d.error) || 'server');
    return d;
  }

  /* ---------- النقل: fetch → XHR → JSONP (للقراءة بس) ---------- */
  function callFetch(body) {
    var ctrl = (global.AbortController) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, CFG.timeoutMs) : null;
    return fetch(CFG.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      credentials: 'omit',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) { return r.text(); }).then(function (txt) {
      if (timer) clearTimeout(timer);
      return parseText(txt);
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function callXHR(body) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      try {
        x.open('POST', CFG.endpoint, true);
        x.setRequestHeader('Content-Type', 'text/plain;charset=utf-8');
      } catch (e) { reject(mkErr('blocked', e.message)); return; }
      x.timeout = CFG.timeoutMs;
      x.onload = function () {
        try { resolve(parseText(x.responseText)); }
        catch (e) { reject(mapErr(e)); }
      };
      x.onerror = function () { reject(mkErr('blocked', 'xhr')); };
      x.ontimeout = function () { reject(mkErr('timeout', 'xhr')); };
      x.onabort = function () { reject(mkErr('timeout', 'xhr')); };
      try { x.send(JSON.stringify(body)); } catch (e) { reject(mkErr('blocked', e.message)); }
    });
  }

  /* JSONP: للقراءة بس (مفيش أسرار في اللينك غير التوكن) */
  function callJSONP(body) {
    if (['pull', 'ping'].indexOf(body.op) < 0) return Promise.reject(mkErr('blocked', 'jsonp-unsupported'));
    return new Promise(function (resolve, reject) {
      var cb = 'crmcb_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6);
      var script = document.createElement('script');
      var timer = setTimeout(function () { cleanup(); reject(mkErr('timeout', 'jsonp')); }, CFG.timeoutMs);
      function cleanup() {
        clearTimeout(timer);
        try { delete global[cb]; } catch (e) { global[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      global[cb] = function (d) {
        cleanup();
        try {
          if (!d || d.ok === false) throw mkErr((d && d.error) || 'server');
          resolve(d);
        } catch (e) { reject(mapErr(e)); }
      };
      var q = [];
      Object.keys(body).forEach(function (k) {
        var v = body[k];
        q.push(encodeURIComponent(k) + '=' + encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v)));
      });
      q.push('callback=' + encodeURIComponent(cb));
      script.onerror = function () { cleanup(); reject(mkErr('blocked', 'jsonp')); };
      script.src = CFG.endpoint + '?' + q.join('&');
      document.head.appendChild(script);
    });
  }

  var lastTransport = 'none';

  /* طلب واحد للبوابة */
  function call(body) {
    if (!configured()) return Promise.reject(mkErr('not_configured'));
    return callFetch(body).then(function (d) { lastTransport = 'fetch'; return d; })
      .catch(function (e1) {
        var first = mapErr(e1);
        if (first.code === 'auth' || first.code === 'bad_credentials' || first.code === 'need_invite' || first.code === 'server' || first.code === 'bad_response') throw first;
        return callXHR(body).then(function (d) { lastTransport = 'xhr'; return d; })
          .catch(function (e2) {
            var second = mapErr(e2);
            return callJSONP(body).then(function (d) { lastTransport = 'jsonp'; return d; })
              .catch(function () { throw (second.code === 'timeout' ? second : first); });
          });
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
    ST.del(CFG.tokenKey);
    ST.del(CFG.userKey);
  }

  /* طابور الكتابة */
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

  function fullPull() {
    ST.del(CFG.cursorKey);
    return pull();
  }

  function pull() {
    if (!configured() || !token()) return Promise.resolve(null);
    var since = lsGet(CFG.cursorKey, '');
    return call({ op: 'pull', token: token(), since: since }).then(function (d) {
      if (d.cursor) lsSet(CFG.cursorKey, d.cursor);
      return d;
    });
  }

  function sync() {
    return flush().then(function () { return pull(); });
  }

  /* استيراد: قراءة شيت جوجل بلينك، ودفعة ليدز مرة واحدة */
  function callSheet(id, gid) {
    if (!token()) return Promise.reject(mkErr('auth'));
    return call({ op: 'import.sheet', token: token(), sheet_id: id, gid: gid || '' }).then(function (d) { return d.csv; });
  }
  function importBulk(batch, rows) {
    if (!token()) return Promise.reject(mkErr('auth'));
    return call({ op: 'import.bulk', token: token(), batch: batch, rows: rows });
  }

  function saveSnapshot(d) { ST.set(CFG.snapKey, { at: new Date().toISOString(), d: d }); }
  function lastSnapshot() { return lsGet(CFG.snapKey, null); }
  function pendingCount() { return queue().length; }

  /* تشخيص: بيقول إيه اللي شغال وإيه اللي لأ */
  function diag() {
    return {
      storage: ST.works,
      hasToken: !!token(),
      endpoint: !!CFG.endpoint,
      transport: lastTransport,
      online: (typeof navigator !== 'undefined') ? navigator.onLine : null,
      sw: !!(navigator.serviceWorker),
      ua: (typeof navigator !== 'undefined') ? navigator.userAgent : ''
    };
  }

  global.DB2 = {
    configure: function (endpoint) { CFG.endpoint = endpoint; },
    configured: configured,
    login: login, logout: logout, user: user, token: token,
    enqueue: enqueue, flush: flush, pull: pull, fullPull: fullPull, sync: sync,
    pendingCount: pendingCount, newId: newId,
    saveSnapshot: saveSnapshot, lastSnapshot: lastSnapshot,
    callSheet: callSheet, importBulk: importBulk,
    storageOK: function () { return ST.works(); },
    diag: diag
  };
})(window);
