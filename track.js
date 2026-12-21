/* ============================================================
   المستشار — مصدر الزيارة (من غير سيرفر)
   بيقرا utm_source أو الـreferrer أو المصدر اللي اتسجل قبل كده،
   ويخلي المصدر مع الزائر لحد حاسبة /qest/ ولحد رسالة الواتساب.
   كل حاجة في المتصفح: مفيش أي طلب لسيرفر ومفيش كوكيز.
   ============================================================ */
(function () {
  'use strict';
  var KEY = 'tc_src_v1';
  var TTL = 30 * 60 * 1000;   /* ٣٠ دقيقة: المصدر يفضل مع الزائر في نفس الجلسة */

  var ALIAS = {
    instagram: 'instagram', ig: 'instagram', insta: 'instagram', انستجرام: 'instagram', انستقرام: 'instagram',
    facebook: 'facebook', fb: 'facebook', meta: 'facebook', فيسبوك: 'facebook', فيس: 'facebook',
    tiktok: 'tiktok', tt: 'tiktok', تيكتوك: 'tiktok',
    youtube: 'youtube', yt: 'youtube', shorts: 'youtube', يوتيوب: 'youtube',
    whatsapp: 'whatsapp', wa: 'whatsapp', واتساب: 'whatsapp',
    google: 'google', telegram: 'telegram', snapchat: 'snapchat', twitter: 'x', x: 'x'
  };
  var LABEL = {
    instagram: 'انستجرام', facebook: 'فيسبوك', tiktok: 'تيك توك', youtube: 'يوتيوب',
    whatsapp: 'واتساب', google: 'جوجل', telegram: 'تليجرام', snapchat: 'سناب شات',
    x: 'إكس', referral: 'موقع تاني', direct: 'مباشر'
  };
  var HOSTS = [
    ['instagram.com', 'instagram'], ['cdninstagram.com', 'instagram'],
    ['facebook.com', 'facebook'], ['fb.com', 'facebook'], ['fb.me', 'facebook'], ['messenger.com', 'facebook'],
    ['tiktok.com', 'tiktok'], ['youtube.com', 'youtube'], ['youtu.be', 'youtube'],
    ['whatsapp.com', 'whatsapp'], ['wa.me', 'whatsapp'],
    ['google.', 'google'], ['t.me', 'telegram'], ['telegram.', 'telegram'],
    ['snapchat.com', 'snapchat'], ['twitter.com', 'x'], ['x.com', 'x'], ['t.co', 'x']
  ];

  function norm(v) {
    if (!v) return '';
    var s = String(v).trim().toLowerCase().replace(/^@/, '');
    if (ALIAS[s]) return ALIAS[s];
    if (/^[a-z0-9_-]{2,24}$/.test(s)) return s;
    return '';
  }
  function hostOf(ref) {
    if (!ref) return '';
    try { return new URL(ref).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; }
  }
  function platformOfHost(host) {
    if (!host) return '';
    for (var i = 0; i < HOSTS.length; i++) {
      var h = HOSTS[i][0];
      if (host === h || host.slice(-h.length) === h || host.indexOf(h) >= 0) return HOSTS[i][1];
    }
    return 'referral';
  }
  function load() {
    try {
      var raw = null;
      try { raw = localStorage.getItem(KEY); } catch (e) {}
      if (!raw) { try { raw = sessionStorage.getItem(KEY); } catch (e) {} }
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || !d.p || (Date.now() - (d.t || 0)) > TTL) return null;
      return d;
    } catch (e) { return null; }
  }
  function save(d) {
    var s = JSON.stringify(d);
    try { localStorage.setItem(KEY, s); } catch (e) {}
    try { sessionStorage.setItem(KEY, s); } catch (e) {}
  }
  function read() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { q = null; }
    var get = function (k) { return q ? (q.get(k) || '') : ''; };

    var code = get('c') || get('code');
    code = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10);

    var utm = norm(get('utm_source')) || norm(get('s')) || norm(get('src'));
    var host = hostOf(document.referrer);
    var selfHost = String(location.hostname || '').toLowerCase().replace(/^www\./, '');
    var sameOrigin = !!(host && selfHost && (host === selfHost || host.slice(-selfHost.length) === selfHost));
    var refPlat = sameOrigin ? '' : platformOfHost(host);

    var stored = load();
    var platform = utm || refPlat || (stored && stored.p) || '';

    var out = {
      p: platform || 'direct',
      label: LABEL[platform] || platform || LABEL.direct,
      c: code || (stored && stored.c) || '',
      ref: sameOrigin ? '' : host,
      utm: utm,
      sameOrigin: sameOrigin
    };
    if (utm || refPlat) save({ p: out.p, c: out.c, t: Date.now() });
    else if (!stored && out.c) save({ p: out.p, c: out.c, t: Date.now() });
    return out;
  }

  var src = read();

  window.TC = {
    source: src,
    /* نص قصير يتضاف لرسالة الواتساب: "من انستجرام — كود N1" */
    tag: function (sep) {
      var t = 'من ' + src.label;
      if (src.c) t += (sep || ' — ') + 'كود ' + src.c;
      return t;
    },
    /* يمرّر المصدر لأي لينك جوه نفس الموقع */
    carry: function (href) {
      try {
        var u = new URL(href, location.href);
        if (u.origin !== location.origin) return href;
        if (src.p && src.p !== 'direct') u.searchParams.set('s', src.p);
        if (src.c) u.searchParams.set('c', src.c);
        return u.pathname + u.search + u.hash;
      } catch (e) { return href; }
    }
  };
})();
