/* ============================================================
   المستشار CRM v2 — تصدير PDF من غير أي مكتبة خارجية
   بنرسم التقرير على canvas (العربي بيتشكّل صح في المتصفح)،
   بعدها بنلف الصفحات في ملف PDF حقيقي (JPEG لكل صفحة).
   ============================================================ */
(function (global) {
  'use strict';

  var A4 = { w: 595.28, h: 841.89 };          // نقاط
  var SCALE = 2;                               // دقة الرسم
  var M = 28;                                  // هامش بالنقاط

  /* ---------- بناء ملف PDF من صور JPEG ---------- */
  function base64ToBytes(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function strBytes(s) {
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }

  /* pages: [{b64, w, h}] — المقاسات بالنقاط */
  function buildPDF(pages) {
    var parts = [];
    var offsets = [];
    var size = 0;
    function push(bytes) { parts.push(bytes); size += bytes.length; }
    function pushStr(s) { push(strBytes(s)); }
    function obj(n, body) { offsets[n] = size; pushStr(n + ' 0 obj\n' + body + '\nendobj\n'); }

    var n = pages.length;
    var firstPage = 3;
    var objCount = 2 + n * 3;

    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

    var kids = [];
    for (var i = 0; i < n; i++) kids.push((firstPage + i * 3) + ' 0 R');

    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Count ' + n + ' /Kids [' + kids.join(' ') + '] >>');

    for (var p = 0; p < n; p++) {
      var pageNo = firstPage + p * 3;
      var contentNo = pageNo + 1;
      var imageNo = pageNo + 2;
      var pg = pages[p];
      obj(pageNo, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + A4.w.toFixed(2) + ' ' + A4.h.toFixed(2) +
        '] /Resources << /XObject << /Im0 ' + imageNo + ' 0 R >> >> /Contents ' + contentNo + ' 0 R >>');

      var stream = 'q\n' + A4.w.toFixed(2) + ' 0 0 ' + A4.h.toFixed(2) + ' 0 0 cm\n/Im0 Do\nQ\n';
      obj(contentNo, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');

      offsets[imageNo] = size;
      pushStr(imageNo + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pg.w + ' /Height ' + pg.h +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pg.bytes.length + ' >>\nstream\n');
      push(pg.bytes);
      pushStr('\nendstream\nendobj\n');
    }

    var xrefAt = size;
    var xref = 'xref\n0 ' + (objCount + 1) + '\n0000000000 65535 f \n';
    for (var o = 1; o <= objCount; o++) {
      xref += ('0000000000' + (offsets[o] || 0)).slice(-10) + ' 00000 n \n';
    }
    pushStr(xref);
    pushStr('trailer\n<< /Size ' + (objCount + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n');

    var total = 0;
    parts.forEach(function (b) { total += b.length; });
    var out = new Uint8Array(total);
    var at = 0;
    parts.forEach(function (b) { out.set(b, at); at += b.length; });
    return new Blob([out], { type: 'application/pdf' });
  }

  /* ---------- رسم الصفحات ---------- */
  function newPage() {
    var cv = document.createElement('canvas');
    cv.width = Math.round(A4.w * SCALE);
    cv.height = Math.round(A4.h * SCALE);
    var ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4.w, A4.h);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    return { cv: cv, ctx: ctx, y: M };
  }

  function font(ctx, size, weight) {
    ctx.font = (weight || '400') + ' ' + size + 'px "Segoe UI", Tahoma, "Noto Naskh Arabic", Arial, sans-serif';
  }

  function header(ctx, title, subtitle) {
    var h = 62;
    ctx.fillStyle = '#0A1621';
    ctx.fillRect(0, 0, A4.w, h);
    ctx.fillStyle = '#C9A469';
    ctx.fillRect(0, h - 3, A4.w, 3);
    ctx.direction = 'rtl'; ctx.textAlign = 'right';
    ctx.fillStyle = '#FBF6EC';
    font(ctx, 17, '700');
    ctx.fillText(title, A4.w - M, 30);
    ctx.fillStyle = 'rgba(251,246,236,.72)';
    font(ctx, 9.5, '400');
    ctx.fillText(subtitle, A4.w - M, 47);
    return h + 18;
  }

  function sectionTitle(ctx, text, y) {
    ctx.direction = 'rtl'; ctx.textAlign = 'right';
    ctx.fillStyle = '#0A1621';
    font(ctx, 11.5, '700');
    ctx.fillText(text, A4.w - M, y);
    ctx.strokeStyle = '#C9A469'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(M, y + 5); ctx.lineTo(A4.w - M, y + 5); ctx.stroke();
    return y + 18;
  }

  function row(ctx, label, value, sub, y) {
    var rowH = sub ? 34 : 24;
    ctx.direction = 'rtl'; ctx.textAlign = 'right';
    ctx.fillStyle = '#111c26';
    font(ctx, 10.5, '600');
    ctx.fillText(String(label), A4.w - M, y + 12);
    if (sub) {
      ctx.fillStyle = '#5b6772';
      font(ctx, 8.5, '400');
      ctx.fillText(String(sub), A4.w - M, y + 25);
    }
    ctx.direction = 'ltr'; ctx.textAlign = 'left';
    ctx.fillStyle = '#8a6a2f';
    font(ctx, 11.5, '700');
    ctx.fillText(String(value), M, y + 13);
    ctx.strokeStyle = '#e7e2d6'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(M, y + rowH - 4); ctx.lineTo(A4.w - M, y + rowH - 4); ctx.stroke();
    return y + rowH + 2;
  }

  /* sections: [{title, rows:[{label, value, sub}]}] */
  function render(title, subtitle, sections) {
    var pages = [];
    var page = newPage();
    page.y = header(page.ctx, title, subtitle);

    sections.forEach(function (sec) {
      if (page.y > A4.h - M - 60) { pages.push(page); page = newPage(); }
      page.y = sectionTitle(page.ctx, sec.title, page.y);
      sec.rows.forEach(function (r) {
        var need = r.sub ? 36 : 26;
        if (page.y + need > A4.h - M - 16) { pages.push(page); page = newPage(); page.y = M; }
        page.y = row(page.ctx, r.label, r.value, r.sub, page.y);
      });
      page.y += 8;
    });
    pages.push(page);

    var imgs = pages.map(function (p) {
      var url = p.cv.toDataURL('image/jpeg', 0.92);
      return { b64: url.split(',')[1], w: p.cv.width, h: p.cv.height, bytes: base64ToBytes(url.split(',')[1]) };
    });
    return buildPDF(imgs);
  }

  /* يقرا الأقسام من الشاشة نفسها — نفس اللي المستخدم شايفه */
  function collect(rootId) {
    var root = document.getElementById(rootId);
    if (!root) return [];
    var out = [];
    var nodes = root.querySelectorAll('.sec, .list');
    var cur = null;
    Array.prototype.forEach.call(root.children, function (child) {
      var sec = child.classList && child.classList.contains('sec') ? child : null;
      if (sec) {
        var t = sec.querySelector('h2');
        cur = { title: t ? t.textContent.trim() : '', rows: [] };
        out.push(cur);
        return;
      }
      if (child.classList && child.classList.contains('list') && cur) {
        Array.prototype.forEach.call(child.querySelectorAll('.row'), function (r) {
          var nm = r.querySelector('.nm');
          var meta = r.querySelector('.meta');
          var val = r.querySelector('.rep-n');
          cur.rows.push({
            label: nm ? nm.textContent.trim() : '',
            value: val ? val.textContent.trim() : '',
            sub: meta ? meta.textContent.replace(/\s+/g, ' ').trim() : ''
          });
        });
      }
    });
    return out.filter(function (s) { return s.rows.length; });
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); }, 1000);
  }

  global.PDFX = { render: render, collect: collect, download: download, build: buildPDF };
})(window);
