/* =====================================================================
 * Obrix Nexo · tablero de la gerencia (Resumen del Admin Empresa)
 *
 * Arriba, "hoy": cuánto recuperó la constructora con sus saldos, en qué paso está cada saldo y qué
 * se vence pronto. Abajo, "ventas" en el periodo elegido: por mes, por obra y por material.
 * Todo se calcula en el navegador con los datos que ya trae el panel (saldos, pedidos y obras).
 *
 * Gráficos: HTML + CSS (sin librerías). Dos series con el mismo color en todos los gráficos:
 *   azul = liquidado (Obrix ya le pagó a la constructora) · naranja = por liquidar (pagado por el
 *   comprador, falta entregar o liquidar). Paleta validada para daltonismo y contraste (claro y oscuro).
 * ===================================================================== */
'use strict';

const DASH_PAID = ['CONFIRMED', 'DELIVERED', 'CLOSED'];   // el comprador ya pagó
const DASH_RANGES = [[3, '3 meses'], [6, '6 meses'], [12, '12 meses']];
const DASH_SERIES = [
  { key: 'closed', label: 'Liquidado', css: 'v1', help: 'Obrix ya te pagó' },
  { key: 'open', label: 'Por liquidar', css: 'v2', help: 'Pagado por el comprador; falta entregar o liquidar' }
];
const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
const MONTHS_FULL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

const limaYM = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit' }).format(new Date(iso)).slice(0, 7);
const dashToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
const daysUntil = ymd => Math.round((Date.parse(ymd + 'T00:00:00Z') - Date.parse(dashToday() + 'T00:00:00Z')) / 864e5);
/** S/ 1,234 · S/ 12.9 mil · S/ 1.2 M (para ejes y etiquetas cortas) */
const moneyShort = n => { n = Math.round(num(n)); return n >= 1e6 ? `S/ ${(n / 1e6).toFixed(1).replace(/\.0$/, '')} M` : n >= 1e4 ? `S/ ${(n / 1e3).toFixed(1).replace(/\.0$/, '')} mil` : money0(n); };

/** Escalones "redondos" para el eje: 0, 2 mil, 4 mil… */
function niceMax(max) {
  if (max <= 0) return { top: 1000, step: 250 };
  const raw = max / 4, pow = 10 ** Math.floor(Math.log10(raw)), f = raw / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  return { top: Math.ceil(max / step) * step, step };
}

