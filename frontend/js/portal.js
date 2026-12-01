/**
 * PORTAL PÚBLICO DE CLIENTES (sin inicio de sesión)
 * - Registro en línea (HU-07): crea la ficha con Origen: Web mediante el mismo flujo del webhook.
 * - Consulta del estado de un reclamo con código + documento (HU-05).
 * El servidor valida todo de nuevo, limita las solicitudes y responde igual aunque el documento ya exista.
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  const DOC = {
    DNI: { re: /^\d{8}$/, max: 8, msg: 'El DNI debe tener exactamente 8 dígitos.' },
    CE: { re: /^[A-Za-z0-9]{9,12}$/, max: 12, msg: 'El CE debe tener entre 9 y 12 caracteres alfanuméricos.' },
    Pasaporte: { re: /^[A-Za-z0-9]{6,12}$/, max: 12, msg: 'El pasaporte debe tener entre 6 y 12 caracteres alfanuméricos.' },
    RUC: { re: /^(10|15|17|20)\d{9}$/, max: 11, msg: 'El RUC debe tener 11 dígitos y comenzar con 10, 15, 17 o 20.' }
  };
  const RE_NOMBRE = /^[\p{L}][\p{L}' .-]{1,79}$/u;
  const RE_CORREO = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
  const RE_TEL = /^\+?[\d\s()-]{7,15}$/;

  const estados = { 'Pendiente': 'warning text-dark', 'En Proceso': 'primary', 'Resuelto': 'success' };

  // ---------------------------------------------------------------- catálogos
  async function cargarCatalogos() {
    const r = await A.api('/portal/catalogos', { auth: false });
    if (!r.ok) return;
    const op = (lista, vacio) => (vacio ? `<option value="">${vacio}</option>` : '') + lista.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    ['pTipo', 'cTipo'].forEach(id => { $(id).innerHTML = op(r.data.tipos_documento); });
    $('pPrefJuego').innerHTML = op(r.data.preferencia_juego, 'Sin especificar');
    $('pPrefGastro').innerHTML = op(r.data.preferencia_gastronomia, 'Sin especificar');
  }

  function ajustarTipo() {
    const d = DOC[$('pTipo').value];
    $('pNumero').maxLength = d.max;
    $('pNumero').inputMode = $('pTipo').value === 'DNI' || $('pTipo').value === 'RUC' ? 'numeric' : 'text';
  }

  // ---------------------------------------------------------------- registro
  function validar() {
    const e = {};
    const tipo = $('pTipo').value;
    if (!DOC[tipo].re.test($('pNumero').value.trim())) e.numero_documento = DOC[tipo].msg;
    if (!RE_NOMBRE.test($('pNombres').value.trim())) e.nombres = 'Ingresa tus nombres (solo letras).';
    if (!RE_NOMBRE.test($('pApellidos').value.trim())) e.apellidos = 'Ingresa tus apellidos (solo letras).';
    const f = $('pFecha').value;
    if (!f) e.fecha_nacimiento = 'Ingresa tu fecha de nacimiento.';
    else if (f > A.hoyISO() || f < '1900-01-01') e.fecha_nacimiento = 'La fecha de nacimiento no es válida.';
    const correo = $('pCorreo').value.trim();
    if (correo && !RE_CORREO.test(correo)) e.correo = 'El correo electrónico no es válido.';
    const tel = $('pTel').value.trim();
    if (tel && !RE_TEL.test(tel)) e.telefono = 'El teléfono no es válido.';
    const dir = $('pDireccion').value.trim();
    if (dir && (dir.length < 3 || /[<>]/.test(dir))) e.direccion = 'La dirección no es válida.';
    if (!$('pOptIn').checked) e.consentimiento_optin = 'Debes autorizar el tratamiento de tus datos para registrarte.';
    return e;
  }

  function mostrar(campos) {
    const form = $('formPortal');
    A.limpiarErrores(form);
    const { consentimiento_optin, ...resto } = campos;
    A.mostrarErrores(form, resto);
    $('pOptInError').classList.toggle('d-none', !consentimiento_optin);
    $('pOptInError').textContent = consentimiento_optin || '';
    $('pOptInBox').classList.toggle('border-danger', !!consentimiento_optin);
  }

  async function registrar(e) {
    e.preventDefault();
    const errores = validar();
    mostrar(errores);
    $('pResultado').innerHTML = '';
    if (Object.keys(errores).length) { (document.querySelector('#formPortal .is-invalid') || $('pOptIn')).focus(); return; }
    A.ocupado($('pEnviar'), true, 'Enviando…');
    const r = await A.api('/portal/registro', {
      auth: false, method: 'POST',
      body: {
        tipo_documento: $('pTipo').value, numero_documento: $('pNumero').value.trim(),
        nombres: $('pNombres').value.trim(), apellidos: $('pApellidos').value.trim(),
        fecha_nacimiento: $('pFecha').value, telefono: $('pTel').value.trim(), correo: $('pCorreo').value.trim(),
        direccion: $('pDireccion').value.trim(), preferencia_juego: $('pPrefJuego').value, preferencia_gastronomia: $('pPrefGastro').value,
        consentimiento_optin: $('pOptIn').checked, sitio_web: $('pSitioWeb').value
      }
    });
    A.ocupado($('pEnviar'), false);
    if (r.status === 202) {
      A.alerta($('pResultado'), 'success', `<i class="bi bi-check-circle-fill"></i> <strong>¡Gracias!</strong> ${esc(r.data.mensaje)}`);
      $('formPortal').reset();
      mostrar({});
      ajustarTipo();
    } else if (r.status === 400 && r.data.campos) {
      mostrar(r.data.campos);
    } else {
      A.alerta($('pResultado'), 'danger', esc(r.data.error || 'No se pudo completar el registro.'));
    }
  }

  // ---------------------------------------------------------------- consulta de reclamo
  async function consultar(e) {
    e.preventDefault();
    const out = $('cResultado');
    const codigo = $('cCodigo').value.trim().toUpperCase();
    const tipo = $('cTipo').value;
    const numero = $('cNumero').value.trim();
    if (!/^INC-\d{4,}$/.test(codigo)) { A.alerta(out, 'warning', 'Escribe el código con el formato <strong>INC-0000</strong>.'); return; }
    if (!DOC[tipo].re.test(numero)) { A.alerta(out, 'warning', esc(DOC[tipo].msg)); return; }
    const r = await A.api('/portal/consulta-reclamo', { auth: false, method: 'POST', body: { codigo, tipo_documento: tipo, numero_documento: numero } });
    if (!r.ok) { A.alerta(out, r.status === 404 ? 'warning' : 'danger', esc(r.data.error || 'No se pudo consultar.')); return; }
    const d = r.data;
    out.innerHTML = `
      <div class="border rounded p-3 bg-light">
        <div class="d-flex justify-content-between align-items-start gap-2">
          <strong>${esc(d.codigo)}</strong>
          <span class="badge bg-${estados[d.estado] || 'secondary'}">${esc(d.estado)}</span>
        </div>
        <div class="small text-muted mt-1">${esc(d.categoria)} · ${esc(d.sede)}</div>
        <p class="mt-2 mb-2">${esc(d.mensaje)}</p>
        <div class="small text-muted">Registrado: ${A.fmtFechaHora(d.fecha_registro)}<br>Última actualización: ${A.fmtFechaHora(d.ultima_actualizacion)}</div>
      </div>`;
  }

  document.addEventListener('DOMContentLoaded', () => {
    cargarCatalogos().then(ajustarTipo);
    $('pFecha').max = A.hoyISO();
    $('pTipo').addEventListener('change', ajustarTipo);
    $('formPortal').addEventListener('submit', registrar);
    $('pOptIn').addEventListener('change', () => { if ($('pOptIn').checked) { $('pOptInError').classList.add('d-none'); $('pOptInBox').classList.remove('border-danger'); } });
    $('formConsulta').addEventListener('submit', consultar);
  });
})();
