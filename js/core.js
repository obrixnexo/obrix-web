/* =====================================================================
 * Obrix Nexo · núcleo del frontend
 * Conexión con la API, sesión, rutas (#/...), utilidades y dibujo de pantallas.
 * Todo se dibuja con plantillas de texto (como el prototipo) y se vuelve a dibujar al cambiar el estado.
 * ===================================================================== */
'use strict';

const API = window.OBRIX_CONFIG.apiBase;

/* ---------------- estado global ---------------- */
const S = {
  view: 'home',                     // home | market | track | login | password | panel
  ref: { categories: [], units: [], districts: [], settings: null },
  session: null,                    // { token, expiresAt, user }
  overlay: null,                    // { kind, ...datos } → drawer o modal abierto
  mk: { q: '', categoryId: null, district: '', sort: 'recent', page: 0, items: [], total: 0, loading: false },
  home: { items: [], total: 0 },
  track: { token: null, data: null, loading: false },
  panel: { section: null, data: {}, loading: false, filter: 'ALL', projectId: null, edit: null }
};

/* ---------------- utilidades ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v ?? 0);
const money = n => 'S/ ' + num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => 'S/ ' + Math.round(num(n)).toLocaleString('en-US');
const qty = n => num(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
// Unidad abreviada y en plural cuando corresponde: 10 und, 1 rollo, 30 rollos, 120 m²
const UNIT_WORDS = { UND: ['und', 'und'], PAR: ['par', 'pares'], PQT: ['paquete', 'paquetes'], CAJA: ['caja', 'cajas'], ROLLO: ['rollo', 'rollos'], BOLSA: ['bolsa', 'bolsas'], BALDE: ['balde', 'baldes'], GALON: ['galón', 'galones'], KG: ['kg', 'kg'], M: ['m', 'm'], M2: ['m²', 'm²'], M3: ['m³', 'm³'], MILLAR: ['millar', 'millares'], PLANCHA: ['plancha', 'planchas'], VARILLA: ['varilla', 'varillas'] };
const unitWord = (code, n) => { const u = UNIT_WORDS[code]; return u ? u[num(n) === 1 ? 0 : 1] : String(code || '').toLowerCase(); };
// RUC con el mismo algoritmo de SUNAT que usa la API (prefijo + dígito verificador)
function validRuc(r) {
  if (!/^\d{11}$/.test(r || '') || !['10', '15', '16', '17', '20'].includes(r.slice(0, 2))) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((a, x, i) => a + x * Number(r[i]), 0);
  const d = 11 - (sum % 11);
  return (d === 10 ? 0 : d === 11 ? 1 : d) === Number(r[10]);
}
// Teléfonos: mismas reglas que la API (celular: 9 dígitos que empiezan con 9; fijo: con código de zona)
const validMobile = t => /^(\+?51)? *9( ?[0-9]){8}$/.test((t || '').trim());
const validPhone = t => /^(\+?51)? *(9( ?[0-9]){8}|0?[1-8]( ?[0-9]){6,7})$/.test((t || '').trim());
const MOBILE_ERROR = 'Celular no válido: son 9 dígitos y empieza con 9 (ej. 987 654 321).';
const PHONE_ERROR = 'Teléfono no válido: escribe un celular (9 dígitos) o un fijo con su código (ej. 01 4567890).';
const RUC_ERROR = 'RUC no válido: revisa los 11 dígitos (el último es un dígito verificador).';
const uqty = (n, code) => `${qty(n)} ${unitWord(code, n)}`;
const fmtDate = v => !v ? '—' : v.length === 10 ? v.split('-').reverse().join('/') : new Date(v).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Lima' });
const fmtDT = v => v ? new Date(v).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Lima' }) : '—';
const todayPlus = days => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); };
const val = id => ($('#' + id)?.value ?? '').trim();
const fullUrl = path => path ? (path.startsWith('http') ? path : API + path) : '';

const DISTRICTS = ['Ate', 'Barranco', 'Breña', 'Callao', 'Carabayllo', 'Cercado de Lima', 'Chorrillos', 'Comas', 'El Agustino',
  'Independencia', 'Jesús María', 'La Molina', 'La Victoria', 'Lince', 'Los Olivos', 'Lurín', 'Magdalena del Mar', 'Miraflores',
  'Pachacámac', 'Pueblo Libre', 'Puente Piedra', 'Rímac', 'San Borja', 'San Isidro', 'San Juan de Lurigancho',
  'San Juan de Miraflores', 'San Luis', 'San Martín de Porres', 'San Miguel', 'Santa Anita', 'Santiago de Surco', 'Surquillo',
  'Villa El Salvador', 'Villa María del Triunfo'];

const CONDITION = { NUEVO_SELLADO: 'Nuevo, sellado', NUEVO_ABIERTO: 'Nuevo, empaque abierto', POCO_USADO: 'Poco usado', REGULAR: 'Regular', MUY_USADO: 'Muy usado' };
const STORAGE = { ABIERTO: 'Abierto', SEMIABIERTO: 'Semiabierto', CERRADO: 'Cerrado', SEMICERRADO: 'Semicerrado', HERMETICO: 'Hermético' };
/** Medidas "largo × ancho × alto cm" con las que tenga el saldo, o null si no tiene ninguna. */
const measures = x => [x.lengthCm, x.widthCm, x.heightCm].every(v => v == null) ? null
  : [x.lengthCm, x.widthCm, x.heightCm].map(v => v == null ? '—' : qty(v)).join(' × ') + ' cm';