/* ---------------- datos ---------------- */
function dashData() {
  const d = S.panel.data, L = d.listings || [], O = d.orders || [], P = d.projects || [];
  const months = S.panel.range || 6;
  // meses del periodo (del más antiguo al actual)
  const now = dashToday(), y = +now.slice(0, 4), m = +now.slice(5, 7);
  const keys = Array.from({ length: months }, (_, i) => { const t = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1)); return t.toISOString().slice(0, 7); });
  const inRange = new Set(keys);
  const paid = O.filter(o => DASH_PAID.includes(o.status));
  const split = o => o.status === 'CLOSED' ? 'closed' : 'open';
  const periodOrders = paid.filter(o => inRange.has(limaYM(o.createdAt)));

  const byMonth = keys.map(k => ({ key: k, label: MONTHS_ES[+k.slice(5, 7) - 1] + (k.slice(5, 7) === '01' || k === keys[0] ? ' ' + k.slice(2, 4) : ''), full: MONTHS_FULL[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4), closed: 0, open: 0, orders: 0 }));
  const monthIdx = Object.fromEntries(keys.map((k, i) => [k, i]));
  periodOrders.forEach(o => { const b = byMonth[monthIdx[limaYM(o.createdAt)]]; b[split(o)] += num(o.netTotal); b.orders++; });

  const group = (keyOf, nameOf) => {
    const map = new Map();
    periodOrders.forEach(o => (keyOf(o) || []).forEach(([k, name, amount]) => {
      const g = map.get(k) || { label: name, closed: 0, open: 0 };
      g[split(o)] += amount; map.set(k, g);
    }));
    return [...map.values()].map(g => ({ ...g, total: g.closed + g.open })).sort((a, b) => b.total - a.total);
  };
  const byProject = group(o => [[o.projectId, o.projectName || (P.find(p => p.id === o.projectId)?.name ?? 'Obra')]].map(([k, n]) => [k, n, num(o.netTotal)]));
  const byMaterial = group(o => (o.items || []).map(i => [i.title.trim().toLowerCase(), i.title, num(i.netAmount)]));

  const published = L.filter(l => l.status === 'PUBLISHED');
  // Material que vence pronto (cemento, pinturas, químicos…): fecha de vencimiento de la plantilla.
  const expiring = L.filter(l => ['PUBLISHED', 'PAUSED', 'DRAFT'].includes(l.status) && l.expiryDate && daysUntil(l.expiryDate) <= 30)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const count = st => L.filter(l => st.includes(l.status)).length;
  return {
    months, keys, byMonth, byProject, byMaterial, expiring,
    recovered: paid.filter(o => o.status === 'CLOSED').reduce((a, o) => a + num(o.netTotal), 0),
    recoveredOrders: paid.filter(o => o.status === 'CLOSED').length,
    toReceive: paid.filter(o => o.status !== 'CLOSED').reduce((a, o) => a + num(o.netTotal), 0),
    toDeliver: O.filter(o => o.status === 'CONFIRMED').length,
    inStore: published.reduce((a, l) => a + num(l.price?.netUnitPrice ?? l.netUnitPrice) * num(l.quantityAvailable), 0),
    periodTotal: periodOrders.reduce((a, o) => a + num(o.netTotal), 0), periodOrders: periodOrders.length,
    pipeline: [
      { label: 'Borradores', n: count(['DRAFT']), filter: 'DRAFT' },
      { label: 'Por aprobar', n: count(['PENDING_APPROVAL']), filter: 'PENDING_APPROVAL' },
      { label: 'Revisión de Obrix', n: count(['PENDING_REVIEW']), filter: 'PENDING_REVIEW' },
      { label: 'En la tienda', n: published.length, filter: 'PUBLISHED' },
      { label: 'Agotados', n: count(['SOLD_OUT']), filter: 'SOLD_OUT' }
    ],
    toFix: count(['REJECTED', 'OBSERVED']), hasRejected: count(['REJECTED']) > 0
  };
}

/* ---------------- vista ---------------- */
/* Estados de los saldos en la barra del Resumen: en orden del flujo (tonos de azul que se oscurecen),
   "En la tienda" en naranja (la meta), "Por corregir" en rojo y lo que salió del flujo en gris. */
const DASH_STATUS = [
  { key: 'draft', label: 'Borradores', st: ['DRAFT'], filter: 'DRAFT' },
  { key: 'approval', label: 'Por aprobar', st: ['PENDING_APPROVAL'], filter: 'PENDING_APPROVAL' },
  { key: 'review', label: 'Revisión de Obrix', st: ['PENDING_REVIEW'], filter: 'PENDING_REVIEW' },
  { key: 'store', label: 'En la tienda', st: ['PUBLISHED'], filter: 'PUBLISHED' },
  { key: 'sold', label: 'Agotados', st: ['SOLD_OUT'], filter: 'SOLD_OUT' },
  { key: 'fix', label: 'Por corregir', st: ['REJECTED', 'OBSERVED'], filter: 'REJECTED' },
  { key: 'off', label: 'Pausados o vencidos', st: ['PAUSED', 'EXPIRED'], filter: 'PAUSED' }
];
const DI = {
  trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7H5a2 2 0 010-4h13v4"/><path d="M3 5v14a2 2 0 002 2h15V7"/><circle cx="16" cy="14" r="1.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  store: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v7h14v-7"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>'
};

