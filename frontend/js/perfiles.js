/**
 * MÓDULO PERFILES (P1) - HU-01, HU-02, HU-07
 * UI-01 Buscador unificado con autocompletado · UI-02 Registro único con modal de duplicidad
 * UI-07 Padrón consolidado y Ficha 360° con trazabilidad de origen
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  // Mismas reglas de formato que valida el servidor (el servidor siempre vuelve a validar)
  const DOC = {
    DNI: { re: /^\d{8}$/, max: 8, modo: 'numeric', ph: '8 dígitos', msg: 'El DNI debe tener exactamente 8 dígitos.' },
    CE: { re: /^[A-Za-z0-9]{9,12}$/, max: 12, modo: 'text', ph: '9 a 12 caracteres', msg: 'El CE debe tener entre 9 y 12 caracteres alfanuméricos.' },
    Pasaporte: { re: /^[A-Za-z0-9]{6,12}$/, max: 12, modo: 'text', ph: '6 a 12 caracteres', msg: 'El pasaporte debe tener entre 6 y 12 caracteres alfanuméricos.' }
  };
  DOC.RUC = { re: /^(10|15|17|20)\d{9}$/, max: 11, modo: 'numeric', ph: '11 dígitos', msg: 'El RUC debe tener 11 dígitos y comenzar con 10, 15, 17 o 20.' };
  const RE_NOMBRE = /^[\p{L}][\p{L}' .-]{1,79}$/u;
  const RE_CORREO = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
  const RE_TEL = /^\+?[\d\s()-]{7,15}$/;

  let timerPadron = null;
  let idsConocidos = null;
  let sugerenciaN = 0;
  let sugerencias = [];
  let indiceSug = -1;

  // ==================================================================== UI-01 · buscador y autocompletado
  function cerrarSugerencias() {
    $('busqSugerencias').classList.add('d-none');
    $('busqNumero').setAttribute('aria-expanded', 'false');
    indiceSug = -1;
  }

  function pintarSugerencias() {
    const box = $('busqSugerencias');
    if (!sugerencias.length) { cerrarSugerencias(); return; }
    box.innerHTML = sugerencias.map((s, i) => `
      <button type="button" class="list-group-item list-group-item-action ${i === indiceSug ? 'activo' : ''}" role="option" data-i="${i}">
        <strong>${esc(s.nombre)}</strong> ${A.badgeNivel(s.nivel)}<br><small class="text-muted">${esc(s.tipo_documento)} ${esc(s.numero_documento)}</small>
      </button>`).join('');
    box.classList.remove('d-none');
    $('busqNumero').setAttribute('aria-expanded', 'true');
  }

  const pedirSugerencias = A.debounce(async () => {
    const q = $('busqNumero').value.trim();
    if (q.length < 3) { cerrarSugerencias(); return; }
    const n = ++sugerenciaN;
    const r = await A.api('/clientes/sugerencias?q=' + encodeURIComponent(q));
    if (n !== sugerenciaN || !r.ok) return;
    sugerencias = r.data;
    indiceSug = -1;
    pintarSugerencias();
  }, 250);

  function elegirSugerencia(i) {
    const s = sugerencias[i];
    if (!s) return;
    $('busqTipo').value = s.tipo_documento;
    $('busqNumero').value = s.numero_documento;
    cerrarSugerencias();
    buscar();
  }

  function ajustarTipoBusqueda() { $('busqNumero').placeholder = 'Documento (o apellido para sugerencias)'; }

  async function buscar() {
    const tipo = $('busqTipo').value;
    const numero = $('busqNumero').value.trim();
    const err = $('busqError');
    err.textContent = '';
    $('resultadoBusqueda').innerHTML = '';
    if (!DOC[tipo].re.test(numero)) { err.textContent = DOC[tipo].msg; $('busqNumero').focus(); return; }
    const r = await A.api(`/clientes/buscar?tipo=${encodeURIComponent(tipo)}&numero=${encodeURIComponent(numero)}`);
    const div = $('resultadoBusqueda');
    if (!r.ok) { A.alerta(div, 'danger', esc(r.data.error || 'Error al buscar.')); return; }
    if (r.data.encontrado) {
      const c = r.data.cliente;
      div.innerHTML = `
        <div class="alert alert-success border-success mb-0">
          <div class="d-flex justify-content-between align-items-start gap-2">
            <strong><i class="bi bi-person-check-fill"></i> ${esc(c.nombres)} ${esc(c.apellidos)}</strong>
            ${A.badgeNivel(c.nivel)}
          </div>
          <hr class="my-2">
          <small class="d-block"><strong>Documento:</strong> ${esc(c.tipo_documento)} ${esc(c.numero_documento)} · <strong>Origen:</strong> ${A.badgeOrigen(c.origen_registro)}</small>
          <small class="d-block"><strong>Segmento:</strong> ${esc(c.segmento)} · <strong>Visitas (30 d):</strong> ${c.visitas_mes}
            ${c.saldo_disponible !== undefined ? ` · <strong>Saldo:</strong> ${A.fmtMoney(c.saldo_disponible)}` : ''}</small>
          <small class="d-block text-success fw-bold"><i class="bi bi-shield-check"></i> Autorización de datos (opt-in) registrada el ${A.fmtFecha(c.fecha_consentimiento)}</small>
          <button type="button" class="btn btn-sm btn-dark mt-2" data-ficha="${c.id_cliente}"><i class="bi bi-person-lines-fill"></i> Ver ficha 360°</button>
        </div>`;
    } else {
      const puedeCrear = A.tiene('clientes:crear');
      div.innerHTML = `
        <div class="alert alert-warning mb-0">
          <i class="bi bi-info-circle"></i> ${esc(r.data.mensaje)}
          ${puedeCrear ? `<div class="mt-2"><button type="button" class="btn btn-sm btn-warning fw-bold" id="btnPrecargar"><i class="bi bi-person-plus"></i> Registrar con este documento</button></div>` : ''}
        </div>`;
      const b = $('btnPrecargar');
      if (b) b.addEventListener('click', () => {
        $('regTipo').value = tipo;
        ajustarTipoRegistro();
        $('regNumero').value = numero;
        $('regNombres').focus();
        $('formRegistroCliente').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }

  // ==================================================================== UI-02 · registro
  function ajustarTipoRegistro() {
    const d = DOC[$('regTipo').value];
    const n = $('regNumero');
    n.maxLength = d.max;
    n.placeholder = d.ph;
    n.inputMode = d.modo;
  }

  function validarRegistro() {
    const e = {};
    const tipo = $('regTipo').value;
    const num = $('regNumero').value.trim();
    if (!DOC[tipo].re.test(num)) e.numero_documento = DOC[tipo].msg;
    if (!RE_NOMBRE.test($('regNombres').value.trim())) e.nombres = 'Ingrese los nombres (solo letras, mínimo 2 caracteres).';
    if (!RE_NOMBRE.test($('regApellidos').value.trim())) e.apellidos = 'Ingrese los apellidos (solo letras, mínimo 2 caracteres).';
    const f = $('regFechaNac').value;
    if (!f) e.fecha_nacimiento = 'Ingrese la fecha de nacimiento.';
    else if (f > A.hoyISO() || f < '1900-01-01') e.fecha_nacimiento = 'La fecha de nacimiento no es coherente.';
    const correo = $('regCorreo').value.trim();
    if (correo && !RE_CORREO.test(correo)) e.correo = 'El correo electrónico no es válido.';
    const tel = $('regTelefono').value.trim();
    if (tel && !RE_TEL.test(tel)) e.telefono = 'El teléfono no es válido.';
    const dir = $('regDireccion').value.trim();
    if (dir && (dir.length < 3 || /[<>]/.test(dir))) e.direccion = 'La dirección debe tener entre 3 y 150 caracteres y no puede contener < ni >.';
    if (!$('regOptIn').checked) e.consentimiento_optin = 'Debe marcar la autorización de datos del cliente (Ley N.° 29733) para continuar.';
    return e;
  }

  function mostrarErroresRegistro(campos) {
    const form = $('formRegistroCliente');
    A.limpiarErrores(form);
    const { consentimiento_optin, ...resto } = campos;
    A.mostrarErrores(form, resto);
    const box = $('regOptInError');
    box.classList.toggle('d-none', !consentimiento_optin);
    box.textContent = consentimiento_optin || '';
    $('regOptInBox').classList.toggle('border-danger', !!consentimiento_optin);
  }

  function modal({ titulo, tono, cuerpo, botones }) {
    $('dupHeader').className = `modal-header text-bg-${tono}`;
    $('dupTitulo').textContent = titulo;
    $('dupCuerpo').innerHTML = cuerpo;
    const pie = $('dupPie');
    pie.innerHTML = '';
    botones.forEach(b => {
      const el = document.createElement('button');
      el.type = 'button'; el.className = `btn ${b.clase}`; el.textContent = b.texto;
      el.addEventListener('click', () => { bootstrap.Modal.getInstance($('modalDuplicidad')).hide(); if (b.accion) b.accion(); });
      pie.appendChild(el);
    });
    bootstrap.Modal.getOrCreateInstance($('modalDuplicidad')).show();
  }

  async function registrar(confirmarHomonimo = false) {
    const e = validarRegistro();
    mostrarErroresRegistro(e);
    if (Object.keys(e).length) { $('alertaRegistro').innerHTML = ''; (document.querySelector('#formRegistroCliente .is-invalid') || $('regOptIn')).focus(); return; }

    const payload = {
      tipo_documento: $('regTipo').value,
      numero_documento: $('regNumero').value.trim(),
      nombres: $('regNombres').value.trim(),
      apellidos: $('regApellidos').value.trim(),
      fecha_nacimiento: $('regFechaNac').value,
      telefono: $('regTelefono').value.trim(),
      correo: $('regCorreo').value.trim(),
      direccion: $('regDireccion').value.trim(),
      preferencia_juego: $('regPrefJuego').value,
      preferencia_gastronomia: $('regPrefGastro').value,
      consentimiento_optin: $('regOptIn').checked,
      confirmar_homonimo: confirmarHomonimo
    };
    A.ocupado($('btnRegistrar'), true, 'Guardando…');
    const r = await A.api('/clientes', { method: 'POST', body: payload });
    A.ocupado($('btnRegistrar'), false);
    const alerta = $('alertaRegistro');

    if (r.status === 201) {
      alerta.innerHTML = '';
      A.toast(`Cliente registrado: ${r.data.cliente.nombres} ${r.data.cliente.apellidos} (ID ${r.data.cliente.id_cliente}).`);
      $('formRegistroCliente').reset();
      A.limpiarErrores($('formRegistroCliente'));
      mostrarErroresRegistro({});
      ajustarTipoRegistro();
      cargarPadron(true);
    } else if (r.status === 409) {
      const ex = r.data.existente;
      modal({
        titulo: 'Documento ya registrado', tono: 'danger',
        cuerpo: `<p class="mb-2">No se puede crear una ficha duplicada.</p>
          <div class="alert alert-danger mb-0"><strong>${esc(ex.tipo_documento)} ${esc(ex.numero_documento)}</strong> ya pertenece a <strong>${esc(ex.nombre)}</strong> (ID ${ex.id_cliente}).</div>`,
        botones: [{ texto: 'Cerrar', clase: 'btn-outline-secondary' }, { texto: 'Ver ficha existente', clase: 'btn-dark', accion: () => A.abrirFicha(ex.id_cliente) }]
      });
    } else if (r.status === 422 && r.data.alerta_homonimo) {
      const ex = r.data.existente;
      modal({
        titulo: 'Posible homónimo detectado', tono: 'warning',
        cuerpo: `<p class="mb-2">${esc(r.data.mensaje)}</p>
          <div class="small text-muted">Coincide el nombre, los apellidos y la fecha de nacimiento con <strong>${esc(ex.nombre)}</strong> (${esc(ex.tipo_documento)} ${esc(ex.numero_documento)}).</div>`,
        botones: [
          { texto: 'Cancelar', clase: 'btn-outline-secondary' },
          { texto: 'Ver ficha existente', clase: 'btn-outline-dark', accion: () => A.abrirFicha(ex.id_cliente) },
          { texto: 'Es otra persona: registrar', clase: 'btn-warning fw-bold', accion: () => registrar(true) }
        ]
      });
    } else if (r.status === 400 && r.data.campos) {
      mostrarErroresRegistro(r.data.campos);
      alerta.innerHTML = '';
    } else {
      A.alerta(alerta, 'danger', `<i class="bi bi-x-octagon-fill"></i> ${esc(r.data.error || 'No se pudo registrar.')}`);
    }
  }

  // ==================================================================== UI-07 · padrón
  async function cargarPadron(forzarResaltar = false) {
    const qs = new URLSearchParams({ texto: $('padTexto').value.trim(), origen: $('padOrigen').value, nivel: $('padNivel').value });
    const r = await A.api('/clientes?' + qs);
    if (!r.ok) return;
    const lista = r.data;
    const finanzas = A.tiene('clientes:finanzas');
    const nuevos = idsConocidos ? lista.filter(c => !idsConocidos.has(c.id_cliente)) : [];
    const nuevosSet = new Set(nuevos.map(c => c.id_cliente));
    if (idsConocidos) {
      const web = nuevos.filter(c => c.origen_registro === 'Web');
      web.forEach(c => A.toast(`Nuevo cliente desde el formulario web: ${c.nombres} ${c.apellidos}`, 'info'));
    }
    idsConocidos = new Set([...(idsConocidos || []), ...lista.map(c => c.id_cliente)]);

    $('tablaClientes').innerHTML = lista.length ? lista.map(c => `
      <tr class="${nuevosSet.has(c.id_cliente) ? 'fila-nueva' : ''}">
        <td class="fw-bold">#${c.id_cliente}</td>
        <td>${esc(c.tipo_documento)}: <strong>${esc(c.numero_documento)}</strong></td>
        <td>${esc(c.nombres)} ${esc(c.apellidos)}</td>
        <td>${A.badgeNivel(c.nivel)} <small class="text-muted">(${esc(c.segmento)})</small></td>
        <td>${A.badgeOrigen(c.origen_registro)}</td>
        <td>${c.consentimiento_optin ? '<span class="text-success fw-bold"><i class="bi bi-check-circle-fill"></i> Sí</span>' : '<span class="text-danger fw-bold"><i class="bi bi-x-circle-fill"></i> No</span>'}</td>
        <td>${c.visitas_mes}</td>
        ${finanzas ? `<td>${A.fmtMoney(c.saldo_disponible)}</td>` : ''}
        <td class="text-end"><button type="button" class="btn btn-sm btn-outline-dark" data-ficha="${c.id_cliente}" aria-label="Ver ficha 360° de ${esc(c.nombres)} ${esc(c.apellidos)}"><i class="bi bi-person-lines-fill"></i> Ficha</button></td>
      </tr>`).join('') : `<tr><td colspan="9" class="vacio">Sin resultados para los filtros aplicados.</td></tr>`;
    $('padronResumen').textContent = `${lista.length} cliente(s) mostrados · sincronizados desde Caja, Web y Excel (ETL) en un solo padrón.`;
  }

  // ==================================================================== UI-07 · ficha 360°
  A.abrirFicha = async function (id, tab) {
    const r = await A.api(`/clientes/${id}/ficha`);
    if (!r.ok) { A.toast(r.data.error || 'No se pudo cargar la ficha.', 'danger'); return; }
    const { cliente: c, resumen, visitas, incidencias, canjes, tareas } = r.data;
    $('fichaTitulo').textContent = `Ficha 360° · ${c.nombres} ${c.apellidos}`;
    $('fichaCabecera').innerHTML = `
      <div class="d-flex flex-wrap gap-2 align-items-center">
        <span class="small text-muted">Nivel</span> ${A.badgeNivel(c.nivel)} <span class="small text-muted ms-1">Segmento</span> ${A.badgeSegmento(c.segmento)}
        <span class="badge ${c.estado_visita === 'Activo' ? 'bg-success' : 'bg-secondary'}">Visitas: ${esc(c.estado_visita)}</span>
        <span class="badge bg-dark">Origen del dato: ${esc(c.origen_registro)}</span>
        ${c.consentimiento_optin ? '<span class="badge bg-success"><i class="bi bi-shield-check"></i> Opt-in vigente</span>' : '<span class="badge bg-danger">Sin opt-in</span>'}
      </div>`;
    const fin = resumen.gasto_30d !== undefined;
    $('fichaResumen').innerHTML = `
      <div class="row g-3">
        <div class="col-md-6"><dl class="row small mb-0">
          <dt class="col-5">Documento</dt><dd class="col-7">${esc(c.tipo_documento)} ${esc(c.numero_documento)}</dd>
          <dt class="col-5">ID de cliente</dt><dd class="col-7">#${c.id_cliente}</dd>
          <dt class="col-5">Nacimiento</dt><dd class="col-7">${A.fmtFecha(c.fecha_nacimiento)}</dd>
          <dt class="col-5">Correo</dt><dd class="col-7">${esc(c.correo || '–')}</dd>
          <dt class="col-5">Teléfono</dt><dd class="col-7">${esc(c.telefono || '–')}</dd>
          <dt class="col-5">Dirección</dt><dd class="col-7">${esc(c.direccion || '–')}</dd>
        </dl></div>
        <div class="col-md-6"><dl class="row small mb-0">
          <dt class="col-6">Visitas (30 días)</dt><dd class="col-6">${resumen.visitas_30d}</dd>
          <dt class="col-6">Última visita</dt><dd class="col-6">${A.fmtFecha(resumen.ultima_visita)}</dd>
          <dt class="col-6">Preferencia de juego</dt><dd class="col-6">${esc(c.preferencia_juego || '–')}</dd>
          <dt class="col-6">Preferencia gastronómica</dt><dd class="col-6">${esc(c.preferencia_gastronomia || '–')}</dd>
          ${fin ? `<dt class="col-6">Gasto (30 días)</dt><dd class="col-6">${A.fmtMoney(resumen.gasto_30d)}</dd><dt class="col-6">Saldo disponible</dt><dd class="col-6">${A.fmtMoney(c.saldo_disponible)}</dd>`
              : `<dt class="col-12 text-muted fw-normal"><i class="bi bi-lock-fill"></i> Gasto y saldo: visibles solo para Marketing y Gerencia.</dt>`}
        </dl></div>
      </div>
      <div class="alert alert-light border mt-3 mb-0 small"><i class="bi bi-signpost-split"></i>
        <strong>Origen del dato:</strong> alta el ${A.fmtFecha(c.fecha_alta)} por el canal <strong>${esc(c.origen_registro)}</strong>;
        consentimiento (Ley N.° 29733) otorgado el ${A.fmtFecha(c.fecha_consentimiento)}.</div>`;

    $('fichaVisitas').innerHTML = visitas.length ? `
      <div class="table-responsive"><table class="table table-sm small align-middle mb-0"><thead><tr><th>Fecha</th><th>Sede</th><th>Área</th>${fin ? '<th>Consumo</th>' : ''}</tr></thead><tbody>
      ${visitas.map(v => `<tr><td>${A.fmtFecha(v.fecha)}</td><td>${esc(v.sede)}</td><td>${esc(v.area_visitada)}</td>${fin ? `<td>${A.fmtMoney(v.monto)}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : '<div class="vacio">Sin visitas registradas.</div>';

    $('fichaIncidencias').innerHTML = incidencias.length ? `<ul class="linea-tiempo">` + incidencias.map(i => `
      <li>
        <div><strong>${esc(i.codigo)}</strong> · ${esc(i.categoria)} · ${esc(i.sede)}
          <span class="badge ${i.estado === 'Resuelto' ? 'bg-success' : i.estado === 'En Proceso' ? 'bg-primary' : 'bg-warning text-dark'}">${esc(i.estado)}</span>
          ${i.sla === 'rojo' ? '<span class="badge bg-danger">SLA crítico</span>' : ''}</div>
        <div class="text-muted">${esc(i.descripcion)}</div>
        <ul class="small text-muted mt-1 mb-0 ps-3">${i.historial.map(h => `<li>${A.fmtFechaHora(h.fecha)} — ${esc(h.estado)}: ${esc(h.nota)} (${esc(h.usuario)})</li>`).join('')}</ul>
      </li>`).join('') + '</ul>' : '<div class="vacio">El cliente no tiene incidencias.</div>';

    $('fichaPromos').innerHTML = `
      <div class="fw-bold small mb-1">Promociones canjeadas</div>
      ${canjes.length ? `<ul class="small">${canjes.map(x => `<li>${esc(x.promocion)} · ${esc(x.sede)} · ${A.fmtFecha(x.fecha)}</li>`).join('')}</ul>` : '<div class="vacio py-2">Sin canjes asociados a este cliente.</div>'}
      <div class="fw-bold small mb-1 mt-2">Comunicaciones automáticas</div>
      ${tareas.length ? `<ul class="small">${tareas.map(t => `<li>${A.fmtFechaHora(t.fecha_ejecucion)} — ${esc(t.tipo)}: ${esc(t.estado)}${t.detalle ? ` (${esc(t.detalle)})` : ''}</li>`).join('')}</ul>` : '<div class="vacio py-2">Sin comunicaciones enviadas.</div>'}`;

    const modalEl = $('modalFicha');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
    const tabBtn = tab === 'incidencias' ? $('tabFichaInc') : modalEl.querySelector('.nav-link');
    bootstrap.Tab.getOrCreateInstance(tabBtn).show();
  };

  // ==================================================================== ciclo de vida
  let enlazado = false;
  function enlazar() {
    if (enlazado) return;
    enlazado = true;
    $('busqTipo').addEventListener('change', ajustarTipoBusqueda);
    $('formBusqueda').addEventListener('submit', e => { e.preventDefault(); cerrarSugerencias(); buscar(); });
    $('busqNumero').addEventListener('input', pedirSugerencias);
    $('busqNumero').addEventListener('keydown', e => {
      const abierto = !$('busqSugerencias').classList.contains('d-none');
      if (e.key === 'Escape') cerrarSugerencias();
      else if (abierto && e.key === 'ArrowDown') { e.preventDefault(); indiceSug = Math.min(indiceSug + 1, sugerencias.length - 1); pintarSugerencias(); }
      else if (abierto && e.key === 'ArrowUp') { e.preventDefault(); indiceSug = Math.max(indiceSug - 1, 0); pintarSugerencias(); }
      else if (abierto && e.key === 'Enter' && indiceSug >= 0) { e.preventDefault(); elegirSugerencia(indiceSug); }
    });
    $('busqSugerencias').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) elegirSugerencia(Number(b.dataset.i)); });
    document.addEventListener('click', e => { if (!e.target.closest('#formBusqueda')) cerrarSugerencias(); });

    $('resultadoBusqueda').addEventListener('click', e => { const b = e.target.closest('[data-ficha]'); if (b) A.abrirFicha(b.dataset.ficha); });
    $('tablaClientes').addEventListener('click', e => { const b = e.target.closest('[data-ficha]'); if (b) A.abrirFicha(b.dataset.ficha); });

    $('regTipo').addEventListener('change', ajustarTipoRegistro);
    $('formRegistroCliente').addEventListener('submit', e => { e.preventDefault(); registrar(false); });
    $('regOptIn').addEventListener('change', () => {
      if ($('regOptIn').checked) { $('regOptInError').classList.add('d-none'); $('regOptInBox').classList.remove('border-danger'); }
    });

    const refrescar = A.debounce(() => cargarPadron(), 250);
    ['padTexto', 'padOrigen', 'padNivel'].forEach(id => $(id).addEventListener('input', refrescar));
    $('btnPadronActualizar').addEventListener('click', () => cargarPadron());
  }

  A.registrar('perfiles', {
    init() {
      enlazar();
      // Parte que depende del rol de la sesión actual
      $('formRegistroCliente').reset();
      A.limpiarErrores($('formRegistroCliente'));
      $('alertaRegistro').innerHTML = '';
      $('resultadoBusqueda').innerHTML = '';
      $('busqNumero').value = '';
      ajustarTipoRegistro();
      $('regFechaNac').max = A.hoyISO();
      $('bloqueoRegistro').classList.toggle('d-none', A.tiene('clientes:crear'));
      idsConocidos = null;
    },
    show() {
      cargarPadron();
      clearInterval(timerPadron);
      timerPadron = setInterval(() => { if (!document.hidden) cargarPadron(); }, 10000);
    },
    hide() { clearInterval(timerPadron); }
  });
})();
