/**
 * MÓDULO SEGMENTACIÓN (P2) - HU-03
 * UI-03 Matriz de segmentación con filtros dinámicos, reglas configurables y exportación CSV
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  let ultimo = null;
  let enlazado = false;
  let reglasCargadas = false;

  async function cargar() {
    const qs = new URLSearchParams({ segmento: $('segFiltro').value, sede: $('segSede').value, texto: $('segTexto').value.trim(), preferencia: $('segPref').value });
    const r = await A.api('/segmentacion?' + qs);
    if (!r.ok) { A.toast(r.data.error || 'No se pudo cargar la segmentación.', 'danger'); return; }
    ultimo = r.data;
    $('segNuevo').textContent = r.data.resumen.Nuevo;
    $('segFrecuente').textContent = r.data.resumen.Frecuente;
    $('segVip').textContent = r.data.resumen.VIP;
    if (!reglasCargadas) {
      $('reglaVipVisitas').value = r.data.reglas.vip_visitas;
      $('reglaVipGasto').value = r.data.reglas.vip_gasto;
      $('reglaFrecuente').value = r.data.reglas.frecuente_visitas;
      reglasCargadas = true;
    }
    $('tablaSegmentacion').innerHTML = r.data.clientes.length ? r.data.clientes.map(c => `
      <tr>
        <td class="fw-semibold">${esc(c.nombre)}</td>
        <td>${esc(c.tipo_documento)} ${esc(c.numero_documento)}</td>
        <td>${A.badgeNivel(c.nivel)}</td>
        <td>${A.badgeSegmento(c.segmento)}${c.segmento_sugerido !== c.segmento ? ` <span class="badge bg-warning text-dark" title="Con las reglas actuales el cierre diario lo clasificará como ${esc(c.segmento_sugerido)}">→ ${esc(c.segmento_sugerido)}</span>` : ''}</td>
        <td>${c.visitas_mes}</td>
        <td>${A.fmtMoney(c.gasto_mes)}</td>
        <td>${A.fmtFecha(c.ultima_visita)}</td>
        <td>${esc(c.sede_principal || '–')}</td>
        <td class="small">${esc(c.preferencia_juego || '–')}<br><span class="text-muted">${esc(c.preferencia_gastronomia || '–')}</span></td>
      </tr>`).join('') : '<tr><td colspan="9" class="vacio">Ningún cliente coincide con los filtros.</td></tr>';
    $('segResumen').textContent = `${r.data.total_filtrado} cliente(s) en la matriz. Reglas vigentes: VIP si supera ${r.data.reglas.vip_visitas} visitas o S/ ${r.data.reglas.vip_gasto}; Frecuente desde ${r.data.reglas.frecuente_visitas} visitas en 30 días.`;
  }

  function exportar() {
    if (!ultimo || !ultimo.clientes.length) { A.toast('No hay datos para exportar con los filtros actuales.', 'warning'); return; }
    const filas = [['Cliente', 'Tipo doc.', 'N.° documento', 'Nivel', 'Segmento', 'Segmento sugerido', 'Visitas 30 d', 'Gasto 30 d (S/)', 'Última visita', 'Sede principal', 'Pref. de juego', 'Pref. gastronómica']];
    ultimo.clientes.forEach(c => filas.push([c.nombre, c.tipo_documento, c.numero_documento, c.nivel, c.segmento, c.segmento_sugerido, c.visitas_mes, c.gasto_mes.toFixed(2), c.ultima_visita || '', c.sede_principal || '', c.preferencia_juego || '', c.preferencia_gastronomia || '']));
    A.descargarCSV(`segmentacion_${A.hoyISO()}.csv`, filas);
    A.toast(`Exportados ${ultimo.clientes.length} cliente(s) a CSV.`);
  }

  async function guardarReglas(e) {
    e.preventDefault();
    const body = {
      vip_visitas: Number($('reglaVipVisitas').value),
      vip_gasto: Number($('reglaVipGasto').value),
      frecuente_visitas: Number($('reglaFrecuente').value)
    };
    const r = await A.api('/segmentacion/reglas', { method: 'PUT', body });
    if (r.ok) { A.alerta($('reglasAlerta'), 'success', 'Reglas guardadas. Se aplican en el próximo cierre diario.'); cargar(); }
    else A.alerta($('reglasAlerta'), 'danger', esc(r.data.error || 'No se pudieron guardar las reglas.'));
  }

  async function cierre() {
    A.ocupado($('btnCierreDiario'), true, 'Ejecutando…');
    const r = await A.api('/segmentacion/cierre-diario', { method: 'POST' });
    A.ocupado($('btnCierreDiario'), false);
    if (!r.ok) { A.toast(r.data.error || 'No se pudo ejecutar el cierre.', 'danger'); return; }
    A.toast(`Cierre diario: ${r.data.reclasificados} cliente(s) reclasificado(s) de ${r.data.total}.`, r.data.reclasificados ? 'info' : 'success');
    cargar();
  }

  function enlazar() {
    if (enlazado) return;
    enlazado = true;
    const refrescar = A.debounce(cargar, 250);
    ['segTexto', 'segFiltro', 'segSede', 'segPref'].forEach(id => $(id).addEventListener('input', refrescar));
    $('btnSegExportar').addEventListener('click', exportar);
    $('formReglas').addEventListener('submit', guardarReglas);
    $('btnCierreDiario').addEventListener('click', cierre);
  }

  A.registrar('segmentacion', {
    init() {
      enlazar();
      A.llenarSedes($('segSede'), { todas: true });
      reglasCargadas = false;
      $('reglasAlerta').innerHTML = '';
    },
    show() { cargar(); }
  });
})();
