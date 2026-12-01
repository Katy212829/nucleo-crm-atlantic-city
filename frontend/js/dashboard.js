/**
 * MÓDULO ANALÍTICA (P5) - HU-10, HU-11, HU-12
 * UI-09 Dashboard ejecutivo con filtros por sede y fechas · UI-10 Reporte de canje · UI-11 Top clientes (RBAC)
 * Los gráficos son SVG/CSS propios: no dependen de librerías externas.
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  const esc = A.esc;

  const COLOR_SEG = { Nuevo: '#94A3B8', Frecuente: '#2563EB', VIP: '#C5A059' };
  let timer = null;
  let enlazado = false;

  const corto = s => String(s).replace(/^Sede /, '').replace('Principal ', '');

  // ---------------------------------------------------------------- gráficos
  function graficoVisitas(serie) {
    const cont = $('chartVisitas');
    const max = Math.max(...serie.map(s => s.visitas), 0);
    if (!serie.length || max === 0) { cont.innerHTML = '<div class="vacio">Sin visitas en el rango seleccionado.</div>'; return; }
    const W = 640, H = 220, pl = 30, pb = 24, pt = 10, pr = 6;
    const n = serie.length;
    const w = (W - pl - pr) / n;
    const alto = v => ((H - pt - pb) * v) / max;
    const paso = Math.ceil(n / 9);
    const marcas = [0, Math.ceil(max / 2), max];
    cont.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Visitas por día, máximo ${max}">
      ${marcas.map(m => `<line x1="${pl}" x2="${W - pr}" y1="${H - pb - alto(m)}" y2="${H - pb - alto(m)}" stroke="#E2E8F0"/><text x="${pl - 4}" y="${H - pb - alto(m) + 3}" text-anchor="end">${m}</text>`).join('')}
      ${serie.map((s, i) => `<rect x="${pl + i * w + w * 0.15}" y="${H - pb - alto(s.visitas)}" width="${w * 0.7}" height="${alto(s.visitas)}" rx="2" fill="#1A365D"><title>${A.fmtFecha(s.fecha)}: ${s.visitas} visita(s)</title></rect>`).join('')}
      ${serie.map((s, i) => i % paso === 0 ? `<text x="${pl + i * w + w / 2}" y="${H - 8}" text-anchor="middle">${A.fmtFecha(s.fecha).slice(0, 5)}</text>` : '').join('')}
    </svg>`;
  }

  function graficoSedes(sedes) {
    const max = Math.max(...sedes.map(s => s.ingresos), 1);
    $('chartSedes').innerHTML = sedes.map(s => `
      <div class="mb-3">
        <div class="d-flex justify-content-between small fw-bold"><span>${esc(corto(s.sede))}</span><span>${A.fmtMoney(s.ingresos)}</span></div>
        <div class="barra-h" role="img" aria-label="${esc(s.sede)}: ${A.fmtMoney(s.ingresos)}"><span style="width:${(s.ingresos / max) * 100}%"></span></div>
        <div class="small text-muted">${s.visitas} visita(s)</div>
      </div>`).join('') || '<div class="vacio">Sin datos.</div>';
  }

  function graficoSegmentos(seg) {
    const total = Object.values(seg).reduce((a, b) => a + b, 0);
    let acc = 0;
    const tramos = Object.keys(seg).map(k => {
      const ini = total ? (acc / total) * 100 : 0;
      acc += seg[k];
      return `${COLOR_SEG[k]} ${ini}% ${total ? (acc / total) * 100 : 0}%`;
    });
    $('chartSegmentos').innerHTML = `
      <div class="d-flex align-items-center gap-3 flex-wrap">
        <div class="donut" style="background:conic-gradient(${total ? tramos.join(',') : '#E2E8F0 0 100%'})" role="img" aria-label="Clientes por segmento"><div class="donut-centro">${total}</div></div>
        <div class="small leyenda">${Object.keys(seg).map(k => `<div><i style="background:${COLOR_SEG[k]}"></i>${esc(k)}: <strong>${seg[k]}</strong></div>`).join('')}</div>
      </div>`;
  }

  // ---------------------------------------------------------------- UI-09 KPIs
  async function cargarKpis() {
    const desde = $('dashDesde').value, hasta = $('dashHasta').value, sede = $('dashSede').value;
    const err = $('dashError');
    err.textContent = '';
    if (desde && hasta && desde > hasta) { err.textContent = 'La fecha "desde" no puede ser posterior a "hasta".'; return; }
    const qs = new URLSearchParams({ sede, desde, hasta });
    const t0 = performance.now();
    const r = await A.api('/kpis?' + qs);
    if (!r.ok) { err.textContent = r.data.error || 'No se pudieron cargar los indicadores.'; return; }
    const d = r.data;
    const ms = Math.round(performance.now() - t0);
    $('kpiActivos').textContent = d.clientes_activos;
    $('kpiVisitas').textContent = d.visitas_total;
    $('kpiVisitasSub').textContent = `${d.filtros.sede === 'Todas' ? 'todas las sedes' : corto(d.filtros.sede)} · ${A.fmtFecha(d.filtros.desde)} al ${A.fmtFecha(d.filtros.hasta)}`;
    $('kpiIngresos').textContent = A.fmtMoney(d.ingresos_total);
    $('kpiCriticos').textContent = d.incidencias_criticas;
    $('kpiDuplicados').textContent = d.duplicados.tasa_pct + '%';
    $('kpiDuplicadosSub').textContent = `${d.duplicados.detectados} posible(s) duplicado(s) de ${d.duplicados.total} clientes`;
    $('dashTiempo').textContent = `Servidor: ${d.calculado_en_ms} ms · carga total: ${ms} ms · ${new Date().toLocaleTimeString('es-PE')}`;
    graficoVisitas(d.visitas_por_dia);
    graficoSedes(d.ingresos_por_sede);
    graficoSegmentos(d.segmentos);
  }

  // ---------------------------------------------------------------- UI-10 canje
  async function cargarCanje() {
    if (!A.tiene('reportes:canje')) return;
    const r = await A.api('/reportes/canje');
    if (!r.ok) return;
    $('tablaCanje').innerHTML = r.data.promociones.map(p => `
      <tr>
        <td class="fw-semibold">${esc(p.nombre)}<div><span class="badge ${p.estado === 'Vigente' ? 'bg-success' : p.estado === 'Vencida' ? 'bg-danger' : 'bg-primary'}">${esc(p.estado)}</span></div></td>
        <td>${A.badgeSegmento(p.segmento)}</td>
        <td>${p.canjes} / ${p.emitidos}</td>
        <td><div class="fw-bold">${p.tasa_pct}%</div><div class="barra-h"><span style="width:${Math.min(p.tasa_pct, 100)}%"></span></div></td>
        <td class="small">${p.por_sede.map(s => `${esc(corto(s.sede))}: <strong>${s.canjes}/${s.emitidos}</strong> (${s.tasa_pct}%)`).join('<br>')}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="vacio">Sin campañas.</td></tr>';
    $('canjeSegmentos').innerHTML = r.data.por_segmento.map(s => `
      <div class="mb-2"><div class="d-flex justify-content-between small"><span>${A.badgeSegmento(s.segmento)}</span><span>${s.canjes}/${s.emitidos} canjes · <strong>${s.tasa_pct}%</strong></span></div>
      <div class="barra-h"><span style="width:${Math.min(s.tasa_pct, 100)}%"></span></div></div>`).join('');
  }

  // ---------------------------------------------------------------- UI-11 ranking
  async function cargarRanking() {
    if (!A.tiene('ranking:ver')) return;
    const qs = new URLSearchParams({ orden: $('topOrden').value, desde: $('dashDesde').value, hasta: $('dashHasta').value });
    const r = await A.api('/reportes/top-clientes?' + qs);
    if (!r.ok) return;
    $('tablaRanking').innerHTML = r.data.clientes.map((c, i) => `
      <tr><td class="fw-bold">${i + 1}</td><td>${esc(c.nombre)}<div class="small text-muted">${esc(c.documento)}</div></td><td>${A.badgeNivel(c.nivel)}</td>
      <td class="fw-bold text-primary">${c.visitas}</td><td>${A.fmtMoney(c.gasto)}</td></tr>`).join('') || '<tr><td colspan="5" class="vacio">Sin actividad en el rango.</td></tr>';
  }

  function todo() { cargarKpis(); cargarCanje(); cargarRanking(); }

  function enlazar() {
    if (enlazado) return;
    enlazado = true;
    $('formFiltrosDash').addEventListener('submit', e => { e.preventDefault(); todo(); });
    $('topOrden').addEventListener('change', cargarRanking);
  }

  A.registrar('dashboard', {
    init() {
      enlazar();
      A.llenarSedes($('dashSede'), { todas: true });
      $('dashDesde').value = A.sumarDias(A.hoyISO(), -29);
      $('dashHasta').value = A.hoyISO();
      $('rankingBloqueado').classList.toggle('d-none', A.tiene('ranking:ver'));
    },
    show() {
      todo();
      clearInterval(timer);
      timer = setInterval(() => { if (!document.hidden) todo(); }, 15000);
    },
    hide() { clearInterval(timer); }
  });
})();
