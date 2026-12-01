/**
 * UTILIDADES COMPARTIDAS DE LA CAPA DE VISTA
 * - Escape de HTML (todo dato del servidor se escapa antes de insertarse con innerHTML)
 * - Cliente de la API REST con el token JWT
 * - Formatos, toasts, validación visual de formularios y exportación CSV
 */
(function () {
  'use strict';

  const App = window.App = {
    usuario: null,
    vistas: {},
    TOKEN_KEY: 'nc_token',
    SEDES: ['Sede Principal Miraflores', 'Sede Norte', 'Sede Sur']
  };

  const $ = id => document.getElementById(id);
  App.$ = $;

  // ---------------------------------------------------------------- seguridad
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  App.esc = v => String(v ?? '').replace(/[&<>"']/g, c => ESC[c]);

  // ---------------------------------------------------------------- sesión y API
  const BASE = '/api';

  App.token = () => { try { return sessionStorage.getItem(App.TOKEN_KEY); } catch (e) { return null; } };
  App.guardarToken = t => { try { sessionStorage.setItem(App.TOKEN_KEY, t); } catch (e) { /* modo privado */ } };
  App.borrarToken = () => { try { sessionStorage.removeItem(App.TOKEN_KEY); } catch (e) { /* noop */ } };

  /** Devuelve siempre { ok, status, data }; nunca lanza excepciones de red */
  App.api = async function (path, { method = 'GET', body, auth = true } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && App.token()) headers.Authorization = 'Bearer ' + App.token();
    let res;
    try {
      res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      return { ok: false, status: 0, data: { error: 'No se pudo conectar con el servidor. Verifique que esté en ejecución.' } };
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = {}; }
    if (res.status === 401 && auth && App.usuario) {
      App.cerrarSesion('Su sesión expiró o fue cerrada. Inicie sesión nuevamente.');
    }
    return { ok: res.ok, status: res.status, data };
  };

  App.tiene = permiso => !!App.usuario && App.usuario.permisos.includes(permiso);

  // ---------------------------------------------------------------- formatos
  App.fmtMoney = n => 'S/ ' + Number(n || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  App.fmtFecha = iso => {
    if (!iso) return '–';
    const [y, m, d] = String(iso).slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  };
  App.fmtFechaHora = iso => iso ? new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' }) : '–';
  App.fmtHoras = h => {
    const n = Number(h || 0);
    if (n < 1) return Math.max(1, Math.round(n * 60)) + ' min';
    const e = Math.floor(n), m = Math.round((n - e) * 60);
    return m ? `${e} h ${m} min` : `${e} h`;
  };
  App.hoyISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  App.sumarDias = (iso, n) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d + n);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };

  App.badgeNivel = nivel => `<span class="badge ${nivel === 'VIP' ? 'badge-vip' : nivel === 'Oro' ? 'bg-warning text-dark' : 'bg-secondary'}">${App.esc(nivel)}</span>`;
  App.badgeSegmento = seg => `<span class="badge ${seg === 'VIP' ? 'badge-vip' : seg === 'Frecuente' ? 'bg-primary' : 'bg-light text-dark border'}">${App.esc(seg)}</span>`;
  App.badgeOrigen = o => `<span class="badge ${o === 'Web' ? 'bg-primary' : o === 'Caja' ? 'bg-info text-dark' : 'bg-secondary'}">${App.esc(o)}</span>`;

  // ---------------------------------------------------------------- interacción
  App.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  App.toast = function (mensaje, tipo = 'success') {
    const colores = { success: 'text-bg-success', danger: 'text-bg-danger', warning: 'text-bg-warning', info: 'text-bg-primary' };
    const el = document.createElement('div');
    el.className = `toast align-items-center border-0 ${colores[tipo] || colores.info}`;
    el.setAttribute('role', tipo === 'danger' ? 'alert' : 'status');
    el.innerHTML = '<div class="d-flex"><div class="toast-body"></div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Cerrar"></button></div>';
    el.querySelector('.toast-body').textContent = mensaje;
    $('toastZona').appendChild(el);
    const t = new bootstrap.Toast(el, { delay: tipo === 'danger' ? 7000 : 4500 });
    el.addEventListener('hidden.bs.toast', () => el.remove());
    t.show();
  };

  App.ocupado = (btn, on, textoOcupado = 'Procesando…') => {
    if (!btn) return;
    if (on) { btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>${textoOcupado}`; }
    else { btn.disabled = false; if (btn.dataset.html) btn.innerHTML = btn.dataset.html; }
  };

  App.alerta = (contenedor, tipo, html) => {
    contenedor.innerHTML = `<div class="alert alert-${tipo} small py-2 mb-0" role="${tipo === 'danger' ? 'alert' : 'status'}">${html}</div>`;
  };

  /** Muestra errores por campo ({ campo: mensaje }) usando los <div class="invalid-feedback" data-error="campo"> */
  App.mostrarErrores = (form, campos = {}) => {
    Object.entries(campos).forEach(([campo, msg]) => {
      const fb = form.querySelector(`[data-error="${campo}"]`);
      if (!fb) return;
      fb.textContent = msg;
      const input = fb.previousElementSibling;
      if (input) input.classList.add('is-invalid');
    });
  };
  App.limpiarErrores = form => {
    form.querySelectorAll('.is-invalid').forEach(e => e.classList.remove('is-invalid'));
    form.querySelectorAll('[data-error]').forEach(e => { e.textContent = ''; });
  };

  App.llenarSedes = (select, { todas = false, valor = null } = {}) => {
    select.innerHTML = (todas ? '<option value="Todas">Todas las sedes</option>' : '') +
      App.SEDES.map(s => `<option value="${App.esc(s)}">${App.esc(s)}</option>`).join('');
    if (valor) select.value = valor;
  };

  /** Llena los <select> de tipo de documento y preferencias con los catálogos del servidor */
  App.llenarCatalogos = cat => {
    const opciones = (lista, vacio) => (vacio ? `<option value="">${vacio}</option>` : '') + lista.map(v => `<option value="${App.esc(v)}">${App.esc(v)}</option>`).join('');
    ['busqTipo', 'regTipo', 'valTipo', 'incTipo', 'whTipo'].forEach(id => { const s = $(id); if (s) s.innerHTML = opciones(cat.tipos_documento); });
    [['regPrefJuego', cat.preferencia_juego], ['whPrefJuego', cat.preferencia_juego], ['regPrefGastro', cat.preferencia_gastronomia], ['whPrefGastro', cat.preferencia_gastronomia]]
      .forEach(([id, lista]) => { const s = $(id); if (s) s.innerHTML = opciones(lista, 'Sin especificar'); });
    const seg = $('segPref');
    if (seg) seg.innerHTML = `<option value="Todas">Juego: todos</option>` + opciones(cat.preferencia_juego);
  };

  /** Descarga un CSV (con BOM para que Excel respete los acentos); neutraliza fórmulas (=,+,-,@) */
  App.descargarCSV = (nombre, filas) => {
    const celda = v => {
      let s = String(v ?? '');
      if (/^[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const csv = '﻿' + filas.map(f => f.map(celda).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
})();
