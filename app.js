'use strict';
/* Корпоративное приложение бюджетирования для компании по страхованию жизни.
   Статическое веб‑приложение: данные хранятся в браузере (localStorage). */

const MONTHS = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
const LS_KEY = 'lifebudget.v1';
const GENERAL = 'Общие';
const YEAR = 2027;
const ROLES = {
  finance: 'Финансы / бюджетирование',
  sales: 'Менеджер филиала / продаж',
  owner: 'Владелец расходов',
  treasury: 'Казначейство',
  actuary: 'Актуарный департамент',
  cfo: 'Утверждающий (CFO)',
};
const SCEN = { base: 'Базовый', pess: 'Пессимистичный', opt: 'Оптимистичный' };
const SCEN_F = { base: 1, pess: 0.85, opt: 1.15 };
const STATUS = { draft: 'Черновик', review: 'На согласовании', approved: 'Утверждён' };
const STEPS = [
  { id: 'sales', title: '1. План продаж', edit: ['finance', 'sales'] },
  { id: 'outflows', title: '2. Оттоки', edit: ['finance'] },
  { id: 'liquidity', title: '3. Свод ликвидности', edit: ['finance', 'treasury'] },
  { id: 'opex', title: '4. Расходы и аллокация', edit: ['finance', 'owner'] },
  { id: 'actuarial', title: '5. Актуарный модуль', edit: ['actuary'] },
  { id: 'amc', title: '6. Бюджет УК', edit: ['finance'] },
  { id: 'reports', title: '7. Итоговые бюджеты', edit: [] },
  { id: 'dicts', title: 'Справочники', edit: ['finance'] },
  { id: 'log', title: 'Журнал и уведомления', edit: [] },
];

/* ---------- утилиты ---------- */
const z = () => Array(12).fill(0);
const sum = a => a.reduce((s, v) => s + (+v || 0), 0);
const r1 = v => Math.round(v * 10) / 10;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/ё/g, 'е');
function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  if (v == null) return 0;
  const n = parseFloat(String(v).replace(/[\s ]/g, '').replace(',', '.').replace('%', ''));
  return isFinite(n) ? n : 0;
}
function fmt(v, d = 1) {
  if (v == null || !isFinite(v)) return '—';
  if (Math.abs(v) < 0.05 && d === 1) v = 0;
  return (+v).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const neg = v => (v < -0.04 ? 'neg' : '');
const now = () => new Date().toLocaleString('ru-RU');

/* ---------- демо‑данные ---------- */
function demoData(key = 'base') {
  const f = SCEN_F[key];
  const products = ['Накопительное страхование', 'Пенсионный аннуитет', 'Страхование от НС'];
  const branches = ['Алматы', 'Астана', 'Шымкент'];
  const season = [0.8, 0.85, 0.95, 1, 1, 1.05, 0.95, 0.9, 1.05, 1.1, 1.15, 1.3];
  const base = { 'Алматы': [60, 35, 15], 'Астана': [45, 25, 12], 'Шымкент': [25, 15, 8] };
  const sales = [];
  branches.forEach(b => products.forEach((p, j) => sales.push({ branch: b, product: p, m: season.map(s => r1(base[b][j] * s * f)) })));
  const prem = products.map((p, j) => season.map(s => branches.reduce((a, b) => a + base[b][j] * s * f, 0)));
  const flat = v => Array(12).fill(r1(v));
  const stress = key === 'pess' ? 1.3 : 1;
  const outflows = [
    ...products.map((p, j) => ({ item: 'Выплаты клиентам по услугам', product: p, m: flat([8, 12, 3][j] * stress) })),
    ...products.slice(0, 2).map((p, j) => ({ item: 'Выкупные суммы', product: p, m: flat([5, 2][j] * stress) })),
    ...products.map((p, j) => ({ item: 'Комиссии агентам', product: p, m: prem[j].map(v => r1(v * [0.07, 0.05, 0.12][j])) })),
    { item: 'Оплата услуг', product: GENERAL, m: flat(6) },
    { item: 'Прочие', product: GENERAL, m: flat(2) },
  ];
  const A = (a, b, c) => ({ [products[0]]: a, [products[1]]: b, [products[2]]: c });
  const opex = [
    { item: 'Фонд оплаты труда продаж', monthly: 25, alloc: A(40, 30, 20) },
    { item: 'Маркетинг и реклама', monthly: 8, alloc: A(40, 30, 30) },
    { item: 'Андеррайтинг и выпуск полисов', monthly: 4, alloc: A(50, 30, 20) },
    { item: 'ИТ и сопровождение систем', monthly: 10, alloc: A(10, 10, 10) },
    { item: 'Аренда и содержание офисов', monthly: 6, alloc: A(0, 0, 0) },
    { item: 'Административный персонал', monthly: 12, alloc: A(0, 0, 0) },
  ];
  return {
    products, branches,
    outflowItems: ['Выплаты клиентам по услугам', 'Выкупные суммы', 'Комиссии агентам', 'Оплата услуг', 'Прочие'],
    sales, outflows, opex,
    minReserve: 150,
    approved: false, approvedAt: null,
    actuarial: {},
    amcDict: [
      { name: 'Ценные бумаги по справедливой стоимости', kind: 'balance', aliases: 'ценные бумаги, цб, ценные бумаги по сс' },
      { name: 'РЕПО', kind: 'balance', aliases: 'репо, обратное репо' },
      { name: 'Купонный доход', kind: 'pl', aliases: 'купон, доходы по ценным бумагам, купонный доход по цб' },
      { name: 'Переоценка', kind: 'pl', aliases: 'переоценка ценных бумаг, переоценка цб' },
    ],
    amc: { rows: [], uploads: [] },
    status: 'draft',
  };
}
function initStore() {
  return { role: 'finance', scenario: 'base', tab: 'sales', scen: { base: demoData('base'), pess: demoData('pess'), opt: demoData('opt') }, log: [], notes: [] };
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(LS_KEY)); if (s && s.scen && s.scen.base) return s; } catch (e) { /* нет доступа */ }
  return null;
}
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* хранилище недоступно */ } }

let S = load() || initStore();
let flash = null;
let showNotes = false;
const D = () => S.scen[S.scenario];

function log(action, details = '') {
  S.log.unshift({ at: now(), role: ROLES[S.role], scenario: SCEN[S.scenario], action, details });
  if (S.log.length > 500) S.log.length = 500;
}
function notify(to, text) { S.notes.unshift({ to, text, at: now(), read: false, scenario: SCEN[S.scenario] }); }

/* ---------- права ---------- */
function lockReason(step) {
  const d = D();
  if (d.status !== 'draft') return `Версия «${SCEN[S.scenario]}» в статусе «${STATUS[d.status]}» — изменения заблокированы.`;
  const st = STEPS.find(s => s.id === step);
  if (st && !st.edit.includes(S.role)) return `Роль «${ROLES[S.role]}» может только просматривать этот модуль.`;
  if ((step === 'sales' || step === 'opex') && d.approved) return 'План продаж и прямые затраты утверждены и заморожены для актуариев. Снимите утверждение, чтобы изменить.';
  if (step === 'actuarial' && !d.approved) return 'Модуль станет доступен после утверждения плана продаж и прямых затрат (шаг 4).';
  return '';
}
const canEdit = step => !lockReason(step);

