/**
 * MÓDULO INTEGRACIONES Y AUTOMATIZACIÓN (P4) - HU-07, HU-08, HU-09
 * UI-08 Panel de salud de APIs y reglas de automatización · simulador del webhook del formulario web
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  let timer = null;
  let enlazado = false;

  const NOMBRES = ['Ana María', 'Luis Alberto', 'Camila', 'Jorge Enrique', 'Valentina', 'Diego Armando', 'Rosa Elena', 'Marco Antonio'];
  const APELLIDOS = ['Salazar Cruz', 'Peña Lozano', 'Huamán Ríos', 'Torres Vega', 'Campos Díaz', 'Mendoza Rojas', 'Flores Ortiz', 'Silva Paredes'];
  const azar = arr => arr[Math.floor(Math.random() * arr.length)];

  function ejemplo() {
    $('whTipo').value = 'DNI';
    $('whDoc').value = String(Math.floor(10000000 + Math.random() * 89999999));
    $('whNombres').value = azar(NOMBRES);
    $('whApellidos').value = azar(APELLIDOS);
    const anio = 1970 + Math.floor(Math.random() * 35);
    $('whFecha').value = `${anio}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
    $('whTel').value = '9' + String(Math.floor(10000000 + Math.random() * 89999999));
    $('whCorreo').value = `lead${Math.floor(Math.random() * 9000 + 1000)}@correo.pe`;
    $('whOptin').checked = true;
    $('whDireccion').value = `${azar(['Av. Arequipa', 'Jr. Cusco', 'Calle Los Olivos', 'Av. Brasil'])} ${Math.floor(100 + Math.random() * 900)}, Lima`;
    ['whPrefJuego', 'whPrefGastro'].forEach(id => {
      const op = [...$(id).options].filter(o => o.value);
      if (op.length) $(id).value = azar(op).value;
    });
  }

  // ---------------------------------------------------------------- carga
  async function cargar() {
    const pedidos = [A.api('/integraciones'), A.api('/automatizacion')];
    const verBitacora = A.tiene('bitacora:ver');
    if (verBitacora) pedidos.push(A.api('/bitacora?limite=30'));
    const [integ, auto, bit] = await Promise.all(pedidos);

    if (integ.ok) {
      const gestiona = A.tiene('integraciones:gestionar');
      $('listaApis').innerHTML = integ.data.apis.map(a => {
        const ok = a.estado === 'Conectado';
        return `<li class="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2 small px-0">
          <span><i class="bi ${ok ? 'bi-plug-fill text-success' : 'bi-plug text-danger'} me-2"></i><strong>${esc(a.nombre)}</strong>
            <span class="text-muted">· ${esc(a.tipo)}</span></span>
          <span class="d-flex align-items-center gap-2">
            <span class="badge ${ok ? 'bg-success' : 'bg-danger'}">${esc(a.estado)} · ${esc(a.detalle)}${a.latencia_ms ? ` · ${a.latencia_ms} ms` : ''}</span>
            ${gestiona ? `<button type="button" class="btn btn-outline-${ok ? 'danger' : 'success'} btn-sm" data-api="${esc(a.id)}" data-accion="${ok ? 'falla' : 'recuperar'}">${ok ? 'Simular falla' : 'Restablecer'}</button>` : ''}
          </span></li>`;
      }).join('');
      $('webhookInfo').innerHTML = `<i class="bi bi-info-circle"></i> Webhook real: <code>${esc(integ.data.webhook.endpoint)}</code> con cabecera <code>${esc(integ.data.webhook.cabecera)}</code>.`;
      $('listaErrores').innerHTML = integ.data.errores.length ? integ.data.errores.map(e => `
        <li class="list-group-item px-0"><span class="text-danger fw-bold">ERROR</span> <span class="text-muted">[${A.fmtFechaHora(e.fecha)}]</span> ${esc(e.api)}: ${esc(e.mensaje)}</li>`).join('')
        : '<li class="list-group-item px-0 vacio">Sin errores de integración registrados.</li>';
    }

    if (auto.ok) {
      const d = auto.data;
      $('listaReglas').innerHTML = d.reglas.map(r => `
        <div class="d-flex gap-2 mb-2 small"><i class="bi bi-gear-fill text-warning mt-1"></i>
          <div><strong>${esc(r.nombre)}</strong> <span class="badge bg-light text-dark border">${esc(r.frecuencia)}</span><br><span class="text-muted">${esc(r.descripcion)}</span></div></div>`).join('');
      $('autoUltima').textContent = d.ultima_ejecucion ? `Última ejecución: ${A.fmtFechaHora(d.ultima_ejecucion)} (${d.origen})` : 'Aún no se ha ejecutado.';
      $('tablaTareas').innerHTML = d.tareas.length ? d.tareas.map(t => `
        <tr><td class="text-nowrap">${A.fmtFechaHora(t.fecha_ejecucion)}</td><td>${esc(t.tipo)}</td>
        <td><span class="badge ${t.estado.startsWith('Alerta') ? 'bg-danger' : 'bg-success'}">${esc(t.estado)}</span></td><td>${esc(t.detalle || '')}</td></tr>`).join('')
        : '<tr><td colspan="4" class="vacio">Sin tareas registradas.</td></tr>';
    }

    if (bit && bit.ok) {
      $('tablaBitacora').innerHTML = bit.data.map(b => `
        <tr><td class="text-nowrap">${A.fmtFechaHora(b.fecha)}</td><td>${esc(b.usuario)}</td><td>${esc(b.accion)}</td></tr>`).join('');
    }
  }

  // ---------------------------------------------------------------- acciones
  async function cambiarApi(id, accion) {
    const r = await A.api(`/integraciones/apis/${encodeURIComponent(id)}/${accion}`, { method: 'POST' });
    if (r.ok) { A.toast(accion === 'falla' ? 'Falla simulada: se registró el log de error.' : 'API restablecida.', accion === 'falla' ? 'warning' : 'success'); cargar(); }
    else A.toast(r.data.error || 'No se pudo cambiar el estado.', 'danger');
  }

  async function ejecutarAuto() {
    A.ocupado($('btnEjecutarAuto'), true, 'Ejecutando…');
    const r = await A.api('/automatizacion/ejecutar', { method: 'POST' });
    A.ocupado($('btnEjecutarAuto'), false);
    if (!r.ok) { A.toast(r.data.error || 'No se pudo ejecutar.', 'danger'); return; }
    const d = r.data;
    A.alerta($('autoResultado'), 'info',
      `Saludos enviados: <strong>${d.cumpleanos_enviados}</strong> · omitidos por duplicado: <strong>${d.cumpleanos_omitidos_duplicado}</strong> · alertas SLA nuevas: <strong>${d.alertas_sla}</strong> · estados de visita actualizados: <strong>${d.estados_actualizados}</strong>`);
    cargar();
  }

  async function enviarWebhook(e) {
    e.preventDefault();
    const out = $('whResultado');
    const body = {
      tipo_documento: $('whTipo').value, numero_documento: $('whDoc').value.trim(),
      nombres: $('whNombres').value.trim(), apellidos: $('whApellidos').value.trim(),
      fecha_nacimiento: $('whFecha').value, telefono: $('whTel').value.trim(), correo: $('whCorreo').value.trim(),
      direccion: $('whDireccion').value.trim(), preferencia_juego: $('whPrefJuego').value, preferencia_gastronomia: $('whPrefGastro').value,
      consentimiento_optin: $('whOptin').checked
    };
    const t0 = performance.now();
    const r = await A.api('/integraciones/webhook-demo', { method: 'POST', body });
    const total = Math.round(performance.now() - t0);
    if (r.status === 201) {
      A.alerta(out, 'success', `<i class="bi bi-check-circle-fill"></i> Perfil creado con <strong>Origen: Web</strong> (ID ${r.data.cliente.id_cliente}) en ${total} ms (criterio: &lt; 3 s). Ya está disponible en todas las sedes.`);
      ejemplo();
      cargar();
    } else if (r.data.campos) {
      A.alerta(out, 'danger', '<strong>El webhook rechazó el envío:</strong><ul class="mb-0">' + Object.values(r.data.campos).map(m => `<li>${esc(m)}</li>`).join('') + '</ul>');
    } else {
      A.alerta(out, r.status === 422 ? 'warning' : 'danger', esc(r.data.mensaje || r.data.error || 'Error al procesar el webhook.'));
    }
  }

  function enlazar() {
    if (enlazado) return;
    enlazado = true;
    $('listaApis').addEventListener('click', e => { const b = e.target.closest('[data-api]'); if (b) cambiarApi(b.dataset.api, b.dataset.accion); });
    $('btnEjecutarAuto').addEventListener('click', ejecutarAuto);
    $('formWebhook').addEventListener('submit', enviarWebhook);
    $('btnWhEjemplo').addEventListener('click', ejemplo);
  }

  A.registrar('integraciones', {
    init() { enlazar(); ejemplo(); $('whResultado').innerHTML = ''; $('autoResultado').innerHTML = ''; },
    show() {
      cargar();
      clearInterval(timer);
      timer = setInterval(() => { if (!document.hidden) cargar(); }, 15000);
    },
    hide() { clearInterval(timer); }
  });
})();
