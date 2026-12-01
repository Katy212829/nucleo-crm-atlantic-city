/**
 * GENERADOR DE DIAGRAMAS (documentación técnica)
 *   npm run diagramas
 * - frontend/img/diagrama_bd.svg   Diagrama de base de datos, dibujado desde el esquema REAL de SQLite
 *                                  (tablas, columnas, tipos de diseño, PK, FK y columnas cifradas).
 * - frontend/img/arquitectura.svg  Diagrama de componentes: capas, módulos e interacciones.
 * Como el diagrama sale de la base, no puede quedar desactualizado respecto al código.
 */
'use strict';
process.env.PERSIST = 'off';
const fs = require('fs');
const path = require('path');
const dom = require('../data');

const SALIDA = path.join(__dirname, '..', '..', 'frontend', 'img');
fs.mkdirSync(SALIDA, { recursive: true });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const FUENTE = "font-family=\"'Segoe UI', Arial, sans-serif\"";

// ============================================================================ 1) DIAGRAMA DE BASE DE DATOS
function diagramaBD() {
  const esq = dom.esquema();
  const T = Object.fromEntries(esq.tablas.map(t => [t.nombre, t]));
  const W = 238, HEAD = 30, ROW = 17, GAP = 26, GUT = 150, MX = 30, MY = 78;

  // Columnas del dibujo: ordenadas para que las llaves foráneas solo crucen entre columnas contiguas
  const columnas = [
    ['tipo_documento', 'nivel_membresia'],
    ['cliente', 'segmento'],
    ['promocion', 'promocion_emision', 'canje_promocion', 'visita', 'incidencia', 'tarea_automatica', 'bitacora_acceso'],
    ['sede', 'usuario', 'incidencia_historial'],
    ['rol', 'configuracion', 'api_canal', 'error_api']
  ];
  const colores = ['#2563EB', '#C5A059', '#0D9488', '#DC2626', '#7C3AED', '#EA580C', '#0891B2', '#65A30D', '#BE185D', '#475569'];

  const pos = {};
  let altoMax = 0;
  columnas.forEach((tablas, ci) => {
    let y = MY;
    tablas.forEach(n => {
      const h = HEAD + T[n].columnas.length * ROW + 10;
      pos[n] = { x: MX + ci * (W + GUT), y, h, col: ci };
      y += h + GAP;
    });
    altoMax = Math.max(altoMax, y);
  });
  const ancho = MX * 2 + columnas.length * W + (columnas.length - 1) * GUT;
  const alto = altoMax + 86;

  const filaY = (tabla, nombreCol) => {
    const i = T[tabla].columnas.findIndex(c => c.nombre === nombreCol);
    return pos[tabla].y + HEAD + i * ROW + ROW / 2 + 1;
  };

  // Relaciones (hijo -> padre) y carriles dentro de cada pasillo para que no se encimen
  const aristas = [];
  for (const t of esq.tablas) for (const c of t.columnas) if (c.fk) aristas.push({ hijo: t.nombre, col: c.nombre, padre: c.fk.tabla, pcol: c.fk.columna });
  const carriles = {};
  const colorDe = {};
  let nColor = 0;
  let lineas = '';
  for (const a of aristas) {
    const h = pos[a.hijo], p = pos[a.padre];
    const mismo = h.col === p.col;
    if (!mismo && Math.abs(h.col - p.col) > 1) console.warn(`Aviso: ${a.hijo} -> ${a.padre} cruza columnas no contiguas`);
    const izq = Math.min(h.col, p.col);
    const clave = mismo ? `${h.col}` : `${izq}`;           // pasillo a la derecha de la columna "izq"
    carriles[clave] = (carriles[clave] || 0) + 1;
    const xm = MX + izq * (W + GUT) + W + 18 + (carriles[clave] - 1) * 9;
    const y1 = filaY(a.hijo, a.col), y2 = filaY(a.padre, a.pcol);
    let x1, x2, ladoH, ladoP;
    if (mismo) { x1 = h.x + W; x2 = p.x + W; ladoH = ladoP = 1; }
    else if (h.col > p.col) { x1 = h.x; x2 = p.x + W; ladoH = -1; ladoP = 1; }
    else { x1 = h.x + W; x2 = p.x; ladoH = 1; ladoP = -1; }
    if (!colorDe[a.padre]) colorDe[a.padre] = colores[nColor++ % colores.length];
    const col = colorDe[a.padre];
    lineas += `<path d="M${x1},${y1} H${xm} V${y2} H${x2}" fill="none" stroke="${col}" stroke-width="1.4" opacity="0.85"/>`
      + `<circle cx="${x2}" cy="${y2}" r="3.2" fill="${col}"/>`
      + `<text x="${x1 + ladoH * 7}" y="${y1 - 3}" font-size="9" font-weight="700" fill="${col}" text-anchor="${ladoH > 0 ? 'start' : 'end'}" ${FUENTE}>N</text>`
      + `<text x="${x2 + ladoP * 7}" y="${y2 - 3}" font-size="9" font-weight="700" fill="${col}" text-anchor="${ladoP > 0 ? 'start' : 'end'}" ${FUENTE}>1</text>`;
  }

  // Tarjetas de tablas
  let tarjetas = '';
  for (const t of esq.tablas) {
    const p = pos[t.nombre];
    tarjetas += `<g><rect x="${p.x}" y="${p.y}" width="${W}" height="${p.h}" rx="8" fill="#FFFFFF" stroke="#0F2240" stroke-width="1.5"/>`
      + `<rect x="${p.x}" y="${p.y}" width="${W}" height="${HEAD}" rx="8" fill="#0F2240"/><rect x="${p.x}" y="${p.y + HEAD - 8}" width="${W}" height="8" fill="#0F2240"/>`
      + `<text x="${p.x + 10}" y="${p.y + 20}" font-size="13" font-weight="700" fill="#FFFFFF" ${FUENTE}>${esc(t.nombre)}</text>`
      + `<text x="${p.x + W - 8}" y="${p.y + 19}" font-size="9" fill="#C5A059" text-anchor="end" ${FUENTE}>${t.filas} filas</text>`;
    t.columnas.forEach((c, i) => {
      const y = p.y + HEAD + i * ROW;
      if (i % 2) tarjetas += `<rect x="${p.x + 1}" y="${y}" width="${W - 2}" height="${ROW}" fill="#F4F6F9"/>`;
      const marca = c.pk ? 'PK' : c.fk ? 'FK' : '';
      if (marca) tarjetas += `<text x="${p.x + 8}" y="${y + 12}" font-size="8.5" font-weight="700" fill="${c.pk ? '#B45309' : '#2563EB'}" ${FUENTE}>${marca}</text>`;
      tarjetas += `<text x="${p.x + 28}" y="${y + 12}" font-size="11" ${c.pk ? 'font-weight="700"' : ''} fill="#1E293B" ${FUENTE}>${esc(c.nombre)}${c.obligatorio && !c.pk ? '' : ''}</text>`
        + `<text x="${p.x + W - 8}" y="${y + 12}" font-size="9.5" fill="${c.cifrada ? '#B91C1C' : '#64748B'}" text-anchor="end" ${FUENTE}>${esc(c.tipo)}${c.cifrada ? ' · AES' : ''}</text>`;
    });
    tarjetas += '</g>';
  }

  const leyenda = `<g ${FUENTE} font-size="11" fill="#334155">`
    + `<text x="${MX}" y="${alto - 44}"><tspan font-weight="700" fill="#B45309">PK</tspan> llave primaria   <tspan font-weight="700" fill="#2563EB">FK</tspan> llave foránea (la línea termina con ● en la tabla referenciada)   <tspan font-weight="700">N → 1</tspan> muchos a uno   <tspan font-weight="700" fill="#B91C1C">AES</tspan> columna cifrada con AES-256-GCM</text>`
    + `<text x="${MX}" y="${alto - 24}">Normalización: 3NF. Desnormalizaciones controladas y documentadas: cliente.id_segmento (resultado del cierre diario), cliente.estado_visita (automatización) e incidencia.fecha_ultimo_cambio (base del SLA).</text></g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ancho} ${alto}" width="${ancho}" height="${alto}" role="img" aria-label="Diagrama de base de datos de Núcleo CRM">`
    + `<rect width="100%" height="100%" fill="#FFFFFF"/>`
    + `<text x="${MX}" y="34" font-size="22" font-weight="800" fill="#0F2240" ${FUENTE}>Núcleo CRM · Atlantic City: diagrama de base de datos</text>`
    + `<text x="${MX}" y="56" font-size="12.5" fill="#64748B" ${FUENTE}>${esq.motor} · ${esq.tablas.length} tablas · ${esq.relaciones} relaciones · esquema generado desde la base real (tipos del diseño en dialecto Oracle)</text>`
    + lineas + tarjetas + leyenda + '</svg>';
  fs.writeFileSync(path.join(SALIDA, 'diagrama_bd.svg'), svg);
  return { tablas: esq.tablas.length, relaciones: esq.relaciones, ancho, alto };
}

