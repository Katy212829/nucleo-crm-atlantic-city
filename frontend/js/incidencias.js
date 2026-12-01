/**
 * MÓDULO INCIDENCIAS (P3) - HU-05, HU-06
 * UI-05 Bandeja de incidencias con historial cronológico por cliente
 * UI-06 Monitor de SLA con semáforo (rojo > 24 h sin cambio de estado)
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  const DOC = {
    DNI: { re: /^\d{8}$/, msg: 'El DNI debe tener exactamente 8 dígitos.' },
    CE: { re: /^[A-Za-z0-9]{9,12}$/, msg: 'El CE debe tener entre 9 y 12 caracteres alfanuméricos.' },
    Pasaporte: { re: /^[A-Za-z0-9]{6,12}$/, msg: 'El pasaporte debe tener entre 6 y 12 caracteres alfanuméricos.' }
  };

  DOC.RUC = { re: /^(10|15|17|20)\d{9}$/, msg: 'El RUC debe tener 11 dígitos y comenzar con 10, 15, 17 o 20.' };

  let filtroSla = 'todos';
  let datos = [];
  let timer = null;
  let enlazado = false;

  function tiempoHtml(i) {
    if (i.sla === 'resuelto') return `<span class="text-success"><i class="bi bi-check2-all"></i> Resuelto en ${A.fmtHoras(i.horas_transcurridas)}</span>`;
    if (i.sla === 'rojo') return `<span class="badge bg-danger"><i class="bi bi-alarm"></i> ${A.fmtHoras(i.horas_transcurridas)}</span><div class="small text-danger fw-bold">Atención demorada · prioridad crítica</div>`;
    if (i.sla === 'ambar') return `<span class="badge" style="background:var(--sla-ambar)">${A.fmtHoras(i.horas_transcurridas)}</span><div class="small text-muted">En riesgo de SLA</div>`;
    return `<span class="badge bg-success">${A.fmtHoras(i.horas_transcurridas)}</span>`;
  }

  function accionesHtml(i) {
    if (i.estado === 'Resuelto') return '<i class="bi bi-check2-all text-success" title="Resuelto"></i>';
    if (!A.tiene('incidencias:gestionar')) return '<span class="text-muted small">Solo lectura</span>';
    return `<div class="btn-group btn-group-sm" role="group" aria-label="Acciones del ticket ${esc(i.codigo)}">
      ${i.estado === 'Pendiente' ? `<button type="button" class="btn btn-outline-primary" data-estado="En Proceso" data-id="${i.id_incidencia}">Tomar</button>` : ''}
      <button type="button" class="btn btn-outline-success" data-estado="Resuelto" data-id="${i.id_incidencia}">Resolver</button></div>`;
  }

  function pintarTabla() {
    const lista = datos.filter(i => filtroSla === 'todos' || i.sla === filtroSla);
    $('tablaIncidencias').innerHTML = lista.length ? lista.map(i => `
      <tr class="${i.sla === 'rojo' ? 'sla-alert-row' : i.sla === 'ambar' ? 'sla-ambar-row' : i.sla === 'verde' ? 'sla-verde-row' : ''}">
        <td class="fw-bold">${esc(i.codigo)}<div class="small text-muted fw-normal">${A.fmtFechaHora(i.fecha_registro)}</div></td>
        <td><button type="button" class="btn btn-link btn-sm p-0 text-start" data-historial="${i.id_cliente}" title="Ver historial cronológico del cliente">${esc(i.cliente_nombre)}</button>
          <div class="small text-muted">${esc(i.cliente_documento)}</div></td>
        <td><strong>${esc(i.categoria)}</strong> <span class="badge ${i.urgencia === 'Alta' ? 'bg-danger' : i.urgencia === 'Media' ? 'bg-warning text-dark' : 'bg-secondary'}">${esc(i.urgencia)}</span>
          <div class="small text-muted">${esc(i.sede)}</div><div class="small">${esc(i.descripcion)}</div></td>
        <td>${tiempoHtml(i)}</td>
        <td><span class="badge ${i.estado === 'Resuelto' ? 'bg-success' : i.estado === 'En Proceso' ? 'bg-primary' : 'bg-warning text-dark'}">${esc(i.estado)}</span></td>
        <td>${accionesHtml(i)}</td>
      </tr>`).join('') : '<tr><td colspan="6" class="vacio">No hay tickets para este filtro.</td></tr>';
  }

  async function cargar() {
    const qs = new URLSearchParams({ estado: $('incEstado').value, texto: $('incBuscar').value.trim() });
    const [lista, resumen] = await Promise.all([A.api('/incidencias?' + qs), A.api('/incidencias/resumen')]);
    if (!lista.ok || !resumen.ok) { A.toast((lista.data && lista.data.error) || 'No se pudo cargar la bandeja.', 'danger'); return; }
    datos = lista.data;
    const r = resumen.data;
    $('slaRojo').textContent = r.rojo; $('slaAmbar').textContent = r.ambar; $('slaVerde').textContent = r.verde;
    $('slaTotal').textContent = r.total;
    const banner = $('bannerSla');
    if (r.rojo > 0) {
      banner.classList.remove('d-none');
      banner.innerHTML = `<i class="bi bi-alarm-fill fs-3"></i><div><strong>ALERTA SLA:</strong> ${r.rojo} reclamo(s) superan 24 horas sin atención. Escale a supervisión de sala.</div>
        <button type="button" class="btn btn-light btn-sm ms-auto fw-bold" data-sla-ir="rojo">Ver críticos</button>`;
    } else {
      banner.classList.add('d-none');
    }
    document.querySelectorAll('#semaforoSla .semaforo').forEach(b => b.classList.toggle('activo', b.dataset.sla === filtroSla));
    pintarTabla();
  }

  function fijarFiltro(sla) {
    filtroSla = sla;
    document.querySelectorAll('#semaforoSla .semaforo').forEach(b => b.classList.toggle('activo', b.dataset.sla === filtroSla));
    pintarTabla();
  }

  async function cambiarEstado(id, estado) {
    const r = await A.api(`/incidencias/${id}/estado`, { method: 'PUT', body: { estado } });
    if (r.ok) { A.toast(`${r.data.codigo}: ${estado === 'Resuelto' ? 'resuelto' : 'atención iniciada'}.`); cargar(); }
    else A.toast(r.data.error || 'No se pudo actualizar el ticket.', 'danger');
  }

  async function crear(e) {
    e.preventDefault();
    const form = $('formIncidencia');
    A.limpiarErrores(form);
    const body = {
      tipo_documento: $('incTipo').value, numero_documento: $('incDoc').value.trim(), sede: $('incSede').value,
      categoria: $('incCategoria').value, urgencia: $('incUrgencia').value, descripcion: $('incDesc').value.trim()
    };
    const err = {};
    if (!DOC[body.tipo_documento].re.test(body.numero_documento)) err.numero_documento = DOC[body.tipo_documento].msg;
    if (body.descripcion.length < 5) err.descripcion = 'Describa el reclamo (mínimo 5 caracteres).';
    if (Object.keys(err).length) { A.mostrarErrores(form, err); return; }
    const r = await A.api('/incidencias', { method: 'POST', body });
    if (r.status === 201) {
      A.toast(`Ticket ${r.data.codigo} creado para ${r.data.cliente_nombre} (estado inicial: Pendiente).`);
      form.reset();
      $('incSede').value = A.usuario.sede;
      $('incAlerta').innerHTML = '';
      cargar();
    } else if (r.data.campos) {
      A.mostrarErrores(form, r.data.campos);
    } else {
      A.alerta($('incAlerta'), 'danger', esc(r.data.error || 'No se pudo crear el ticket.'));
    }
  }

  function enlazar() {
    if (enlazado) return;
    enlazado = true;
    $('formIncidencia').addEventListener('submit', crear);
    const refrescar = A.debounce(cargar, 250);
    $('incBuscar').addEventListener('input', refrescar);
    $('incEstado').addEventListener('change', cargar);
    $('btnIncActualizar').addEventListener('click', cargar);
    $('semaforoSla').addEventListener('click', e => { const b = e.target.closest('[data-sla]'); if (b) fijarFiltro(b.dataset.sla); });
    $('bannerSla').addEventListener('click', e => { if (e.target.closest('[data-sla-ir]')) fijarFiltro('rojo'); });
    $('tablaIncidencias').addEventListener('click', e => {
      const est = e.target.closest('[data-estado]');
      if (est) { cambiarEstado(est.dataset.id, est.dataset.estado); return; }
      const h = e.target.closest('[data-historial]');
      if (h) A.abrirFicha(h.dataset.historial, 'incidencias');
    });
  }

  A.registrar('incidencias', {
    init() {
      enlazar();
      A.llenarSedes($('incSede'), { valor: A.usuario.sede });
      $('formIncidencia').reset();
      $('incSede').value = A.usuario.sede;
      A.limpiarErrores($('formIncidencia'));
      filtroSla = 'todos';
    },
    show() {
      cargar();
      clearInterval(timer);
      timer = setInterval(() => { if (!document.hidden) cargar(); }, 30000);
    },
    hide() { clearInterval(timer); }
  });
})();
