/* ============================================================
   المستشار — حاسبة العقار
   vanilla JS · no dependencies · offline PWA
   ============================================================ */
(function () {
  'use strict';

  const BUILD = 'calc-v12-2';

  /* ---------------------------------------------------------
     1. helpers
     --------------------------------------------------------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const AR_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

  function num(v) {
    if (typeof v === 'number') return v;
    if (!v) return NaN;
    const s = String(v)
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776))
      .replace(/[٬،,\s_]/g, '')
      .replace(/٫/g, '.')
      .replace(/[^\d.-]/g, '');
    if (s === '' || s === '-' || s === '.' || s === '-.') return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  const money = n => (Number.isFinite(n) ? nf0.format(Math.round(n)) : '—');
  const egp = n => (Number.isFinite(n) ? money(n) + ' ج.م' : '—');
  const sqm = n => (Number.isFinite(n) ? nf2.format(n) + ' م²' : '—');
  const pct = (x, d = 1) => (Number.isFinite(x) ? (x * 100).toFixed(d).replace(/\.0+$/, '') + '%' : '—');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function parseDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v || '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function addMonths(date, m) {
    const y = date.getFullYear(), mo = date.getMonth(), d = date.getDate();
    const first = new Date(y, mo + m, 1, 12, 0, 0, 0);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    first.setDate(Math.min(d, last));
    return first;
  }
  const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fmtDate = d => (d ? `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}` : '—');
  const fmtDateShort = d => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '—');

  /* ---------------------------------------------------------
     2. storage
     --------------------------------------------------------- */
  const KEY = 'cc.v5.';
  function load(k, fallback) {
    try {
      const raw = localStorage.getItem(KEY + k);
      if (raw) return JSON.parse(raw);
      const legacy = localStorage.getItem('calc.' + k.replace('bench', 'benchmark').replace('.v5', '.v4'));
      if (legacy) return JSON.parse(legacy);
    } catch (e) { /* ignore */ }
    return fallback;
  }
  let saveTimer = null;
  function save(k, v) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* ignore */ }
    }, 180);
  }

  /* ---------------------------------------------------------
     3. the maths
     --------------------------------------------------------- */
  const DEFAULT_PLAN = {
    id: 'current', name: '', price: '', size: '', netSize: '',
    downMode: 'percent', down: '', years: '', freq: 'monthly',
    useInterest: false, useEsc: false,
    interestPct: '0', escalationPct: '0', balloon: '0',
    maintenancePct: '', clubFee: '0', otherFees: '0',
    contractDate: isoDate(new Date()), firstDate: isoDate(addMonths(new Date(), 1)),
    deliveryDate: isoDate(addMonths(new Date(), 18))
  };
  const DEFAULT_INV = { rent: '180000', rentGrowth: '10', growth: '10', exitYear: '5', vacancyMonths: '1', annualCosts: '12000', usePlan: true };
  const DEFAULT_RESALE = { name: '', asking: '', developer: '', area: '', feePct: '2', paidDown: '', remCount: '', remAmount: '' };

  const perYearOf = freq => (freq === 'monthly' ? 12 : 4);
  const freqLabel = freq => (freq === 'monthly' ? 'شهري' : 'ربع سنوي');

  // escalated target payment for instalment #i (unrounded, used by the solver)
  function targetAmount(base, esc, i, perYear) {
    return base * Math.pow(1 + esc, Math.floor((i - 1) / perYear));
  }
  // same, rounded to the pound, used for the printed schedule
  function escalated(base, esc, i, perYear) {
    return Math.round(targetAmount(base, esc, i, perYear));
  }

  // build the instalment schedule from a first-instalment amount
  function schedule(cfg, first) {
    const stepMonths = 12 / cfg.perYear;
    const rows = [];
    let balance = cfg.financed;
    for (let i = 1; i <= cfg.n; i++) {
      const target = escalated(first, cfg.escalation, i, cfg.perYear);
      const interest = cfg.periodicRate === 0 ? 0 : balance * cfg.periodicRate;
      const amount = i === cfg.n ? Math.round(balance + interest) : target;
      balance = balance + interest - amount;
      rows.push({
        index: i, date: addMonths(cfg.first, (i - 1) * stepMonths),
        amount, interest: Math.round(interest), balance: Math.max(0, Math.round(balance)), kind: 'instalment'
      });
      if (balance < -0.5) balance = 0;
    }
    return rows;
  }

  // solve the first instalment so the schedule closes exactly at zero
  function solveFirst(cfg) {
    const remain = first => {
      let b = cfg.financed;
      for (let i = 1; i < cfg.n; i++) b = b + b * cfg.periodicRate - targetAmount(first, cfg.escalation, i, cfg.perYear);
      return b + b * cfg.periodicRate - targetAmount(first, cfg.escalation, cfg.n, cfg.perYear);
    };
    let lo = 0, hi = cfg.financed;
    if (remain(lo) <= 0) return 0;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      if (remain(mid) > 0) lo = mid; else hi = mid;
    }
    return Math.round((lo + hi) / 2);
  }

  function balanceAt(cfg, rows, date) {
    let b = cfg.financed;
    for (const r of rows) if (r.kind === 'instalment' && r.date < date) b = r.balance;
    return Math.max(0, b);
  }

  function planCalc(p) {
    const errors = [];
    const priceRaw = num(p.price);
    const price = Number.isFinite(priceRaw) && priceRaw > 0 ? Math.round(priceRaw) : 0;
    if (price <= 0) errors.push('اكتب سعر الوحدة بالجنيه.');

    const sizeRaw = num(p.size), netRaw = num(p.netSize);
    const size = Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : null;
    const netSize = Number.isFinite(netRaw) && netRaw > 0 ? netRaw : null;
    if (size && netSize && netSize > size) errors.push('المساحة الصافية أكبر من الإجمالي، راجع الأرقام.');

    const downRaw = num(p.down);
    const down = p.downMode === 'percent'
      ? (Number.isFinite(downRaw) ? Math.round(price * downRaw / 100) : 0)
      : (Number.isFinite(downRaw) ? Math.round(downRaw) : 0);
    if (!Number.isFinite(downRaw) || downRaw < 0) errors.push('اكتب المقدم.');
    if (down > price && price > 0) errors.push('المقدم أكبر من سعر الوحدة.');

    const yearsRaw = num(p.years);
    const years = Number.isFinite(yearsRaw) && yearsRaw > 0 ? yearsRaw : 0;
    if (years <= 0) errors.push('اكتب مدة التقسيط بالسنوات.');
    const perYear = perYearOf(p.freq);
    const n = Math.round(years * perYear);
    if (years > 0 && n < 1) errors.push('المدة قصيرة جدًا على القسط اللي اخترته.');

    const ratePct = p.useInterest ? Math.max(0, Number.isFinite(num(p.interestPct)) ? num(p.interestPct) : 0) : 0;
    const escPct = p.useEsc && Number.isFinite(num(p.escalationPct)) ? num(p.escalationPct) : 0;
    if (escPct <= -100) errors.push('نسبة الزيادة السنوية لازم تكون أكبر من -100%.');

    const balloonRaw = num(p.balloon);
    const balloon = Number.isFinite(balloonRaw) && balloonRaw > 0 ? Math.round(balloonRaw) : 0;
    const maintPct = Number.isFinite(num(p.maintenancePct)) ? Math.max(0, num(p.maintenancePct)) : 0;
    const maintenance = Math.round(price * maintPct / 100);
    const club = Number.isFinite(num(p.clubFee)) ? Math.max(0, Math.round(num(p.clubFee))) : 0;
    const other = Number.isFinite(num(p.otherFees)) ? Math.max(0, Math.round(num(p.otherFees))) : 0;
    const fees = maintenance + club + other;
    const financed = price - down - balloon;
    if (price > 0 && financed <= 0) errors.push('المقدم ودفعة التسليم بيغطّوا السعر كله، فمفيش مبلغ للتقسيط.');

    const contractDate = parseDate(p.contractDate);
    const firstDate = parseDate(p.firstDate);
    const deliveryDate = parseDate(p.deliveryDate);
    if (!firstDate) errors.push('اكتب تاريخ أول قسط.');
    if (!contractDate) errors.push('اكتب تاريخ التعاقد.');

    const R = {
      ok: false, errors, price, size, netSize, down,
      downPct: price > 0 ? down / price : 0,
      maintenance, club, other, fees,
      effectivePrice: price + fees,
      balloon, financed, n, perYear, stepMonths: 12 / perYear, years,
      interestPct: ratePct, escalationPct: escPct, periodicRate: ratePct / 100 / perYear,
      instalment: 0, lastInstalment: 0, maxInstalment: 0,
      totalInstalments: 0, interestTotal: 0, totalPaid: 0, monthlyEquivalent: 0,
      paidBeforeDelivery: 0, pctBeforeDelivery: 0, remainingAfterDelivery: 0,
      deliveryDate, firstDate, contractDate, lastDate: null,
      pricePerM2Gross: size ? price / size : null,
      pricePerM2Net: netSize ? price / netSize : null,
      effectivePerM2Net: netSize ? (price + fees) / netSize : null,
      loadingPct: size && netSize ? (size - netSize) / size : null,
      rows: []
    };
    if (errors.length || !firstDate) return R;

    const cfg = { financed, n, perYear, periodicRate: ratePct / 100 / perYear, escalation: escPct / 100, first: firstDate };
    const first = solveFirst(cfg);
    const rows = schedule(cfg, first);
    const totalInst = rows.reduce((a, r) => a + r.amount, 0);
    const lastRow = rows[rows.length - 1];
    const all = [{ index: 0, date: contractDate || firstDate, amount: down, interest: 0, balance: Math.max(0, price - down - balloon), kind: 'down' }, ...rows];
    if (balloon > 0) all.push({ index: n + 1, date: deliveryDate || lastRow.date, amount: balloon, interest: 0, balance: 0, kind: 'balloon' });

    const totalPaid = down + totalInst + balloon;
    const months = years * 12;
    const dl = deliveryDate || null;
    const paidBefore = dl ? all.filter(r => r.date <= dl).reduce((a, r) => a + r.amount, 0) : 0;

    return Object.assign(R, {
      ok: true, errors: [],
      instalment: first,
      lastInstalment: lastRow.amount,
      maxInstalment: Math.max(...rows.map(r => r.amount)),
      totalInstalments: totalInst,
      interestTotal: totalInst + balloon - financed,
      totalPaid,
      monthlyEquivalent: months > 0 ? totalInst / months : 0,
      paidBeforeDelivery: paidBefore,
      pctBeforeDelivery: totalPaid > 0 ? paidBefore / totalPaid : 0,
      remainingAfterDelivery: totalPaid - paidBefore,
      lastDate: lastRow.date,
      rows: all
    });
  }

  function unitCalc(price, fees, sizeStr, netStr) {
    const g = num(sizeStr), nt = num(netStr);
    const gross = Number.isFinite(g) && g > 0 ? g : null;
    const net = Number.isFinite(nt) && nt > 0 ? nt : null;
    return {
      gross, net,
      loadingPct: gross && net && net <= gross ? (gross - net) / gross : null,
      netAreaRatio: gross && net && net <= gross ? net / gross : null,
      pricePerM2Gross: gross && price > 0 ? price / gross : null,
      pricePerM2Net: net && price > 0 ? price / net : null,
      effectivePerM2Net: net && price > 0 ? (price + fees) / net : null
    };
  }

  const LTR = v => `<span class="ltr">${v}</span>`;

  const LOAD_REF = {
    residential: { label: 'سكني', avg: 22, min: 18, max: 25 },
    commercial: { label: 'تجاري', avg: 32, min: 30, max: 35 },
    admin: { label: 'إداري', avg: 32, min: 30, max: 35 }
  };

  function benchCompare(unitValue, refStr) {
    const r = num(refStr);
    const ref = Number.isFinite(r) && r > 0 ? r : null;
    if (!ref || !unitValue) return { reference: ref, unit: unitValue, diff: null, diffPct: null, verdict: 'unknown' };
    const diff = unitValue - ref;
    const diffPct = diff / ref;
    return { reference: ref, unit: unitValue, diff, diffPct, verdict: Math.abs(diffPct) < 0.005 ? 'level' : diff > 0 ? 'above' : 'below' };
  }

  function npv(rate, flows) {
    return flows.reduce((a, f, i) => a + f / Math.pow(1 + rate, i), 0);
  }
  function irr(flows) {
    if (flows.length < 2) return null;
    if (!flows.some(f => f > 0) || !flows.some(f => f < 0)) return null;
    let lo = -0.9999, hi = 5;
    let flo = npv(lo, flows), fhi = npv(hi, flows);
    if (flo * fhi > 0) return null;
    for (let i = 0; i < 300; i++) {
      const mid = (lo + hi) / 2;
      const fm = npv(mid, flows);
      if (Math.abs(fm) < 0.01) return mid;
      if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }

  function invCalc(inv, plan) {
    const errors = [];
    const price = plan.price;
    if (price <= 0) errors.push('سعر الوحدة جاي من صفحة خطة الدفع، اكتبه هناك الأول.');
    const rentRaw = num(inv.rent);
    const rent = Number.isFinite(rentRaw) && rentRaw > 0 ? rentRaw : 0;
    if (rent <= 0) errors.push('اكتب الإيجار السنوي المتوقع.');
    const vacRaw = num(inv.vacancyMonths);
    const vacancy = Number.isFinite(vacRaw) ? clamp(vacRaw, 0, 12) : 0;
    const costsRaw = num(inv.annualCosts);
    const costs = Number.isFinite(costsRaw) && costsRaw > 0 ? costsRaw : 0;
    const growth = Number.isFinite(num(inv.growth)) ? num(inv.growth) / 100 : 0;
    const rgRaw = num(inv.rentGrowth);
    const rentGrowth = (Number.isFinite(rgRaw) ? clamp(rgRaw, 0, 50) : 10) / 100;
    const exitRaw = num(inv.exitYear);
    const exitYear = Number.isFinite(exitRaw) && exitRaw >= 1 ? Math.round(exitRaw) : 0;
    if (exitYear <= 0) errors.push('اكتب سنة الخروج.');

    const netRent = rent * (1 - vacancy / 12) - costs;
    const cashIn = inv.usePlan ? plan.down + plan.fees : price + plan.fees;
    const R = {
      ok: false, errors, price, fees: plan.fees, cashIn, rent, vacancy, costs, netRent, rentGrowth,
      grossYield: price > 0 ? rent / price : NaN,
      netYield: price > 0 ? netRent / price : NaN,
      capRate: price + plan.fees > 0 ? netRent / (price + plan.fees) : NaN,
      grm: rent > 0 ? price / rent : NaN,
      roe: null, roi: null, irr: null, exitYear,
      totalNetRent: 0, totalCash: cashIn, saleValue: 0, remainingAtExit: 0, netProceeds: 0, profit: 0, flows: []
    };
    if (errors.length) return R;

    const start = plan.firstDate || new Date();
    const rows = inv.usePlan ? plan.rows : [];
    const flows = [-cashIn];
    let totalRent = 0, totalInst = 0, totalBalloon = 0;
    const yearly = [];
    let lastYearNetRent = netRent;
    for (let y = 1; y <= exitYear; y++) {
      const from = addMonths(start, (y - 1) * 12);
      const to = addMonths(start, y * 12);
      const inst = rows.filter(r => r.kind === 'instalment' && r.date >= from && r.date < to).reduce((a, r) => a + r.amount, 0);
      const ball = rows.filter(r => r.kind === 'balloon' && r.date >= from && r.date < to).reduce((a, r) => a + r.amount, 0);
      const grossY = rent * Math.pow(1 + rentGrowth, y - 1);
      const netRentY = grossY * (1 - vacancy / 12) - costs;
      lastYearNetRent = netRentY;
      totalRent += netRentY; totalInst += inst; totalBalloon += ball;
      const net = netRentY - inst - ball;
      yearly.push({ year: y, rent: netRentY, grossRent: grossY, inst, ball, proceeds: 0, net });
      flows.push(net);
    }
    const saleValue = price * Math.pow(1 + growth, exitYear);
    const exitDate = addMonths(start, exitYear * 12);
    const remaining = inv.usePlan ? balanceAt({ financed: plan.financed }, rows, exitDate) : 0;
    const proceeds = saleValue - remaining;
    yearly[yearly.length - 1].proceeds = proceeds;
    yearly[yearly.length - 1].net += proceeds;
    flows[flows.length - 1] += proceeds;

    const totalCash = cashIn + totalInst + totalBalloon;
    const profit = totalRent + proceeds - totalCash;
    return Object.assign(R, {
      ok: true, errors: [],
      roe: cashIn > 0 ? netRent / cashIn : null,
      roi: totalCash > 0 ? profit / totalCash : null,
      irr: irr(flows),
      totalNetRent: totalRent, totalCash, saleValue, remainingAtExit: remaining, netProceeds: proceeds, profit, flows: yearly,
      lastYearNetRent, yieldLastYear: price > 0 ? lastYearNetRent / price : NaN
    });
  }

  /* ---- resale ---- */
  const RESALE_BANDS = [
    { max: 0.05, key: 'good', title: 'سعر ممتاز', text: 'الأوفر برايس في النطاق الصحي. لو الوحدة مسجلة وتستلم دلوقتي، دي صفقة كويسة للمشتري.' },
    { max: 0.12, key: 'ok', title: 'سعر كويس', text: 'فرق معقول فوق سعر المطور. اطلب من البايع يوضح الفرق في إيه: تشطيب، دور، إطلالة، ولا مجرد سعر.' },
    { max: 0.18, key: 'warn', title: 'مقبول بشرط', text: 'ينفع بس بشرط إن الوحدة مسجلة والتسليم فوري. غير كده المشتري بياخد مخاطرة أكبر من اللي بيدفعه.' },
    { max: 0.20, key: 'warn', title: 'مرتفع', text: 'قرب من الحد الأعلى. راجع سعر المطور لنفس الوحدة قبل ما تكمل، الفرق كبير على الأغلب.' },
    { max: Infinity, key: 'bad', title: 'تحذير', text: 'الفرق فوق ٢٠٪. اسأل البايع ليه السعر أعلى من المطور قبل أي كلام تاني.' }
  ];

  function resaleCalc(r) {
    const asking = Math.max(0, Math.round(num(r.asking) || 0));
    const developer = Math.max(0, Math.round(num(r.developer) || 0));
    const area = Number.isFinite(num(r.area)) && num(r.area) > 0 ? num(r.area) : null;
    const feePct = Number.isFinite(num(r.feePct)) ? Math.max(0, num(r.feePct)) : 0;
    const paidDown = Number.isFinite(num(r.paidDown)) ? Math.max(0, Math.round(num(r.paidDown))) : 0;
    const remCount = Number.isFinite(num(r.remCount)) ? Math.max(0, Math.round(num(r.remCount))) : 0;
    const remAmount = Number.isFinite(num(r.remAmount)) ? Math.max(0, Math.round(num(r.remAmount))) : 0;

    const transferFee = Math.round(asking * feePct / 100);
    const totalCost = asking + transferFee;
    const over = asking > 0 && developer > 0 ? asking - developer : null;
    const overPct = over !== null && developer > 0 ? over / developer : null;
    const band = overPct === null ? null : RESALE_BANDS.find(b => overPct <= b.max);

    const remTotal = remCount * remAmount;
    const cashNow = paidDown + transferFee;
    const totalBuyer = cashNow + remTotal;
    const gap = asking > 0 && (paidDown > 0 || remTotal > 0) ? asking - (paidDown + remTotal) : null;

    return {
      ok: asking > 0 && developer > 0,
      asking, developer, area, feePct, paidDown, remCount, remAmount,
      transferFee, totalCost, over, overPct, band,
      remTotal, cashNow, totalBuyer, gap,
      askingPerM2: area ? asking / area : null,
      totalPerM2: area ? totalCost / area : null,
      devPerM2: area && developer > 0 ? developer / area : null,
      overPerM2: area && over !== null ? over / area : null
    };
  }

  /* ---------------------------------------------------------
     4. state
     --------------------------------------------------------- */
  const state = {
    route: 'plan',
    plan: Object.assign({}, DEFAULT_PLAN, load('plan', {})),
    inv: Object.assign({}, DEFAULT_INV, load('inv', {})),
    resale: Object.assign({}, DEFAULT_RESALE, load('resale', {})),
    saved: load('saved', []),
    ui: Object.assign({ bench: load('bench', '45000'), unitType: 'residential', netAuto: null }, load('ui', {})),
    showAllRows: false,
    showAllFlows: false
  };
  const planR = () => planCalc(state.plan);
  const unitR = () => { const p = planR(); return unitCalc(p.price, p.fees, state.plan.size, state.plan.netSize); };
  const invR = () => invCalc(state.inv, planR());
  const resaleR = () => resaleCalc(state.resale);

  /* ---------------------------------------------------------
     5. ui atoms
     --------------------------------------------------------- */
  function fieldMoney(k, label, scope, opts) {
    opts = opts || {};
    const st = state[scope];
    return `<label class="field">
      <span class="field-top"><span class="field-label">${label}${opts.opt ? `<span class="opt">${opts.opt}</span>` : ''}</span></span>
      <span class="input-wrap"><input class="num" type="text" inputmode="decimal" data-money="1" data-scope="${scope}" data-k="${k}" value="${esc(st[k])}" placeholder="${opts.ph || '0'}" autocomplete="off">${opts.suffix !== false ? '<span class="suffix">ج.م</span>' : ''}</span>
      ${opts.hint ? `<span class="field-note">${opts.hint}</span>` : ''}
    </label>`;
  }
  function fieldNumber(k, label, scope, opts) {
    opts = opts || {};
    const st = state[scope];
    const step = opts.step || 1;
    return `<div class="field">
      <span class="field-top"><span class="field-label">${label}</span></span>
      <span class="input-wrap num-stepper">
        <button type="button" class="step" data-step="${scope}.${k}" data-dir="1" data-stepby="${step}" aria-label="زيادة">+</button>
        <input class="num" type="number" inputmode="decimal" step="${step}" min="${opts.min != null ? opts.min : 0}"${opts.max != null ? ` max="${opts.max}"` : ''} data-scope="${scope}" data-k="${k}" value="${esc(st[k])}" placeholder="${opts.ph || ''}" autocomplete="off">
        ${opts.suffix ? `<span class="suffix">${opts.suffix}</span>` : ''}
        <button type="button" class="step" data-step="${scope}.${k}" data-dir="-1" data-stepby="${step}" aria-label="تقليل">−</button>
      </span>
    </div>`;
  }
  function fieldText(k, label, scope, opts) {
    opts = opts || {};
    return `<label class="field">
      <span class="field-top"><span class="field-label">${label}</span></span>
      <span class="input-wrap"><input class="num" style="font-family:var(--f-ar);direction:rtl;text-align:right;font-size:14.5px" type="text" data-scope="${scope}" data-k="${k}" value="${esc(state[scope][k])}" placeholder="${opts.ph || ''}" autocomplete="off">${opts.suffix ? `<span class="suffix">${opts.suffix}</span>` : ''}</span>
      ${opts.noteId ? `<span class="field-note" id="${opts.noteId}"></span>` : ''}
    </label>`;
  }
  function fieldDate(k, label, scope) {
    return `<label class="field">
      <span class="field-top"><span class="field-label">${label}</span></span>
      <span class="input-wrap"><input class="date" type="date" data-scope="${scope}" data-k="${k}" value="${esc(state[scope][k])}"></span>
    </label>`;
  }
  function seg(k, scope, options) {
    const st = state[scope];
    return `<div class="seg" role="group">${options.map(o =>
      `<button type="button" data-seg="${k}" data-scope="${scope}" data-v="${o.v}" aria-pressed="${st[k] === o.v}">${o.t}</button>`).join('')}</div>`;
  }
  function toggle(k, scope, label) {
    return `<div class="toggle-row"><span class="t-label">${label}</span>
      <button type="button" class="switch" role="switch" data-toggle="${scope}.${k}" aria-checked="${!!state[scope][k]}" aria-label="${label}"></button></div>`;
  }
  function row(label, value, note, cls) {
    return `<div class="row ${cls || ''}"><span class="lab">${label}${note ? `<small>${note}</small>` : ''}</span><span class="val money">${value}</span></div>`;
  }
  const u = n => `<span class="u">ج.م</span>`;

  const ICONS = {
    plan: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-9Z"/><path d="M3 10h18"/><path d="M7 15h4"/>',
    resale: '<path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/>',
    unit: '<path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z"/>',
    inv: '<path d="M4 19V9"/><path d="M10 19V5"/><path d="M16 19v-7"/><path d="M22 19H2"/>',
    compare: '<path d="M4 20V10M10 20V4M16 20v-8M22 20V7"/>',
    method: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>'
  };
  const TABS = [
    { r: 'plan', t: 'الخطة', i: 'plan' },
    { r: 'resale', t: 'الريسيل', i: 'resale' },
    { r: 'unit', t: 'المتر', i: 'unit' },
    { r: 'invest', t: 'الاستثمار', i: 'inv' },
    { r: 'compare', t: 'المقارنة', i: 'compare' },
    { r: 'method', t: 'الطريقة', i: 'method' }
  ];

  /* ---------------------------------------------------------
     6. plan screen
     --------------------------------------------------------- */
  function planScreen() {
    const p = state.plan;
    const downIsPct = p.downMode === 'percent';
    return `
    <div class="screen-head">
      <h1 class="screen-title">خطة السداد</h1>
      <p class="screen-sub">اكتب الأرقام، والقسط بيتحسب في نفس اللحظة. مفيش زر احسب.</p>
      <p class="example-note" id="exampleNote"${(!p.price || (!p.size && !p.netSize)) ? '' : ' hidden'}>الأرقام الباهتة مثال بس — مش محسوبة. اكتب أرقام وحدتك عشان الحساب يبدأ.</p>
    </div>

    <section class="hero" id="hero">
      <div class="hero-label">القسط <span data-out="freqLabel">${freqLabel(p.freq)}</span></div>
      <div class="hero-value"><span class="hero-num" data-out="inst">—</span><span class="hero-cur">ج.م</span></div>
      <div class="hero-sub" data-out="instSub">—</div>
      <div class="hero-grid">
        <div><dt>المقدم</dt><dd data-out="downCell">—</dd></div>
        <div><dt>سعر المتر شامل الرسوم</dt><dd data-out="perM2Cell">—</dd></div>
      </div>
    </section>

    <div class="actions">
      <button class="btn primary" data-act="proposal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>عرض للعميل</button>
      <button class="btn gold" data-act="share"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>مشاركة النتيجة</button>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الوحدة</h2><span class="card-hint">الجنيه المصري</span></div>
      ${fieldMoney('price', 'سعر الوحدة', 'plan', { ph: '3,000,000' })}
      ${seg('unitType', 'ui', [{ v: 'residential', t: 'سكني' }, { v: 'commercial', t: 'تجاري' }, { v: 'admin', t: 'إداري' }])}
      <div class="field-grid">
        ${fieldText('size', 'إجمالي المساحة', 'plan', { suffix: 'م²', ph: '100', noteId: 'grossNote' })}
        ${fieldText('netSize', 'المساحة الصافية', 'plan', { suffix: 'م²', ph: '78', noteId: 'netNote' })}
      </div>
      ${fieldText('name', 'اسم الوحدة (اختياري)', 'plan', { ph: 'مثال: أمورادا — 100 م' })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">السداد</h2><span class="card-hint" data-out="downPctHint">—</span></div>
      ${seg('downMode', 'plan', [{ v: 'percent', t: 'مقدم %' }, { v: 'amount', t: 'مقدم مبلغ' }])}
      ${downIsPct ? fieldNumber('down', 'نسبة المقدم', 'plan', { step: 1, min: 0, max: 90, suffix: '%', ph: '30' }) : fieldMoney('down', 'مبلغ المقدم', 'plan')}
      ${fieldNumber('years', 'مدة التقسيط', 'plan', { step: 0.5, min: 0.25, max: 15, suffix: 'سنة', ph: '3' })}
      ${seg('freq', 'plan', [{ v: 'monthly', t: 'شهري' }, { v: 'quarterly', t: 'ربع سنوي' }])}
      <div style="height:10px"></div>
      ${fieldMoney('balloon', 'دفعة التسليم', 'plan', { opt: 'اختياري', hint: 'بتتخصم من المقسط' })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الفوائد والزيادة</h2><span class="card-hint">افتراضي: بدون</span></div>
      ${toggle('useInterest', 'plan', 'فايدة على الرصيد')}
      <div class="switch-panel ${p.useInterest ? 'open' : ''}" data-panel="plan.useInterest">
        ${fieldNumber('interestPct', 'الفايدة السنوية', 'plan', { step: 0.5, min: 0, max: 30, suffix: '%', ph: '12' })}
      </div>
      ${toggle('useEsc', 'plan', 'زيادة سنوية على القسط')}
      <div class="switch-panel ${p.useEsc ? 'open' : ''}" data-panel="plan.useEsc">
        ${fieldNumber('escalationPct', 'نسبة الزيادة كل سنة', 'plan', { step: 0.5, min: 0, max: 30, suffix: '%', ph: '10' })}
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الرسوم</h2><span class="card-hint">بتتضاف للسعر ومش بتتقسم</span></div>
      ${fieldNumber('maintenancePct', 'وديعة الصيانة', 'plan', { step: 0.5, min: 0, max: 10, suffix: '%', ph: '5' })}
      <div class="field-grid">
        ${fieldMoney('clubFee', 'رسوم النادي', 'plan')}
        ${fieldMoney('otherFees', 'رسوم أخرى', 'plan')}
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">التواريخ</h2></div>
      ${fieldDate('contractDate', 'تاريخ التعاقد', 'plan')}
      ${fieldDate('firstDate', 'تاريخ أول قسط', 'plan')}
      ${fieldDate('deliveryDate', 'تاريخ التسليم', 'plan')}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الأرقام والحساب</h2><span class="card-hint">كل رقم جنبه ازاي اتجاب</span></div>
      <div class="rows" data-out="rows"></div>
      <div class="calc-line" data-out="calcFin"></div>
      <div class="calc-line" data-out="calcEff"></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">جدول السداد</h2>
        <button class="btn ghost" style="height:30px;font-size:11px;padding:0 10px" data-act="toggleRows" data-out="rowsBtn">عرض الكل</button>
      </div>
      <div class="tbl-wrap"><table class="tbl" data-out="schedule"></table></div>
      <div class="calc-note">آخر قسط بيستوعب فرق التقريب، عشان مجموع الأقساط يساوي المبلغ المقسط بالظبط.</div>
    </section>

    <div class="actions" style="margin-bottom:4px">
      <button class="btn ghost" data-act="copy">انسخ الملخص</button>
      <button class="btn ghost" data-act="addCompare">أضف للمقارنة</button>
      <button class="btn ghost wide" data-act="pdf">تنزيل عرض سعر PDF</button>
    </div>
    <div data-out="errBox"></div>`;
  }

  function planOut() {
    const p = state.plan, R = planR();
    const out = {};
    out.freqLabel = freqLabel(p.freq);
    if (!R.ok) {
      out.inst = '—';
      out.instSub = R.errors[0] || 'كمّل الأرقام';
      out.downCell = R.down ? money(R.down) : '—';
      out.perM2Cell = '—';
      out.rows = '';
      out.calcFin = '';
      out.calcEff = '';
      out.schedule = '';
      out.errBox = R.errors.length ? `<div class="note" style="color:#EC9C84">${R.errors.map(esc).join(' · ')}</div>` : '';
      return out;
    }
    out.inst = money(R.instalment);
    out.instSub = `${R.n} قسط ${freqLabel(p.freq)} · آخر قسط ${money(R.lastInstalment)} ج.م`;
    out.downCell = `${money(R.down)} <small>${pct(R.downPct)}</small>`;
    out.perM2Cell = R.effectivePerM2Net ? `${money(R.effectivePerM2Net)}` : '—';
    out.downPctHint = `${money(R.down)} ج.م · ${pct(R.downPct)}`;

    out.rows = [
      row('المبلغ المقسط', money(R.financed) + u(''), 'السعر − المقدم − دفعة التسليم', 'strong'),
      R.interestTotal > 0 ? row('إجمالي الفوائد', money(R.interestTotal) + u(''), 'الأقساط + التسليم − المقسط') : '',
      row('إجمالي الأقساط', money(R.totalInstalments) + u('')),
      row('إجمالي المدفوع', money(R.totalPaid) + u(''), 'المقدم + الأقساط + التسليم', 'strong'),
      row('الرسوم الإضافية', money(R.fees) + u(''), 'صيانة + نادي + أخرى'),
      row('السعر الفعلي شامل الرسوم', money(R.effectivePrice) + u('')),
      R.paidBeforeDelivery ? row('المدفوع قبل التسليم', `${money(R.paidBeforeDelivery)}${u('')}`, pct(R.pctBeforeDelivery) + ' من الإجمالي') : '',
      R.paidBeforeDelivery ? row('المتبقي بعد التسليم', money(R.remainingAfterDelivery) + u('')) : '',
      R.pricePerM2Net ? row('سعر المتر على الصافي', money(R.pricePerM2Net) + u('')) : '',
      R.effectivePerM2Net ? row('سعر المتر شامل الرسوم', money(R.effectivePerM2Net) + u('')) : ''
    ].join('');

    out.calcFin = `<span>${money(R.price)} − ${money(R.down)} − ${money(R.balloon)} = <b>${money(R.financed)}</b></span>`;
    out.calcEff = R.interestPct || R.escalationPct
      ? `<span>القسط الأول ≈ <b>${money(R.instalment)}</b> — محسوب بحيث آخر قسط يقفل الرصيد</span>`
      : `<span>${money(R.financed)} ÷ ${R.n} = <b>${money(R.instalment)}</b> &nbsp;·&nbsp; ${money(R.price)} + ${money(R.fees)} = <b>${money(R.effectivePrice)}</b></span>`;

    const rows = state.showAllRows ? R.rows : R.rows.slice(0, 13);
    const hasInterest = R.interestPct > 0;
    out.schedule = `<thead><tr><th>#</th><th>التاريخ</th><th>القسط</th>${hasInterest ? '<th>فايدة</th>' : ''}<th>المتبقي</th></tr></thead><tbody>${
      rows.map(r => `<tr class="${r.kind}">
        <td>${r.kind === 'down' ? 'مقدم' : r.kind === 'balloon' ? 'تسليم' : r.index}</td>
        <td>${fmtDateShort(r.date)}</td>
        <td class="n">${money(r.amount)}</td>
        ${hasInterest ? `<td class="n i">${r.interest ? money(r.interest) : '—'}</td>` : ''}
        <td class="n">${r.kind === 'balloon' ? '—' : money(r.balance)}</td></tr>`).join('')
    }</tbody>`;
    out.rowsBtn = state.showAllRows ? 'أقل' : `عرض الكل (${R.rows.length})`;
    out.errBox = '';
    return out;
  }
  window.__planOut = planOut;

  /* ---- next parts appended below ---- */

  /* ---------------------------------------------------------
     7. resale screen
     --------------------------------------------------------- */
  function resaleScreen() {
    const r = state.resale;
    return `
    <div class="screen-head">
      <h1 class="screen-title">الريسيل</h1>
      <p class="screen-sub">الفرق بين اللي البايع طالبه واللي المطور بيبيعه بيه النهاردة.</p>
    </div>

    <section class="hero">
      <div class="hero-label">أوفر برايس</div>
      <div class="hero-value"><span class="hero-num" data-out="over">—</span><span class="hero-cur">ج.م</span></div>
      <div class="hero-sub" data-out="overSub">—</div>
      <div data-out="verdictChip"></div>
      <div class="hero-grid">
        <div><dt>إجمالي تكلفة الشراء</dt><dd data-out="totalCost">—</dd></div>
        <div><dt>سعر المتر شامل التحويل</dt><dd data-out="totalPerM2">—</dd></div>
      </div>
    </section>

    <div class="actions">
      <button class="btn primary" data-act="proposal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>عرض للعميل</button>
      <button class="btn gold" data-act="share"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>مشاركة النتيجة</button>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الأرقام</h2><span class="card-hint">الجنيه المصري</span></div>
      ${fieldMoney('asking', 'سعر الريسيل المطلوب', 'resale')}
      ${fieldMoney('developer', 'سعر المطور الحالي لنفس الوحدة', 'resale', { hint: 'أو ما يعادلها' })}
      <div class="field-grid">
        ${fieldText('area', 'المساحة الصافية', 'resale', { suffix: 'م²' })}
        ${fieldText('feePct', 'رسوم التحويل', 'resale', { suffix: '%' })}
      </div>
      ${fieldText('name', 'اسم الوحدة (اختياري)', 'resale', { ph: 'مثال: أمورادا — 100 م' })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">تفاصيل إضافية</h2><span class="card-hint">اختياري</span></div>
      ${fieldMoney('paidDown', 'المقدم اللي دفعه البايع', 'resale')}
      <div class="field-grid">
        ${fieldText('remCount', 'عدد الأقساط المتبقية', 'resale', { suffix: 'قسط' })}
        ${fieldMoney('remAmount', 'قيمة القسط', 'resale')}
      </div>
      <div class="calc-note">الكاش المطلوب الآن = المقدم المدفوع + رسوم التحويل. الباقي أقساط على المشتري.</div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الحساب</h2><span class="card-hint">أوفر برايس = المطلوب − سعر المطور</span></div>
      <div class="rows" data-out="rows"></div>
      <div class="calc-line" data-out="calcOver"></div>
      <div class="calc-line" data-out="calcTotal"></div>
      <div data-out="verdictBox"></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">المتر</h2><span class="card-hint">لو كتبت المساحة</span></div>
      <div class="rows" data-out="m2rows"></div>
    </section>

    <div class="actions" style="margin-bottom:4px">
      <button class="btn ghost" data-act="copy">انسخ الملخص</button>
      <button class="btn ghost" data-act="pdf">تنزيل PDF</button>
    </div>
    <div data-out="errBox"></div>`;
  }

  function resaleOut() {
    const r = state.resale, R = resaleR();
    const out = {};
    if (!R.ok) {
      out.over = '—';
      out.overSub = !R.asking ? 'اكتب سعر الريسيل' : 'اكتب سعر المطور';
      out.verdictChip = '';
      out.totalCost = R.asking ? money(R.totalCost) : '—';
      out.totalPerM2 = '—';
      out.rows = ''; out.m2rows = ''; out.calcOver = ''; out.calcTotal = ''; out.verdictBox = '';
      out.errBox = `<div class="note">محتاج سعر الريسيل وسعر المطور عشان يطلع الفرق.</div>`;
      return out;
    }
    const negative = R.over < 0;
    out.over = (negative ? '−' : '') + money(Math.abs(R.over));
    out.overSub = negative
      ? `أقل من سعر المطور بـ ${pct(Math.abs(R.overPct))}`
      : `${pct(R.overPct)} فوق سعر المطور · المطور ${money(R.developer)} ج.م`;
    out.verdictChip = `<span class="chip ${negative ? 'good' : R.band.key}">${negative ? 'أقل من المطور' : R.band.title}</span>`;
    out.totalCost = money(R.totalCost);
    out.totalPerM2 = R.totalPerM2 ? money(R.totalPerM2) : '—';

    out.rows = [
      row('سعر الريسيل المطلوب', money(R.asking) + u('')),
      row('سعر المطور الحالي', money(R.developer) + u('')),
      row('أوفر برايس', (negative ? '−' : '') + money(Math.abs(R.over)) + u(''), pct(R.overPct) + ' من سعر المطور', 'strong'),
      row(`رسوم التحويل ${pct(R.feePct / 100, 2)}`, money(R.transferFee) + u(''), 'على سعر الريسيل'),
      row('إجمالي تكلفة الشراء', money(R.totalCost) + u(''), 'المطلوب + التحويل', 'strong'),
      R.paidDown ? row('المقدم اللي دفعه البايع', money(R.paidDown) + u(''), 'بيتدفع كاش للمشتري') : '',
      R.remTotal ? row('الأقساط المتبقية', money(R.remTotal) + u(''), `${R.remCount} قسط × ${money(R.remAmount)}`) : '',
      (R.paidDown || R.remTotal) ? row('كاش مطلوب الآن', money(R.cashNow) + u(''), 'المقدم + رسوم التحويل', 'strong') : '',
      (R.paidDown || R.remTotal) ? row('إجمالي المدفوع على المشتري', money(R.totalBuyer) + u(''), 'كاش الآن + الأقساط') : ''
    ].join('');

    out.m2rows = R.area ? [
      row('سعر متر الريسيل', money(R.askingPerM2) + u('')),
      row('سعر متر المطور', money(R.devPerM2) + u('')),
      row('الفرق في المتر', (R.overPerM2 < 0 ? '−' : '') + money(Math.abs(R.overPerM2)) + u(''), pct(R.overPct), 'strong'),
      row('سعر المتر شامل التحويل', money(R.totalPerM2) + u(''))
    ].join('') : `<div class="calc-note">اكتب المساحة الصافية عشان يطلع سعر المتر.</div>`;

    out.calcOver = `<span>${money(R.asking)} − ${money(R.developer)} = <b>${(negative ? '−' : '') + money(Math.abs(R.over))}</b> &nbsp;·&nbsp; ${(negative ? '−' : '') + money(Math.abs(R.over))} ÷ ${money(R.developer)} = <b>${pct(R.overPct)}</b></span>`;
    out.calcTotal = `<span>${money(R.asking)} + ${money(R.transferFee)} (${pct(R.feePct / 100, 2)}) = <b>${money(R.totalCost)}</b></span>`;

    out.verdictBox = `<div class="verdict ${negative ? 'good' : R.band.key}">
      <div class="verdict-head"><span class="verdict-title">${negative ? 'أقل من المطور' : R.band.title}</span><span class="chip ${negative ? 'good' : R.band.key}">${pct(R.overPct)}</span></div>
      <p>${negative ? 'السعر المطلوب أقل من سعر المطور. راجع إن الوحدة مسجلة ومفيش مستحقات متأخرة، وبعدها دي أفضل من الشراء من المطور.' : R.band.text}</p>
    </div>`;
    out.errBox = R.gap !== null && Math.abs(R.gap) > 1000
      ? `<div class="note">المقدم + الأقساط = ${money(R.paidDown + R.remTotal)} ج.م، وفاضل ${money(R.gap)} ج.م عن سعر الريسيل. راجع الأرقام لو مش مقصودة.</div>`
      : '';
    return out;
  }

  /* ---------------------------------------------------------
     8. unit screen
     --------------------------------------------------------- */
  function unitScreen() {
    return `
    <div class="screen-head">
      <h1 class="screen-title">المتر والتحميل</h1>
      <p class="screen-sub">نفس مساحات الخطة. التحميل والفرق مع رقمك المرجعي.</p>
    </div>
    <section class="hero">
      <div class="hero-label">نسبة التحميل</div>
      <div class="hero-value"><span class="hero-num" data-out="loading">—</span></div>
      <div class="hero-sub" data-out="loadingSub">—</div>
      <div class="hero-grid">
        <div><dt>سعر المتر على الصافي</dt><dd data-out="netPm">—</dd></div>
        <div><dt>شامل الرسوم</dt><dd data-out="effPm">—</dd></div>
      </div>
    </section>

    <div class="actions">
      <button class="btn primary" data-act="proposal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>عرض للعميل</button>
      <button class="btn gold" data-act="share"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>مشاركة النتيجة</button>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">المساحات</h2><span class="card-hint">نفس حقول الخطة</span></div>
      <div class="field-grid">
        ${fieldText('size', 'إجمالي المساحة', 'plan', { suffix: 'م²', ph: '100', noteId: 'grossNote' })}
        ${fieldText('netSize', 'المساحة الصافية', 'plan', { suffix: 'م²', ph: '78', noteId: 'netNote' })}
      </div>
      <div class="calc-line" data-out="calcLoading"></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">التحميل المرجعي</h2><span class="card-hint">سوقي</span></div>
      ${seg('unitType', 'ui', [{ v: 'residential', t: 'سكني' }, { v: 'commercial', t: 'تجاري' }, { v: 'admin', t: 'إداري' }])}
      <div class="ref-load">
        <div class="ref-main"><span class="ref-num" data-out="refAvg">—</span><span class="ref-cap" data-out="refCap">—</span></div>
        <div class="ref-range">المدى المعتاد <b data-out="refRange">—</b></div>
      </div>
      <div data-out="loadCompare"></div>
      <div class="note">ده متوسط سوقي مرجعي، مش رقم المشروع. نسبة تحميل المشروع الحقيقية بتتاخد من ورقة المطور.</div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">سعر المتر</h2><span class="card-hint">السعر من الخطة</span></div>
      <div class="rows" data-out="rows"></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">مرجع المنطقة</h2><span class="card-hint">رقم إنت اللي بتكتبه</span></div>
      ${fieldText('bench', 'سعر المتر المرجعي', 'ui', { suffix: 'ج.م/م²' })}
      <div data-out="benchBox"></div>
    </section>
    <div class="note">مفيش بيانات سوق جوه التطبيق. الرقم المرجعي ده اللي إنت كتبته، والمقارنة بينه وبين الوحدة بس.</div>`;
  }

  function unitOut() {
    const R = planR(), U = unitR(), B = benchCompare(U.effectivePerM2Net || U.pricePerM2Net, state.ui.bench);
    const out = {};
    out.loading = U.loadingPct !== null ? pct(U.loadingPct) : '—';
    out.loadingSub = U.gross && U.net ? `${sqm(U.gross)} إجمالي · ${sqm(U.net)} صافي` : 'اكتب المساحتين';
    out.netPm = U.pricePerM2Net ? money(U.pricePerM2Net) : '—';
    out.effPm = U.effectivePerM2Net ? money(U.effectivePerM2Net) : '—';
    out.calcLoading = U.gross && U.net
      ? `<span>(${nf2.format(U.gross)} − ${nf2.format(U.net)}) ÷ ${nf2.format(U.gross)} = <b>${pct(U.loadingPct)}</b></span>`
      : '';
    const ref = LOAD_REF[state.ui.unitType] || LOAD_REF.residential;
    out.refAvg = LTR(ref.avg + '%');
    out.refCap = `متوسط ${ref.label}`;
    out.refRange = LTR(`${ref.min}–${ref.max}%`);
    if (U.loadingPct !== null) {
      const p100 = U.loadingPct * 100;
      const inRange = p100 >= ref.min && p100 <= ref.max;
      const diff = p100 - ref.avg;
      const cls = inRange ? 'ok' : 'warn';
      const title = inRange ? 'جوه المدى السوقي' : (p100 > ref.max ? 'أعلى من المدى السوقي' : 'أقل من المدى السوقي');
      const gap = Math.abs(diff) < 0.05
        ? 'مطابق لمتوسط السوق.'
        : `الفرق ${LTR((diff > 0 ? '+' : '−') + Math.abs(diff).toFixed(1))} نقطة مئوية ${diff > 0 ? 'فوق المتوسط' : 'تحت المتوسط'}.`;
      out.loadCompare = `<div class="verdict ${cls}">
        <div class="verdict-head"><span class="verdict-title">${title}</span><span class="chip ${cls}">${pct(U.loadingPct)}</span></div>
        <p>تحميل وحدتك ${LTR(pct(U.loadingPct))} مقابل متوسط ${ref.label} ${LTR(ref.avg + '%')}. ${gap}</p>
      </div>`;
    } else {
      out.loadCompare = `<div class="calc-note">اكتب المساحتين عشان نقارن تحميل وحدتك بالمرجع.</div>`;
    }
    out.rows = [
      row('السعر', money(R.price) + u('')),
      U.pricePerM2Gross ? row('سعر المتر على الإجمالي', money(U.pricePerM2Gross) + u(''), `${money(R.price)} ÷ ${nf2.format(U.gross)}`) : '',
      U.pricePerM2Net ? row('سعر المتر على الصافي', money(U.pricePerM2Net) + u(''), `${money(R.price)} ÷ ${nf2.format(U.net)}`, 'strong') : '',
      U.effectivePerM2Net ? row('شامل الرسوم', money(U.effectivePerM2Net) + u(''), `(${money(R.price)} + ${money(R.fees)}) ÷ ${nf2.format(U.net)}`) : '',
      U.netAreaRatio ? row('نسبة الصافي من الإجمالي', pct(U.netAreaRatio)) : ''
    ].join('');
    const v = B.verdict;
    out.benchBox = v === 'unknown'
      ? `<div class="calc-note">اكتب سعر المتر المرجعي عشان تشوف الوحدة فوقه ولا تحته.</div>`
      : `<div class="verdict ${v === 'level' ? 'ok' : v === 'above' ? 'warn' : 'good'}">
          <div class="verdict-head"><span class="verdict-title">${v === 'above' ? 'أعلى من المرجع' : v === 'below' ? 'أقل من المرجع' : 'مستوى المرجع'}</span><span class="chip ${v === 'above' ? 'warn' : v === 'below' ? 'good' : 'ok'}">${pct(Math.abs(B.diffPct))}</span></div>
          <p>سعر متر الوحدة ${money(B.unit)} ج.م مقابل ${money(B.reference)} ج.م مرجعي — فرق ${money(Math.abs(B.diff))} ج.م في المتر.</p>
        </div>`;
    return out;
  }

  /* ---------------------------------------------------------
     9. investment screen
     --------------------------------------------------------- */
  function investScreen() {
    const inv = state.inv;
    return `
    <div class="screen-head">
      <h1 class="screen-title">الاستثمار</h1>
      <p class="screen-sub">العائد على الإيجار وعلى الكاش (Cash-on-Cash)، والـ IRR بالتدفقات.</p>
    </div>
    <section class="hero">
      <div class="hero-label">العائد الإيجاري الصافي</div>
      <div class="hero-value"><span class="hero-num" data-out="netYield">—</span></div>
      <div class="hero-sub" data-out="netYieldSub">—</div>
      <div class="hero-grid">
        <div><dt>IRR سنوي</dt><dd data-out="irr">—</dd></div>
        <div><dt>العائد على الكاش</dt><dd data-out="roe">—</dd></div>
      </div>
    </section>

    <div class="actions">
      <button class="btn primary" data-act="proposal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>عرض للعميل</button>
      <button class="btn gold" data-act="share"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>مشاركة النتيجة</button>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">افتراضات الحساب</h2><span class="card-hint">اقرأها</span></div>
      <div class="note" data-out="assumptions">الإيجار بيزيد 10% سنوياً · المصاريف ثابتة · الخروج في آخر السنة</div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الإيجار</h2><span class="card-hint">سنوي</span></div>
      ${fieldMoney('rent', 'الإيجار السنوي المتوقع', 'inv')}
      ${fieldNumber('rentGrowth', 'زيادة الإيجار السنوية', 'inv', { step: 0.5, min: 0, max: 50, suffix: '%', ph: '10' })}
      ${fieldNumber('vacancyMonths', 'شهور فراغ في السنة', 'inv', { step: 1, min: 0, max: 12, suffix: 'شهر', ph: '1' })}
      ${fieldMoney('annualCosts', 'مصاريف سنوية', 'inv', { hint: 'صيانة وضرائب' })}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الخروج</h2><span class="card-hint">بيع الوحدة</span></div>
      ${fieldNumber('growth', 'نمو السعر السنوي', 'inv', { step: 1, min: 0, max: 30, suffix: '%', ph: '10' })}
      ${fieldNumber('exitYear', 'سنة الخروج', 'inv', { step: 1, min: 1, max: 15, suffix: 'سنة', ph: '5' })}
      ${toggle('usePlan', 'inv', 'الكاش = المقدم والرسوم من الخطة')}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">العوائد</h2><span class="card-hint">على سعر الوحدة</span></div>
      <div class="rows" data-out="rows"></div>
      <div class="calc-line" data-out="calcYield"></div>
      <div class="calc-line" data-out="calcRoi"></div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">التدفقات السنوية</h2></div>
      <div class="tbl-wrap"><table class="tbl" data-out="flows"></table></div>
      <div class="calc-note">الإيجار بيزيد بالنسبة اللي فوق كل سنة، والمصاريف ثابتة، ومفيش ضرائب ولا عمولة سمسرة. سعر البيع = السعر × (1 + نمو السعر) ^ عدد السنين، ناقص الأقساط المتبقية وقت البيع.</div>
    </section>
    <div data-out="errBox"></div>`;
  }

  function investOut() {
    const R = invR(), out = {};
    if (!R.ok) {
      out.netYield = '—'; out.netYieldSub = R.errors[0] || '—'; out.irr = '—'; out.roe = '—';
      out.rows = ''; out.flows = ''; out.calcYield = ''; out.calcRoi = '';
      out.errBox = `<div class="note">${R.errors.map(esc).join(' · ')}</div>`;
      return out;
    }
    out.netYield = pct(R.netYield);
    out.netYieldSub = `صافي إيجار ${money(R.netRent)} ج.م في السنة`;
    out.irr = R.irr !== null ? pct(R.irr) : '—';
    out.roe = R.roe !== null ? pct(R.roe) : '—';
    out.assumptions = `الإيجار بيزيد ${Number((R.rentGrowth * 100).toFixed(1))}% سنوياً · المصاريف ثابتة · الخروج في آخر السنة`;
    out.rows = [
      row('صافي إيجار السنة الأولى', money(R.netRent) + u(''), `${money(R.rent)} − فراغ ${R.vacancy} شهر − ${money(R.costs)}`),
      row('العائد الإجمالي', pct(R.grossYield), `${money(R.rent)} ÷ ${money(R.price)}`),
      row('العائد الصافي', pct(R.netYield), `${money(R.netRent)} ÷ ${money(R.price)}`, 'strong'),
      row('معدل الرسملة Cap Rate', pct(R.capRate), `${money(R.netRent)} ÷ (${money(R.price)} + ${money(R.fees)})`),
      row('مضاعف الإيجار GRM', nf1.format(R.grm) + ' سنة', `${money(R.price)} ÷ ${money(R.rent)}`),
      row('العائد على الكاش (Cash-on-Cash)', pct(R.roe), `${money(R.netRent)} ÷ ${money(R.cashIn)}`),
      row('عائد السنة الأخيرة', pct(R.yieldLastYear), `صافي إيجار سنة ${R.exitYear} ${LTR(money(R.lastYearNetRent))} ÷ ${LTR(money(R.price))}`),
      row('ROI إجمالي على المدة', pct(R.roi), `ربح ${money(R.profit)} ÷ نقد ${money(R.totalCash)} · مش سنوي`),
      row('IRR سنوي', R.irr !== null ? pct(R.irr) : '—', 'تقريب بالتنصيف على التدفقات', 'strong'),
      row('سعر البيع المتوقع', money(R.saleValue) + u(''), `سنة ${R.exitYear}`),
      row('أقساط متبقية وقت البيع', money(R.remainingAtExit) + u(''), 'بتتخصم من سعر البيع'),
      row('صافي البيع', money(R.netProceeds) + u(''))
    ].join('');
    out.calcYield = `<span>${money(R.rent)} × (1 − ${R.vacancy}/12) − ${money(R.costs)} = <b>${money(R.netRent)}</b> ÷ ${money(R.price)} = <b>${pct(R.netYield)}</b></span>`;
    out.calcRoi = `<span>${money(R.totalNetRent)} إيجار + ${money(R.netProceeds)} بيع − ${money(R.totalCash)} نقد = <b>${money(R.profit)}</b></span>`;
    out.flows = `<thead><tr><th>سنة</th><th>إيجار</th><th>أقساط</th><th>بيع</th><th>صافي</th></tr></thead><tbody>${
      R.flows.map(f => `<tr><td>${f.year}</td><td class="n">${money(f.rent)}</td><td class="n i">${f.inst || f.ball ? '−' + money(f.inst + f.ball) : '—'}</td><td class="n i">${f.proceeds ? money(f.proceeds) : '—'}</td><td class="n">${money(f.net)}</td></tr>`).join('')
    }</tbody>`;
    out.errBox = '';
    return out;
  }

  /* ---------------------------------------------------------
     10. compare screen
     --------------------------------------------------------- */
  function compareScreen() {
    const saved = state.saved;
    return `
    <div class="screen-head">
      <h1 class="screen-title">المقارنة</h1>
      <p class="screen-sub">احفظ أكتر من خطة وشوف الفرق في القسط والإجمالي.</p>
    </div>
    ${saved.length ? `<div class="cmp-scroll" data-out="cards"></div>` : ''}
    <div class="actions">
      <button class="btn gold wide" data-act="addCompare">احفظ الخطة الحالية للمقارنة</button>
    </div>
    ${saved.length ? `<section class="card"><div class="card-head"><h2 class="card-title">الفرق بين الخطط</h2></div><div class="tbl-wrap"><table class="tbl" data-out="table"></table></div></section>` : ''}
    ${saved.length ? '' : `<div class="empty">مفيش خطط محفوظة.<br>روح لخطة السداد واضغط «أضف للمقارنة».</div>`}
    <div data-out="errBox"></div>`;
  }

  function compareOut() {
    const out = {};
    const saved = state.saved.map(p => ({ plan: p, R: planCalc(p) })).filter(x => x.R.ok);
    out.cards = saved.map(x => {
      const name = x.plan.name || `خطة ${x.plan.downMode === 'percent' ? x.plan.down + '%' : money(x.plan.down)}`;
      return `<div class="cmp-card">
        <div class="cmp-name"><span>${esc(name)}</span><button data-act="delSaved" data-id="${esc(x.plan.id)}" aria-label="احذف">×</button></div>
        <div class="cmp-big">${money(x.R.instalment)}<span class="u">ج.م</span></div>
        <div class="cmp-sub">${freqLabel(x.plan.freq)} · ${x.R.n} قسط</div>
        <div class="cmp-rows">
          <div><span>المقدم</span><b>${money(x.R.down)}</b></div>
          <div><span>الإجمالي</span><b>${money(x.R.totalPaid)}</b></div>
          <div><span>سعر المتر شامل</span><b>${x.R.effectivePerM2Net ? money(x.R.effectivePerM2Net) : '—'}</b></div>
        </div></div>`;
    }).join('');
    if (saved.length) {
      const minInst = Math.min(...saved.map(x => x.R.instalment));
      const minTotal = Math.min(...saved.map(x => x.R.totalPaid));
      out.table = `<thead><tr><th>الخطة</th><th>القسط</th><th>الإجمالي</th></tr></thead><tbody>${
        saved.map(x => `<tr><td style="white-space:normal">${esc(x.plan.name || '—')}${x.R.instalment === minInst ? ' ★' : ''}</td><td class="n">${money(x.R.instalment)}</td><td class="n">${money(x.R.totalPaid)}</td></tr>`).join('')
      }</tbody>`;
    } else out.table = '';
    out.errBox = '';
    return out;
  }

  /* ---------------------------------------------------------
     11. method screen
     --------------------------------------------------------- */
  function methodScreen() {
    const R = planR(), I = invR(), U = unitR(), RS = resaleR();
    const bullets = arr => `<ul class="method-list">${arr.map(t => `<li>${t}</li>`).join('')}</ul>`;
    return `
    <div class="screen-head">
      <h1 class="screen-title">الطريقة</h1>
      <p class="screen-sub">كل معادلة في التطبيق، وكل تقريب، بالأرقام اللي إنت كاتبها.</p>
    </div>

    <section class="card">
      <div class="card-head"><h2 class="card-title">خطة السداد</h2></div>
      ${bullets([
        'عدد الأقساط = المدة × 12 (شهري) أو × 4 (ربع سنوي).',
        'المبلغ المقسط = سعر الوحدة − المقدم − دفعة التسليم.',
        'بدون فايدة وبدون زيادة: القسط = المبلغ المقسط ÷ عدد الأقساط، مقرّب لأقرب جنيه، وآخر قسط يستوعب فرق التقريب.',
        'بزيادة سنوية: القسط يكبر بنسبة الزيادة في أول كل سنة من مدة التقسيط.',
        'بفايدة: كل قسط يدفع فايدة على الرصيد المتبقي + جزء من الأصل، بنسبة دورية = الفايدة السنوية ÷ عدد الأقساط في السنة.',
        'بفايدة وزيادة مع بعض: القسط الأول بيتحل بالتنصيف (bisection) لحد ما آخر قسط يقفل الرصيد بالظبط.',
        'الرسوم (صيانة، نادي، أخرى) بتتضاف للسعر ومش بتتقسم على الأقساط.'
      ])}
      ${R.ok ? `<div class="calc-line"><span>${money(R.price)} − ${money(R.down)} − ${money(R.balloon)} = <b>${money(R.financed)}</b> ÷ ${R.n} = <b>${money(R.instalment)}</b></span></div>` : ''}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الريسيل</h2><span class="card-hint">المعادلة المستخدمة</span></div>
      ${bullets([
        'أوفر برايس = سعر الريسيل المطلوب − سعر المطور الحالي لنفس الوحدة أو ما يعادلها.',
        'نسبة الأوفر = أوفر برايس ÷ سعر المطور.',
        'إجمالي تكلفة الشراء = سعر الريسيل + رسوم التحويل. الرسوم سطر لوحده، مش مدموجة في الأوفر.',
        'سعر المتر = السعر ÷ المساحة الصافية، وللمقارنة بسعر متر المطور.'
      ])}
      <div class="calc-line"><span>7,800,000 − 7,000,000 = <b>800,000</b> · 800,000 ÷ 7,000,000 = <b>11.4%</b></span></div>
      <div class="calc-note">النطاقات: لحد ٥٪ ممتاز · ٥–١٢٪ كويس · ١٢–١٨٪ مقبول بشرط التسجيل والتسليم الفوري · فوق ٢٠٪ تحذير واسأل ليه.</div>
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الاستثمار</h2></div>
      ${bullets([
        'صافي الإيجار = الإيجار السنوي بعد خصم شهور الفراغ، ناقص المصاريف السنوية.',
        'العائد الإجمالي = الإيجار ÷ سعر الشراء. العائد الصافي = صافي الإيجار ÷ سعر الشراء.',
        'Cap Rate = صافي الإيجار ÷ (السعر + الرسوم). GRM = السعر ÷ الإيجار.',
        'العائد على الكاش (Cash-on-Cash) = صافي إيجار السنة الأولى ÷ النقد المدفوع في البداية. وده مش ROE: ROE الحقيقي = (صافي الإيجار + الزيادة في القيمة + سداد أصل القرض) ÷ حقوق الملكية.',
        'ROI = إجمالي الربح ÷ كل النقد على المدة — إجمالي على المدة، مش سنوي.',
        'الإيجار بيزيد بنسبة سنوية (0–50%)، والمصاريف السنوية ثابتة مش بتزيد، والخروج في آخر السنة.',
        'IRR = المعدل اللي بيخلي صافي القيمة الحالية للتدفقات صفر. بيتحسب بالتنصيف، فممكن يختلف في آخر رقم عشري.'
      ])}
      ${I.ok ? `<div class="calc-line"><span>${money(I.netRent)} ÷ ${money(I.price)} = <b>${pct(I.netYield)}</b> · IRR <b>${I.irr !== null ? pct(I.irr) : '—'}</b></span></div>` : ''}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">المتر</h2></div>
      ${bullets([
        'نسبة التحميل = (الإجمالي − الصافي) ÷ الإجمالي. يعني الصافي = الإجمالي − التحميل.',
        'سعر المتر على الصافي = السعر ÷ المساحة الصافية، وشامل الرسوم = (السعر + الرسوم) ÷ الصافي.',
        'المقارنة بالمرجع = سعر متر الوحدة − الرقم المرجعي اللي إنت كتبته.'
      ])}
      ${U.pricePerM2Net ? `<div class="calc-line"><span>${money(R.price)} ÷ ${nf2.format(U.net)} = <b>${money(U.pricePerM2Net)}</b> · تحميل <b>${U.loadingPct !== null ? pct(U.loadingPct) : '—'}</b></span></div>` : ''}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">الافتراضات</h2></div>
      ${bullets([
        'مفيش بيانات سوق جوه التطبيق، ولا اتصال بأي مصدر أسعار.',
        'الرسوم بتتضاف للسعر ومش بتتقسم على الأقساط؛ طريقة سدادها حسب العقد.',
        'الفايدة بسيطة على الرصيد المتبقي، مش مضاعفة.',
        'مفيش تمويل بنكي ولا رسوم تحويل جوه خطة السداد.',
        'كل رقم ظاهر في التطبيق جنبه افتراضه.'
      ])}
    </section>`;
  }

  /* ---- next ---- */

  /* ---------------------------------------------------------
     12. router + rendering
     --------------------------------------------------------- */
  const ROUTES = {
    plan: { render: planScreen, out: planOut, label: 'القسط', sum: R => R.ok ? money(R.instalment) : '—' },
    resale: { render: resaleScreen, out: resaleOut, label: 'أوفر برايس', sum: R => R.ok ? money(Math.abs(R.over)) : '—' },
    unit: { render: unitScreen, out: unitOut, label: 'سعر المتر', sum: () => { const U = unitR(); return U.effectivePerM2Net ? money(U.effectivePerM2Net) : '—'; } },
    invest: { render: investScreen, out: investOut, label: 'العائد الصافي', sum: R => R.ok ? pct(R.netYield) : '—' },
    compare: { render: compareScreen, out: compareOut, label: 'خطط محفوظة', sum: () => String(state.saved.length) },
    method: { render: methodScreen, out: null, label: '', sum: () => '' }
  };
  const ALIAS = { '': 'plan', '/': 'plan', plan: 'plan', resale: 'resale', unit: 'unit', invest: 'invest', investment: 'invest', compare: 'compare', method: 'method' };

  function routeFromHash() {
    const raw = (location.hash || '').replace(/^#\/?/, '').replace(/\/$/, '');
    return ALIAS[raw] || 'plan';
  }

  function renderScreen() {
    const view = $('#view');
    if (!view) return;
    const r = ROUTES[state.route];
    view.innerHTML = r.render();
    view.classList.remove('fade-in');
    void view.offsetWidth;
    view.classList.add('fade-in');
    $$('.tab').forEach(t => t.setAttribute('aria-current', t.dataset.r === state.route ? 'page' : 'false'));
    formatInputs();
    update();
    window.scrollTo(0, 0);
  }

  function go(route) {
    state.route = route;
    const h = '#/' + route;
    if (location.hash !== h) location.hash = h; else renderScreen();
  }

  /* ---------- animated numbers ---------- */
  const animState = new WeakMap();
  function animateTo(node, text) {
    const target = Number(String(text).replace(/[^\d.-]/g, '')) * (String(text).trim().startsWith('−') ? -1 : 1);
    if (!Number.isFinite(target)) { node.textContent = text; return; }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = animState.has(node) ? animState.get(node) : 0;
    animState.set(node, target);
    if (reduce) { node.textContent = text; return; }
    const start = performance.now();
    const dur = 420;
    const step = now => {
      const t = clamp((now - start) / dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      const v = from + (target - from) * e;
      node.textContent = (v < 0 ? '−' : '') + money(Math.abs(v));
      if (t < 1) requestAnimationFrame(step);
      else node.textContent = text;
    };
    requestAnimationFrame(step);
  }

  function update() {
    const r = ROUTES[state.route];
    if (!r || !r.out) { updateSumbar(); return; }
    let map;
    try { map = r.out(); } catch (e) { console.error(e); return; }
    const noteRef = LOAD_REF[state.ui.unitType] || LOAD_REF.residential;
    const gN = num(state.plan.size), ntN = num(state.plan.netSize);
    const netNote = document.getElementById('netNote');
    const grossNote = document.getElementById('grossNote');
    const netInput = document.querySelector('input[data-k="netSize"]');
    const grossInput = document.querySelector('input[data-k="size"]');
    const autoNet = !!state.ui.netAuto && Number.isFinite(gN) && gN > 0;
    const autoGross = !state.ui.netAuto && Number.isFinite(ntN) && ntN > 0;
    if (netNote) {
      if (autoNet) netNote.textContent = `محسوب على ${noteRef.avg}% ${noteRef.label}`;
      else if (Number.isFinite(gN) && gN > 0 && Number.isFinite(ntN) && ntN > 0 && ntN < gN) {
        netNote.textContent = `رقمك — التحميل الفعلي ${pct((gN - ntN) / gN)}`;
      } else netNote.textContent = '';
      netNote.classList.toggle('auto', autoNet);
    }
    if (grossNote) {
      grossNote.textContent = autoGross ? `محسوب على ${noteRef.avg}% ${noteRef.label}` : '';
      grossNote.classList.toggle('auto', autoGross);
    }
    if (netInput) netInput.classList.toggle('is-auto', autoNet);
    if (grossInput) grossInput.classList.toggle('is-auto', autoGross);

    const en = document.getElementById('exampleNote');
    if (en) en.hidden = !(!state.plan.price || (!state.plan.size && !state.plan.netSize));
    Object.keys(map).forEach(k => {
      const node = document.querySelector(`[data-out="${k}"]`);
      if (!node) return;
      const v = map[k];
      if (node.hasAttribute('data-count') && typeof v === 'string' && /^[−-]?[\d,]+$/.test(v.trim())) animateTo(node, v);
      else node.innerHTML = v;
    });
    updateSumbar();
  }

  function updateSumbar() {
    const bar = $('#sumbar');
    if (!bar) return;
    const r = ROUTES[state.route];
    bar.querySelector('.s-label').textContent = r.label;
    bar.querySelector('.s-val').innerHTML = r.sum === undefined ? '' : r.sum(state.route === 'plan' ? planR() : state.route === 'resale' ? resaleR() : state.route === 'invest' ? invR() : null);
    const hero = $('#hero');
    const show = hero && hero.getBoundingClientRect().bottom < 8;
    bar.classList.toggle('show', !!show);
  }

  /* ---------------------------------------------------------
     13. events
     --------------------------------------------------------- */
  function formatInputs() {
    $$('input[data-money]').forEach(inp => {
      if (document.activeElement === inp) return;
      const n = num(inp.value);
      if (Number.isFinite(n) && inp.value.trim() !== '') inp.value = nf0.format(n);
    });
  }

  function areaRatio() {
    return (LOAD_REF[state.ui.unitType] || LOAD_REF.residential).avg / 100;
  }

  // gross and net stay linked: type one, the other follows at the market ratio
  function syncAreas(from, value) {
    const r = areaRatio();
    const n = num(value);
    const other = from === 'size' ? 'netSize' : 'size';
    let out = '';
    if (Number.isFinite(n) && n > 0) {
      out = from === 'size'
        ? String(Math.round(n * (1 - r) * 10) / 10)
        : String(Math.round(n / (1 - r) * 10) / 10);
    }
    state.plan[other] = out;
    state.ui.netAuto = from === 'size';
    const el = document.querySelector(`input[data-k="${other}"]`);
    if (el) el.value = out;
    save('plan', state.plan);
    save('ui', state.ui);
  }

  function recomputeAreas() {
    if (state.ui.netAuto) {
      if (num(state.plan.size) > 0) syncAreas('size', state.plan.size);
    } else if (num(state.plan.netSize) > 0) {
      syncAreas('netSize', state.plan.netSize);
    }
  }

  function setDeep(path, value) {
    const [scope, key] = path.split('.');
    state[scope][key] = value;
  }

  function onInput(e) {
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.scope && t.dataset.k) {
      state[t.dataset.scope][t.dataset.k] = t.value;
      if (t.dataset.scope === 'plan' && (t.dataset.k === 'size' || t.dataset.k === 'netSize')) {
        syncAreas(t.dataset.k, t.value);
      }
      save(t.dataset.scope, state[t.dataset.scope]);
      update();
      return;
    }
  }

  function onBlurFormat(e) {
    const t = e.target;
    if (!t || !t.dataset || !t.dataset.k || t.type === 'date') return;
    if (t.type === 'number') {
      if (t.value === '') { update(); return; }
      const n = num(t.value);
      if (!Number.isFinite(n)) return;
      const lo = t.min !== '' ? Number(t.min) : null;
      const hi = t.max !== '' ? Number(t.max) : null;
      let v = n;
      if (lo !== null && v < lo) v = lo;
      if (hi !== null && v > hi) v = hi;
      if (v !== n) {
        t.value = String(v);
        state[t.dataset.scope][t.dataset.k] = t.value;
        save(t.dataset.scope, state[t.dataset.scope]);
      }
      update();
      return;
    }
    if (!t.dataset.money) return;
    const n = num(t.value);
    if (Number.isFinite(n)) t.value = nf0.format(n);
    update();
  }

  function onClick(e) {
    const seg = e.target.closest('[data-seg]');
    if (seg) {
      const k = seg.dataset.seg, v = seg.dataset.v, scope = seg.dataset.scope;
      const prev = state[scope][k];
      if (prev === v) return;
      if (k === 'downMode' && state.plan.price) {
        const price = num(state.plan.price);
        const d = num(state.plan.down);
        if (Number.isFinite(d) && price > 0) {
          state.plan.down = v === 'amount' ? String(Math.round(price * d / 100)) : String(Math.round(d / price * 1000) / 10);
        }
      }
      state[scope][k] = v;
      save(scope, state[scope]);
      if (k === 'unitType') recomputeAreas();
      renderScreen();
      return;
    }
    const stp = e.target.closest('[data-step]');
    if (stp) {
      const [scope, key] = stp.dataset.step.split('.');
      const by = Number(stp.dataset.stepby) || 1;
      const dir = Number(stp.dataset.dir) || 1;
      const cur = num(state[scope][key]);
      let v = (Number.isFinite(cur) ? cur : 0) + dir * by;
      const inp = document.querySelector(`input[data-scope="${scope}"][data-k="${key}"]`);
      const min = inp ? Number(inp.min) : 0;
      const max = inp && inp.max ? Number(inp.max) : Infinity;
      v = clamp(Math.round(v * 100) / 100, Number.isFinite(min) ? min : 0, max);
      state[scope][key] = String(v);
      if (inp) inp.value = String(v);
      save(scope, state[scope]);
      update();
      return;
    }
    const tg = e.target.closest('[data-toggle]');
    if (tg) {
      const [scope, key] = tg.dataset.toggle.split('.');
      state[scope][key] = !state[scope][key];
      tg.setAttribute('aria-checked', String(state[scope][key]));
      const panel = document.querySelector(`[data-panel="${scope}.${key}"]`);
      if (panel) panel.classList.toggle('open', state[scope][key]);
      save(scope, state[scope]);
      update();
      return;
    }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'toggleRows') { state.showAllRows = !state.showAllRows; update(); }
    if (a === 'addCompare') addCurrentToCompare();
    if (a === 'delSaved') { state.saved = state.saved.filter(p => p.id !== act.dataset.id); save('saved', state.saved); renderScreen(); }
    if (a === 'share') doShare();
    if (a === 'proposal') doProposal();
    if (a === 'pdf') doPdf();
    if (a === 'copy') doCopy();

  }

  /* ---------------------------------------------------------
     14. actions
     --------------------------------------------------------- */
  let toastTimer = null;
  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'save-toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  function currentUnitName() {
    const p = state.plan, r = state.resale;
    if (state.route === 'resale') return r.name || 'وحدة ريسيل';
    return p.name || 'وحدة بدون اسم';
  }

  function summaryText() {
    const p = state.plan, R = planR();
    if (state.route === 'resale') {
      const X = resaleR();
      if (!X.ok) return 'محتاج سعر الريسيل وسعر المطور.';
      return [
        currentUnitName(),
        `سعر الريسيل: ${money(X.asking)} ج.م`,
        `سعر المطور: ${money(X.developer)} ج.م`,
        `أوفر برايس: ${money(X.over)} ج.م (${pct(X.overPct)})`,
        `رسوم التحويل ${pct(X.feePct / 100, 2)}: ${money(X.transferFee)} ج.م`,
        `إجمالي تكلفة الشراء: ${money(X.totalCost)} ج.م`,
        X.cashNow ? `كاش مطلوب الآن: ${money(X.cashNow)} ج.م` : '',
        X.remTotal ? `أقساط متبقية: ${X.remCount} × ${money(X.remAmount)} = ${money(X.remTotal)} ج.م` : '',
        'الأرقام من مدخلاتك. المستشار — ذا كونسلتنت · 012 8497 4848'
      ].filter(Boolean).join('\n');
    }
    if (!R.ok) return R.errors.join(' · ');
    return [
      currentUnitName(),
      `سعر الوحدة: ${money(R.price)} ج.م`,
      R.size ? `المساحة: ${sqm(R.size)} إجمالي · ${sqm(R.netSize)} صافي` : '',
      `المقدم: ${money(R.down)} ج.م (${pct(R.downPct)})`,
      `القسط ${freqLabel(p.freq)}: ${money(R.instalment)} ج.م × ${R.n}`,
      R.interestTotal > 0 ? `إجمالي الفوائد: ${money(R.interestTotal)} ج.م` : 'بدون فوائد',
      `إجمالي المدفوع: ${money(R.totalPaid)} ج.م`,
      `الرسوم: ${money(R.fees)} ج.م · السعر الفعلي: ${money(R.effectivePrice)} ج.م`,
      R.effectivePerM2Net ? `سعر المتر شامل الرسوم: ${money(R.effectivePerM2Net)} ج.م` : '',
      'الأرقام من مدخلاتك. المستشار — ذا كونسلتنت · 012 8497 4848'
    ].filter(Boolean).join('\n');
  }

  async function doCopy() {
    const text = summaryText();
    try {
      await navigator.clipboard.writeText(text);
      toast('اتنسخ الملخص');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('اتنسخ الملخص'); } catch (e2) { toast('المتصفح مش سامح بالنسخ'); }
      ta.remove();
    }
  }

  function addCurrentToCompare() {
    const p = state.plan, R = planR();
    if (!R.ok) { toast(R.errors[0] || 'كمّل الخطة الأول'); return; }
    const id = 'p' + Date.now().toString(36);
    const name = p.name || `خطة ${money(R.down)} مقدم · ${p.years} سنة`;
    if (state.saved.some(s => planCalc(s).instalment === R.instalment && planCalc(s).totalPaid === R.totalPaid && s.years === p.years)) {
      toast('الخطة دي محفوظة بالفعل'); return;
    }
    state.saved = state.saved.concat([Object.assign({}, p, { id, name })]);
    save('saved', state.saved);
    toast('اتحفظت للمقارنة');
  }

  /* ---- share / download plumbing ---- */
  function download(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  async function shareOrSave(blob, filename, text) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    download(blob, filename);
    return 'downloaded';
  }

  /* ---- font readiness for canvas ---- */
  async function fontsReady() {
    if (!document.fonts) return;
    try {
      await Promise.all([
        document.fonts.load('700 40px "Plex Arabic"', 'المستشار'),
        document.fonts.load('400 24px "Plex Arabic"', 'المستشار'),
        document.fonts.load('400 60px "Aime"', '1234567890'),
        document.fonts.load('400 24px "KMR Melange Grotesk"', '1234567890')
      ]);
      await document.fonts.ready;
    } catch (e) { /* ignore */ }
  }

  /* ---- next ---- */

  /* ---------------------------------------------------------
     15. canvas kit
     --------------------------------------------------------- */
  const C = {
    navy: '#0E1B28', cream: '#FBF6EC',
    cream2: 'rgba(251,246,236,.80)', cream3: 'rgba(251,246,236,.55)',
    gold: '#C9A469', gold2: '#E7CB94', good: '#8FDDB2',
    line: 'rgba(251,246,236,.16)'
  };
  const F = {
    h1: '700 44px "Plex Arabic"',
    h2: '700 30px "Plex Arabic"',
    h3: '600 24px "Plex Arabic"',
    body: '400 21px "Plex Arabic"',
    small: '400 18px "Plex Arabic"',
    label: '600 18px "Plex Arabic"',
    numXL: '400 82px "Aime"',
    numL: '400 46px "Aime"',
    numM: '400 30px "Aime"',
    numS: '400 21px "KMR Melange Grotesk"'
  };
  const PHONE = '012 8497 4848';

  let logoImg = null;
  function loadLogo() {
    if (logoImg) return Promise.resolve(logoImg);
    return new Promise(res => {
      const img = new Image();
      img.onload = () => { logoImg = img; res(img); };
      img.onerror = () => res(null);
      img.src = './links/logo-mark.png';
    });
  }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  function bg(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, w * 0.45, h);
    g.addColorStop(0, '#142636');
    g.addColorStop(0.5, C.navy);
    g.addColorStop(1, '#0A1520');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const rad = ctx.createRadialGradient(w * 0.92, 0, 0, w * 0.92, 0, w * 0.85);
    rad.addColorStop(0, 'rgba(201,164,105,.18)');
    rad.addColorStop(1, 'rgba(201,164,105,0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);
  }
  // Arabic label, right-aligned ending at x
  function R(ctx, str, x, y, font, color) {
    ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.font = font; ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
  // latin/number, left-aligned starting at x
  function L(ctx, str, x, y, font, color) {
    ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.font = font; ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
  // latin/number, right-aligned ending at x
  function RR(ctx, str, x, y, font, color) {
    ctx.direction = 'ltr'; ctx.textAlign = 'right'; ctx.font = font; ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
  function wrapText(ctx, str, maxW, font) {
    ctx.font = font;
    const words = String(str).split(/\s+/).filter(Boolean);
    const lines = []; let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      let wid = ctx.measureText(t).width;
      if (!wid) wid = t.length * 10;
      if (wid > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function hr(ctx, x1, x2, y, color) {
    ctx.strokeStyle = color || C.line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
  }
  function roundRect(ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else {
      ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  function identity(ctx, w, pad) {
    ctx.fillStyle = C.gold; ctx.fillRect(0, 0, w, 8);
    let textRight = w - pad;
    if (logoImg) {
      const lh = 92, lw = lh * (logoImg.width / logoImg.height);
      ctx.drawImage(logoImg, w - pad - lw, 54, lw, lh);
      textRight = w - pad - lw - 22;
    }
    R(ctx, 'المستشار', textRight, 104, F.h2, C.cream);
    R(ctx, 'The Consultant · حاسبة العقار', textRight, 136, F.small, C.cream3);
    L(ctx, PHONE, pad, 104, F.numS, C.gold2);
    hr(ctx, pad, w - pad, 176, 'rgba(201,164,105,.5)');
  }

  /* ---------------------------------------------------------
     16. proposal (A4)
     --------------------------------------------------------- */
  const A4 = { w: 1240, h: 1754, pad: 76 };

  function factsLine(ctx, facts, xRight, y, font, color) {
    ctx.font = font;
    let x = xRight;
    facts.filter(Boolean).forEach((f, i) => {
      if (i) {
        const wsep = ctx.measureText(' · ').width;
        R(ctx, '·', x, y, font, color);
        x -= wsep + 4;
      }
      R(ctx, f, x, y, font, color);
      x -= ctx.measureText(f).width + 6;
    });
    return x;
  }

  function sampleNoteBox(ctx, w, pad, y, note) {
    const maxW = w - pad * 2 - 32;
    const lines = wrapText(ctx, note, maxW, F.small);
    const h = 30 + lines.length * 26;
    roundRect(ctx, pad, y, w - pad * 2, h, 12, 'rgba(201,164,105,.09)', 'rgba(201,164,105,.38)');
    R(ctx, 'عينة توضيحية', w - pad - 16, y + 28, F.label, C.gold2);
    lines.forEach((ln, i) => R(ctx, ln, w - pad - 16, y + 28 + 26 * (i + 1), F.small, C.cream2));
    return y + h + 18;
  }

  function proposalPage1() {
    const c = canvas(A4.w, A4.h), ctx = c.getContext('2d');
    const pad = A4.pad, w = A4.w;
    bg(ctx, w, A4.h);
    identity(ctx, w, pad);

    const isResale = state.route === 'resale';
    const P = planR(), X = resaleR();
    let y = 236;

    R(ctx, isResale ? 'عرض سعر — ريسيل' : 'عرض سعر — خطة سداد', w - pad, y, F.h1, C.cream);
    R(ctx, `تاريخ العرض ${fmtDate(new Date())}`, w - pad, y + 32, F.small, C.cream3);
    y += 62;

    if (state.sampleNote) y = sampleNoteBox(ctx, w, pad, y, state.sampleNote);

    const name = isResale ? (state.resale.name || 'وحدة ريسيل') : (state.plan.name || 'وحدة بدون اسم');
    R(ctx, name, w - pad, y + 18, F.h3, C.gold2);
    const facts = isResale
      ? [X.area ? `${sqm(X.area)} صافي` : '', 'ريسيل', X.remCount ? `${X.remCount} قسط متبقي` : ''].filter(Boolean)
      : [P.size ? `${sqm(P.size)} إجمالي` : '', P.netSize ? (P.size ? `${sqm(P.netSize)} صافي` : `${sqm(P.netSize)} مساحة`) : '', `${P.n} قسط ${freqLabel(state.plan.freq)}`, P.firstDate ? `أول قسط ${fmtDate(P.firstDate)}` : ''].filter(Boolean);
    factsLine(ctx, facts, w - pad, y + 48, F.small, C.cream2);
    y += 78;

    // hero band
    const bandH = 170;
    roundRect(ctx, pad, y, w - pad * 2, bandH, 20, 'rgba(201,164,105,.10)', 'rgba(201,164,105,.36)');
    const rightX = w - pad - 30;
    const midX = pad + 330;
    if (isResale) {
      const neg = X.over < 0;
      R(ctx, 'أوفر برايس', rightX, y + 44, F.label, C.gold2);
      RR(ctx, (neg ? '−' : '') + money(Math.abs(X.over)), rightX, y + 118, F.numXL, C.cream);
      R(ctx, `${pct(X.overPct)} ${neg ? 'أقل من سعر المطور' : 'فوق سعر المطور'}`, rightX, y + 152, F.small, neg ? C.good : C.cream2);
      R(ctx, 'إجمالي تكلفة الشراء', midX, y + 44, F.label, C.cream3);
      RR(ctx, money(X.totalCost), midX, y + 100, F.numL, C.cream);
      R(ctx, 'شامل رسوم التحويل', midX, y + 132, F.small, C.cream3);
    } else {
      R(ctx, `القسط ${freqLabel(state.plan.freq)}`, rightX, y + 44, F.label, C.gold2);
      RR(ctx, money(P.instalment), rightX, y + 122, F.numXL, C.cream);
      R(ctx, `آخر قسط ${money(P.lastInstalment)} ج.م · ${P.n} قسط`, rightX, y + 154, F.small, C.cream2);
      R(ctx, 'إجمالي المدفوع', midX, y + 44, F.label, C.cream3);
      RR(ctx, money(P.totalPaid), midX, y + 100, F.numL, C.cream);
      R(ctx, 'مقدم + أقساط + رسوم', midX, y + 132, F.small, C.cream3);
    }
    y += bandH + 34;

    // facts
    const rowsData = isResale ? [
      ['سعر الريسيل المطلوب', money(X.asking)],
      ['سعر المطور الحالي', money(X.developer)],
      ['أوفر برايس', `${money(X.over)} (${pct(X.overPct)})`],
      [`رسوم التحويل ${pct(X.feePct / 100, 2)}`, money(X.transferFee)],
      ['إجمالي تكلفة الشراء', money(X.totalCost)],
      X.area ? ['سعر المتر شامل التحويل', money(X.totalPerM2)] : null,
      X.cashNow ? ['كاش مطلوب الآن', money(X.cashNow)] : null,
      X.remTotal ? [`أقساط متبقية (${X.remCount})`, money(X.remTotal)] : null
    ].filter(Boolean) : [
      ['سعر الوحدة', money(P.price)],
      ['المقدم', `${money(P.down)} (${pct(P.downPct)})`],
      ['المبلغ المقسط', money(P.financed)],
      P.balloon > 0 ? ['دفعة التسليم', money(P.balloon)] : (P.fees > 0 ? ['الرسوم الإضافية', money(P.fees)] : null),
      ['السعر الفعلي شامل الرسوم', money(P.effectivePrice)],
      P.effectivePerM2Net ? ['سعر المتر شامل الرسوم', money(P.effectivePerM2Net)] : null,
      P.paidBeforeDelivery ? ['المدفوع قبل التسليم', `${money(P.paidBeforeDelivery)} (${pct(P.pctBeforeDelivery)})`] : null
    ].filter(Boolean);

    const valX = pad + 386;
    rowsData.forEach(([lab, val]) => {
      R(ctx, lab, w - pad, y + 24, F.body, C.cream2);
      RR(ctx, val, valX, y + 24, F.numM, C.cream);
      hr(ctx, pad, w - pad, y + 38, 'rgba(251,246,236,.10)');
      y += 44;
    });
    y += 10;

    // arithmetic
    const calc = isResale
      ? [`${money(X.asking)} − ${money(X.developer)} = ${money(X.over)}`,
         `${money(X.over)} ÷ ${money(X.developer)} = ${pct(X.overPct)}`,
         `${money(X.asking)} + ${money(X.transferFee)} = ${money(X.totalCost)}`]
      : [`${money(P.price)} − ${money(P.down)} = ${money(P.financed)}`,
         `${money(P.financed)} ÷ ${P.n} = ${money(P.instalment)}`,
         `${money(P.price)} + ${money(P.fees)} = ${money(P.effectivePrice)}`];
    const calcH = 28 + calc.length * 30;
    roundRect(ctx, pad, y, w - pad * 2, calcH, 14, 'rgba(201,164,105,.07)', 'rgba(201,164,105,.22)');
    R(ctx, 'الحساب', w - pad - 18, y + 28, F.label, C.gold2);
    calc.forEach((line, i) => RR(ctx, line, w - pad - 96, y + 30 + i * 30, F.numS, C.cream2));
    y += calcH + 26;

    // payment table
    if (!isResale) {
      const rows = P.rows;
      const limit = state.sampleNote ? 9 : 12;
      const shown = rows.slice(0, limit);
      R(ctx, 'جدول السداد', w - pad, y + 20, F.h3, C.cream);
      y += 40;
      tableHeader(ctx, pad, w, y, P.interestPct > 0);
      y += 28;
      shown.forEach((r, i) => { tableRow(ctx, pad, w, y, r, P.interestPct > 0, i === rows.length - 1); y += 33; });
      if (rows.length > limit) R(ctx, `وفاضل ${rows.length - limit} قسط في الصفحات اللي بعدها`, w - pad, y + 22, F.small, C.cream3);
    }
    footer(ctx, w, pad);
    return c;
  }

  const ROWS_P1 = 12;          // rows that fit under the summary on page 1
  const ROWS_CONT = 38;        // rows per continuation page (268 → 1650 at 33px)

  function proposalPage2(chunk, start, pageNo, pageCount, P) {
    const c = canvas(A4.w, A4.h), ctx = c.getContext('2d');
    const pad = A4.pad, w = A4.w;
    bg(ctx, w, A4.h);
    identity(ctx, w, pad);
    let y = 240;
    R(ctx, 'جدول السداد — تكملة', w - pad, y, F.h2, C.cream);
    R(ctx, `${state.plan.name || 'وحدة'} · ${P.n} قسط · صفحة ${pageNo} من ${pageCount}`, w - pad, y + 32, F.small, C.cream3);
    y += 76;
    tableHeader(ctx, pad, w, y, P.interestPct > 0);
    y += 28;
    chunk.forEach((r, i) => {
      tableRow(ctx, pad, w, y, r, P.interestPct > 0, start + i === P.rows.length - 1);
      y += 33;
    });
    footer(ctx, w, pad);
    return c;
  }

  function tableHeader(ctx, pad, w, y, hasI) {
    R(ctx, '#', w - pad, y, F.small, C.cream3);
    RR(ctx, 'التاريخ', w - pad - 90, y, F.small, C.cream3);
    RR(ctx, 'القسط', w - pad - 330, y, F.small, C.cream3);
    if (hasI) RR(ctx, 'فايدة', w - pad - 560, y, F.small, C.cream3);
    L(ctx, 'المتبقي', pad, y, F.small, C.cream3);
    hr(ctx, pad, w - pad, y + 10);
  }
  function tableRow(ctx, pad, w, y, r, hasI, isLast) {
    const label = r.kind === 'down' ? 'مقدم' : r.kind === 'balloon' ? 'تسليم' : String(r.index);
    R(ctx, label, w - pad, y, F.body, r.kind === 'instalment' ? C.cream2 : C.gold2);
    RR(ctx, fmtDateShort(r.date), w - pad - 90, y, F.numS, C.cream2);
    RR(ctx, money(r.amount), w - pad - 330, y, F.numS, C.cream);
    if (hasI) RR(ctx, r.interest ? money(r.interest) : '—', w - pad - 560, y, F.numS, C.cream3);
    L(ctx, r.kind === 'balloon' ? '—' : money(isLast ? 0 : r.balance), pad, y, F.numS, C.cream3);
    hr(ctx, pad, w - pad, y + 12, 'rgba(251,246,236,.08)');
  }
  function footer(ctx, w, pad) {
    hr(ctx, pad, w - pad, A4.h - 104, 'rgba(251,246,236,.16)');
    R(ctx, 'الأرقام محسوبة على مدخلات هذا العرض — الحاسبة مش بتحيب أسعار سوق.', w - pad, A4.h - 70, F.small, C.cream3);
    R(ctx, 'المستشار · The Consultant', w - pad, A4.h - 36, F.label, C.gold2);
    L(ctx, PHONE, pad, A4.h - 36, F.numS, C.gold2);
  }

  async function proposalPages() {
    await fontsReady();
    await loadLogo();
    const pages = [proposalPage1()];
    const P = planR();
    if (state.route !== 'resale' && P.ok && P.rows.length > 0) {
      const limit = state.sampleNote ? 9 : ROWS_P1;
      const rest = P.rows.slice(limit);
      const count = Math.ceil(rest.length / ROWS_CONT);
      for (let i = 0; i < count; i++) {
        pages.push(proposalPage2(rest.slice(i * ROWS_CONT, (i + 1) * ROWS_CONT), limit + i * ROWS_CONT, i + 1, count, P));
      }
    }
    return pages;
  }

  /* ---------------------------------------------------------
     17. share card (WhatsApp)
     --------------------------------------------------------- */
  async function shareCard() {
    await fontsReady();
    await loadLogo();
    const w = 1080, h = 1350, pad = 66;
    const c = canvas(w, h), ctx = c.getContext('2d');
    bg(ctx, w, h);
    ctx.fillStyle = C.gold; ctx.fillRect(0, 0, w, 8);

    const isResale = state.route === 'resale';
    const P = planR(), X = resaleR();

    let textRight = w - pad;
    if (logoImg) {
      const lh = 112, lw = lh * (logoImg.width / logoImg.height);
      ctx.drawImage(logoImg, w - pad - lw, 46, lw, lh);
      textRight = w - pad - lw - 24;
    }
    R(ctx, 'المستشار', textRight, 104, '700 40px "Plex Arabic"', C.cream);
    R(ctx, 'The Consultant', textRight, 142, F.body, C.cream3);
    hr(ctx, pad, w - pad, 192, 'rgba(201,164,105,.55)');

    let y = 254;
    const name = isResale ? (state.resale.name || 'وحدة ريسيل') : (state.plan.name || 'وحدة');
    R(ctx, name, w - pad, y, F.h2, C.gold2);
    y += 38;
    const subFacts = isResale
      ? [X.area ? `${sqm(X.area)}` : '', 'ريسيل']
      : [P.netSize ? (P.size ? `${sqm(P.netSize)} صافي` : `${sqm(P.netSize)}`) : '', `${P.n} قسط ${freqLabel(state.plan.freq)}`];
    factsLine(ctx, subFacts, w - pad, y, F.body, C.cream3);

    y += 74;
    if (isResale) {
      const neg = X.over < 0;
      R(ctx, 'أوفر برايس', w - pad, y, F.label, C.gold2);
      y += 92;
      RR(ctx, (neg ? '−' : '') + money(Math.abs(X.over)), w - pad, y, '400 108px "Aime"', C.cream);
      y += 46;
      R(ctx, `${pct(X.overPct)} ${neg ? 'أقل من سعر المطور' : 'فوق سعر المطور'}`, w - pad, y, F.h3, neg ? C.good : C.cream2);
    } else {
      R(ctx, `القسط ${freqLabel(state.plan.freq)}`, w - pad, y, F.label, C.gold2);
      y += 92;
      RR(ctx, money(P.instalment), w - pad, y, '400 108px "Aime"', C.cream);
      y += 46;
      R(ctx, `آخر قسط ${money(P.lastInstalment)} ج.م`, w - pad, y, F.h3, C.cream2);
    }

    y += 46;
    hr(ctx, pad, w - pad, y);
    y += 30;

    const list = isResale ? [
      ['إجمالي تكلفة الشراء', money(X.totalCost)],
      ['رسوم التحويل', money(X.transferFee)],
      X.cashNow ? ['كاش مطلوب الآن', money(X.cashNow)] : ['سعر المطور', money(X.developer)],
      X.remTotal ? ['أقساط متبقية', money(X.remTotal)] : ['سعر المتر شامل التحويل', X.totalPerM2 ? money(X.totalPerM2) : '—']
    ] : [
      ['المقدم', `${money(P.down)} (${pct(P.downPct)})`],
      ['إجمالي المدفوع', money(P.totalPaid)],
      P.fees > 0 ? ['الرسوم الإضافية', money(P.fees)] : ['المبلغ المقسط', money(P.financed)],
      ['سعر المتر شامل الرسوم', P.effectivePerM2Net ? money(P.effectivePerM2Net) : '—']
    ];
    const valX = pad + 386;
    list.forEach(([lab, val]) => {
      R(ctx, lab, w - pad, y, F.body, C.cream2);
      RR(ctx, val, valX, y, F.numM, C.cream);
      y += 50;
      hr(ctx, pad, w - pad, y - 16, 'rgba(251,246,236,.08)');
    });

    y += 24;
    const calc = isResale
      ? `${money(X.asking)} − ${money(X.developer)} = ${money(X.over)}`
      : `${money(P.financed)} ÷ ${P.n} = ${money(P.instalment)}`;
    roundRect(ctx, pad, y, w - pad * 2, 66, 12, 'rgba(201,164,105,.09)', 'rgba(201,164,105,.26)');
    RR(ctx, calc, w - pad - 22, y + 42, '400 27px "KMR Melange Grotesk"', C.cream2);

    // plan strip
    y += 92;
    const stripH = 148;
    roundRect(ctx, pad, y, w - pad * 2, stripH, 16, 'rgba(251,246,236,.035)', 'rgba(251,246,236,.14)');
    const cells = isResale ? [
      ['المطلوب', money(X.asking)],
      ['التحويل', money(X.transferFee)],
      ['المطور', money(X.developer)]
    ] : [
      ['المقدم', money(P.down)],
      ['عدد الأقساط', String(P.n)],
      ['التسليم', P.deliveryDate ? fmtDateShort(P.deliveryDate) : '—']
    ];
    const cw = (w - pad * 2) / 3;
    cells.forEach(([lab, val], i) => {
      const cx = w - pad - 26 - i * cw;
      R(ctx, lab, cx, y + 46, F.small, C.cream3);
      RR(ctx, val, cx, y + 92, '400 30px "KMR Melange Grotesk"', C.cream);
      if (i) {
        const lx = w - pad - i * cw;
        ctx.strokeStyle = 'rgba(251,246,236,.10)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(lx, y + 28); ctx.lineTo(lx, y + stripH - 28); ctx.stroke();
      }
    });

    y += stripH + 44;
    const closing = isResale
      ? (X.remTotal ? `الباقي أقساط على المشتري ${X.remCount} × ${money(X.remAmount)}` : 'الأسعار بالجنيه المصري')
      : `${P.firstDate ? 'أول قسط ' + fmtDateShort(P.firstDate) : ''}${P.lastDate ? '  ·  آخر قسط ' + fmtDateShort(P.lastDate) : ''}  ·  ${P.interestPct ? 'بفوايد' : 'بدون فوائد'}`;
    R(ctx, closing, w - pad, y, F.body, C.cream2);

    hr(ctx, pad, w - pad, h - 128, 'rgba(251,246,236,.16)');
    R(ctx, 'الأرقام من مدخلات الحساب · الحاسبة مش بتحيب أسعار سوق', w - pad, h - 92, F.small, C.cream3);
    L(ctx, PHONE, pad, h - 46, '400 32px "KMR Melange Grotesk"', C.gold2);
    R(ctx, 'المستشار', w - pad, h - 46, F.h3, C.gold2);
    return c;
  }

  /* ---------------------------------------------------------
     18. pdf writer (no deps)
     --------------------------------------------------------- */
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function buildPdf(canvases) {
    const W = 595.28, H = 841.89;
    const parts = [];
    let len = 0;
    const push = b => { parts.push(b); len += b.length; };
    const pushStr = s => {
      const bytes = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 0xff;
      push(bytes);
    };
    const offsets = {};
    const obj = (n, body, stream) => {
      offsets[n] = len;
      pushStr(`${n} 0 obj\n${body}\n`);
      if (stream) { pushStr('stream\n'); push(stream); pushStr('\nendstream\n'); }
      pushStr('endobj\n');
    };
    pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = canvases.length;
    const kids = canvases.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
    canvases.forEach((cv, i) => {
      const jpg = b64ToBytes(cv.toDataURL('image/jpeg', 0.92).split(',')[1]);
      const pageObj = 3 + i * 3, contentObj = pageObj + 1, imgObj = pageObj + 2;
      obj(pageObj, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${contentObj} 0 R >>`);
      const content = `q\n${W} 0 0 ${H} 0 0 cm\n/Im0 Do\nQ`;
      const cbytes = new Uint8Array(content.length);
      for (let k = 0; k < content.length; k++) cbytes[k] = content.charCodeAt(k);
      obj(contentObj, `<< /Length ${cbytes.length} >>`, cbytes);
      obj(imgObj, `<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
    });
    const xrefStart = len;
    let xref = `xref\n0 ${3 + n * 3}\n0000000000 65535 f \n`;
    for (let i = 1; i <= 2 + n * 3; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    pushStr(xref);
    pushStr(`trailer\n<< /Size ${3 + n * 3} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
    const total = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    parts.forEach(p => { out.set(p, off); off += p.length; });
    return new Blob([out], { type: 'application/pdf' });
  }

  /* ---------------------------------------------------------
     19. deliver actions
     --------------------------------------------------------- */
  async function doProposal() {
    try {
      const pages = await proposalPages();
      const blob = await new Promise(res => pages[0].toBlob(res, 'image/png'));
      const name = (currentUnitName() || 'وحدة').replace(/[\\/:*?"<>|]/g, ' ').trim();
      const res = await shareOrSave(blob, `عرض-سعر-${name}.png`, 'عرض سعر من المستشار');
      if (res === 'downloaded') toast('العرض اتنزل على جهازك');
    } catch (e) {
      console.error(e);
      toast('مقدرتش أطلع العرض على المتصفح ده');
    }
  }
  async function doShare() {
    try {
      const cv = await shareCard();
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      const name = (currentUnitName() || 'نتيجة').replace(/[\\/:*?"<>|]/g, ' ').trim();
      const res = await shareOrSave(blob, `نتيجة-${name}.png`, summaryText());
      if (res === 'downloaded') toast('الصورة اتنزلت على جهازك');
    } catch (e) {
      console.error(e);
      toast('مقدرتش أطلع الصورة');
    }
  }
  async function doPdf() {
    try {
      const pages = await proposalPages();
      const blob = buildPdf(pages);
      const name = (currentUnitName() || 'وحدة').replace(/[\\/:*?"<>|]/g, ' ').trim();
      const file = new File([blob], `عرض-سعر-${name}.pdf`, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'عرض سعر' }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      download(blob, `عرض-سعر-${name}.pdf`);
      toast('الملف اتنزل على جهازك');
    } catch (e) {
      console.error(e);
      toast('مقدرتش أطلع الملف');
    }
  }

  /* ---------------------------------------------------------
     20. boot
     --------------------------------------------------------- */
  function buildShell() {
    const app = $('#app');
    app.innerHTML = `
      <header class="app-header">
        <img class="app-logo" src="./links/logo-mark.png" alt="ذا كونسلتنت" width="32" height="37">
        <div class="app-brand">
          <span class="app-title">المستشار</span>
          <span class="app-tag">The Consultant · حاسبة العقار</span>
        </div>
        <a class="qr-chip" href="./links/" aria-label="كل حسابات ذا كونسلتنت — امسح الكود">
          <img src="./links/qr-links.png" width="54" height="54" alt="كود QR لكل حسابات ذا كونسلتنت">
          <span>امسح الكود</span>
        </a>
      </header>
      <div id="installSlot"></div>
      <main id="view"></main>
      <nav class="tabbar" aria-label="أقسام الحاسبة">
        <div class="tabbar-inner">
          ${TABS.map(t => `<a class="tab" href="#/${t.r}" data-r="${t.r}" aria-current="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${ICONS[t.i]}</svg>
            <span>${t.t}</span></a>`).join('')}
        </div>
      </nav>
      <div class="sumbar" id="sumbar"><div class="sumbar-inner">
        <div><div class="s-label">—</div><div class="s-val">—</div></div>
        <div class="s-right"><div class="s-label">المستشار</div><div class="s-val" style="font-size:12px;color:var(--gold-2)">حاسبة العقار</div></div>
      </div></div>`;
  }

  function initInstall() {
    const slot = $('#installSlot');
    if (!slot) return;
    let dismissed = false;
    try { dismissed = localStorage.getItem('cc.install.dismissed') === '1'; } catch (e) {}
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (standalone || dismissed) return;
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    let deferred = null;
    const show = (mode) => {
      slot.innerHTML = `<div class="install">
        <p>${mode === 'ios' ? 'ثبّتها على شاشتك الرئيسية من زر المشاركة ← «إضافة إلى الشاشة الرئيسية».' : 'ثبّتها كتطبيق وتشتغل من غير إنترنت بعد أول فتح.'}</p>
        <button data-install="go">${mode === 'ios' ? 'تمام' : 'ثبّت التطبيق'}</button>
        <button class="dismiss" data-install="no" aria-label="إغلاق">×</button>
      </div>`;
    };
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; show('android'); });
    if (isIOS) show('ios');
    slot.addEventListener('click', async e => {
      const b = e.target.closest('[data-install]');
      if (!b) return;
      if (b.dataset.install === 'no' || b.dataset.install === 'go') {
        try { localStorage.setItem('cc.install.dismissed', '1'); } catch (err) {}
        slot.innerHTML = '';
      }
      if (b.dataset.install === 'go' && deferred) { deferred.prompt(); deferred = null; }
    });
  }

  function applySample() {
    const q = new URLSearchParams(location.search);
    if (q.get('demo') === 'resale') {
      Object.assign(state.resale, {
        name: 'مثال توضيحي — ١٢٠ م²', asking: '7800000', developer: '7000000',
        area: '120', feePct: '2', paidDown: '2800000', remCount: '50', remAmount: '100000'
      });
      return;
    }
    if (q.get('sample') !== '1') return;
    Object.assign(state.plan, {
      id: 'sample', name: 'W Signature — التجمع الخامس · 171 م²',
      price: '14917132', size: '', netSize: '171',
      downMode: 'amount', down: '9650532', years: '2.75', freq: 'quarterly',
      useInterest: false, useEsc: false, interestPct: '0', escalationPct: '0', balloon: '0',
      maintenancePct: '0', clubFee: '0', otherFees: '0',
      contractDate: '2026-12-20', firstDate: '2027-03-20', deliveryDate: '2026-12-20'
    });
    state.sampleNote = 'وحدة ريسيل معروضة على ناوي: W Signature — المستثمرين الجنوبي، التجمع الخامس · 171 م² · 2 غرف · كور آند شل · متسلم. السعر والمقدم والأقساط من لقطة ناوي 17 ديسمبر 2026، والسعر والتوفر مش مؤكدين. الصفحة عينة لشكل العرض، مش عرض سعر ملزم.';
    if (!state.saved || !state.saved.length) {
      state.saved = [
        Object.assign({}, state.plan, { id: 'demo-a', name: 'الخطة المعروضة' }),
        Object.assign({}, state.plan, { id: 'demo-b', name: 'مقدم أعلى · 4 سنوات', down: '11000000', years: '4' }),
        Object.assign({}, state.plan, { id: 'demo-c', name: 'مقدم أقل · 6 سنوات', down: '8000000', years: '6' })
      ];
    }
  }

  function boot() {
    buildShell();
    state.route = routeFromHash();
    applySample();
    if (state.saved && state.saved.length) state.saved = state.saved.filter(p => planCalc(p).ok);
    renderScreen();
    initInstall();
    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onInput, true);
    document.addEventListener('blur', onBlurFormat, true);
    document.addEventListener('click', onClick);
    window.addEventListener('hashchange', () => { state.route = routeFromHash(); renderScreen(); });
    window.addEventListener('scroll', updateSumbar, { passive: true });
    document.documentElement.dataset.build = BUILD;
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
      // a new worker took over: reload once so the page runs the fresh code
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        try {
          if (sessionStorage.getItem('sw-reloaded') === '1') return;
          sessionStorage.setItem('sw-reloaded', '1');
        } catch (e) { /* private mode */ }
        location.reload();
      });
    }
    if (document.querySelector('.tab')) {
      $$('.tab').forEach(t => t.setAttribute('aria-current', t.dataset.r === state.route ? 'page' : 'false'));
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
