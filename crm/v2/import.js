/* ============================================================
   المستشار CRM v2 — استيراد الليدز
   ملف CSV أو Excel، أو شيت جوجل بلينك. مطابقة أعمدة، تنظيف أرقام،
   كشف تكرار (بيتعرض مش بيتشال لوحده)، معاينة، وبعدها تأكيد.
   ============================================================ */
(function (global) {
  'use strict';

  const MAP_KEY = 'crm2.importMap';

  const FIELDS = [
    { key: 'name', ar: 'الاسم', req: true },
    { key: 'mobile', ar: 'الموبايل', req: true },
    { key: 'area', ar: 'المنطقة' },
    { key: 'project', ar: 'المشروع' },
    { key: 'unit', ar: 'الوحدة' },
    { key: 'price', ar: 'السعر' },
    { key: 'campaign', ar: 'الحملة' },
    { key: 'source', ar: 'المصدر' },
    { key: 'nextFollow', ar: 'تاريخ المتابعة' }
  ];

  const GUESS = {
    name: ['اسم', 'الاسم', 'name', 'client', 'customer', 'full name', 'العميل'],
    mobile: ['موبايل', 'الموبايل', 'رقم', 'هاتف', 'تليفون', 'phone', 'mobile', 'number', 'whatsapp', 'واتس'],
    area: ['منطقة', 'المنطقة', 'area', 'location', 'منطقه'],
    project: ['مشروع', 'المشروع', 'project', 'compound', 'كمبوند'],
    unit: ['وحدة', 'الوحدة', 'unit', 'نوع'],
    price: ['سعر', 'السعر', 'price', 'budget', 'ميزانية', 'الميزانية'],
    campaign: ['حملة', 'الحملة', 'campaign', 'ad', 'ads', 'كامبين'],
    source: ['مصدر', 'المصدر', 'source', 'channel', 'from'],
    nextFollow: ['متابعة', 'المتابعة', 'follow', 'next', 'موعد', 'date']
  };

  const ST = {
    stage: 'idle', rows: [], headers: [], map: {}, source: '', fileName: '', report: null
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ---------- تنظيف الموبايل ---------- */
  function normPhone(raw) {
    let s = String(raw == null ? '' : raw).trim();
    s = s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    let d = s.replace(/\D+/g, '');
    if (!d) return '';
    if (d.indexOf('0020') === 0) d = d.slice(4);
    else if (d.indexOf('20') === 0 && d.length > 10) d = d.slice(2);
    if (d.length === 9 && d[0] === '1') d = '0' + d;
    if (d.length === 10 && d.indexOf('01') === 0) return d;
    if (d.length === 11 && d.indexOf('01') === 0) return d;
    return d;
  }
  function phoneOk(p) { return /^01[0-9]{9}$/.test(p); }

  /* ---------- قراءة CSV ---------- */
  function detectDelim(text) {
    const first = text.split(/\r?\n/)[0] || '';
    const counts = { ',': 0, ';': 0, '\t': 0 };
    for (const ch of first) if (counts[ch] !== undefined) counts[ch]++;
    let best = ',', n = -1;
    Object.keys(counts).forEach((k) => { if (counts[k] > n) { n = counts[k]; best = k; } });
    return best;
  }

  function parseCSV(text) {
    let t = text.replace(/^\uFEFF/, '');
    const d = detectDelim(t);
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) {
        if (c === '"') {
          if (t[i + 1] === '"') { cell += '"'; i++; }
          else q = false;
        } else cell += c;
        continue;
      }
      if (c === '"') { q = true; continue; }
      if (c === d) { row.push(cell); cell = ''; continue; }
      if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      if (c === '\r') continue;
      cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
  }

  /* ---------- قراءة XLSX (بدون مكتبات) ---------- */
  function unzipEntry(buf, name) {
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= 0 && i > u8.length - 66000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('zip'));
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const csize = dv.getUint32(off + 20, true);
      const nlen = dv.getUint16(off + 28, true);
      const elen = dv.getUint16(off + 30, true);
      const clen = dv.getUint16(off + 32, true);
      const lho = dv.getUint32(off + 42, true);
      const fname = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nlen));
      off += 46 + nlen + elen + clen;
      if (fname !== name) continue;
      const lmethod = dv.getUint16(lho + 8, true);
      const lnlen = dv.getUint16(lho + 26, true);
      const lelen = dv.getUint16(lho + 28, true);
      const dataStart = lho + 30 + lnlen + lelen;
      const data = u8.subarray(dataStart, dataStart + csize);
      if (lmethod === 0) return Promise.resolve(new TextDecoder().decode(data));
      if (!global.DecompressionStream) return Promise.reject(new Error('no-inflate'));
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([data]).stream().pipeThrough(ds);
      return new Response(stream).text();
    }
    return Promise.reject(new Error('not-found'));
  }

  function colToIndex(ref) {
    const m = String(ref).match(/^([A-Z]+)/);
    if (!m) return 0;
    let n = 0;
    for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function parseXLSX(buf) {
    return unzipEntry(buf, 'xl/sharedStrings.xml').catch(() => '')
      .then((shared) => {
        const strings = [];
        if (shared) {
          const doc = new DOMParser().parseFromString(shared, 'application/xml');
          Array.from(doc.getElementsByTagName('si')).forEach((si) => {
            strings.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent).join(''));
          });
        }
        return unzipEntry(buf, 'xl/worksheets/sheet1.xml').then((sheet) => {
          const doc = new DOMParser().parseFromString(sheet, 'application/xml');
          const rows = [];
          Array.from(doc.getElementsByTagName('row')).forEach((r) => {
            const cells = [];
            Array.from(r.getElementsByTagName('c')).forEach((c) => {
              const ref = c.getAttribute('r') || '';
              const t = c.getAttribute('t');
              const v = c.getElementsByTagName('v')[0];
              const isEl = c.getElementsByTagName('is')[0];
              let val = '';
              if (t === 's' && v) val = strings[Number(v.textContent)] || '';
              else if (t === 'inlineStr' && isEl) val = Array.from(isEl.getElementsByTagName('t')).map((x) => x.textContent).join('');
              else if (v) val = v.textContent;
              cells[colToIndex(ref)] = val;
            });
            rows.push(cells.map((x) => (x === undefined ? '' : x)));
          });
          return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
        });
      });
  }

  /* ---------- تاريخ ---------- */
  function parseDate(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' || /^\d{5}$/.test(String(v).trim())) {
      const n = Number(v);
      if (n > 20000 && n < 60000) {
        const ms = Math.round((n - 25569) * 86400 * 1000);
        return new Date(ms).toISOString();
      }
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 11, 0, 0).toISOString();
    m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (m) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      return new Date(y, Number(m[2]) - 1, Number(m[1]), 11, 0, 0).toISOString();
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? '' : d.toISOString();
  }

  /* ---------- المطابقة ---------- */
  function guessMap(headers) {
    const saved = (() => { try { return JSON.parse(localStorage.getItem(MAP_KEY) || 'null'); } catch (e) { return null; } })();
    const map = {};
    FIELDS.forEach((f) => {
      const idx = headers.findIndex((h) => {
        const low = String(h || '').toLowerCase().trim();
        return (GUESS[f.key] || []).some((g) => low.indexOf(g.toLowerCase()) >= 0);
      });
      map[f.key] = idx >= 0 ? idx : '';
    });
    if (saved) {
      FIELDS.forEach((f) => {
        const h = headers[map[f.key]];
        if (h && saved.byHeader && saved.byHeader[h] === f.key) return;
        if (saved[f.key] != null && saved[f.key] !== '' && !headers[saved[f.key]]) map[f.key] = saved[f.key];
      });
    }
    return map;
  }

  function saveMap(map, headers) {
    const byHeader = {};
    Object.keys(map).forEach((k) => { if (map[k] !== '' && headers[map[k]] != null) byHeader[headers[map[k]]] = k; });
    try { localStorage.setItem(MAP_KEY, JSON.stringify(Object.assign({ byHeader: byHeader }, map))); } catch (e) {}
  }

  function buildRows(rows, map) {
    const out = [];
    const seen = {};
    rows.slice(1).forEach((r, i) => {
      const get = (k) => (map[k] === '' || map[k] == null ? '' : String(r[map[k]] == null ? '' : r[map[k]]).trim());
      const name = get('name');
      const mobileRaw = get('mobile');
      const mobile = normPhone(mobileRaw);
      if (!name && !mobile) return;
      const rec = {
        rowNo: i + 2,
        name: name,
        mobile: mobile,
        mobileRaw: mobileRaw,
        area: get('area'),
        project: get('project'),
        unit: get('unit'),
        price: Number(String(get('price')).replace(/[^\d.]/g, '')) || '',
        campaign: get('campaign'),
        source: get('source'),
        nextFollow: parseDate(get('nextFollow')),
        problems: []
      };
      if (!rec.name) rec.problems.push('من غير اسم');
      if (!rec.mobile) rec.problems.push('من غير موبايل');
      else if (!phoneOk(rec.mobile)) rec.problems.push('رقم مش مصري (' + rec.mobileRaw + ')');
      const existing = (global.S && S.clients || []).find((c) => normPhone(c.phone) === rec.mobile && rec.mobile);
      if (existing) rec.dupInBase = existing;
      if (seen[rec.mobile]) rec.dupInFile = true;
      if (rec.mobile) seen[rec.mobile] = true;
      out.push(rec);
    });
    return out;
  }

  /* ---------- العرض ---------- */
  function open() {
    const panel = document.getElementById('panel');
    panel.innerHTML = '<h3>استيراد ليدز</h3>' +
      '<div class="field"><label>من ملف (CSV أو Excel)</label><input id="impFile" type="file" accept=".csv,.xlsx,text/csv"/></div>' +
      '<div class="field"><label>أو من شيت جوجل — الصق اللينك</label><input id="impSheet" placeholder="https://docs.google.com/spreadsheets/d/…"/></div>' +
      '<button class="btn" onclick="IMP.fromSheet()">هات بيانات الشيت</button>' +
      '<button class="btn ghost" onclick="closeSheet()">إلغاء</button>' +
      '<div class="note">الملف بيتقرا على جهازك، والأعمدة بتتطابق قبل أي حفظ.</div>' +
      '<div id="impErr"></div>';
    const f = document.getElementById('impFile');
    f.onchange = function () { IMP.fromFile(f.files[0]); };
    document.getElementById('sheet').classList.add('open');
  }

  function err(msg) {
    const el = document.getElementById('impErr');
    if (el) el.innerHTML = '<div class="lg-err">' + esc(msg) + '</div>';
    else alert(msg);
  }

  function fromFile(file) {
    if (!file) return;
    ST.fileName = file.name;
    const isXlsx = /\.xlsx$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = function () {
      try {
        if (isXlsx) {
          parseXLSX(reader.result).then((rows) => ready(rows)).catch((e) => err('مش قادر أقرا ملف الإكسل (' + e.message + ') — جرّب تصدّره CSV من إكسل.'));
        } else {
          const text = new TextDecoder('utf-8').decode(reader.result);
          ready(parseCSV(text));
        }
      } catch (e) { err('مش قادر أقرا الملف: ' + e.message); }
    };
    reader.readAsArrayBuffer(file);
  }

  function fromSheet() {
    const url = (document.getElementById('impSheet') || {}).value || '';
    const idm = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (!idm) { err('اللينك مش مفهوم — الصق لينك الشيت كامل.'); return; }
    const gidm = url.match(/[#&?]gid=(\d+)/);
    err('');
    const el = document.getElementById('impErr');
    if (el) el.innerHTML = '<div class="note">بيجيب الشيت…</div>';
    DB2.callSheet(idm[1], gidm ? gidm[1] : '').then((csv) => {
      ready(parseCSV(csv));
    }).catch((e) => err(sheetErr(e)));
  }

  function sheetErr(e) {
    const c = String((e && e.code) || (e && e.message) || '');
    if (c === 'sheet_private') return 'الشيت مش متاح للقراءة. لازم يبقى «أي شخص عنده اللينك» أو يتشارك مع ' + 'theconsultant.page@gmail.com';
    if (c === 'sheet_not_found') return 'مش لاقي الشيت — اتأكد من اللينك.';
    return 'مش قادر أجيب الشيت: ' + c;
  }

  function ready(rows) {
    if (!rows.length) { err('الملف فاضي أو مش مقروء.'); return; }
    ST.rows = rows;
    ST.headers = rows[0].map((h, i) => String(h || 'عمود ' + (i + 1)).trim());
    ST.map = guessMap(ST.headers);
    ST.stage = 'map';
    draw();
  }

  function draw() {
    const panel = document.getElementById('panel');
    if (ST.stage === 'map') {
      panel.innerHTML = '<h3>مطابقة الأعمدة</h3>' +
        '<div class="note" style="text-align:right;margin-bottom:10px">الملف: ' + esc(ST.fileName || 'شيت جوجل') + ' · ' + (ST.rows.length - 1) + ' صف</div>' +
        FIELDS.map((f) => '<div class="field"><label>' + f.ar + (f.req ? ' *' : '') + '</label><select data-f="' + f.key + '">' +
          '<option value="">— مش موجود —</option>' +
          ST.headers.map((h, i) => '<option value="' + i + '"' + (String(ST.map[f.key]) === String(i) ? ' selected' : '') + '>' + esc(h) + '</option>').join('') +
          '</select></div>').join('') +
        '<button class="btn" onclick="IMP.preview()">معاينة</button>' +
        '<button class="btn ghost" onclick="IMP.open()">رجوع</button>';
      panel.querySelectorAll('select[data-f]').forEach((s) => {
        s.onchange = function () { ST.map[s.dataset.f] = s.value === '' ? '' : Number(s.value); };
      });
      return;
    }

    if (ST.stage === 'preview') {
      const recs = ST.recs;
      const ok = recs.filter((r) => !r.problems.length && !r.dupInBase && !r.dupInFile);
      const dups = recs.filter((r) => r.dupInBase || r.dupInFile);
      const bad = recs.filter((r) => r.problems.length);
      panel.innerHTML = '<h3>معاينة قبل الحفظ</h3>' +
        '<div class="imp-sum">' +
          '<div class="imp-s ok"><b>' + ok.length + '</b><span>هيتضاف</span></div>' +
          '<div class="imp-s dup"><b>' + dups.length + '</b><span>مكرر</span></div>' +
          '<div class="imp-s bad"><b>' + bad.length + '</b><span>ناقص/غلط</span></div>' +
        '</div>' +
        (dups.length ? '<div class="sec"><h2>المكرر (مش هيتضاف)</h2><span class="c">' + dups.length + '</span></div>' +
          '<div class="imp-list">' + dups.slice(0, 12).map((r) => '<div class="imp-row"><span>' + esc(r.name || '—') + '</span><span class="ltr">' + esc(r.mobile || r.mobileRaw) + '</span><span>' + (r.dupInBase ? 'موجود في القاعدة' : 'مكرر في نفس الملف') + '</span></div>').join('') +
          (dups.length > 12 ? '<div class="note">و' + (dups.length - 12) + ' كمان</div>' : '') + '</div>' : '') +
        (bad.length ? '<div class="sec"><h2>ناقص أو غلط</h2><span class="c">' + bad.length + '</span></div>' +
          '<div class="imp-list">' + bad.slice(0, 12).map((r) => '<div class="imp-row"><span>' + esc(r.name || '—') + '</span><span class="ltr">' + esc(r.mobileRaw || '—') + '</span><span>' + esc(r.problems.join(' · ')) + '</span></div>').join('') + '</div>' : '') +
        '<div class="sec"><h2>أول صفوف هتتضاف</h2><span class="c">' + ok.length + '</span></div>' +
        '<div class="imp-list">' + ok.slice(0, 8).map((r) => '<div class="imp-row"><span>' + esc(r.name) + '</span><span class="ltr">' + esc(r.mobile) + '</span><span>' + esc([r.area, r.project, r.campaign].filter(Boolean).join(' · ') || '—') + '</span></div>').join('') + '</div>' +
        '<button class="btn" onclick="IMP.commit()"' + (ok.length ? '' : ' disabled') + '>أضف ' + ok.length + ' عميل</button>' +
        '<button class="btn ghost" onclick="IMP.backToMap()">رجوع للمطابقة</button>';
      return;
    }

    if (ST.stage === 'done') {
      const r = ST.report || {};
      panel.innerHTML = '<h3>تم الاستيراد</h3>' +
        '<div class="imp-sum">' +
          '<div class="imp-s ok"><b>' + (r.added || 0) + '</b><span>اتضاف</span></div>' +
          '<div class="imp-s dup"><b>' + (r.duplicates || 0) + '</b><span>مكرر</span></div>' +
          '<div class="imp-s bad"><b>' + (r.rejected || 0) + '</b><span>مرفوض</span></div>' +
        '</div>' +
        (r.reasons && r.reasons.length ? '<div class="sec"><h2>ليه اترفض</h2></div><div class="imp-list">' +
          r.reasons.slice(0, 15).map((x) => '<div class="imp-row"><span>' + esc(x.name || '—') + '</span><span class="ltr">' + esc(x.mobile || '') + '</span><span>' + esc(x.why) + '</span></div>').join('') + '</div>' : '') +
        '<button class="btn" onclick="closeSheet();render()">تمام</button>';
    }
  }

  function preview() {
    const missing = FIELDS.filter((f) => f.req && (ST.map[f.key] === '' || ST.map[f.key] == null));
    if (missing.length) { alert('لازم تحدد عمود: ' + missing.map((f) => f.ar).join(' و')); return; }
    saveMap(ST.map, ST.headers);
    ST.recs = buildRows(ST.rows, ST.map);
    if (!ST.recs.length) { alert('مفيش صفوف فيها اسم أو موبايل.'); return; }
    ST.stage = 'preview';
    draw();
  }

  function backToMap() { ST.stage = 'map'; draw(); }

  function commit() {
    const ok = ST.recs.filter((r) => !r.problems.length && !r.dupInBase && !r.dupInFile);
    const dups = ST.recs.filter((r) => r.dupInBase || r.dupInFile).length;
    const bad = ST.recs.filter((r) => r.problems.length);
    const batch = 'imp-' + Date.now().toString(36);
    const payload = ok.map((r) => ({
      name: r.name, mobile: r.mobile, area: r.area, project: r.project, unit: r.unit,
      price: r.price, campaign: r.campaign, source: r.source, next_follow_up: r.nextFollow
    }));
    const btn = document.querySelector('#panel .btn');
    if (btn) { btn.disabled = true; btn.textContent = 'بيضيف…'; }
    DB2.importBulk(batch, payload).then((res) => {
      ST.report = {
        added: (res.added || []).length,
        duplicates: dups + ((res.skipped || []).length),
        rejected: bad.length + ((res.rejected || []).length),
        reasons: bad.map((r) => ({ name: r.name, mobile: r.mobileRaw, why: r.problems.join(' · ') }))
          .concat((res.skipped || []).map((s) => ({ name: s.name || '', mobile: s.mobile || '', why: 'موجود عندنا بالفعل' })))
          .concat((res.rejected || []).map((s) => ({ name: s.name || '', mobile: s.mobile || '', why: s.why || 'مرفوض' })))
      };
      ST.stage = 'done';
      draw();
      DB2.pull().then((d) => { if (d) { S = hydrateMerge(d); } }).catch(() => {});
    }).catch((e) => {
      if (btn) { btn.disabled = false; btn.textContent = 'حاول تاني'; }
      alert('الاستيراد وقف: ' + ((e && e.code) || (e && e.message) || e));
    });
  }

  global.IMP = { open: open, fromFile: fromFile, fromSheet: fromSheet, preview: preview, commit: commit, backToMap: backToMap, normPhone: normPhone, parseCSV: parseCSV, buildRows: buildRows, ST: ST };
})(window);
