/**
 * MÓDULO PROMOCIONES (P2) - HU-04
 * UI-04 Gestor de campañas con calendario y validador de cupones en tiempo real
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  let promos = [];
  let enlazado = false;

  const dias = (a, b) => {
    const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
  };
  const badgeEstado = e => `<span class="badge ${e === 'Vigente' ? 'bg-success' : e === 'Vencida' ? 'bg-danger' : 'bg-primary'}">${esc(e)}</span>`;

  // ---------------------------------------------------------------- carga y pintado
  async function cargar() {
    const r = await A.api('/promociones');
    if (!r.ok) { A.toast(r.data.error || 'No se pudieron cargar las promociones.', 'danger'); return; }
    promos = r.data;

    const sel = $('valPromo');
    const previo = sel.value;
    sel.innerHTML = promos.map(p => `<option value="${p.id_promocion}">${esc(p.nombre)} — ${esc(p.estado)} (vence ${A.fmtFecha(p.fecha_fin)})</option>`).join('');
    if (previo && promos.some(p => String(p.id_promocion) === previo)) sel.value = previo;
    previa();

    $('tablaPromociones').innerHTML = promos.map(p => `
      <tr>
        <td class="fw-bold">${esc(p.nombre)}</td>
        <td>${A.badgeSegmento(p.segmento)}</td>
        <td>${esc(p.sede)}</td>
        <td>${A.fmtFecha(p.fecha_inicio)} al ${A.fmtFecha(p.fecha_fin)}</td>
        <td>${badgeEstado(p.estado)}</td>
        <td>${p.canjes}/${p.emitidos} <small class="text-muted">(${p.tasa_pct}%)</small></td>
      </tr>`).join('') || '<tr><td colspan="6" class="vacio">No hay campañas registradas.</td></tr>';

    calendario();
  }

  function calendario() {
    const cont = $('calendarioPromos');
    if (!promos.length) { cont.innerHTML = '<div class="vacio">Sin campañas para mostrar.</div>'; return; }
    const hoy = A.hoyISO();
    const inicio = [A.sumarDias(hoy, -30), ...promos.map(p => p.fecha_inicio)].sort()[0];
    const fin = [A.sumarDias(hoy, 45), ...promos.map(p => p.fecha_fin)].sort().slice(-1)[0];
    const total = dias(inicio, fin) + 1;
    const pct = n => (n / total) * 100;
    const marcas = [0, 0.25, 0.5, 0.75, 1].map(f => A.fmtFecha(A.sumarDias(inicio, Math.round((total - 1) * f))).slice(0, 5));

    cont.innerHTML = `
      <div class="cal-escala">${marcas.map(m => `<span>${m}</span>`).join('')}</div>
      <div class="cal-hoy" style="left:${pct(dias(inicio, hoy) + 0.5)}%" aria-label="Hoy"></div>
      ${promos.map(p => {
        const izq = pct(dias(inicio, p.fecha_inicio));
        const ancho = Math.max(pct(dias(p.fecha_inicio, p.fecha_fin) + 1), 1.5);
        return `<div class="small fw-semibold mt-1">${esc(p.nombre)} <span class="text-muted fw-normal">· ${esc(p.segmento)} · ${esc(p.sede)}</span></div>
          <div class="cal-fila"><div class="cal-barra ${esc(p.estado)}" style="left:${izq}%;width:${ancho}%" title="${esc(p.nombre)}: ${A.fmtFecha(p.fecha_inicio)} al ${A.fmtFecha(p.fecha_fin)} (${esc(p.estado)})">${A.fmtFecha(p.fecha_inicio).slice(0, 5)} – ${A.fmtFecha(p.fecha_fin).slice(0, 5)}</div></div>`;
      }).join('')}
      <div class="small mt-2 leyenda"><i style="background:#15803D"></i>Vigente <i style="background:#2563EB" class="ms-2"></i>Programada <i style="background:#94A3B8" class="ms-2"></i>Vencida</div>`;
  }

  // ---------------------------------------------------------------- validador en tiempo real
  function previa() {
    const box = $('valPrevia');
    const p = promos.find(x => String(x.id_promocion) === $('valPromo').value);
    if (!p) { box.innerHTML = ''; return; }
    const sede = $('valSede').value;
    let tono = 'success', msg = `Vigente hasta el ${A.fmtFecha(p.fecha_fin)} y aplicable en ${esc(sede)}.`;
    if (p.estado === 'Vencida') { tono = 'danger'; msg = `Vencida el ${A.fmtFecha(p.fecha_fin)}: será rechazada en caja.`; }
    else if (p.estado === 'Programada') { tono = 'primary'; msg = `Aún no inicia (comienza el ${A.fmtFecha(p.fecha_inicio)}): será rechazada.`; }
    else if (p.sede !== 'Todas' && p.sede !== sede) { tono = 'danger'; msg = `Solo válida en ${esc(p.sede)}: será rechazada en ${esc(sede)}.`; }
    box.innerHTML = `<span class="text-${tono}"><i class="bi bi-lightning-charge-fill"></i> Pre-validación: ${msg}</span>`;
  }

  async function validar() {
    const num = $('valNumero').value.trim();
    A.ocupado($('btnValidar'), true, 'Validando…');
    const r = await A.api('/promociones/validar', {
      method: 'POST',
      body: { id_promocion: Number($('valPromo').value), sede_actual: $('valSede').value, tipo_documento: $('valTipo').value, numero_documento: num || undefined }
    });
    A.ocupado($('btnValidar'), false);
    const div = $('valResultado');
    if (!r.ok && !r.data.mensaje) { A.alerta(div, 'danger', esc(r.data.error || 'Error al validar.')); return; }
    div.innerHTML = `<div class="alert ${r.data.valido ? 'alert-success' : 'alert-danger'} small fw-bold mb-0" role="alert">
      <i class="bi ${r.data.valido ? 'bi-check-circle-fill' : 'bi-x-octagon-fill'}"></i> ${esc(r.data.mensaje)}</div>`;
    cargar();
  }

  // ---------------------------------------------------------------- programar campaña
  async function crear(e) {
    e.preventDefault();
    const form = $('formPromo');
    A.limpiarErrores(form);
    const body = {
      nombre: $('promoNombre').value.trim(), segmento: $('promoSegmento').value, sede: $('promoSede').value,
      fecha_inicio: $('promoInicio').value, fecha_fin: $('promoFin').value, emitidos: Number($('promoEmitidos').value)
    };
    const err = {};
    if (body.nombre.length < 3) err.nombre = 'El nombre debe tener al menos 3 caracteres.';
    if (!body.fecha_inicio) err.fecha_inicio = 'Indique la fecha de inicio.';
    if (!body.fecha_fin) err.fecha_fin = 'Indique la fecha de fin.';
    if (body.fecha_inicio && body.fecha_fin && body.fecha_fin < body.fecha_inicio) err.fecha_fin = 'La fecha de fin no puede ser menor a la fecha de inicio.';
    if (!Number.isInteger(body.emitidos) || body.emitidos < 1) err.emitidos = 'Ingrese un número entero de cupones (mínimo 1).';
    if (Object.keys(err).length) { A.mostrarErrores(form, err); return; }

    const r = await A.api('/promociones', { method: 'POST', body });
    if (r.status === 201) {
      A.toast(`Campaña "${r.data.nombre}" programada (${r.data.estado}).`);
      $('promoAlerta').innerHTML = '';
      $('promoNombre').value = '';
      cargar();
    } else if (r.data.campos) {
      A.mostrarErrores(form, r.data.campos);
    } else {
      A.alerta($('promoAlerta'), 'danger', esc(r.data.error || 'No se pudo crear la campaña.'));
    }
  }

  // ---------------------------------------------------------------- ciclo de vida
  function enlazar() {
    if (enlazado) return;
    enlazado = true;
    $('valPromo').addEventListener('change', previa);
    $('valSede').addEventListener('change', previa);
    $('btnValidar').addEventListener('click', validar);
    $('formPromo').addEventListener('submit', crear);
  }

  A.registrar('promociones', {
    init() {
      enlazar();
      A.llenarSedes($('valSede'), { valor: A.usuario.sede });
      A.llenarSedes($('promoSede'), { todas: true });
      $('promoInicio').value = A.hoyISO();
      $('promoFin').value = A.sumarDias(A.hoyISO(), 30);
      $('valResultado').innerHTML = '';
      $('valNumero').value = '';
    },
    show() { cargar(); }
  });
})();