/* ---------- расчёты ---------- */
function calc(d) {
  const P = d.products;
  const premByProd = Object.fromEntries(P.map(p => [p, z()]));
  const premByBranch = Object.fromEntries(d.branches.map(b => [b, z()]));
  const inflow = z();
  d.sales.forEach(r => r.m.forEach((v, i) => {
    v = +v || 0; inflow[i] += v;
    if (premByProd[r.product]) premByProd[r.product][i] += v;
    if (premByBranch[r.branch]) premByBranch[r.branch][i] += v;
  }));

  const opexMonthly = sum(d.opex.map(o => o.monthly));
  const directByProd = Object.fromEntries(P.map(p => [p, 0]));
  const opexRows = d.opex.map(o => {
    let pct = 0, dir = 0;
    P.forEach(p => { const a = +(o.alloc || {})[p] || 0; pct += a; const v = (+o.monthly || 0) * a / 100; dir += v; directByProd[p] += v; });
    return { pct, dir, ind: (+o.monthly || 0) - dir, bad: pct > 100.0001 || pct < 0 };
  });
  const directTotal = sum(Object.values(directByProd));
  const indirect = opexMonthly - directTotal;

  const articles = z();
  const outByProd = Object.fromEntries([...P, GENERAL].map(p => [p, z()]));
  const outByItem = {};
  d.outflows.forEach(r => {
    const key = P.includes(r.product) ? r.product : GENERAL;
    r.m.forEach((v, i) => { v = +v || 0; articles[i] += v; outByProd[key][i] += v; (outByItem[r.item] = outByItem[r.item] || z())[i] += v; });
  });
  P.forEach(p => { outByProd[p] = outByProd[p].map(v => v + directByProd[p]); });
  outByProd[GENERAL] = outByProd[GENERAL].map(v => v + indirect);
  const outflow = articles.map(v => v + opexMonthly);
  const net = inflow.map((v, i) => v - outflow[i]);
  const cum = []; net.reduce((a, v, i) => (cum[i] = a + v), 0);
  const res = +d.minReserve || 0;
  const toAMC = cum.map(v => Math.max(0, v - res));
  const transfer = toAMC.map((v, i) => v - (i ? toAMC[i - 1] : 0));
  const below = cum.map(v => v < res);

  const act = d.actuarial || {};
  const actFilled = d.approved && P.length > 0 && P.every(p => act[p] && ['reserve', 'income', 'expense'].every(k => act[p][k] !== '' && act[p][k] != null));
  const reserves = z(), insIncome = z(), insExpense = z();
  const actByProd = {};
  P.forEach(p => {
    const a = act[p] || {};
    let c = 0; const cumPrem = premByProd[p].map(v => (c += v));
    const r = cumPrem.map(v => v * num(a.reserve) / 100);
    const ii = premByProd[p].map(v => v * num(a.income) / 100);
    const ee = premByProd[p].map(v => v * num(a.expense) / 100);
    actByProd[p] = { reserve: r, income: ii, expense: ee };
    for (let i = 0; i < 12; i++) { reserves[i] += r[i]; insIncome[i] += ii[i]; insExpense[i] += ee[i]; }
  });

  const amcByName = {}; d.amc.rows.forEach(r => { amcByName[r.name] = r.m; });
  const balItems = d.amcDict.filter(x => x.kind === 'balance').map(x => ({ name: x.name, m: amcByName[x.name] || z() }));
  const plItems = d.amcDict.filter(x => x.kind === 'pl').map(x => ({ name: x.name, m: amcByName[x.name] || z() }));
  const amcLoaded = d.amc.rows.length > 0;

  const acq = z().map(() => directTotal);
  const insResult = insIncome.map((v, i) => v - insExpense[i] - acq[i]);
  const invest = z().map((_, i) => sum(plItems.map(x => x.m[i])));
  const ind = z().map(() => indirect);
  const pbt = insResult.map((v, i) => v + invest[i] - ind[i]);
  const cash = cum.map(v => Math.min(v, res));
  const assets = cash.map((v, i) => v + sum(balItems.map(x => x.m[i])));
  const capital = assets.map((v, i) => v - reserves[i]);

  const totOutProd = sum(Object.values(outByProd).map(sum));
  const totPremProd = sum(Object.values(premByProd).map(sum));
  const allocOk = !opexRows.some(r => r.bad) && Math.abs(directTotal + indirect - opexMonthly) < 1e-6;
  const flowOk = Math.abs(totOutProd - sum(outflow)) < 0.01 && Math.abs(totPremProd - sum(inflow)) < 0.01;
  const belowMonths = MONTHS.filter((m, i) => below[i]);
  const negCap = MONTHS.filter((m, i) => capital[i] < -0.04);
  const balOk = assets.every((a, i) => Math.abs(a - (reserves[i] + capital[i])) < 0.01);
  const checks = [
    { st: allocOk ? 'ok' : 'bad', t: 'Аллокация = 100%', d: allocOk ? 'Прямые + косвенные расходы = операционные расходы, доли по статьям не превышают 100%.' : 'Есть статьи с суммой долей больше 100% (шаг 4).' },
    { st: flowOk ? 'ok' : 'bad', t: 'Денежный поток сходится с ликвидностью', d: flowOk ? 'Оттоки по продуктам и премии по продуктам совпадают с итогами свода.' : 'Есть строки с продуктами вне справочника — итоги по продуктам не совпадают со сводом.' },
    { st: belowMonths.length ? 'warn' : 'ok', t: 'Остаток не ниже минимального резерва', d: belowMonths.length ? `Остаток ниже резерва: ${belowMonths.join(', ')}.` : 'Во всех месяцах остаток покрывает минимальный резерв.' },
    { st: d.approved ? 'ok' : 'warn', t: 'План продаж и прямые затраты утверждены', d: d.approved ? `Утверждено ${d.approvedAt}.` : 'Утвердите на шаге 4.' },
    { st: actFilled ? 'ok' : 'warn', t: 'Актуарный модуль заполнен', d: actFilled ? 'Параметры введены по всем продуктам.' : 'Ожидается ввод актуарного департамента (шаг 5).' },
    { st: amcLoaded ? 'ok' : 'warn', t: 'Бюджет УК загружен', d: amcLoaded ? `Загружено статей: ${d.amc.rows.length}.` : 'Загрузите файл управляющей компании (шаг 6).' },
    { st: !(actFilled && amcLoaded) ? 'warn' : (negCap.length ? 'bad' : 'ok'), t: 'Капитал неотрицателен', d: !(actFilled && amcLoaded) ? 'Проверка будет выполнена после шагов 5 и 6.' : (negCap.length ? `Отрицательный капитал: ${negCap.join(', ')}.` : 'Капитал положителен во всех месяцах.') },
    { st: balOk ? 'ok' : 'bad', t: 'Баланс сходится', d: 'Активы = страховые обязательства + капитал.' },
  ];
  return { P, premByProd, premByBranch, inflow, opexMonthly, opexRows, directByProd, directTotal, indirect, articles, outByProd, outByItem, outflow, net, cum, res, toAMC, transfer, below, actFilled, actByProd, reserves, insIncome, insExpense, balItems, plItems, amcLoaded, acq, insResult, invest, ind, pbt, cash, assets, capital, checks };
}