// ============================================================================ 2) DIAGRAMA DE COMPONENTES (ARQUITECTURA)
function arquitectura() {
  const W = 1240, H = 800;
  let s = '';
  const caja = (x, y, w, h, titulo, lineas, relleno = '#FFFFFF', borde = '#0F2240', colorTitulo = '#0F2240') => {
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${relleno}" stroke="${borde}" stroke-width="1.6"/>`
      + `<text x="${x + w / 2}" y="${y + 22}" font-size="13.5" font-weight="700" fill="${colorTitulo}" text-anchor="middle" ${FUENTE}>${esc(titulo)}</text>`;
    lineas.forEach((l, i) => { s += `<text x="${x + w / 2}" y="${y + 42 + i * 16}" font-size="11" fill="#334155" text-anchor="middle" ${FUENTE}>${esc(l)}</text>`; });
  };
  const capa = (y, h, titulo, color) => {
    s += `<rect x="20" y="${y}" width="${W - 40}" height="${h}" rx="14" fill="${color}" opacity="0.10"/>`
      + `<text x="36" y="${y + 22}" font-size="12.5" font-weight="800" fill="${color}" ${FUENTE}>${esc(titulo)}</text>`;
  };
  const flecha = (x1, y1, x2, y2, etiqueta, color = '#0F2240', dx = 8, doble = false) => {
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1.8" marker-end="url(#pta)"${doble ? ' marker-start="url(#pti)"' : ''}/>`;
    if (etiqueta) s += `<text x="${(x1 + x2) / 2 + dx}" y="${(y1 + y2) / 2 + 4}" font-size="10.5" font-weight="600" fill="${color}" ${FUENTE}>${esc(etiqueta)}</text>`;
  };

  // Capas
  capa(70, 190, 'CAPA DE VISTA · navegador (Frontend)', '#2563EB');
  capa(330, 250, 'CAPA DE LÓGICA DE NEGOCIO · Node.js + Express (Backend API REST)', '#0D9488');
  capa(650, 120, 'CAPA DE DATOS Y CALIDAD', '#C5A059');

  // Vista
  caja(325, 92, 555, 50, 'Usuarios', ['Recepcionista / Caja · Servicio al Cliente · Marketing · Gerencia / TI · Cliente (portal)']);
  caja(50, 160, 250, 70, 'Framework de vista', ['Bootstrap 5 (grid responsivo, componentes)', 'HTML5 · CSS3 · JavaScript ES6+']);
  caja(325, 160, 270, 70, 'Sistema interno (personal)', ['index.html · css/styles.css', '7 módulos JS por pantalla (UI-01 a UI-11)']);
  caja(620, 160, 260, 70, 'Portal del cliente (público)', ['portal.html · js/portal.js', 'registro en línea y consulta de reclamos']);
  caja(905, 160, 295, 70, 'Utilidades compartidas (utils.js)', ['cliente REST con JWT · escape de HTML', 'validación de formularios · toasts · CSV']);

  // Negocio
  caja(50, 370, 260, 100, 'auth.js', ['JWT HS256 (8 h) · scrypt + sal', 'RBAC: permiso por endpoint', 'límite de intentos de login']);
  caja(345, 370, 250, 100, 'server.js', ['rutas REST /api/*', 'cabeceras de seguridad (CSP, HSTS)', 'CORS · límite de solicitudes', 'cron diario 00:05']);
  caja(620, 370, 290, 100, 'data.js · reglas del dominio', ['HU-01 a HU-12: anti-duplicidad, opt-in,', 'SLA, segmentación, canje, KPIs,', 'automatización, ficha 360°']);
  caja(945, 370, 255, 100, 'cripto.js', ['AES-256-GCM por columna', '(correo, teléfono, dirección, saldo)', 'clave: DATA_KEY o data/store.key']);
  caja(345, 510, 250, 60, 'Integraciones', ['Webhook (X-Webhook-Key) · APIs de caja']);
  caja(620, 510, 290, 60, 'db.js · acceso a datos', ['SQL con parámetros · transacciones · node:sqlite']);

  // Datos y calidad
  caja(50, 685, 535, 70, 'Pruebas automáticas (npm test)', ['unitarias · integración API · base de datos · TLS', 'verificar_sql.py ejecuta el script completo']);
  caja(620, 685, 290, 70, 'SQLite · backend/data/crm.db', ['18 tablas · 3NF · llaves foráneas', 'restricciones UNIQUE, CHECK y FK']);
  caja(945, 685, 255, 70, 'database/script_nucleo_crm.sql', ['esquema oficial (dialecto Oracle)', 'se ejecuta al crear la base']);

  // Interacciones
  flecha(460, 142, 460, 160, '', '#2563EB', 8);
  flecha(750, 142, 750, 160, '', '#2563EB', 8);
  flecha(460, 230, 460, 370, 'HTTP/HTTPS · REST · JSON · JWT', '#2563EB', 10, true);
  flecha(750, 230, 570, 370, 'POST /api/portal/* (sin login)', '#2563EB', 14, true);
  s += `<text x="327" y="412" font-size="9.5" font-weight="600" fill="#0D9488" text-anchor="middle" ${FUENTE}>valida</text>`;
  flecha(345, 420, 310, 420, '', '#0D9488', 0);
  s += `<text x="607" y="412" font-size="9.5" font-weight="600" fill="#0D9488" text-anchor="middle" ${FUENTE}>reglas</text>`;
  flecha(595, 420, 620, 420, '', '#0D9488', 0);
  s += `<text x="927" y="412" font-size="9.5" font-weight="600" fill="#0D9488" text-anchor="middle" ${FUENTE}>cifra</text>`;
  flecha(910, 420, 945, 420, '', '#0D9488', 0, true);
  flecha(470, 470, 470, 510, '', '#0D9488', 8, true);
  flecha(765, 470, 765, 510, '', '#0D9488', 8);
  flecha(765, 570, 765, 685, 'SQL parametrizado', '#C5A059', 8, true);
  flecha(945, 720, 910, 720, 'crea', '#C5A059', -14);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Diagrama de componentes de Núcleo CRM">`
    + `<defs><marker id="pta" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 z" fill="context-stroke"/></marker>`
    + `<marker id="pti" markerWidth="9" markerHeight="9" refX="1" refY="4.5" orient="auto-start-reverse"><path d="M0,0 L9,4.5 L0,9 z" fill="context-stroke"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#FFFFFF"/>`
    + `<text x="30" y="36" font-size="22" font-weight="800" fill="#0F2240" ${FUENTE}>Núcleo CRM · Atlantic City: arquitectura en capas y componentes</text>`
    + `<text x="30" y="58" font-size="12.5" fill="#64748B" ${FUENTE}>Las flechas muestran las interacciones principales entre módulos; las capas separan vista, lógica de negocio y datos.</text>`
    + s + '</svg>';
  fs.writeFileSync(path.join(SALIDA, 'arquitectura.svg'), svg);
}

const r = diagramaBD();
arquitectura();
console.log(`Diagramas generados en ${SALIDA}`);
console.log(`  diagrama_bd.svg: ${r.tablas} tablas, ${r.relaciones} relaciones (${r.ancho}x${r.alto})`);
console.log('  arquitectura.svg');
dom.cerrar();