/** Ventas (lo que recibe la constructora) de un mes 'AAAA-MM', con pedidos ya pagados. */
function dashMonthSales(ym) {
  return (S.panel.data.orders || []).filter(o => DASH_PAID.includes(o.status) && limaYM(o.createdAt) === ym).reduce((a, o) => a + num(o.netTotal), 0);
}
function dashKpis(D) {
  const now = dashToday(), y = +now.slice(0, 4), m = +now.slice(5, 7);
  const ym = now.slice(0, 7), prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const cur = dashMonthSales(ym), last = dashMonthSales(prev);
  const delta = last > 0 ? Math.round((cur - last) / last * 100) : null;
  const L = S.panel.data.listings || [];
  const pill = delta == null ? `<span class="kpi-note">Primer mes con ventas</span>`
    : `<span class="kpi-delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta)} %</span><span class="kpi-note">vs. ${MONTHS_FULL[+prev.slice(5, 7) - 1]}</span>`;
  return [
    { icon: 'trend', label: 'Ventas de este mes', value: `<span class="kpi-v">${money0(cur)}</span>`, foot: pill },
    { icon: 'wallet', label: 'Recuperado con tus saldos', value: `<span class="kpi-v" id="dash-hero" data-value="${Math.round(D.recovered)}">${money0(D.recovered)}</span>`, foot: `<span class="kpi-note">${D.recoveredOrders} ${D.recoveredOrders === 1 ? 'pedido liquidado' : 'pedidos liquidados'}</span>`, cls: 'dash-hero' },
    { icon: 'clock', label: 'Por recibir', value: `<span class="kpi-v">${money0(D.toReceive)}</span>`, foot: '<span class="kpi-note">Pagado por el comprador, falta liquidar</span>' },
    { icon: 'store', label: 'En la tienda ahora', value: `<span class="kpi-v">${money0(D.inStore)}</span>`, foot: `<span class="kpi-note">${L.filter(l => l.status === 'PUBLISHED').length} saldos publicados</span>` }
  ];
}
function statusBar() {
  const L = S.panel.data.listings || [], total = L.length;
  const parts = DASH_STATUS.map(s => ({ ...s, n: L.filter(l => s.st.includes(l.status)).length }));
  const go = f => `S.panel.nextFilter='${f}'; goPanel('saldos')`;
  if (!total) return `<p class="muted">Aún no tienes saldos. <button class="btn btn-primary btn-sm" onclick="newListing()">${ICON.plus} Publicar saldo</button></p>`;
  return `<div class="stbar" role="group" aria-label="Saldos por estado">${parts.filter(p => p.n).map(p => `<button class="st-${p.key}" style="flex:${p.n}" onclick="${go(p.filter)}" aria-label="${esc(p.label)}: ${p.n}" title="${esc(p.label)}: ${p.n}"></button>`).join('')}</div>
    <ul class="stlegend">${parts.map(p => `<li><button onclick="${go(p.filter)}" ${p.n ? '' : 'class="zero"'}><i class="st-${p.key}"></i><span>${esc(p.label)}</span><b>${p.n}</b></button></li>`).join('')}</ul>`;
}
function todoList(D) {
  const L = S.panel.data.listings || [];
  const items = [];
  if (isApprover() && S.approvalsPending) items.push({ tone: 'warn', icon: ICON.stamp, text: `${S.approvalsPending} ${S.approvalsPending === 1 ? 'saldo espera' : 'saldos esperan'} tu aprobación`, act: "goPanel('aprobaciones')" });
  const fix = L.filter(l => ['REJECTED', 'OBSERVED'].includes(l.status)).length;
  if (fix) items.push({ tone: 'bad', icon: DI.alert, text: `${fix} ${fix === 1 ? 'saldo para corregir' : 'saldos para corregir'}`, act: `S.panel.nextFilter='${D.hasRejected ? 'REJECTED' : 'OBSERVED'}'; goPanel('saldos')` });
  if (D.toDeliver) items.push({ tone: 'ok', icon: ICON.truck, text: `${D.toDeliver} ${D.toDeliver === 1 ? 'pedido pagado espera' : 'pedidos pagados esperan'} entrega`, act: "S.panel.nextFilter='CONFIRMED'; goPanel('pedidos')" });
  D.expiring.slice(0, 3).forEach(l => { const n = daysUntil(l.expiryDate); items.push({ tone: n <= 7 ? 'bad' : 'warn', icon: DI.clock, text: `${esc(l.title)}`, sub: n < 0 ? 'El material ya venció' : n === 0 ? 'El material vence hoy' : n === 1 ? 'El material vence mañana' : `El material vence en ${n} días`, act: `openListing('${l.id}')` }); });
  if (!items.length) return `<p class="todo-ok">${ICON.check} Todo al día: nada pendiente por ahora.</p>`;
  return `<ul class="todo">${items.map(i => `<li><button class="todo-${i.tone}" onclick="${i.act}"><span class="todo-ic">${i.icon}</span><span class="todo-t">${i.text}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</span>${DI.chev}</button></li>`).join('')}</ul>`;
}
function obraCards() {
  const d = S.panel.data, P = d.projects || [], L = d.listings || [], O = d.orders || [];
  if (!P.length) return noData('Sin obras', 'Crea tu primera obra para publicar saldos.');
  return `<div class="obras">${P.map(p => {
    const pl = L.filter(l => l.projectId === p.id && l.status !== 'DRAFT');
    const val = l => num(l.price?.netUnitPrice);
    const all = pl.reduce((a, l) => a + val(l) * num(l.quantityTotal), 0);
    const moved = pl.reduce((a, l) => a + val(l) * (num(l.quantityTotal) - num(l.quantityAvailable)), 0);
    const pct = all > 0 ? Math.round(moved / all * 100) : 0;
    const po = O.filter(o => o.projectId === p.id && o.status !== 'CANCELLED');
    const rec = po.filter(o => o.status === 'CLOSED').reduce((a, o) => a + num(o.netTotal), 0);
    const pub = pl.filter(l => l.status === 'PUBLISHED').length;
    return `<article class="obra">
      <div class="obra-h"><span class="loc">${ICON.pin}${esc(p.district)}</span>${p.status === 'ACTIVE' ? '' : '<span class="badge b-neutral">Cerrada</span>'}</div>
      <h4>${esc(p.name)}</h4>
      <div class="obra-n"><b>${pub}</b><span>${pub === 1 ? 'saldo en la tienda' : 'saldos en la tienda'}</span></div>
      <div class="obra-bar" role="img" aria-label="${pct} % del valor de sus saldos ya vendido o reservado"><i style="width:${pct}%"></i></div>
      <div class="obra-f"><span>${pct} % vendido</span><span>${money0(rec)} recuperado · ${po.length} ${po.length === 1 ? 'pedido' : 'pedidos'}</span></div>
    </article>`;
  }).join('')}</div>`;
}