/** Filas de la ficha interna con los datos de la plantilla: elemento, lote, medidas, almacén y fechas. */
const storageKV = l => `${l.element ? `<dt>Elemento</dt><dd>${esc(l.element)}</dd>` : ''}
  ${l.lotSerial ? `<dt>Lote / serie</dt><dd>${esc(l.lotSerial)}</dd>` : ''}
  ${measures(l) ? `<dt>Medidas (L × A × H)</dt><dd>${esc(measures(l))}</dd>` : ''}
  <dt>Tipo de almacén</dt><dd>${esc(STORAGE[l.storageType] || '—')}</dd>
  ${l.storageEntryDate ? `<dt>Ingreso a almacén</dt><dd>${fmtDate(l.storageEntryDate)}</dd>` : ''}
  ${l.expiryDate ? `<dt>Vencimiento</dt><dd>${fmtDate(l.expiryDate)}</dd>` : ''}
  ${l.lastInspectionDate ? `<dt>Última inspección</dt><dd>${fmtDate(l.lastInspectionDate)}</dd>` : ''}`;
const LISTING_ST = {
  DRAFT: ['Borrador', 'b-neutral'], PENDING_APPROVAL: ['Por aprobar', 'b-warning'], REJECTED: ['Rechazado', 'b-danger'],
  PENDING_REVIEW: ['En revisión de Obrix', 'b-warning'], OBSERVED: ['Observado por Obrix', 'b-danger'],
  PUBLISHED: ['Publicado', 'b-success'], PAUSED: ['Pausado', 'b-neutral'], SOLD_OUT: ['Agotado', 'b-accent'], EXPIRED: ['Vencido', 'b-neutral']
};
const ORDER_ST = {
  REQUESTED: ['Esperando pago', 'b-warning'], CONFIRMED: ['Pagado', 'b-success'], DELIVERED: ['Entregado', 'b-accent'],
  CLOSED: ['Cerrado', 'b-neutral'], CANCELLED: ['Cancelado', 'b-danger']
};
const PAYMENT_ST = { PENDING: ['Por verificar', 'b-warning'], VERIFIED: ['Verificado', 'b-success'], REJECTED: ['Rechazado', 'b-danger'] };
const PAYMENT_METHOD = { YAPE: 'Yape', PLIN: 'Plin', TRANSFERENCIA: 'Transferencia', DEPOSITO: 'Depósito' };
const DELIVERY = { RECOJO_EN_OBRA: 'Recojo en obra', POR_COORDINAR: 'Por coordinar', ENTREGA: 'Entrega a domicilio u obra' };
const CANCEL_REASON = { CLIENTE_DESISTE: 'El comprador desistió', SIN_PAGO: 'Sin pago a tiempo', MATERIAL_NO_DISPONIBLE: 'Material no disponible', DATOS_INVALIDOS: 'Datos inválidos', OTRO: 'Otro motivo' };
const badge = (map, key) => { const [t, c] = map[key] || [key, 'b-neutral']; return `<span class="badge ${c}">${esc(t)}</span>`; };
/** Estado de un saldo; si espera aprobación, dice en qué nivel (Pendiente nivel 1 de 2). */
const listingBadge = l => l.status === 'PENDING_APPROVAL'
  ? `<span class="badge b-warning">Pendiente nivel ${l.approvalLevelCurrent}${l.approvalLevelsTotal > 1 ? ' de ' + l.approvalLevelsTotal : ''}</span>`
  : badge(LISTING_ST, l.status);