/* ---------- HTML‑хелперы ---------- */
function thead(labels, { total = 'Итого', extra = [] } = {}) {
  return `<thead><tr>${labels.map(l => `<th class="l">${l}</th>`).join('')}${MONTHS.map(m => `<th>${m}</th>`).join('')}${total ? `<th>${total}</th>` : ''}${extra.map(x => `<th>${x}</th>`).join('')}</tr></thead>`;
}
function mrow(labels, m, { cls = '', total = true, totalVal, cellCls } = {}) {
  const t = totalVal != null ? totalVal : sum(m);
  return `<tr class="${cls}">${labels.map(l => `<td class="l" title="${esc(String(l).replace(/<[^>]+>/g, ''))}">${l}</td>`).join('')}${m.map((v, i) => `<td class="${neg(v)} ${cellCls ? cellCls(i) : ''}">${fmt(v)}</td>`).join('')}${total ? `<td class="tot ${neg(t)}">${fmt(t)}</td>` : ''}</tr>`;
}
const hdrow = (text, span) => `<tr class="hd"><td colspan="${span}">${text}</td></tr>`;
function cellInput(path, v, ed, label, cls = '') {
  return `<input class="cell ${cls}" inputmode="decimal" data-k="${path}" data-l="${esc(label)}" value="${esc(v === '' || v == null ? '' : r1(+v))}" ${ed ? '' : 'disabled'}>`;
}
function textInput(path, v, ed, label) {
  return `<input class="cell wide" data-k="${path}" data-type="text" data-l="${esc(label)}" value="${esc(v)}" ${ed ? '' : 'disabled'}>`;
}
function sel(path, options, v, ed, label) {
  const opts = options.includes(v) ? options : [v, ...options];
  return `<select data-k="${path}" data-l="${esc(label)}" ${ed ? '' : 'disabled'}>${opts.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
}
const tw = inner => `<div class="tw"><table>${inner}</table></div>`;
function uploadBtn(module, ed, text = 'Загрузить Excel / CSV') {
  return `<label class="btn file ${ed ? '' : 'disabled'}">⬆ ${text}<input type="file" accept=".xlsx,.xls,.csv" data-upload="${module}" ${ed ? '' : 'disabled'}></label>`;
}
const tplBtn = (module, text = 'Скачать шаблон') => `<button class="btn" data-act="tpl" data-m="${module}">⬇ ${text}</button>`;
const lockMsg = step => { const r = lockReason(step); return r ? `<div class="alert warn">🔒 ${esc(r)}</div>` : ''; };
const kpi = (label, v, suffix = '') => `<div class="kpi ${v < -0.04 ? 'neg' : ''}"><span class="muted">${label}</span><b>${fmt(v)}${suffix}</b></div>`;

/* ---------- экраны ---------- */
function viewSales(d, c) {
  const ed = canEdit('sales');
  const rows = d.sales.map((r, i) => {
    const lbl = `План продаж · ${r.branch} · ${r.product}`;
    return `<tr><td class="l">${sel(`sales.${i}.branch`, d.branches, r.branch, ed, lbl + ' · филиал')}</td><td class="l">${sel(`sales.${i}.product`, d.products, r.product, ed, lbl + ' · продукт')}</td>${r.m.map((v, k) => `<td>${cellInput(`sales.${i}.m.${k}`, v, ed, `${lbl} · ${MONTHS[k]}`)}</td>`).join('')}<td class="tot">${fmt(sum(r.m))}</td><td>${ed ? `<button class="iconbtn" title="Удалить строку" data-act="del" data-p="sales" data-i="${i}">✕</button>` : ''}</td></tr>`;
  }).join('');
  return `<h2>План продаж</h2><p class="muted">Страховая премия по филиалам и продуктам, млн ₸. Результат модуля — приток денежных средств.</p>
  ${lockMsg('sales')}
  <div class="toolbar">
    <select id="newBranch" ${ed ? '' : 'disabled'}>${d.branches.map(b => `<option>${esc(b)}</option>`).join('')}</select>
    <select id="newProduct" ${ed ? '' : 'disabled'}>${d.products.map(b => `<option>${esc(b)}</option>`).join('')}</select>
    <button class="btn" data-act="addSales" ${ed ? '' : 'disabled'}>+ Добавить строку</button>
    <span class="grow"></span>${uploadBtn('sales', ed)}${tplBtn('sales')}
  </div>
  <p class="muted"><small>Формат загрузки: Филиал | Продукт | Янв … Дек. Первая строка — заголовки. Строки с неизвестным продуктом пропускаются; загрузка заменяет текущие данные.</small></p>
  ${tw(thead(['Филиал', 'Продукт'], { extra: [''] }) + `<tbody>${rows}${mrow(['Итого премия', ''], c.inflow, { cls: 'sum' })}</tbody>`)}
  <h3>Итоги по продуктам</h3>
  ${tw(thead(['Продукт']) + `<tbody>${d.products.map(p => mrow([esc(p)], c.premByProd[p])).join('')}${mrow(['Итого'], c.inflow, { cls: 'sum' })}</tbody>`)}
  <h3>Итоги по филиалам</h3>
  ${tw(thead(['Филиал']) + `<tbody>${d.branches.map(b => mrow([esc(b)], c.premByBranch[b])).join('')}${mrow(['Итого'], c.inflow, { cls: 'sum' })}</tbody>`)}`;
}

function viewOutflows(d, c) {
  const ed = canEdit('outflows');
  const prodOpts = [...d.products, GENERAL];
  const rows = d.outflows.map((r, i) => {
    const lbl = `Оттоки · ${r.item} · ${r.product}`;
    return `<tr><td class="l">${sel(`outflows.${i}.item`, d.outflowItems, r.item, ed, lbl + ' · статья')}</td><td class="l">${sel(`outflows.${i}.product`, prodOpts, r.product, ed, lbl + ' · продукт')}</td>${r.m.map((v, k) => `<td>${cellInput(`outflows.${i}.m.${k}`, v, ed, `${lbl} · ${MONTHS[k]}`)}</td>`).join('')}<td class="tot">${fmt(sum(r.m))}</td><td>${ed ? `<button class="iconbtn" title="Удалить строку" data-act="del" data-p="outflows" data-i="${i}">✕</button>` : ''}</td></tr>`;
  }).join('');
  const opexRow = z().map(() => c.opexMonthly);
  return `<h2>Оттоки денежных средств</h2><p class="muted">Выплаты, выкупные суммы, комиссии, услуги и прочие оттоки, млн ₸. Операционные расходы подтягиваются из шага 4.</p>
  ${lockMsg('outflows')}
  <div class="toolbar">
    <select id="newItem" ${ed ? '' : 'disabled'}>${d.outflowItems.map(b => `<option>${esc(b)}</option>`).join('')}</select>
    <select id="newOutProd" ${ed ? '' : 'disabled'}>${prodOpts.map(b => `<option>${esc(b)}</option>`).join('')}</select>
    <button class="btn" data-act="addOutflow" ${ed ? '' : 'disabled'}>+ Добавить строку</button>
    <span class="grow"></span>${uploadBtn('outflows', ed)}${tplBtn('outflows')}
  </div>
  <p class="muted"><small>Формат загрузки: Статья | Продукт (или «Общие») | Янв … Дек.</small></p>
  ${tw(thead(['Статья', 'Продукт'], { extra: [''] }) + `<tbody>${rows}${mrow(['Итого по статьям', ''], c.articles, { cls: 'sub' })}${mrow(['Операционные расходы', '<span class="muted">из шага 4</span>'], opexRow)}${mrow(['Итого отток', ''], c.outflow, { cls: 'sum' })}</tbody>`)}
  <h3>Оттоки по продуктам</h3>
  <p class="muted"><small>Продукт = его статьи + прямые операционные расходы по матрице аллокации; «Общие» = общие статьи + косвенные расходы.</small></p>
  ${tw(thead(['Продукт']) + `<tbody>${[...d.products, GENERAL].map(p => mrow([esc(p)], c.outByProd[p])).join('')}${mrow(['Итого'], z().map((_, i) => sum(Object.values(c.outByProd).map(a => a[i]))), { cls: 'sum' })}</tbody>`)}
  <h3>Оттоки по статьям</h3>
  ${tw(thead(['Статья']) + `<tbody>${Object.keys(c.outByItem).map(k => mrow([esc(k)], c.outByItem[k])).join('')}${mrow(['Операционные расходы'], opexRow)}${mrow(['Итого'], c.outflow, { cls: 'sum' })}</tbody>`)}`;
}

function viewLiquidity(d, c) {
  const ed = canEdit('liquidity');
  const low = i => (c.below[i] ? 'lowcell' : '');
  const bm = MONTHS.filter((m, i) => c.below[i]);
  return `<h2>Свод ликвидности</h2><p class="muted">Чистый поток и накопленный остаток по месяцам; сумма сверх минимального резерва передаётся управляющей компании, млн ₸.</p>
  ${lockMsg('liquidity')}
  <div class="toolbar"><label for="minRes">Минимальный резерв ликвидности, млн ₸</label>
    <input id="minRes" type="number" step="1" min="0" data-k="minReserve" data-l="Минимальный резерв ликвидности" value="${esc(d.minReserve)}" ${ed ? '' : 'disabled'} style="width:110px"></div>
  ${bm.length ? `<div class="alert bad">⚠ Остаток ниже минимального резерва: <b>${bm.join(', ')}</b>. Необходимо скорректировать план продаж или оттоков.</div>` : '<div class="alert ok">✓ Во всех месяцах остаток покрывает минимальный резерв.</div>'}
  <div class="kpis">${kpi('Приток за год', sum(c.inflow))}${kpi('Отток за год', sum(c.outflow))}${kpi('Чистый поток за год', sum(c.net))}${kpi('К передаче УК на конец года', c.toAMC[11])}</div>
  ${tw(thead(['Показатель']) + `<tbody>
    ${mrow(['Приток (страховая премия)'], c.inflow)}
    ${mrow(['Отток'], c.outflow.map(v => -v))}
    ${mrow(['Чистый поток'], c.net, { cls: 'sub' })}
    ${mrow(['Накопленный остаток'], c.cum, { cls: 'sub', totalVal: c.cum[11], cellCls: low })}
    ${mrow(['Минимальный резерв'], z().map(() => c.res), { totalVal: c.res })}
    ${mrow(['К передаче УК (накопленно)'], c.toAMC, { cls: 'sum', totalVal: c.toAMC[11] })}
    ${mrow(['Передача УК за месяц'], c.transfer)}
  </tbody>`)}
  <p class="muted"><small>«Итого» для остатков — значение на конец года.</small></p>`;
}

function viewOpex(d, c) {
  const ed = canEdit('opex');
  const P = d.products;
  const rows = d.opex.map((o, i) => {
    const r = c.opexRows[i]; const lbl = `Расходы · ${o.item}`;
    return `<tr><td class="l">${textInput(`opex.${i}.item`, o.item, ed, lbl + ' · название')}</td><td>${cellInput(`opex.${i}.monthly`, o.monthly, ed, lbl + ' · сумма в месяц')}</td>
      ${P.map(p => `<td>${cellInput(`opex.${i}.alloc.${encodeURIComponent(p)}`, (o.alloc || {})[p] ?? 0, ed, `${lbl} · % ${p}`)}</td>`).join('')}
      <td class="${r.bad ? 'badcell' : 'okcell'}">${fmt(r.pct, 0)}%</td><td>${fmt(Math.max(0, 100 - r.pct), 0)}%</td><td>${fmt(r.dir)}</td><td>${fmt(r.ind)}</td><td>${fmt((+o.monthly || 0) * 12)}</td>
      <td>${ed ? `<button class="iconbtn" title="Удалить статью" data-act="del" data-p="opex" data-i="${i}">✕</button>` : ''}</td></tr>`;
  }).join('');
  const bad = c.opexRows.some(r => r.bad);
  const finance = S.role === 'finance' && d.status === 'draft';
  return `<h2>Операционные расходы и матрица аллокации</h2>
  <p class="muted">Доля статьи на продукт = прямые (аквизиционные) расходы по страхованию. Остаток до 100% — косвенные расходы, остаются в операционных расходах ОПиУ. Суммы в млн ₸ в месяц.</p>
  ${lockMsg('opex')}
  <div class="toolbar"><button class="btn" data-act="addOpex" ${ed ? '' : 'disabled'}>+ Добавить статью</button><span class="grow"></span>${uploadBtn('opex', ed)}${tplBtn('opex')}</div>
  <p class="muted"><small>Формат загрузки: Статья | Сумма в месяц | ${P.map((p, i) => `% на продукт ${i + 1} (${esc(p)})`).join(' | ')}.</small></p>
  ${bad ? '<div class="alert bad">⚠ Сумма долей по некоторым статьям превышает 100%. Исправьте матрицу аллокации перед утверждением.</div>' : ''}
  ${tw(`<thead><tr><th class="l">Статья</th><th>В месяц</th>${P.map(p => `<th title="${esc(p)}">% ${esc(p.length > 14 ? p.slice(0, 13) + '…' : p)}</th>`).join('')}<th>Σ прямых</th><th>Косв. %</th><th>Прямые</th><th>Косвенные</th><th>За год</th><th></th></tr></thead>
  <tbody>${rows}<tr class="sum"><td class="l">Итого</td><td>${fmt(c.opexMonthly)}</td>${P.map(p => `<td>${fmt(c.directByProd[p])}</td>`).join('')}<td></td><td></td><td>${fmt(c.directTotal)}</td><td>${fmt(c.indirect)}</td><td>${fmt(c.opexMonthly * 12)}</td><td></td></tr></tbody>`)}
  <h3>Результат аллокации</h3>
  ${tw(`<thead><tr><th class="l">Показатель</th><th>В месяц</th><th>За год</th></tr></thead><tbody>
    ${P.map(p => `<tr><td class="l">Аквизиционные расходы · ${esc(p)}</td><td>${fmt(c.directByProd[p])}</td><td>${fmt(c.directByProd[p] * 12)}</td></tr>`).join('')}
    <tr class="sub"><td class="l">Итого прямые (аквизиционные)</td><td>${fmt(c.directTotal)}</td><td>${fmt(c.directTotal * 12)}</td></tr>
    <tr class="sub"><td class="l">Косвенные (остаются в опер. расходах ОПиУ)</td><td>${fmt(c.indirect)}</td><td>${fmt(c.indirect * 12)}</td></tr>
    <tr class="sum"><td class="l">Операционные расходы всего</td><td>${fmt(c.opexMonthly)}</td><td>${fmt(c.opexMonthly * 12)}</td></tr></tbody>`)}
  <div class="card" style="margin-top:16px">
    <h3 style="margin-top:0">Утверждение для актуарного департамента</h3>
    ${d.approved
      ? `<div class="alert ok">✓ План продаж и прямые затраты утверждены ${esc(d.approvedAt)}. Актуарный департамент уведомлён, входные данные заморожены.</div>
         <button class="btn danger" data-act="unapprove" ${finance ? '' : 'disabled'}>Снять утверждение</button>`
      : `<p>Кнопка фиксирует план продаж и прямые затраты и отправляет уведомление актуарному департаменту о необходимости заполнить модуль по продуктам.</p>
         <button class="btn primary" data-act="approve" ${finance && !bad ? '' : 'disabled'}>✓ Утвердить план продаж и прямые затраты</button>
         ${S.role !== 'finance' ? '<p class="muted"><small>Доступно роли «Финансы / бюджетирование».</small></p>' : ''}`}
  </div>`;
}

function viewActuarial(d, c) {
  const P = d.products;
  if (!d.approved) return `<h2>Актуарный модуль</h2>${lockMsg('actuarial')}<p class="muted">После утверждения на шаге 4 актуарный департамент получит уведомление и сможет заполнить активы, обязательства, страховые доходы и расходы по продуктам.</p>`;
  const ed = canEdit('actuarial');
  const a = d.actuarial || {};
  const rows = P.map(p => {
    const v = a[p] || {}; const k = encodeURIComponent(p);
    return `<tr><td class="l">${esc(p)}</td>${['reserve', 'income', 'expense'].map((f, j) => `<td>${cellInput(`actuarial.${k}.${f}`, v[f] ?? '', ed, `Актуарный модуль · ${p} · ${['Резерв %', 'Страх. доход %', 'Страх. расходы %'][j]}`)}</td>`).join('')}
      <td>${fmt(c.actByProd[p].reserve[11])}</td><td>${fmt(sum(c.actByProd[p].income))}</td><td>${fmt(sum(c.actByProd[p].expense))}</td></tr>`;
  }).join('');
  return `<h2>Актуарный модуль</h2>
  <p class="muted">Ввод по продуктам: страховые обязательства (резервы) и страховые доходы и расходы. В текущей версии — параметры в % (резерв от накопленной премии, доход и расходы от премии).</p>
  ${lockMsg('actuarial')}
  <h3>Замороженные входные данные</h3>
  ${tw(`<thead><tr><th class="l">Продукт</th><th>Премия за год</th><th>Прямые аквизиционные расходы за год</th></tr></thead><tbody>
    ${P.map(p => `<tr><td class="l">${esc(p)}</td><td>${fmt(sum(c.premByProd[p]))}</td><td>${fmt(c.directByProd[p] * 12)}</td></tr>`).join('')}
    <tr class="sum"><td class="l">Итого</td><td>${fmt(sum(c.inflow))}</td><td>${fmt(c.directTotal * 12)}</td></tr></tbody>`)}
  <div class="toolbar" style="margin-top:16px"><button class="btn" data-act="actDemo" ${ed ? '' : 'disabled'}>Заполнить тестовыми значениями</button><span class="grow"></span>${uploadBtn('actuarial', ed)}${tplBtn('actuarial')}</div>
  <p class="muted"><small>Формат загрузки: Продукт | Резерв % | Страх. доход % | Страх. расходы %.</small></p>
  ${c.actFilled ? '<div class="alert ok">✓ Модуль заполнен по всем продуктам.</div>' : '<div class="alert warn">Заполните параметры по всем продуктам.</div>'}
  ${tw(`<thead><tr><th class="l">Продукт</th><th>Резерв %</th><th>Страх. доход %</th><th>Страх. расходы %</th><th>Обязательства на конец года</th><th>Страх. доход за год</th><th>Страх. расходы за год</th></tr></thead>
  <tbody>${rows}<tr class="sum"><td class="l">Итого</td><td></td><td></td><td></td><td>${fmt(c.reserves[11])}</td><td>${fmt(sum(c.insIncome))}</td><td>${fmt(sum(c.insExpense))}</td></tr></tbody>`)}
  <h3>Помесячно</h3>
  ${tw(thead(['Показатель']) + `<tbody>${mrow(['Страховые обязательства (на конец месяца)'], c.reserves, { totalVal: c.reserves[11] })}${mrow(['Страховой доход'], c.insIncome)}${mrow(['Страховые расходы'], c.insExpense)}</tbody>`)}`;
}

function viewAmc(d, c) {
  const ed = canEdit('amc');
  const last = d.amc.uploads[0];
  const span = 14;
  return `<h2>Бюджет управляющей компании</h2>
  <p class="muted">Загрузка файла в стандартной форме: первая колонка — наименование статьи, далее 12 месяцев (Янв … Дек). Первая строка каждого листа — заголовки. Значения в млн ₸.</p>
  ${lockMsg('amc')}
  <div class="toolbar">${uploadBtn('amc', ed, 'Загрузить файл УК')}${tplBtn('amc')}<button class="btn" data-act="amcDemo" ${ed ? '' : 'disabled'}>Сформировать тестовый бюджет УК</button>
    <span class="grow"></span><button class="btn danger" data-act="amcClear" ${ed && c.amcLoaded ? '' : 'disabled'}>Очистить</button></div>
  ${last ? `<div class="alert ${last.unmatched.length || last.errors.length ? 'warn' : 'ok'}">Загрузка v${d.amc.uploads.length} (${esc(last.file)}, ${esc(last.at)}): принято статей — <b>${last.accepted}</b>.
     ${last.unmatched.length ? `<br>Несопоставленные статьи (добавьте в справочник или исправьте название):<ul>${last.unmatched.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
     ${last.errors.length ? `<br>Ошибки:<ul>${last.errors.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}</div>` : ''}
  <h3>Справочник статей УК</h3>
  <p class="muted"><small>${d.amcDict.map(x => `<b>${esc(x.name)}</b> (${x.kind === 'balance' ? 'баланс' : 'ОПиУ'})`).join(' · ')}. Перечень расширяется в «Справочниках».</small></p>
  ${c.amcLoaded ? tw(thead(['Статья'], { total: 'Итого / на конец' }) + `<tbody>
    ${hdrow('Баланс (на конец месяца)', span)}${c.balItems.map(x => mrow([esc(x.name)], x.m, { totalVal: x.m[11] })).join('')}
    ${hdrow('ОПиУ', span)}${c.plItems.map(x => mrow([esc(x.name)], x.m)).join('')}
  </tbody>`) : '<div class="alert info">Файл ещё не загружен. Используйте «Скачать шаблон» как стандартную форму для управляющей компании.</div>'}
  ${d.amc.uploads.length ? `<h3>История загрузок</h3>${tw(`<thead><tr><th class="l">Версия</th><th class="l">Файл</th><th class="l">Время</th><th>Принято</th><th>Несопоставлено</th></tr></thead><tbody>${d.amc.uploads.map((u, i) => `<tr><td class="l">v${d.amc.uploads.length - i}</td><td class="l">${esc(u.file)}</td><td class="l">${esc(u.at)}</td><td>${u.accepted}</td><td>${u.unmatched.length}</td></tr>`).join('')}</tbody>`)}` : ''}`;
}

function viewReports(d, c) {
  const span = 14;
  const lowCap = i => (c.capital[i] < -0.04 ? 'lowcell' : '');
  return `<h2>Итоговые бюджеты: баланс и ОПиУ</h2>
  <p class="muted">Сценарий «${SCEN[S.scenario]}», ${YEAR} год, млн ₸.</p>
  <div class="toolbar"><button class="btn primary" data-act="export">⬇ Выгрузить бюджеты в Excel</button></div>
  <h3>Контрольные проверки</h3>
  <ul class="checks">${c.checks.map(k => `<li class="${k.st}"><span class="ic">${k.st === 'ok' ? '✓' : k.st === 'warn' ? '!' : '✕'}</span><div><b>${esc(k.t)}</b><br><small>${esc(k.d)}</small></div></li>`).join('')}</ul>
  <div class="kpis">${kpi('Страховой доход', sum(c.insIncome))}${kpi('Результат страховой деятельности', sum(c.insResult))}${kpi('Инвестиционный результат', sum(c.invest))}${kpi('Прибыль до налогообложения', sum(c.pbt))}${kpi('Капитал на конец года', c.capital[11])}</div>
  <h3>Бюджет ОПиУ</h3>
  ${tw(thead(['Статья']) + `<tbody>
    ${mrow(['Страховой доход'], c.insIncome)}
    ${mrow(['Страховые расходы'], c.insExpense.map(v => -v))}
    ${mrow(['Аквизиционные расходы (прямые)'], c.acq.map(v => -v))}
    ${mrow(['= Результат страховой деятельности'], c.insResult, { cls: 'sub' })}
    ${c.plItems.map(x => mrow([esc(x.name)], x.m)).join('')}
    ${mrow(['= Инвестиционный результат'], c.invest, { cls: 'sub' })}
    ${mrow(['Косвенные операционные расходы'], c.ind.map(v => -v))}
    ${mrow(['= Прибыль до налогообложения'], c.pbt, { cls: 'sum' })}
  </tbody>`)}
  <h3>Бюджет баланса (на конец месяца)</h3>
  ${tw(thead(['Статья'], { total: 'На конец года' }) + `<tbody>
    ${hdrow('Активы', span)}
    ${mrow(['Денежные средства'], c.cash, { totalVal: c.cash[11] })}
    ${c.balItems.map(x => mrow([esc(x.name)], x.m, { totalVal: x.m[11] })).join('')}
    ${mrow(['Итого активы'], c.assets, { cls: 'sum', totalVal: c.assets[11] })}
    ${hdrow('Обязательства и капитал', span)}
    ${mrow(['Страховые обязательства'], c.reserves, { totalVal: c.reserves[11] })}
    ${mrow(['Капитал'], c.capital, { totalVal: c.capital[11], cellCls: lowCap })}
    ${mrow(['Итого обязательства и капитал'], c.reserves.map((v, i) => v + c.capital[i]), { cls: 'sum', totalVal: c.reserves[11] + c.capital[11] })}
  </tbody>`)}
  <p class="muted"><small>Денежные средства = накопленный остаток в пределах минимального резерва (сумма сверх резерва передаётся УК). Капитал = активы − страховые обязательства.</small></p>`;
}

function viewDicts(d) {
  const ed = canEdit('dicts');
  const list = (type, title, items, hint) => `<div class="card"><h3 style="margin-top:0">${title}</h3><p class="muted"><small>${hint}</small></p><ul>
    ${items.map((x, i) => `<li><input type="text" data-dict="${type}" data-i="${i}" value="${esc(x)}" ${ed ? '' : 'disabled'}><button class="iconbtn" title="Удалить" data-act="dictDel" data-t="${type}" data-i="${i}" ${ed ? '' : 'disabled'}>✕</button></li>`).join('')}
    </ul><div class="toolbar"><input type="text" id="new_${type}" placeholder="Новое значение" ${ed ? '' : 'disabled'}><button class="btn sm" data-act="dictAdd" data-t="${type}" ${ed ? '' : 'disabled'}>+ Добавить</button></div></div>`;
  return `<h2>Справочники</h2><p class="muted">Переименование автоматически обновляет все строки бюджета сценария «${SCEN[S.scenario]}». Удаление продукта или филиала удаляет связанные строки.</p>
  ${lockMsg('dicts')}
  <div class="dictgrid">
    ${list('products', 'Продукты', d.products, 'Используются в плане продаж, оттоках, матрице аллокации и актуарном модуле.')}
    ${list('branches', 'Филиалы', d.branches, 'Используются в плане продаж.')}
    ${list('outflowItems', 'Статьи оттока', d.outflowItems, 'Статьи модуля «Оттоки».')}
    <div class="card"><h3 style="margin-top:0">Статьи бюджета УК</h3><p class="muted"><small>Название, раздел и синонимы (через запятую) для сопоставления строк файла.</small></p>
      ${d.amcDict.map((x, i) => `<div class="toolbar"><input type="text" data-amcdict="name" data-i="${i}" value="${esc(x.name)}" ${ed ? '' : 'disabled'} style="flex:1;min-width:140px">
        <select data-amcdict="kind" data-i="${i}" ${ed ? '' : 'disabled'}><option value="balance" ${x.kind === 'balance' ? 'selected' : ''}>Баланс</option><option value="pl" ${x.kind === 'pl' ? 'selected' : ''}>ОПиУ</option></select>
        <input type="text" data-amcdict="aliases" data-i="${i}" value="${esc(x.aliases || '')}" placeholder="синонимы" ${ed ? '' : 'disabled'} style="flex:1;min-width:140px">
        <button class="iconbtn" data-act="amcDictDel" data-i="${i}" ${ed ? '' : 'disabled'}>✕</button></div>`).join('')}
      <button class="btn sm" data-act="amcDictAdd" ${ed ? '' : 'disabled'}>+ Добавить статью</button></div>
  </div>`;
}

function viewLog() {
  const mine = S.notes;
  return `<h2>Журнал и уведомления</h2>
  <h3>Уведомления</h3>
  ${mine.length ? tw(`<thead><tr><th class="l">Время</th><th class="l">Адресат</th><th class="l">Сценарий</th><th class="l">Сообщение</th><th class="l">Статус</th></tr></thead><tbody>${mine.map(n => `<tr><td class="l">${esc(n.at)}</td><td class="l">${esc(ROLES[n.to])}</td><td class="l">${esc(n.scenario)}</td><td class="l" style="white-space:normal;max-width:none">${esc(n.text)}</td><td class="l">${n.read ? 'прочитано' : '<b>новое</b>'}</td></tr>`).join('')}</tbody>`) : '<p class="muted">Уведомлений нет.</p>'}
  <h3>Журнал изменений</h3>
  <div class="toolbar"><button class="btn sm" data-act="logClear" ${S.role === 'finance' ? '' : 'disabled'}>Очистить журнал</button></div>
  ${S.log.length ? tw(`<thead><tr><th class="l">Время</th><th class="l">Роль</th><th class="l">Сценарий</th><th class="l">Действие</th><th class="l">Детали</th></tr></thead><tbody>${S.log.map(l => `<tr><td class="l">${esc(l.at)}</td><td class="l">${esc(l.role)}</td><td class="l">${esc(l.scenario)}</td><td class="l">${esc(l.action)}</td><td class="l" style="white-space:normal;max-width:none">${esc(l.details)}</td></tr>`).join('')}</tbody>`) : '<p class="muted">Записей нет.</p>'}`;
}

/* ---------- отрисовка ---------- */
function stepState(id, d, c) {
  switch (id) {
    case 'sales': return d.sales.length ? 'ok' : '';
    case 'outflows': return d.outflows.length ? 'ok' : '';
    case 'liquidity': return c.below.some(Boolean) ? 'bad' : 'ok';
    case 'opex': return c.opexRows.some(r => r.bad) ? 'bad' : d.approved ? 'ok' : 'warn';
    case 'actuarial': return c.actFilled ? 'ok' : d.approved ? 'warn' : '';
    case 'amc': return c.amcLoaded ? 'ok' : '';
    case 'reports': return c.checks.some(k => k.st === 'bad') ? 'bad' : c.checks.every(k => k.st === 'ok') ? 'ok' : 'warn';
    default: return null;
  }
}

function render() {
  const d = D(); const c = calc(d);
  const unread = S.notes.filter(n => n.to === S.role && !n.read).length;
  const st = d.status;
  let statusBtns = '';
  if (st === 'draft' && S.role === 'finance') statusBtns = `<button class="btn sm" data-act="status" data-v="review">Отправить на согласование</button>`;
  if (st === 'review' && S.role === 'cfo') statusBtns = `<button class="btn sm primary" data-act="status" data-v="approved">Утвердить версию</button><button class="btn sm" data-act="status" data-v="draft">Вернуть на доработку</button>`;
  if (st === 'review' && S.role === 'finance') statusBtns = `<button class="btn sm" data-act="status" data-v="draft">Отозвать</button>`;
  if (st === 'approved' && S.role === 'cfo') statusBtns = `<button class="btn sm" data-act="status" data-v="draft">Снять утверждение</button>`;

  document.getElementById('top').innerHTML = `
    <div class="brand"><h1>Бюджет компании по страхованию жизни</h1><small>${YEAR} год · денежные потоки, баланс и ОПиУ · млн ₸</small></div>
    <div class="ctl"><label for="scenSel">Сценарий</label><select id="scenSel">${Object.entries(SCEN).map(([k, v]) => `<option value="${k}" ${k === S.scenario ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <span class="badge ${st}">${STATUS[st]}</span>${statusBtns}</div>
    <div class="ctl"><label for="roleSel">Роль</label><select id="roleSel">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === S.role ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <button class="btn bell" data-act="notes" title="Уведомления" aria-label="Уведомления">🔔${unread ? `<span class="cnt">${unread}</span>` : ''}</button>
      <button class="btn sm" data-act="reset" title="Вернуть тестовые данные">Сброс</button></div>`;

  const notesEl = document.getElementById('notes');
  notesEl.hidden = !showNotes;
  if (showNotes) {
    const mine = S.notes.filter(n => n.to === S.role);
    notesEl.innerHTML = `<b>Уведомления для роли «${esc(ROLES[S.role])}»</b>${mine.length ? mine.slice(0, 8).map(n => `<div class="note">${n.read ? '' : '🔵 '}${esc(n.text)} <small>· ${esc(n.scenario)} · ${esc(n.at)}</small></div>`).join('') : '<div class="note muted">Новых уведомлений нет.</div>'}`;
  }

  document.getElementById('nav').innerHTML = STEPS.map(s => {
    const k = stepState(s.id, d, c);
    const icon = k == null ? '' : `<span class="st ${k}">${k === 'ok' ? '✓' : k === 'bad' ? '!' : k === 'warn' ? '•' : '○'}</span>`;
    return `${s.id === 'dicts' ? '<div class="sep"></div>' : ''}<button class="${S.tab === s.id ? 'on' : ''}" data-act="tab" data-v="${s.id}">${icon || '<span class="st">·</span>'}${s.title}</button>`;
  }).join('');

  const views = { sales: viewSales, outflows: viewOutflows, liquidity: viewLiquidity, opex: viewOpex, actuarial: viewActuarial, amc: viewAmc, reports: viewReports, dicts: viewDicts, log: viewLog };
  const fl = flash ? `<div class="alert ${flash.type}">${esc(flash.text)}${flash.errors && flash.errors.length ? `<ul>${flash.errors.slice(0, 30).map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}</div>` : '';
  document.getElementById('main').innerHTML = fl + views[S.tab](d, c);
}

function rerender() {
  const a = document.activeElement;
  const key = a && (a.dataset.k || a.id) ? (a.dataset.k ? `[data-k="${a.dataset.k}"]` : `#${a.id}`) : null;
  render();
  if (key) { const el = document.querySelector(key); if (el) { el.focus(); if (el.select && el.classList.contains('cell')) el.select(); } }
}

/* ---------- изменение данных ---------- */
function setPath(k, el) {
  const d = D();
  const parts = k.split('.').map(decodeURIComponent);
  const step = parts[0] === 'minReserve' ? 'liquidity' : parts[0];
  if (!canEdit(step)) { render(); return; }
  let o = d;
  for (let i = 0; i < parts.length - 1; i++) {
    if (o[parts[i]] == null) o[parts[i]] = {};
    o = o[parts[i]];
  }
  const last = parts[parts.length - 1];
  const old = o[last];
  const isText = el.dataset.type === 'text' || el.tagName === 'SELECT';
  let val = isText ? el.value.trim() : (el.value.trim() === '' && parts[0] === 'actuarial' ? '' : num(el.value));
  if (!isText && parts[0] !== 'minReserve' && (parts.includes('alloc') || parts[0] === 'actuarial') && val !== '' && val < 0) val = 0;
  if (old === val) return;
  o[last] = val;
  log('Изменение', `${el.dataset.l || k}: ${old ?? '—'} → ${val === '' ? '—' : val}`);
  save();
}

function delRow(path, i) {
  const d = D();
  const step = path;
  if (!canEdit(step)) return;
  const r = d[path][i];
  if (!r) return;
  d[path].splice(i, 1);
  log('Удаление строки', `${STEPS.find(s => s.id === step).title}: ${r.branch || r.item || ''} ${r.product ? '· ' + r.product : ''}`);
}

function renameEntity(type, oldName, newName) {
  const d = D();
  newName = newName.trim();
  if (!newName || newName === oldName) return false;
  if (d[type].includes(newName)) { flash = { type: 'bad', text: `Значение «${newName}» уже есть в справочнике.` }; return false; }
  d[type] = d[type].map(x => (x === oldName ? newName : x));
  if (type === 'products') {
    d.sales.forEach(r => { if (r.product === oldName) r.product = newName; });
    d.outflows.forEach(r => { if (r.product === oldName) r.product = newName; });
    d.opex.forEach(o => { if (o.alloc && oldName in o.alloc) { o.alloc[newName] = o.alloc[oldName]; delete o.alloc[oldName]; } });
    if (d.actuarial[oldName]) { d.actuarial[newName] = d.actuarial[oldName]; delete d.actuarial[oldName]; }
  } else if (type === 'branches') {
    d.sales.forEach(r => { if (r.branch === oldName) r.branch = newName; });
  } else if (type === 'outflowItems') {
    d.outflows.forEach(r => { if (r.item === oldName) r.item = newName; });
  }
  log('Справочник: переименование', `${oldName} → ${newName}`);
  return true;
}
function deleteEntity(type, i) {
  const d = D(); const name = d[type][i];
  if (!confirm(`Удалить «${name}» из справочника? Связанные строки бюджета будут удалены.`)) return;
  d[type].splice(i, 1);
  if (type === 'products') {
    d.sales = d.sales.filter(r => r.product !== name);
    d.outflows = d.outflows.filter(r => r.product !== name);
    d.opex.forEach(o => { if (o.alloc) delete o.alloc[name]; });
    delete d.actuarial[name];
  } else if (type === 'branches') d.sales = d.sales.filter(r => r.branch !== name);
  else if (type === 'outflowItems') d.outflows = d.outflows.filter(r => r.item !== name);
  log('Справочник: удаление', name);
}

/* ---------- Excel ---------- */
async function readRows(file) {
  const buf = await file.arrayBuffer();
  if (window.XLSX) {
    const wb = XLSX.read(buf, { type: 'array' });
    return wb.SheetNames.map(n => ({ sheet: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }) }));
  }
  if (!/\.csv$/i.test(file.name)) throw new Error('Библиотека Excel не загрузилась (нет доступа к интернету). Загрузите файл в формате CSV.');
  const text = new TextDecoder('utf-8').decode(buf).replace(/^﻿/, '');
  const delim = (text.split('\n')[0].match(/;/g) || []).length ? ';' : ',';
  return [{ sheet: 'CSV', rows: text.split(/\r?\n/).map(l => l.split(delim).map(s => s.replace(/^"|"$/g, ''))) }];
}
const dataRows = rows => rows.slice(1).filter(r => r && r.some(v => String(v).trim() !== ''));
const matchIn = (list, v) => list.find(x => norm(x) === norm(v));

function matchAmc(d, name) {
  const n = norm(name);
  for (const x of d.amcDict) {
    if (norm(x.name) === n) return x;
    if (String(x.aliases || '').split(',').map(norm).filter(Boolean).some(a => a === n)) return x;
  }
  return null;
}

async function handleUpload(module, file) {
  if (!file) return;
  const d = D();
  if (!canEdit(module)) return;
  let sheets;
  try { sheets = await readRows(file); } catch (e) { flash = { type: 'bad', text: 'Не удалось прочитать файл: ' + e.message }; render(); return; }
  const errors = []; let accepted = 0;
  const rows = dataRows(sheets[0].rows);
  const months = r => MONTHS.map((_, i) => num(r[i + 2]));

  if (module === 'sales') {
    const out = [];
    rows.forEach((r, i) => {
      const p = matchIn(d.products, r[1]);
      if (!p) { errors.push(`Строка ${i + 2}: продукт «${r[1]}» не найден в справочнике — пропущена.`); return; }
      let b = matchIn(d.branches, r[0]);
      if (!b) { if (!String(r[0]).trim()) { errors.push(`Строка ${i + 2}: не указан филиал — пропущена.`); return; } b = String(r[0]).trim(); d.branches.push(b); errors.push(`Строка ${i + 2}: филиал «${b}» добавлен в справочник.`); }
      out.push({ branch: b, product: p, m: months(r) }); accepted++;
    });
    if (accepted) d.sales = out;
  } else if (module === 'outflows') {
    const out = [];
    rows.forEach((r, i) => {
      const item = String(r[0]).trim();
      if (!item) { errors.push(`Строка ${i + 2}: не указана статья — пропущена.`); return; }
      const p = norm(r[1]) === norm(GENERAL) || !String(r[1]).trim() ? GENERAL : matchIn(d.products, r[1]);
      if (!p) { errors.push(`Строка ${i + 2}: продукт «${r[1]}» не найден — пропущена.`); return; }
      let it = matchIn(d.outflowItems, item);
      if (!it) { it = item; d.outflowItems.push(item); }
      out.push({ item: it, product: p, m: months(r) }); accepted++;
    });
    if (accepted) d.outflows = out;
  } else if (module === 'opex') {
    const out = [];
    rows.forEach((r, i) => {
      const item = String(r[0]).trim();
      if (!item) { errors.push(`Строка ${i + 2}: не указана статья — пропущена.`); return; }
      const alloc = {}; let s = 0;
      d.products.forEach((p, j) => { const v = num(r[j + 2]); alloc[p] = v; s += v; });
      if (s > 100.0001) { errors.push(`Строка ${i + 2} («${item}»): сумма долей ${fmt(s, 1)}% больше 100% — пропущена.`); return; }
      out.push({ item, monthly: num(r[1]), alloc }); accepted++;
    });
    if (accepted) d.opex = out;
  } else if (module === 'actuarial') {
    const out = {};
    rows.forEach((r, i) => {
      const p = matchIn(d.products, r[0]);
      if (!p) { errors.push(`Строка ${i + 2}: продукт «${r[0]}» не найден — пропущена.`); return; }
      out[p] = { reserve: num(r[1]), income: num(r[2]), expense: num(r[3]) }; accepted++;
    });
    if (accepted) d.actuarial = out;
  } else if (module === 'amc') {
    const out = {}; const unmatched = [];
    sheets.forEach(sh => {
      const head = sh.rows[0] || [];
      if (head.length && head.filter(h => String(h).trim()).length < 13 && dataRows(sh.rows).length) errors.push(`Лист «${sh.sheet}»: ожидается 13 колонок (статья + 12 месяцев), найдено ${head.filter(h => String(h).trim()).length}.`);
      dataRows(sh.rows).forEach((r, i) => {
        const name = String(r[0]).trim();
        if (!name) return;
        const x = matchAmc(d, name);
        if (!x) { unmatched.push(`${name} (лист «${sh.sheet}», строка ${i + 2})`); return; }
        const m = MONTHS.map((_, k) => num(r[k + 1]));
        out[x.name] = out[x.name] ? out[x.name].map((v, k) => v + m[k]) : m;
      });
    });
    accepted = Object.keys(out).length;
    d.amc.uploads.unshift({ file: file.name, at: now(), accepted, unmatched, errors });
    if (accepted) d.amc.rows = Object.entries(out).map(([name, m]) => ({ name, m }));
    log('Загрузка бюджета УК', `${file.name}: принято ${accepted}, несопоставлено ${unmatched.length}`);
    flash = { type: accepted ? (unmatched.length || errors.length ? 'warn' : 'ok') : 'bad', text: accepted ? `Файл загружен: принято статей ${accepted}.` : 'Ни одна статья не сопоставлена со справочником — данные не изменены.' };
    save(); render(); return;
  }
  log('Загрузка таблицы', `${STEPS.find(s => s.id === module).title}: ${file.name}, принято строк ${accepted}, замечаний ${errors.length}`);
  flash = accepted
    ? { type: errors.length ? 'warn' : 'ok', text: `Загружено «${file.name}»: принято строк — ${accepted}. Данные модуля заменены.${errors.length ? ' Замечания:' : ''}`, errors }
    : { type: 'bad', text: `Из файла «${file.name}» не принято ни одной строки — данные не изменены.`, errors };
  save(); render();
}

function download(name, sheets) {
  if (window.XLSX) {
    const wb = XLSX.utils.book_new();
    sheets.forEach(s => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name.slice(0, 31)));
    XLSX.writeFile(wb, name + '.xlsx');
  } else {
    const csv = sheets[0].rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = name + '.csv'; a.click();
  }
}

function template(module) {
  const d = D(); const c = calc(d);
  const R = v => r1(+v || 0);
  if (module === 'sales') download('План_продаж', [{ name: 'План продаж', rows: [['Филиал', 'Продукт', ...MONTHS], ...d.sales.map(r => [r.branch, r.product, ...r.m.map(R)])] }]);
  if (module === 'outflows') download('Оттоки', [{ name: 'Оттоки', rows: [['Статья', 'Продукт или «Общие»', ...MONTHS], ...d.outflows.map(r => [r.item, r.product, ...r.m.map(R)])] }]);
  if (module === 'opex') download('Расходы_и_аллокация', [{ name: 'Расходы', rows: [['Статья', 'Сумма в месяц', ...d.products.map((p, i) => `% на продукт ${i + 1} (${p})`)], ...d.opex.map(o => [o.item, R(o.monthly), ...d.products.map(p => R((o.alloc || {})[p]))])] }]);
  if (module === 'actuarial') download('Актуарный_модуль', [{ name: 'Актуарный модуль', rows: [['Продукт', 'Резерв %', 'Страх. доход %', 'Страх. расходы %'], ...d.products.map(p => { const a = d.actuarial[p] || {}; return [p, a.reserve ?? '', a.income ?? '', a.expense ?? '']; })] }]);
  if (module === 'amc') {
    const byName = Object.fromEntries(d.amc.rows.map(r => [r.name, r.m]));
    const mk = kind => [['Статья', ...MONTHS], ...d.amcDict.filter(x => x.kind === kind).map(x => [x.name, ...(byName[x.name] ? byName[x.name].map(R) : Array(12).fill(''))])];
    download('Бюджет_УК_шаблон', [{ name: 'Баланс', rows: mk('balance') }, { name: 'ОПиУ', rows: mk('pl') }]);
  }
  if (module === 'reports') {
    const M = m => m.map(R);
    download(`Бюджет_${YEAR}_${SCEN[S.scenario]}`, [
      { name: 'ОПиУ', rows: [['Статья', ...MONTHS, 'Итого'],
        ['Страховой доход', ...M(c.insIncome), R(sum(c.insIncome))],
        ['Страховые расходы', ...M(c.insExpense.map(v => -v)), R(-sum(c.insExpense))],
        ['Аквизиционные расходы (прямые)', ...M(c.acq.map(v => -v)), R(-sum(c.acq))],
        ['Результат страховой деятельности', ...M(c.insResult), R(sum(c.insResult))],
        ...c.plItems.map(x => [x.name, ...M(x.m), R(sum(x.m))]),
        ['Инвестиционный результат', ...M(c.invest), R(sum(c.invest))],
        ['Косвенные операционные расходы', ...M(c.ind.map(v => -v)), R(-sum(c.ind))],
        ['Прибыль до налогообложения', ...M(c.pbt), R(sum(c.pbt))]] },
      { name: 'Баланс', rows: [['Статья', ...MONTHS],
        ['Денежные средства', ...M(c.cash)], ...c.balItems.map(x => [x.name, ...M(x.m)]),
        ['Итого активы', ...M(c.assets)], ['Страховые обязательства', ...M(c.reserves)], ['Капитал', ...M(c.capital)]] },
      { name: 'Ликвидность', rows: [['Показатель', ...MONTHS, 'Итого'],
        ['Приток', ...M(c.inflow), R(sum(c.inflow))], ['Отток', ...M(c.outflow), R(sum(c.outflow))], ['Чистый поток', ...M(c.net), R(sum(c.net))],
        ['Накопленный остаток', ...M(c.cum), R(c.cum[11])], ['К передаче УК', ...M(c.toAMC), R(c.toAMC[11])]] },
    ]);
    log('Выгрузка итоговых бюджетов', `Сценарий ${SCEN[S.scenario]}`);
  }
}

/* ---------- события ---------- */
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'roleSel') { S.role = t.value; showNotes = false; flash = null; save(); render(); return; }
  if (t.id === 'scenSel') { S.scenario = t.value; flash = null; save(); render(); return; }
  if (t.matches('[data-upload]')) { const f = t.files[0]; t.value = ''; flash = null; handleUpload(t.dataset.upload, f); return; }
  if (t.matches('[data-dict]')) {
    if (!canEdit('dicts')) return;
    const type = t.dataset.dict; const old = D()[type][+t.dataset.i];
    flash = null; if (renameEntity(type, old, t.value)) save(); setTimeout(rerender, 0); return;
  }
  if (t.matches('[data-amcdict]')) {
    if (!canEdit('dicts')) return;
    const d = D(); const x = d.amcDict[+t.dataset.i]; const f = t.dataset.amcdict; const old = x[f];
    const v = t.value.trim(); if (f === 'name' && !v) { render(); return; }
    x[f] = v;
    if (f === 'name') d.amc.rows.forEach(r => { if (r.name === old) r.name = v; });
    log('Справочник УК', `${old} → ${v}`); save(); setTimeout(rerender, 0); return;
  }
  if (t.matches('[data-k]')) { flash = null; setPath(t.dataset.k, t); setTimeout(rerender, 0); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('input.cell, #minRes')) { e.preventDefault(); e.target.blur(); }
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const d = D(); const act = b.dataset.act;
  if (act !== 'notes') flash = null;
  switch (act) {
    case 'tab': S.tab = b.dataset.v; window.scrollTo(0, 0); break;
    case 'notes':
      showNotes = !showNotes;
      if (!showNotes) S.notes.forEach(n => { if (n.to === S.role) n.read = true; });
      break;
    case 'reset':
      if (!confirm('Вернуть тестовые данные во всех сценариях? Текущие данные, журнал и уведомления будут удалены.')) return;
      S = initStore(); showNotes = false; break;
    case 'status': {
      const v = b.dataset.v; const old = d.status; d.status = v;
      log('Статус версии', `${STATUS[old]} → ${STATUS[v]}`);
      if (v === 'review') notify('cfo', `Бюджет (сценарий «${SCEN[S.scenario]}») направлен на согласование.`);
      if (v === 'approved') notify('finance', `CFO утвердил бюджет (сценарий «${SCEN[S.scenario]}»).`);
      if (v === 'draft' && old === 'review') notify('finance', `Бюджет (сценарий «${SCEN[S.scenario]}») возвращён в черновик.`);
      break;
    }
    case 'addSales':
      if (!canEdit('sales')) return;
      d.sales.push({ branch: document.getElementById('newBranch').value, product: document.getElementById('newProduct').value, m: z() });
      log('Добавление строки', 'План продаж'); break;
    case 'addOutflow':
      if (!canEdit('outflows')) return;
      d.outflows.push({ item: document.getElementById('newItem').value, product: document.getElementById('newOutProd').value, m: z() });
      log('Добавление строки', 'Оттоки'); break;
    case 'addOpex':
      if (!canEdit('opex')) return;
      d.opex.push({ item: 'Новая статья', monthly: 0, alloc: Object.fromEntries(d.products.map(p => [p, 0])) });
      log('Добавление строки', 'Операционные расходы'); break;
    case 'del': delRow(b.dataset.p, +b.dataset.i); break;
    case 'approve': {
      const c = calc(d);
      if (c.opexRows.some(r => r.bad)) return;
      d.approved = true; d.approvedAt = now();
      log('Утверждение плана продаж и прямых затрат', `Премия за год ${fmt(sum(c.inflow))}, прямые затраты за год ${fmt(c.directTotal * 12)} млн ₸`);
      notify('actuary', `План продаж и прямые затраты утверждены (сценарий «${SCEN[S.scenario]}»). Заполните актуарный модуль по продуктам: премия за год ${fmt(sum(c.inflow))} млн ₸, прямые аквизиционные расходы ${fmt(c.directTotal * 12)} млн ₸.`);
      flash = { type: 'ok', text: 'Утверждено. Актуарный департамент получил уведомление (выберите роль «Актуарный департамент», чтобы заполнить модуль).' };
      break;
    }
    case 'unapprove':
      if (!confirm('Снять утверждение? Актуарный модуль будет заблокирован до повторного утверждения.')) return;
      d.approved = false; d.approvedAt = null;
      log('Снятие утверждения плана продаж и прямых затрат');
      notify('actuary', `Утверждение плана продаж и прямых затрат снято (сценарий «${SCEN[S.scenario]}»). Ожидайте повторного утверждения.`);
      break;
    case 'actDemo': {
      if (!canEdit('actuarial')) return;
      const presets = [[70, 25, 15], [85, 20, 12], [30, 60, 35]];
      d.products.forEach((p, i) => { const v = presets[i % 3]; d.actuarial[p] = { reserve: v[0], income: v[1], expense: v[2] }; });
      log('Актуарный модуль', 'Заполнено тестовыми значениями');
      notify('finance', `Актуарный департамент заполнил модуль (сценарий «${SCEN[S.scenario]}»).`);
      break;
    }
    case 'amcDemo': {
      if (!canEdit('amc')) return;
      const c = calc(d); const name = k => (d.amcDict.find(x => x.kind === k[0] && norm(x.name).includes(k[1])) || {}).name;
      const sec = c.toAMC.map((v, i) => r1(8000 + v * 0.7 + i * 12));
      const repo = c.toAMC.map(v => r1(1500 + v * 0.3));
      const rows = [];
      if (name(['balance', 'ценные'])) rows.push({ name: name(['balance', 'ценные']), m: sec });
      if (name(['balance', 'репо'])) rows.push({ name: name(['balance', 'репо']), m: repo });
      if (name(['pl', 'купон'])) rows.push({ name: name(['pl', 'купон']), m: sec.map((v, i) => r1(v * 0.11 / 12 + repo[i] * 0.13 / 12)) });
      if (name(['pl', 'переоценка'])) rows.push({ name: name(['pl', 'переоценка']), m: [6, -4, 3, 8, -2, 5, 4, -6, 7, 3, 2, 9] });
      d.amc.rows = rows;
      d.amc.uploads.unshift({ file: 'Тестовый бюджет УК', at: now(), accepted: rows.length, unmatched: [], errors: [] });
      log('Загрузка бюджета УК', 'Сформирован тестовый бюджет');
      break;
    }
    case 'amcClear': if (!canEdit('amc')) return; d.amc.rows = []; log('Бюджет УК', 'Данные очищены'); break;
    case 'tpl': template(b.dataset.m); return;
    case 'export': template('reports'); return;
    case 'dictAdd': {
      if (!canEdit('dicts')) return;
      const t = b.dataset.t; const inp = document.getElementById('new_' + t); const v = inp.value.trim();
      if (!v) return;
      if (matchIn(d[t], v)) { flash = { type: 'bad', text: `«${v}» уже есть в справочнике.` }; break; }
      d[t].push(v); log('Справочник: добавление', v); break;
    }
    case 'dictDel': if (!canEdit('dicts')) return; deleteEntity(b.dataset.t, +b.dataset.i); break;
    case 'amcDictAdd': if (!canEdit('dicts')) return; d.amcDict.push({ name: 'Новая статья ' + (d.amcDict.length + 1), kind: 'balance', aliases: '' }); break;
    case 'amcDictDel': {
      if (!canEdit('dicts')) return;
      const x = d.amcDict[+b.dataset.i];
      if (!confirm(`Удалить статью УК «${x.name}»?`)) return;
      d.amcDict.splice(+b.dataset.i, 1); d.amc.rows = d.amc.rows.filter(r => r.name !== x.name); log('Справочник УК: удаление', x.name); break;
    }
    case 'logClear': if (!confirm('Очистить журнал изменений?')) return; S.log = []; break;
    default: return;
  }
  save(); render();
});

render();