function dashboardContent() {
  const D = dashData(), O = S.panel.data.orders || [];
  setTimeout(animateDashHero, 30);
  const tipData = (title, rows, foot) => esc(JSON.stringify({ title, rows, foot }));
  return `<section class="kpis" aria-label="Tu constructora en números">${dashKpis(D).map(k => `<div class="kpi ${k.cls || ''}">
      <div class="kpi-h"><span class="kpi-ic">${DI[k.icon]}</span><span>${k.label}</span></div>${k.value}<div class="kpi-f">${k.foot}</div></div>`).join('')}</section>

    <section class="ov-row">
      <div class="dash-card ov-status">
        <div class="dash-card-h"><div><h3>Tus saldos hoy</h3><p class="muted">Toca un estado para ver esos saldos</p></div><span class="ov-total"><b>${(S.panel.data.listings || []).length}</b> saldos</span></div>
        ${statusBar()}
      </div>
      <div class="dash-card ov-todo"><div class="dash-card-h"><h3>Para hoy</h3></div>${todoList(D)}</div>
    </section>

    <section class="ov-sec">
      <div class="ov-sec-h"><h3>Tus obras</h3>${isCompanyAdmin() ? `<button class="btn btn-ghost btn-sm" onclick="goPanel('obras')">Ver obras ${DI.chev}</button>` : ''}</div>
      ${obraCards()}
    </section>

    <section class="dash-sales" aria-labelledby="dash-sales-h">
      <div class="dash-sales-h">
        <div><h3 id="dash-sales-h">Ventas</h3><p class="muted">${money0(D.periodTotal)} en ${D.periodOrders} ${D.periodOrders === 1 ? 'pedido pagado' : 'pedidos pagados'} · lo que recibe tu constructora, sin IGV ni comisión</p></div>
        <div class="seg" role="group" aria-label="Periodo">${DASH_RANGES.map(([v, t]) => `<button aria-pressed="${D.months === v}" onclick="S.panel.range=${v}; render()">${t}</button>`).join('')}</div>
      </div>
      <div class="dash-grid">
        <div class="dash-card span2"><div class="dash-card-h"><h4>Por mes</h4><div class="viz-legend" aria-label="Leyenda">${DASH_SERIES.map(s => `<span title="${esc(s.help)}"><i class="sw ${s.css}"></i>${s.label}</span>`).join('')}</div></div>${columnsChart(D.byMonth, tipData)}</div>
        <div class="dash-card"><h4>Por obra</h4>${barsChart(D.byProject.slice(0, 6), tipData, 'Aún no hay ventas en este periodo.')}</div>
        <div class="dash-card"><h4>Lo que más se vende</h4>${barsChart(D.byMaterial.slice(0, 6), tipData, 'Aún no hay ventas en este periodo.')}</div>
      </div>
      <details class="dash-table"><summary>Ver los números en tabla</summary>
        <div class="tablewrap"><table><thead><tr><th>Mes</th><th class="num">Liquidado</th><th class="num">Por liquidar</th><th class="num">Pedidos</th></tr></thead>
        <tbody>${D.byMonth.map(b => `<tr><td>${esc(b.full)}</td><td class="num">${money0(b.closed)}</td><td class="num">${money0(b.open)}</td><td class="num">${b.orders}</td></tr>`).join('')}</tbody></table></div>
      </details>
    </section>

    <section class="ov-sec">
      <div class="ov-sec-h"><h3>Últimos pedidos</h3><button class="btn btn-ghost btn-sm" onclick="goPanel('pedidos')">Ver todos ${DI.chev}</button></div>
      ${ordersTable(O.slice(0, 5))}
    </section>`;
}