const termsUrl = () => S.session?.user?.termsUrl || S.ref.settings?.termsUrl || 'https://obrixnexo.com/terminos/';

const ICON = {
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 7H5a2 2 0 010-4h13v4"/><path d="M3 5v14a2 2 0 002 2h15V7"/><circle cx="16" cy="14" r="1.5"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8"/></svg>',
  brief: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v2"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 01-8 0"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>',
  truck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 3h15v13H1zM16 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>',
  addc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.5-6.9A2 2 0 0016.8 4H7.2a2 2 0 00-1.7 1.1z"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 3H2l8 9.5V19l4 2v-8.5z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0"/></svg>',
  stamp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11V6a3 3 0 016 0v5M5 15h14l1 4H4zM7 11h10v4H7z"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>'
};
/* Logo oficial (isotipo ON + OBRIX NEXO). Lo azul usa currentColor: azul sobre fondos claros, blanco sobre fondos oscuros. */
const LOGO_SVG = '<svg viewBox="18 6 2552 684" aria-hidden="true" focusable="false"><path fill-rule="evenodd" fill="currentColor" d="M208.0 687.4C164.4 685.6 130.5 678.0 102.9 663.9C52.3 637.8 26.5 590.0 21.0 512.0C19.7 492.7 19.7 203.6 21.0 184.0C26.6 104.1 53.4 55.7 106.5 30.0C126.4 20.3 146.6 14.7 175.3 10.7L191.5 8.5L427.0 8.5C648.3 8.5 663.4 8.6 677.0 10.3C706.0 13.9 730.1 20.5 749.5 30.0C795.0 52.3 821.6 92.4 831.4 153.5C835.1 176.5 835.3 182.5 835.7 309.0L836.1 434.5L759.6 358.1L683.1 281.6L682.8 247.6C682.4 209.6 681.8 205.7 675.4 192.3C666.6 173.8 649.6 163.6 623.2 161.0C615.8 160.2 554.1 160.0 420.5 160.2C240.0 160.6 228.1 160.7 221.1 162.4C204.8 166.3 193.4 173.0 185.8 183.1C178.8 192.5 175.1 203.0 173.0 220.0C171.6 231.4 171.6 463.1 173.0 475.5C175.2 495.1 180.4 507.6 190.2 517.3C197.6 524.6 203.3 527.9 215.5 531.7L224.5 534.5L417.5 534.8L610.5 535.0L676.8 601.3C713.2 637.7 743.0 667.8 743.0 668.2C743.0 670.3 713.9 679.2 696.0 682.5C668.7 687.5 676.4 687.3 438.0 687.5C315.6 687.6 212.1 687.5 208.0 687.4Z"/><path fill-rule="evenodd" fill="#F15A25" d="M669.0 550.5C593.4 474.9 531.2 413.0 530.8 413.0C530.3 413.0 530.0 430.4 530.0 451.8C529.9 492.4 529.6 495.4 525.3 500.2C521.0 505.1 521.8 505.1 444.4 505.0C374.5 505.0 371.7 504.9 368.0 503.0C365.4 501.7 363.5 499.7 362.1 496.7L360.0 492.4L360.0 347.9L360.0 203.4L362.2 199.0C363.6 196.4 365.9 193.7 368.0 192.5C371.4 190.5 373.2 190.5 460.0 190.2L548.5 190.0L718.5 360.0C812.0 453.5 888.8 530.0 889.2 530.0C889.7 530.0 890.1 415.1 890.2 274.8C890.5 20.6 890.5 19.5 892.5 16.0C893.7 13.9 896.4 11.6 899.0 10.2L903.5 8.0L976.0 8.2C1046.9 8.5 1048.6 8.5 1052.0 10.5C1053.9 11.7 1056.3 14.1 1057.5 16.0C1059.5 19.5 1059.5 19.7 1059.8 345.5C1060.0 591.3 1059.8 672.5 1058.9 675.8C1057.3 681.6 1052.9 685.6 1046.8 686.9C1043.5 687.7 1002.9 688.0 924.2 688.0L806.5 688.0L669.0 550.5Z"/><g transform="translate(1163.6 -895.0) scale(1.3194)"><g transform="translate(0 785)"><path fill-rule="evenodd" fill="currentColor" d="M285.0 170.0C283.7 169.2 283.5 159.0 283.2 90.0C283.0 35.8 283.3 10.3 284.0 9.0C285.1 7.0 286.4 7.0 370.8 7.0C440.3 7.0 457.5 7.3 461.7 8.4C474.5 11.8 483.7 18.6 488.6 28.2C491.8 34.5 493.4 46.2 492.6 57.9C491.9 69.6 489.8 74.2 481.6 82.3L475.5 88.3L478.5 90.4C486.1 95.9 491.0 101.3 493.1 106.9C497.1 117.8 496.6 138.7 492.0 149.4C489.6 155.0 483.0 161.7 476.6 164.9C465.3 170.5 467.7 170.3 373.5 170.7C318.5 170.9 285.9 170.7 285.0 170.0ZM530.2 169.8C528.6 168.2 528.5 11.9 530.0 8.9C531.0 7.0 533.0 7.0 610.3 7.0C660.0 7.0 691.2 7.4 694.0 8.1C710.4 11.7 721.2 19.6 726.9 31.9C729.6 37.8 730.2 40.8 731.2 51.2C734.8 93.5 725.2 112.9 697.8 118.5C694.1 119.2 694.2 121.9 698.1 125.6C699.8 127.2 706.3 134.3 712.6 141.5C718.8 148.7 726.0 156.8 728.5 159.5C734.5 166.0 736.3 168.7 735.5 170.0C735.1 170.6 726.1 171.0 709.7 171.0L684.4 171.0L681.2 168.2C679.5 166.7 675.0 161.9 671.3 157.4C659.1 142.9 645.7 127.5 643.7 125.8C642.0 124.2 638.8 124.0 609.5 124.0C584.9 124.0 577.0 124.3 576.2 125.2C575.7 126.0 575.0 135.6 574.8 147.8C574.5 165.0 574.1 169.3 572.9 170.1C570.7 171.5 531.7 171.3 530.2 169.8ZM763.0 168.4C761.7 165.0 761.7 13.0 763.0 9.6L764.0 7.0L784.9 7.0C804.7 7.0 806.0 7.1 807.0 8.9C807.7 10.2 808.0 37.1 808.0 89.0C808.0 140.9 807.7 167.8 807.0 169.1C806.0 170.9 804.7 171.0 784.9 171.0L764.0 171.0L763.0 168.4ZM835.0 170.2C834.4 170.0 834.0 169.3 834.0 168.6C834.0 167.5 899.6 101.6 908.8 93.5C911.1 91.5 913.0 88.9 913.0 87.8C913.0 85.9 897.9 70.8 858.0 32.9C835.7 11.8 833.6 9.5 834.5 8.0C834.9 7.4 845.7 7.0 864.3 7.0L893.4 7.0L919.0 32.5C933.0 46.5 945.3 58.0 946.2 58.0C947.1 58.0 959.3 46.5 973.2 32.5L998.5 7.0L1028.8 7.0C1053.8 7.0 1059.0 7.2 1059.0 8.4C1059.0 9.1 1047.4 20.7 1033.3 34.1C992.3 72.9 979.6 85.2 978.6 86.8C977.7 88.4 982.8 93.7 1033.4 142.6C1050.5 159.1 1060.1 169.1 1059.6 169.8C1059.1 170.7 1051.1 171.0 1029.8 171.0L1000.8 171.0L993.2 163.8C989.1 159.8 977.1 148.1 966.6 137.8C954.9 126.2 946.8 119.0 945.6 119.0C944.4 119.0 934.1 128.5 918.0 144.5L892.4 170.0L872.4 170.1C861.5 170.1 848.8 170.2 844.2 170.3C839.7 170.4 835.5 170.3 835.0 170.2ZM56.0 167.7C46.7 165.2 37.4 160.5 32.2 155.6C26.4 150.3 23.2 142.3 21.0 128.0C19.5 118.2 20.2 53.0 21.9 44.5C25.2 28.1 33.9 18.0 49.8 12.0C61.7 7.5 69.4 7.0 136.0 7.0C202.6 7.0 210.8 7.5 221.8 11.9C229.3 14.9 237.3 20.2 240.2 24.2C249.8 37.0 251.0 44.0 251.0 88.3C251.0 132.3 249.5 142.3 241.0 153.0C237.0 158.0 227.1 164.3 218.5 167.2L211.5 169.5L138.0 169.7L64.5 169.9L56.0 167.7ZM442.7 131.7C447.4 129.2 449.3 124.9 448.8 118.2C448.4 113.5 447.8 112.2 445.1 109.8L442.0 107.0L386.7 107.0C345.0 107.0 331.1 107.3 330.2 108.2C329.4 109.0 329.0 113.1 329.0 120.1C329.0 128.6 329.3 131.2 330.6 132.5C332.0 133.9 337.7 134.0 385.9 133.8C434.9 133.5 439.8 133.3 442.7 131.7ZM193.0 130.0C195.0 129.5 198.0 127.5 199.8 125.7C205.2 120.1 206.0 115.5 206.0 88.5C206.0 67.1 205.8 63.9 204.0 59.1C203.0 56.2 201.3 52.9 200.3 51.8C195.9 46.9 196.7 47.0 135.7 47.0L78.3 47.0L74.2 50.0C66.8 55.4 66.6 56.2 66.2 85.2C65.9 102.2 66.2 112.7 67.0 116.5C68.4 123.1 72.6 128.5 77.4 129.9C81.7 131.2 188.5 131.3 193.0 130.0ZM680.2 81.4C684.4 79.2 685.0 77.1 685.0 64.6C685.0 53.9 684.8 52.9 682.6 50.3L680.2 47.5L633.8 47.2C608.4 47.1 584.8 47.3 581.5 47.7L575.5 48.5L575.2 65.2C575.0 81.9 575.0 82.0 577.2 82.4C582.3 83.6 586.3 83.6 631.0 83.2C668.7 82.9 677.9 82.6 680.2 81.4ZM441.0 71.2C447.6 68.0 450.0 58.6 446.3 51.3C442.5 43.8 444.0 44.0 384.8 44.0C338.3 44.0 332.0 44.2 330.6 45.6C329.3 46.8 329.0 49.5 329.0 58.1C329.0 64.2 329.5 70.0 330.0 71.1C331.0 72.9 332.7 73.0 384.3 73.0C432.9 73.0 437.8 72.8 441.0 71.2Z"/></g><g transform="translate(0 1013)"><path fill-rule="evenodd" fill="#F15A25" d="M719.5 68.1C705.0 64.6 697.0 52.1 698.6 35.2C699.4 25.8 700.7 22.2 705.1 16.9C710.8 10.0 717.1 7.5 728.5 7.6C738.7 7.7 742.9 9.1 748.9 14.5C755.0 20.1 757.3 26.6 757.4 38.5C757.4 47.4 757.1 49.1 754.7 53.6C748.5 65.7 734.0 71.6 719.5 68.1ZM323.2 66.2C322.8 65.3 322.5 52.4 322.5 37.7C322.5 7.3 322.3 8.0 330.5 8.0C335.6 8.0 336.6 9.0 348.4 25.7C353.1 32.4 357.5 38.2 358.1 38.6C360.9 40.3 362.0 35.7 362.0 22.8C362.0 8.7 362.3 8.0 368.9 8.0C374.9 8.0 375.0 8.4 375.0 38.4C375.0 58.2 374.7 65.9 373.8 66.8C373.1 67.5 370.6 68.0 368.2 68.0C363.2 68.0 360.8 65.8 352.3 53.4C338.8 33.6 337.9 32.7 336.6 37.2C336.3 38.5 336.0 45.4 336.0 52.5C336.0 61.4 335.6 66.0 334.8 66.8C334.1 67.5 331.4 68.0 328.8 68.0C325.1 68.0 323.8 67.6 323.2 66.2ZM456.0 65.4C455.4 64.0 455.0 51.4 455.0 37.0C455.0 14.8 455.2 10.9 456.6 9.6C457.9 8.3 461.1 8.0 475.8 8.0C496.1 8.0 498.4 8.7 497.8 14.3C497.4 18.9 494.4 20.0 482.0 20.0C470.1 20.0 469.0 20.5 469.0 26.0C469.0 31.5 470.1 32.0 481.7 32.0C490.7 32.0 492.3 32.3 494.0 34.0C496.4 36.4 496.6 40.3 494.4 42.1C493.3 43.0 489.1 43.6 482.1 43.8C476.3 44.0 470.9 44.7 470.2 45.2C468.7 46.5 468.6 53.2 470.2 54.8C471.0 55.6 475.1 56.0 482.1 56.0C496.0 56.0 498.0 56.7 498.0 61.8C498.0 63.9 497.5 66.1 496.8 66.8C495.9 67.7 490.0 68.0 476.3 68.0L457.0 68.0L456.0 65.4ZM574.4 66.7C573.7 64.7 575.3 61.5 582.5 51.0C586.1 45.8 589.3 40.5 589.7 39.2C590.4 36.5 588.3 32.4 580.3 20.7C573.0 10.0 573.3 8.0 582.2 8.0C586.6 8.0 588.8 9.9 595.0 18.9C596.9 21.7 599.3 24.0 600.2 24.0C601.2 24.0 603.6 21.5 605.9 18.1C611.3 10.2 614.2 8.0 619.5 8.0C626.6 8.0 626.7 9.5 620.0 20.1C616.7 25.3 613.1 30.9 612.0 32.5C610.9 34.1 610.0 36.6 610.0 37.9C610.0 39.3 613.5 45.5 618.0 52.2C622.4 58.8 626.0 65.0 626.0 66.1C626.0 67.8 625.3 68.0 620.1 68.0C614.6 68.0 614.0 67.7 611.2 64.6C609.6 62.7 606.8 59.1 605.1 56.6C603.3 54.0 601.1 52.0 600.1 52.0C598.2 52.0 595.4 54.7 592.6 59.5C588.4 66.3 586.0 68.0 580.3 68.0C576.8 68.0 574.8 67.5 574.4 66.7ZM736.7 54.7C738.0 54.1 740.0 52.0 741.3 50.1C743.2 47.0 743.5 45.2 743.3 37.8C743.1 26.9 741.5 23.6 735.3 20.8C727.4 17.3 719.8 19.3 714.6 26.3C712.2 29.6 711.3 39.6 712.9 45.6C714.2 50.4 719.1 55.7 722.8 56.3C726.4 56.9 733.7 56.1 736.7 54.7Z"/></g></g></svg>';
const logo = (act = "navigate('#/')") => `<button class="logo" onclick="${act}" aria-label="Obrix Nexo, inicio">${LOGO_SVG}</button>`;
const noData = (title, text) => `<div class="empty"><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;
const loadingBox = () => '<p class="skeleton">Cargando…</p>';

let toastTimer;
function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
}

/* ---------------- almacenamiento local (puede fallar en modo privado) ---------------- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento: la sesión dura hasta recargar */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } }
};

/* ---------------- conexión con la API ---------------- */
class ApiError extends Error {
  constructor(status, data) {
    const fields = data?.fields ? Object.values(data.fields) : [];
    super(fields[0] || data?.detail || (status === 0 ? 'No se pudo conectar con el servidor. ¿Está encendida la API?' : 'Ocurrió un error. Intenta de nuevo.'));
    this.status = status; this.code = data?.code; this.fields = data?.fields || {};
  }
}

/**
 * Llama a la API. body = objeto (se envía como JSON) o FormData (para fotos).
 * Si la sesión venció o fue cortada (401), cierra la sesión y lleva al ingreso.
 */
async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (S.session?.token) headers.Authorization = 'Bearer ' + S.session.token;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch(API + path, { method, headers, body: payload }); }
  catch (e) { throw new ApiError(0, null); }
  const text = res.status === 204 ? '' : await res.text();
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
  if (!res.ok) {
    const err = new ApiError(res.status, data);
    if (res.status === 401 && S.session && path !== '/api/auth/login') {
      logout(err.code === 'SESSION_INVALID' ? 'Tu acceso fue desactivado o cambió. Vuelve a ingresar.' : 'Tu sesión terminó. Vuelve a ingresar.');
    } else if (err.code === 'PASSWORD_CHANGE_REQUIRED') {
      S.view = 'password'; render();
    } else if (err.code === 'TERMS_REQUIRED') {
      if (S.session?.user) S.session.user.termsAccepted = false;
      S.overlay = null; S.view = 'terms'; render();
    }
    throw err;
  }
  return data;
}

/** Muestra el error de la API en un aviso. Devuelve null para usar en .catch(). */
function fail(e) { toast(e?.message || 'Ocurrió un error.'); return null; }

/* ---------------- fotos que requieren token ---------------- */
/* Las fotos de saldos no publicados solo se ven con sesión: se descargan con el token y se muestran como blob. */
const imgCache = new Map();
const authImg = (path, cls = '', alt = '') => path ? `<img class="${cls}" data-auth-src="${esc(path)}" alt="${esc(alt)}">` : `<span class="${cls}"></span>`;
async function hydrateImages() {
  for (const img of document.querySelectorAll('img[data-auth-src]:not([src])')) {
    const path = img.dataset.authSrc;
    if (imgCache.has(path)) { img.src = imgCache.get(path); continue; }
    try {
      const res = await fetch(API + path, { headers: { Authorization: 'Bearer ' + (S.session?.token || '') } });
      if (!res.ok) continue;
      const url = URL.createObjectURL(await res.blob());
      imgCache.set(path, url);
      document.querySelectorAll(`img[data-auth-src="${CSS.escape(path)}"]`).forEach(i => { i.src = url; });
    } catch (e) { /* sin foto */ }
  }
}

/* ---------------- sesión ---------------- */
const roles = () => S.session?.user?.roles || [];
const hasRole = r => roles().includes(r);
const isStaff = () => hasRole('OPERADOR') || hasRole('ADMIN_OBRIX');
const isCompanyAdmin = () => hasRole('ADMIN_EMPRESA');
const isProjectAdmin = () => hasRole('ADMIN_PROYECTO') && !hasRole('ADMIN_EMPRESA');
const approverLevel = () => S.session?.user?.approvalLevel ?? null;
const isApprover = () => approverLevel() != null && !isStaff();
const needsTerms = () => S.session && !isStaff() && S.session.user?.termsAccepted === false;
const orgId = () => S.session?.user?.organizationId;

function saveSession(login) {
  S.session = { token: login.accessToken, expiresAt: login.expiresAt, user: login.user };
  store.set('obrix.session', S.session);
}
function restoreSession() {
  const s = store.get('obrix.session');
  if (s?.token && s.expiresAt && new Date(s.expiresAt) > new Date()) S.session = s; else store.del('obrix.session');
}
async function refreshMe() {
  const me = await api('/api/auth/me');
  S.session.user = me; store.set('obrix.session', S.session);
  return me;
}
function logout(message) {
  S.session = null; store.del('obrix.session'); imgCache.clear();
  S.panel = { section: null, data: {}, loading: false, filter: 'ALL', projectId: null, edit: null };
  S.overlay = null; S.notifs = null; S.approvalsPending = 0; clearInterval(notifTimer); notifTimer = null;
  if (message) toast(message);
  navigate('#/ingresar');
}

/* ---------------- rutas ---------------- */
function navigate(hash) {
  if (location.hash === hash) route(); else location.hash = hash;
}
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query] = h.split('?');
  const [first, second] = path.split('/');
  S.overlay = null;
  if (first === 'saldos') {
    // Enlaces desde la landing: #/saldos?q=cable o #/saldos?cat=2
    const qs = new URLSearchParams(query || '');
    if (qs.has('q')) S.mk.q = qs.get('q');
    if (qs.has('cat')) S.mk.categoryId = Number(qs.get('cat')) || null;
    S.view = 'market'; loadMarket(true);
  }
  else if (first === 'saldo' && second) { S.view = 'market'; if (!S.mk.items.length) loadMarket(true); openDetail(decodeURIComponent(second)); }
  else if (first === 'pedido' && second) { S.view = 'track'; loadTrack(decodeURIComponent(second)); }
  else if (first === 'ingresar') { S.view = S.session ? 'panel' : 'login'; if (S.session) openPanel(); }
  else if (first === 'panel') {
    if (!S.session) { S.view = 'login'; }
    else if (S.session.user?.mustChangePassword) { S.view = 'password'; }
    else if (needsTerms()) { S.view = 'terms'; }
    else {
      // Enlaces de los avisos: #/panel/aprobaciones?saldo=ID abre ese saldo al cargar la sección
      S.panel.openId = new URLSearchParams(query || '').get('saldo');
      S.view = 'panel'; openPanel(second);
    }
  }
  else { S.view = 'home'; loadHome(); }
  render();
  window.scrollTo({ top: 0 });
}

/* ---------------- dibujo ---------------- */
let renderQueued = false;
function render() {
  const app = $('#app');
  const focusId = document.activeElement?.id; const sel = document.activeElement?.selectionStart;
  let html;
  switch (S.view) {
    case 'market': html = viewMarket(); break;
    case 'track': html = viewTrack(); break;
    case 'login': html = viewLogin(); break;
    case 'password': html = viewChangePassword(); break;
    case 'terms': html = viewTerms(); break;
    case 'panel': html = viewPanel(); break;
    default: html = viewHome();
  }
  app.innerHTML = html;
  if (focusId) { const el = document.getElementById(focusId); if (el?.focus) { el.focus({ preventScroll: true }); try { if (sel != null && el.setSelectionRange) el.setSelectionRange(sel, sel); } catch (e) { /* nada */ } } }
  renderOverlay();
  hydrateImages();
}
function scheduleRender() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); }

function renderOverlay() {
  const ov = $('#overlay');
  const focusId = document.activeElement?.id; const sel = document.activeElement?.selectionStart;
  const scrollEl = ov.querySelector('.drawer-b, .modal-b'); const st = scrollEl ? scrollEl.scrollTop : 0;
  const html = S.overlay ? overlayHTML(S.overlay) : '';
  ov.innerHTML = html;
  document.body.style.overflow = html ? 'hidden' : '';
  const ns = ov.querySelector('.drawer-b, .modal-b'); if (ns && st) ns.scrollTop = st;
  if (focusId && ov.contains(document.getElementById(focusId))) { const el = document.getElementById(focusId); el.focus({ preventScroll: true }); try { if (sel != null && el.setSelectionRange) el.setSelectionRange(sel, sel); } catch (e) { /* nada */ } }
  hydrateImages();
}
function overlayHTML(o) {
  switch (o.kind) {
    case 'detail': return detailHTML(o);
    case 'checkout': return checkoutHTML(o);
    case 'orderDone': return orderDoneHTML(o);
    default: return panelOverlayHTML(o);       // los paneles definen el resto
  }
}
function openOverlay(o) { S.overlay = o; renderOverlay(); }
function closeOverlay() {
  if (S.overlay?.kind === 'detail' && location.hash.startsWith('#/saldo/')) { history.replaceState(null, '', '#/saldos'); }
  S.overlay = null; renderOverlay();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.overlay && !S.overlay.busy) closeOverlay(); });

/* ---------------- arranque ---------------- */
async function loadReference() {
  const [categories, units, districts, settings] = await Promise.all([
    api('/api/public/categories').catch(() => []),
    api('/api/public/units').catch(() => []),
    api('/api/public/districts').catch(() => []),
    api('/api/public/settings').catch(() => null)
  ]);
  Object.assign(S.ref, { categories, units, districts, settings });
}
/*
 * En el hosting gratis (Render) la API se apaga tras 15 min sin visitas y tarda ~1 min en volver.
 * Antes de mostrar la página esperamos a que responda, con un aviso si demora.
 */
async function waitForApi(maxMs = 150000) {
  const t0 = Date.now();
  let done = false;
  const timer = setTimeout(() => {
    if (done) return;
    $('#app').innerHTML = `<div class="wake"><div class="wake-card">${logo()}
      <h1>Encendiendo la demo…</h1>
      <p>El servidor estaba en reposo. La primera vez puede tardar hasta 1 minuto; luego todo va rápido.</p>
      <div class="wake-bar"><span></span></div></div></div>`;
  }, 1500);
  while (Date.now() - t0 < maxMs) {
    try {
      const r = await fetch(API + '/api/public/settings', { cache: 'no-store' });
      if (r.ok) { done = true; clearTimeout(timer); return true; }
    } catch (e) { /* aún despertando */ }
    await new Promise(res => setTimeout(res, 3000));
  }
  done = true; clearTimeout(timer);
  return false;
}
async function start() {
  restoreSession();
  await waitForApi();
  window.addEventListener('hashchange', route);
  route();
  await loadReference();
  if (!S.ref.categories.length) toast('No se pudo conectar con la API (' + API + '). ¿Está encendida?');
  if (S.session) { try { await refreshMe(); } catch (e) { /* api() ya cerró la sesión si corresponde */ } }
  scheduleRender();
}
