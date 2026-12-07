/*
 * Dirección de la API según dónde se abre la plataforma.
 * - En tu laptop (localhost) usa la API que corre en IntelliJ.
 * - En app.obrixnexo.com (producción, la versión real) usa la API de producción.
 * - En cualquier otra dirección (la demo en obrix-nexo-demo.netlify.app) usa la API de la demo.
 * Las direcciones van SIN barra "/" al final.
 */
const API_PRODUCCION = 'https://api.obrixnexo.com';
const API_DEMO = 'https://obrix-api.onrender.com';
const DOMINIOS_PRODUCCION = ['app.obrixnexo.com'];

/* Landing para constructoras (el enlace "Vende tus saldos" lleva ahí). */
const LANDING_EMPRESAS = 'https://obrixnexo.com/empresas/';

const EN_LAPTOP = ['localhost', '127.0.0.1'].includes(location.hostname);
window.OBRIX_CONFIG = {
  apiBase: EN_LAPTOP ? 'http://localhost:8080'
    : DOMINIOS_PRODUCCION.includes(location.hostname) ? API_PRODUCCION
    : API_DEMO,
  landingEmpresas: EN_LAPTOP ? 'http://localhost:5600/empresas/' : LANDING_EMPRESAS
};