/** Columnas apiladas por mes (liquidado abajo, por liquidar arriba). */
function columnsChart(rows, tipData) {
  const max = Math.max(0, ...rows.map(r => r.closed + r.open));
  const { top, step } = niceMax(max);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const peak = max > 0 ? rows.reduce((best, r, i) => (r.closed + r.open) > (rows[best].closed + rows[best].open) ? i : best, 0) : -1;
  return `<div class="cols ${max ? '' : 'empty'}" role="img" aria-label="Ventas por mes: ${rows.map(r => `${r.label} ${money0(r.closed + r.open)}`).join(', ')}">
    <div class="cols-y" aria-hidden="true">${ticks.map(t => `<span style="bottom:${t / top * 100}%">${moneyShort(t)}</span>`).join('')}</div>
    <div class="cols-plot">
      ${ticks.map(t => `<i class="grid" style="bottom:${t / top * 100}%"></i>`).join('')}
      ${rows.map((r, i) => { const total = r.closed + r.open; return `<div class="col" tabindex="0" data-tip="${tipData(r.full || r.label, [['Liquidado', money0(r.closed), 'v1'], ['Por liquidar', money0(r.open), 'v2']], `${r.orders} ${r.orders === 1 ? 'pedido' : 'pedidos'} · total ${money0(total)}`)}">
          <div class="stack" style="height:${total / top * 100}%">${i === peak ? `<b class="cap">${moneyShort(total)}</b>` : ''}${r.open ? `<span class="seg v2" style="flex:${r.open}"></span>` : ''}${r.closed ? `<span class="seg v1" style="flex:${r.closed}"></span>` : ''}</div>
          <small>${esc(r.label)}</small></div>`; }).join('')}
      ${max ? '' : '<p class="cols-empty">Aún no hay ventas en este periodo.</p>'}
    </div>
  </div>`;
}

