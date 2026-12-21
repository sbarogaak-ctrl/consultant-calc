/* ============================================================
   المستشار CRM v2 — إشعارات المتصفح
   إشعار واحد لكل عميل لكل مهلة، وملخص لو أكتر من ٣ مع بعض.
   بيشتغل والتاب مفتوح، ولو التطبيق متثبت على الهوم سكرين
   بيروح لمركز الإشعارات في الموبايل.
   ============================================================ */
(function (global) {
  'use strict';

  var SEEN_KEY = 'crm2.notified';
  var MAX_EACH = 3;
  var ICON = './assets/logo-192.png';

  function supported() { return typeof Notification !== 'undefined'; }
  function permission() { return supported() ? Notification.permission : 'unsupported'; }

  function seen() {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}'); } catch (e) { return {}; }
  }
  function saveSeen(s) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch (e) {} }
  function prune(s) {
    var cut = Date.now() - 7 * 864e5;
    Object.keys(s).forEach(function (k) { if (!(s[k] > cut)) delete s[k]; });
    return s;
  }
  function keyOf(n) { return [n.kind, n.client_id, n.when || ''].join('|'); }

  function lateText(min) {
    min = Number(min || 0);
    if (!min) return '';
    var h = Math.floor(min / 60), m = min % 60;
    if (h && m) return h + ' ساعة و' + m + ' دقيقة عمل';
    if (h) return h + ' ساعة عمل';
    return m + ' دقيقة عمل';
  }
  function timeText(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleString('ar-EG-u-nu-latn', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function clientOf(id, clients) {
    var list = clients || (global.S && S.clients) || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function bodyOf(n, clients) {
    var c = clientOf(n.client_id, clients);
    var proj = (c && (c.project || c.area)) || 'بدون مشروع';
    var bits = [proj];
    if (n.kind === 'today') bits.push('مستحق النهاردة ' + timeText(n.when));
    else if (n.kind === 'late' || n.kind === 'pull') bits.push('متأخر ' + (lateText(n.late_min) || 'عن المهلة') + ' · من ' + timeText(n.when));
    else bits.push('من غير متابعة محددة');
    return bits.join(' · ');
  }
  function titleOf(n) {
    if (n.kind === 'today') return 'مستحق النهاردة: ' + n.name;
    if (n.kind === 'nofollow') return 'من غير متابعة: ' + n.name;
    return 'عدّى المهلة: ' + n.name;
  }

  function swReg() {
    if (!navigator.serviceWorker) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration('./').then(function (r) { return r || null; }).catch(function () { return null; });
  }

  function show(title, body, tag, url) {
    var opts = {
      body: body, tag: tag || 'crm', renotify: false, dir: 'rtl', lang: 'ar',
      icon: ICON, badge: ICON, data: { url: url || './' }
    };
    return swReg().then(function (reg) {
      if (reg && reg.showNotification) {
        return reg.showNotification(title, opts).then(function () { return 'sw'; });
      }
      try { new Notification(title, opts); return 'page'; } catch (e) { return 'failed'; }
    }).catch(function () {
      try { new Notification(title, opts); return 'page'; } catch (e) { return 'failed'; }
    });
  }

  function toast(title, body) {
    var el = document.getElementById('ntoast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ntoast';
      document.body.appendChild(el);
    }
    el.className = 'ntoast';
    el.innerHTML = '<div class="nt-i">🔔</div><div class="nt-x"><div class="nt-t">' + title + '</div><div class="nt-b">' + body + '</div></div>';
    void el.offsetWidth;
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, 7000);
  }

  /* بيتنادى بعد كل تحديث بيانات */
  function check(list, clients) {
    if (permission() !== 'granted') return Promise.resolve({ skipped: permission() });
    var s = prune(seen());
    var fresh = (list || []).filter(function (n) {
      return ['late', 'pull', 'today'].indexOf(n.kind) >= 0 && !s[keyOf(n)];
    });
    if (!fresh.length) return Promise.resolve({ sent: 0 });
    var jobs = [];
    if (fresh.length > MAX_EACH) {
      var names = fresh.slice(0, 4).map(function (n) { return n.name; }).join('، ');
      var t = fresh.length + ' عملاء محتاجين متابعة';
      var b = 'منهم ' + fresh.filter(function (n) { return n.kind === 'late' || n.kind === 'pull'; }).length +
        ' عدّوا المهلة: ' + names + (fresh.length > 4 ? ' وغيرهم' : '');
      fresh.forEach(function (n) { s[keyOf(n)] = Date.now(); });
      saveSeen(s);
      toast(t, b);
      jobs.push(show(t, b, 'crm-summary', './'));
    } else {
      fresh.slice(0, MAX_EACH).forEach(function (n) {
        var t = titleOf(n);
        var b = bodyOf(n, clients);
        s[keyOf(n)] = Date.now();
        toast(t, b);
        jobs.push(show(t, b, keyOf(n), './?c=' + encodeURIComponent(n.client_id)));
      });
      saveSeen(s);
    }
    return Promise.all(jobs).then(function (r) { return { sent: r.length, how: r }; });
  }

  function request() {
    if (!supported()) return Promise.resolve('unsupported');
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    try {
      return Notification.requestPermission().then(function (p) { return p; });
    } catch (e) {
      return Promise.resolve('denied');
    }
  }

  global.NOTIFY = {
    supported: supported, permission: permission, request: request,
    check: check, show: show, toast: toast, bodyOf: bodyOf, titleOf: titleOf, lateText: lateText
  };
})(window);
