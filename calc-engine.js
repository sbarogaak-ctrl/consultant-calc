/* ============================================================
   المستشار — محرك الحساب المشترك
   Shared calculation engine. The calculator at / and the CRM at /crm/
   both import this file, so the two can never drift apart.
   The formulas below are the calculator's own code, moved unchanged.
   ============================================================ */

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

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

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
  if (price > 0 && financed < 0) errors.push('المقدم ودفعة التسليم أكبر من سعر الوحدة — راجع الأرقام.');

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
    maintenancePct: maintPct, totalContract: price + fees,
    paidUntilDelivery: 0, pctPaidUntilDelivery: 0, restAfterDelivery: price + fees,
    deliveryDate, firstDate, contractDate, lastDate: null,
    pricePerM2Gross: size ? price / size : null,
    pricePerM2Net: netSize ? price / netSize : null,
    effectivePerM2Net: netSize ? (price + fees) / netSize : null,
    loadingPct: size && netSize ? (size - netSize) / size : null,
    rows: []
  };
  if (errors.length || !firstDate) return R;

 /* كاش: المقدم (مع دفعة التسليم لو موجودة) بيغطي السعر كله — مفيش أقساط ومفيش كسر */
 if (financed === 0) {
 const all = [{ index: 0, date: contractDate || firstDate, amount: down, interest: 0, balance: 0, kind: 'down' }];
 const dl0 = deliveryDate || null;
 const paid0 = dl0 ? all.filter(r => r.date <= dl0).reduce((a, r) => a + r.amount, 0) : 0;
 return Object.assign(R, {
 ok: true, errors: [], cash: true, n: 0, instalment: 0, lastInstalment: 0, maxInstalment: 0,
 totalInstalments: 0, interestTotal: 0, totalPaid: down, monthlyEquivalent: 0,
 paidBeforeDelivery: paid0, pctBeforeDelivery: down > 0 ? paid0 / down : 0,
 remainingAfterDelivery: down - paid0,
 paidUntilDelivery: dl0 ? paid0 + fees : 0,
 pctPaidUntilDelivery: dl0 && price + fees > 0 ? (paid0 + fees) / (price + fees) : 0,
 restAfterDelivery: price + fees - (dl0 ? paid0 + fees : 0),
 lastDate: null, rows: all
 });
 }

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
  const paidBefore = dl ? all.filter(r => r.kind !== 'balloon' && r.date <= dl).reduce((a, r) => a + r.amount, 0) : 0;

  return Object.assign(R, {
    ok: true, errors: [],
    instalment: first,
    lastInstalment: lastRow.amount,
    maxInstalment: Math.max(...rows.map(r => r.amount)),
    totalInstalments: totalInst,
    interestTotal: totalInst - financed,
    totalPaid,
    monthlyEquivalent: months > 0 ? totalInst / months : 0,
    paidBeforeDelivery: paidBefore,
    pctBeforeDelivery: totalPaid > 0 ? paidBefore / totalPaid : 0,
    remainingAfterDelivery: totalPaid - paidBefore,
    /* إجمالي المدفوع لحد الاستلام = المقدم + الأقساط ودفعة التسليم المستحقة لحد تاريخ التسليم + الصيانة والرسوم */
    paidUntilDelivery: dl ? paidBefore + fees : 0,
    pctPaidUntilDelivery: dl && price + fees > 0 ? (paidBefore + fees) / (price + fees) : 0,
    restAfterDelivery: price + fees - (dl ? paidBefore + fees : 0),
    lastDate: (() => { const ins = rows.filter(r => r.kind === 'instalment'); return ins.length ? ins[ins.length - 1].date : (rows.length ? rows[0].date : null); })(),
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
export {
  num,
  clamp,
  parseDate,
  addMonths,
  isoDate,
  perYearOf,
  freqLabel,
  targetAmount,
  escalated,
  schedule,
  solveFirst,
  balanceAt,
  planCalc,
  unitCalc,
  LTR,
  LOAD_REF,
  benchCompare,
  npv,
  irr,
  invCalc,
  resaleCalc,
  RESALE_BANDS
};