/** Barras horizontales ordenadas (por obra, por material), apiladas liquidado + por liquidar. */
function barsChart(rows, tipData, emptyText) {
  if (!rows.length) return `<p class="muted bars-empty">${esc(emptyText)}</p>`;
  const max = Math.max(...rows.map(r => r.total));
  return `<ul class="bars">${rows.map(r => `<li tabindex="0" data-tip="${tipData(r.full || r.label, [['Liquidado', money0(r.closed), 'v1'], ['Por liquidar', money0(r.open), 'v2']], `Total ${money0(r.total)}`)}">
      <span class="bars-name">${esc(r.label)}</span>
      <span class="bars-track"><span class="bars-fill" style="width:${r.total / max * 100}%">${r.closed ? `<span class="seg v1" style="flex:${r.closed}"></span>` : ''}${r.open ? `<span class="seg v2" style="flex:${r.open}"></span>` : ''}</span><b>${moneyShort(r.total)}</b></span>
    </li>`).join('')}</ul>`;
}

/* ---------------- tooltip (uno solo para todo el tablero) ---------------- */
function dashTip(target) {
  let tip = document.getElementById('viz-tip');
  if (!target) { if (tip) tip.hidden = true; return; }
  if (!tip) { tip = document.createElement('div'); tip.id = 'viz-tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
  let data; try { data = JSON.parse(target.dataset.tip); } catch (e) { return; }
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 'tt'; h.textContent = data.title; tip.appendChild(h);
  data.rows.forEach(([name, value, css]) => {
    const row = document.createElement('div'); row.className = 'tr';
    const key = document.createElement('i'); key.className = 'key ' + css;
    const v = document.createElement('b'); v.textContent = value;
    const n = document.createElement('span'); n.textContent = name;
    row.append(key, v, n); tip.appendChild(row);
  });
  if (data.foot) { const f = document.createElement('div'); f.className = 'tf'; f.textContent = data.foot; tip.appendChild(f); }
  tip.hidden = false;
  const r = target.getBoundingClientRect(), w = tip.offsetWidth, hgt = tip.offsetHeight;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
  const topPos = r.top - hgt - 8 > 8 ? r.top - hgt - 8 : r.bottom + 8;
  tip.style.left = left + 'px'; tip.style.top = topPos + 'px';
}
document.addEventListener('pointerover', e => dashTip(e.target.closest?.('[data-tip]')));
document.addEventListener('focusin', e => dashTip(e.target.closest?.('[data-tip]')));
document.addEventListener('focusout', () => dashTip(null));
window.addEventListener('scroll', () => dashTip(null), { passive: true });

/* ---------------- el único momento animado: la cifra principal sube al entrar ---------------- */
function animateDashHero() {
  const el = document.getElementById('dash-hero');
  if (!el || S.panel.heroDone || !S.panel.loaded) return;
  S.panel.heroDone = true;
  const target = Number(el.dataset.value) || 0;
  if (!target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now(), dur = 900;
  const tick = now => {
    const node = document.getElementById('dash-hero'); if (!node) return;
    const p = Math.min(1, (now - t0) / dur), eased = 1 - (1 - p) ** 3;
    node.textContent = money0(target * eased);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
