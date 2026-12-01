/**
 * BACKEND - CAPA DE LÓGICA DE NEGOCIO (Node.js + Express.js)
 * Proyecto: Núcleo CRM - Atlantic City (Grupo 4)
 *
 * API RESTful (JSON) con autenticación JWT y control de acceso por roles (RBAC).
 * Implementa HU-01 a HU-12: anti-duplicidad, opt-in (Ley N.° 29733), SLA > 24 h calculado
 * sobre fechas reales, segmentación, canje de promociones, integraciones, automatización y KPIs.
 *
 * Reglas de negocio: data.js  |  Seguridad y roles: auth.js
 */
'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const auth = require('./auth');
const dom = require('./data');

// El inicio de sesión consulta la tabla `usuario` de la base de datos
auth.configurar({ buscarUsuario: dom.buscarUsuarioPorCorreo });

const { autenticar, permitir, tiene } = auth;
const PORT = Number(process.env.PORT) || 4000;
const WEBHOOK_KEY = process.env.WEBHOOK_KEY || 'demo-webhook-key';

const app = express();
app.disable('x-powered-by');

// ---------------------------------------------------------------- cabeceras de seguridad
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; '));
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (req.socket.encrypted) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
});

// El frontend se sirve desde este mismo servidor (mismo origen); CORS solo admite ese origen
app.use(cors({ origin: [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, `https://localhost:${PORT}`, `https://127.0.0.1:${PORT}`] }));
app.use(express.json({ limit: '50kb' }));
// Bootstrap y Bootstrap Icons se sirven localmente (la demostración funciona sin internet)
app.use('/vendor/bootstrap', express.static(path.join(__dirname, 'node_modules', 'bootstrap', 'dist')));
app.use('/vendor/bootstrap-icons', express.static(path.join(__dirname, 'node_modules', 'bootstrap-icons', 'font')));
app.use(express.static(path.join(__dirname, '../frontend')));

// ---------------------------------------------------------------- utilidades
const actorDe = req => req.user.correo;
const finanzasDe = req => tiene(req.user, 'clientes:finanzas');
const bad = (res, msg, extra = {}) => res.status(400).json({ error: msg, ...extra });

function rangoDe(q) {
  const h = dom.hoy();
  const desde = q.desde || dom.sumarDias(h, -29);
  const hasta = q.hasta || h;
  if (!dom.fechaValida(desde) || !dom.fechaValida(hasta)) return { error: 'Rango de fechas inválido (use AAAA-MM-DD).' };
  if (desde > hasta) return { error: 'La fecha "desde" no puede ser posterior a "hasta".' };
  if (dom.diasEntre(desde, hasta) > 366) return { error: 'El rango máximo permitido es de 366 días.' };
  const sede = q.sede && q.sede !== 'Todas' ? q.sede : 'Todas';
  if (sede !== 'Todas' && !dom.SEDES.includes(sede)) return { error: 'Sede no válida.' };
  return { desde, hasta, sede };
}

// ============================================================================ público
app.get('/api/salud', (req, res) => res.json({ ok: true, hora: new Date().toISOString() }));

app.post('/api/auth/login', (req, res) => {
  const { correo, password } = req.body || {};
  if (!correo || !password) return bad(res, 'Ingrese correo y contraseña.');
  const r = auth.iniciarSesion(correo, password, req.ip);
  if (r.status !== 200) return res.status(r.status).json({ error: r.error });
  dom.registrarBitacora(String(correo).toLowerCase(), 'Inicio de sesión');
  res.json({ token: r.token, usuario: r.usuario });
});

/** HU-07: webhook REST del formulario web (clave compartida en cabecera X-Webhook-Key) */
function procesarWebhook(body, origenLog) {
  const t0 = process.hrtime.bigint();
  if (!dom.canalDisponible('webhook-web')) {
    return { status: 503, body: { error: 'El canal del formulario web está fuera de servicio.' } };
  }
  const r = dom.registrarCliente(body, { origen: 'Web', actor: origenLog, sede: null, confirmarHomonimo: false });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  r.body.procesado_en_ms = Math.round(ms * 100) / 100;
  return r;
}

app.post('/api/webhook/formulario-web', (req, res) => {
  const clave = String(req.headers['x-webhook-key'] || '');
  const a = Buffer.from(clave), b = Buffer.from(WEBHOOK_KEY);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'Clave de webhook no válida.' });
  }
  const r = procesarWebhook(req.body, 'Formulario_Web');
  res.status(r.status).json(r.body);
});

// ============================================================================ portal público de clientes (sin login)
/** Limitador simple por IP: máx. `max` solicitudes cada `ventanaMs` */
function limitador(max, ventanaMs) {
  const golpes = new Map();
  const limpieza = setInterval(() => { const ahora = Date.now(); for (const [k, v] of golpes) if (v.every(t => ahora - t > ventanaMs)) golpes.delete(k); }, ventanaMs);
  limpieza.unref();
  return (req, res, next) => {
    const ahora = Date.now();
    const lista = (golpes.get(req.ip) || []).filter(t => ahora - t < ventanaMs);
    if (lista.length >= max) return res.status(429).json({ error: 'Demasiadas solicitudes. Intenta nuevamente en unos minutos.' });
    lista.push(ahora);
    golpes.set(req.ip, lista);
    next();
  };
}

const MSG_PORTAL = 'Recibimos tu registro. Si aún no tenías ficha en Atlantic City, ya fue creada. Si ya estabas registrado, conservamos tu ficha única y un asesor validará tus datos en tu próxima visita.';

app.get('/api/portal/catalogos', (req, res) => res.json({
  tipos_documento: dom.TIPOS_DOC, preferencia_juego: dom.PREF_JUEGO, preferencia_gastronomia: dom.PREF_GASTRONOMIA
}));

/**
 * HU-07 desde el sitio web: el visitante se registra solo. Usa la misma lógica del webhook (origen "Web").
 * La respuesta es SIEMPRE la misma (202) para no revelar si un documento ya existe.
 */
app.post('/api/portal/registro', limitador(10, 60 * 60 * 1000), (req, res) => {
  const b = req.body || {};
  if (b.sitio_web) return res.status(202).json({ mensaje: MSG_PORTAL });   // campo trampa para bots: se ignora en silencio
  const r = procesarWebhook(b, 'Portal_Web');
  if (r.status === 400) return res.status(400).json({ error: r.body.error, campos: r.body.campos });
  if (r.status === 503) return res.status(503).json({ error: 'El registro en línea no está disponible por el momento. Acércate a recepción.' });
  if (r.status === 422 && r.body.existente) {
    dom.registrarBitacora('Portal_Web', `Revisión manual pendiente: posible homónimo de ${r.body.existente.nombre} (ID ${r.body.existente.id_cliente}) desde el portal`, r.body.existente.id_cliente);
  }
  res.status(202).json({ mensaje: MSG_PORTAL });
});

app.post('/api/portal/consulta-reclamo', limitador(20, 15 * 60 * 1000), (req, res) => {
  const { codigo, tipo_documento, numero_documento } = req.body || {};
  if (!codigo || !tipo_documento || !numero_documento) return bad(res, 'Ingresa el código del reclamo y tu documento.');
  const r = dom.consultarReclamoPublico(codigo, tipo_documento, numero_documento);
  if (!r) return res.status(404).json({ error: 'No encontramos un reclamo con esos datos. Verifica el código y tu documento.' });
  res.json(r);
});

// ============================================================================ protegido (JWT)
app.use('/api', autenticar);

app.get('/api/auth/yo', (req, res) => res.json({ usuario: auth.usuarioPublico(req.user) }));

app.get('/api/auth/permisos', (req, res) => res.json({ roles: auth.ROLES, permisos: auth.PERMISOS }));

/** Catálogos que usan los formularios (una sola fuente de verdad: el servidor) */
app.get('/api/catalogos', (req, res) => res.json({
  tipos_documento: dom.TIPOS_DOC,
  preferencia_juego: dom.PREF_JUEGO,
  preferencia_gastronomia: dom.PREF_GASTRONOMIA,
  sedes: dom.SEDES
}));

// ---------------------------------------------------------------- HU-01 / HU-02 / UI-07: clientes
app.get('/api/clientes/buscar', permitir('clientes:ver'), (req, res) => {
  const tipo = String(req.query.tipo || '').trim();
  const numero = String(req.query.numero || '').trim();
  const err = dom.validarDocumento(tipo, numero);
  if (err) return bad(res, err);
  const cliente = dom.buscarPorDocumento(tipo, numero);
  dom.registrarBitacora(actorDe(req), `Consulta de documento ${tipo} ${numero}`, cliente ? cliente.id_cliente : null);
  if (!cliente) return res.json({ encontrado: false, mensaje: 'Cliente no encontrado. Puede proceder a registrarlo.' });
  res.json({ encontrado: true, cliente: dom.serializarCliente(cliente, finanzasDe(req)) });
});

app.get('/api/clientes/sugerencias', permitir('clientes:ver'), (req, res) => {
  res.json(dom.sugerencias(req.query.q));
});

app.get('/api/clientes', permitir('clientes:ver'), (req, res) => {
  res.json(dom.listarClientes({ texto: req.query.texto, origen: req.query.origen, nivel: req.query.nivel }, finanzasDe(req)));
});

app.get('/api/clientes/:id/ficha', permitir('clientes:ver'), (req, res) => {
  const ficha = dom.fichaCliente(req.params.id, finanzasDe(req));
  if (!ficha) return res.status(404).json({ error: 'Cliente no encontrado.' });
  dom.registrarBitacora(actorDe(req), `Consulta de ficha 360° del cliente ${ficha.cliente.nombres} ${ficha.cliente.apellidos}`, ficha.cliente.id_cliente);
  res.json(ficha);
});

app.post('/api/clientes', permitir('clientes:crear'), (req, res) => {
  const b = req.body || {};
  const sede = dom.SEDES.indexOf(req.user.sede) + 1 || null;
  // El origen lo decide el servidor, no el cliente: el alta por esta ruta siempre es "Caja"
  const r = dom.registrarCliente(b, { origen: 'Caja', actor: actorDe(req), sede, confirmarHomonimo: b.confirmar_homonimo === true });
  if (r.status === 201) r.body.cliente = dom.serializarCliente(r.body.cliente, finanzasDe(req));
  res.status(r.status).json(r.body);
});

// ---------------------------------------------------------------- HU-03 / UI-03: segmentación
app.get('/api/segmentacion', permitir('segmentacion:ver'), (req, res) => {
  res.json(dom.segmentacion({ segmento: req.query.segmento, sede: req.query.sede, texto: req.query.texto, preferencia: req.query.preferencia }));
});

app.put('/api/segmentacion/reglas', permitir('segmentacion:configurar'), (req, res) => {
  const { vip_visitas, vip_gasto, frecuente_visitas } = req.body || {};
  const nv = Number(vip_visitas), ng = Number(vip_gasto), nf = Number(frecuente_visitas);
  if (![nv, ng, nf].every(Number.isFinite) || nv < 1 || nf < 1 || ng < 0 || nv > 1000 || nf > 1000) {
    return bad(res, 'Las reglas deben ser números positivos válidos.');
  }
  if (nf > nv) return bad(res, 'Las visitas para "Frecuente" no pueden superar las de "VIP".');
  const reglas = dom.guardarReglas({ vip_visitas: nv, vip_gasto: ng, frecuente_visitas: nf });
  dom.registrarBitacora(actorDe(req), `Reglas de segmentación actualizadas: VIP > ${nv} visitas o S/ ${ng}; Frecuente ≥ ${nf} visitas`);
  res.json({ reglas });
});

app.post('/api/segmentacion/cierre-diario', permitir('segmentacion:configurar'), (req, res) => {
  res.json(dom.cierreDiario(actorDe(req)));
});

// ---------------------------------------------------------------- HU-04 / UI-04: promociones
app.get('/api/promociones', permitir('promociones:ver'), (req, res) => {
  res.json(dom.listarPromociones());
});

app.post('/api/promociones', permitir('promociones:gestionar'), (req, res) => {
  const r = dom.crearPromocion(req.body, actorDe(req));
  res.status(r.status).json(r.body);
});

app.post('/api/promociones/validar', permitir('promociones:validar'), (req, res) => {
  const b = req.body || {};
  const r = dom.validarCupon({
    id_promocion: b.id_promocion,
    sede_actual: b.sede_actual,
    numero_documento: String(b.numero_documento || '').trim(),
    tipo_documento: b.tipo_documento
  }, actorDe(req));
  res.status(r.status).json(r.body);
});

// ---------------------------------------------------------------- HU-05 / HU-06 / UI-05 / UI-06: incidencias
app.get('/api/incidencias', permitir('incidencias:ver'), (req, res) => {
  res.json(dom.listarIncidencias({ estado: req.query.estado, texto: req.query.texto }));
});

app.get('/api/incidencias/resumen', permitir('incidencias:ver'), (req, res) => {
  res.json(dom.resumenSLA());
});

app.post('/api/incidencias', permitir('incidencias:crear'), (req, res) => {
  const r = dom.crearIncidencia(req.body, actorDe(req), { id: req.user.sub, nombre: req.user.nombre });
  res.status(r.status).json(r.body);
});

app.put('/api/incidencias/:id/estado', permitir('incidencias:gestionar'), (req, res) => {
  const r = dom.cambiarEstadoIncidencia(req.params.id, (req.body || {}).estado, actorDe(req), { id: req.user.sub, nombre: req.user.nombre });
  res.status(r.status).json(r.body);
});

// ---------------------------------------------------------------- HU-07 / HU-08 / HU-09 / UI-08: integraciones y automatización
app.get('/api/integraciones', permitir('integraciones:ver'), (req, res) => {
  res.json({
    apis: dom.listarApis(),
    errores: dom.listarErroresApi(10),
    webhook: { endpoint: 'POST /api/webhook/formulario-web', cabecera: 'X-Webhook-Key' }
  });
});

app.post('/api/integraciones/apis/:id/falla', permitir('integraciones:gestionar'), (req, res) => {
  const api = dom.cambiarEstadoApi(req.params.id, true, actorDe(req));
  if (!api) return res.status(404).json({ error: 'API no encontrada.' });
  res.json({ id: api.id, estado: api.estado });
});

app.post('/api/integraciones/apis/:id/recuperar', permitir('integraciones:gestionar'), (req, res) => {
  const api = dom.cambiarEstadoApi(req.params.id, false, actorDe(req));
  if (!api) return res.status(404).json({ error: 'API no encontrada.' });
  res.json({ id: api.id, estado: api.estado });
});

/** Simula el envío del formulario web: usa exactamente la misma lógica que el webhook real */
app.post('/api/integraciones/webhook-demo', permitir('integraciones:gestionar'), (req, res) => {
  const r = procesarWebhook({ ...(req.body || {}), consentimiento_optin: (req.body || {}).consentimiento_optin }, 'Formulario_Web');
  res.status(r.status).json(r.body);
});

app.get('/api/automatizacion', permitir('integraciones:ver'), (req, res) => {
  const a = dom.estadoAutomatizacion();
  res.json({
    reglas: [
      { id: 'cumple', nombre: 'Saludo de cumpleaños', descripcion: 'Un único saludo por cliente y año, solo con opt-in vigente.', frecuencia: 'Diaria (00:05)' },
      { id: 'sla', nombre: 'Alerta de reclamos sin atención', descripcion: 'Avisa a supervisores cuando un ticket supera 24 h sin cambio de estado.', frecuencia: 'Diaria y en cada ejecución manual' },
      { id: 'visitas', nombre: 'Actualización de estado de visitas', descripcion: 'Marca clientes Activo/Inactivo según su última visita (30 días).', frecuencia: 'Diaria (00:05)' }
    ],
    ultima_ejecucion: a.ultima_ejecucion,
    origen: a.origen,
    resumen: a.resumen,
    tareas: dom.listarTareas(20)
  });
});

app.post('/api/automatizacion/ejecutar', permitir('automatizacion:ejecutar'), (req, res) => {
  const r = dom.ejecutarAutomatizaciones(`Manual: ${actorDe(req)}`);
  res.json(r);
});

app.get('/api/bitacora', permitir('bitacora:ver'), (req, res) => {
  res.json(dom.listarBitacora(req.query.limite));
});

// ---------------------------------------------------------------- HU-10 / HU-11 / HU-12 / UI-09, UI-10, UI-11: analítica
app.get('/api/kpis', permitir('kpis:ver'), (req, res) => {
  const rango = rangoDe(req.query);
  if (rango.error) return bad(res, rango.error);
  res.json(dom.kpis(rango));
});

app.get('/api/reportes/canje', permitir('reportes:canje'), (req, res) => {
  res.json(dom.reporteCanje());
});

app.get('/api/reportes/top-clientes', permitir('ranking:ver'), (req, res) => {
  const rango = rangoDe(req.query);
  if (rango.error) return bad(res, rango.error);
  const orden = req.query.orden === 'gasto' ? 'gasto' : 'visitas';
  res.json({ filtros: rango, orden, clientes: dom.topClientes({ ...rango, orden }) });
});

// ---------------------------------------------------------------- documentación técnica: diccionario de datos en vivo
app.get('/api/documentacion/esquema', permitir('documentacion:ver'), (req, res) => {
  res.json(dom.esquema());
});

// ---------------------------------------------------------------- errores
app.use('/api', (req, res) => res.status(404).json({ error: 'Recurso no encontrado.' }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'El cuerpo de la petición no es un JSON válido.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'La petición es demasiado grande.' });
  console.error('[ERROR]', err);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

// ---------------------------------------------------------------- cron diario (00:05)
function programarCronDiario() {
  const ahora = new Date();
  const proximo = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1, 0, 5, 0);
  const t = setTimeout(() => {
    dom.cierreDiario('Cron diario');
    dom.ejecutarAutomatizaciones('Cron diario');
    programarCronDiario();
  }, proximo - ahora);
  t.unref();
}

/**
 * Crea el servidor HTTP o, con HTTPS=1 / --https, HTTPS (TLS) usando certificado y llave:
 *   TLS_CERT / TLS_KEY  (por defecto backend/certs/localhost.crt y localhost.key; se crean con: npm run cert)
 */
function crearServidor() {
  const quiereHttps = process.env.HTTPS === '1' || process.env.HTTPS === 'on' || process.argv.includes('--https');
  if (!quiereHttps) return { servidor: http.createServer(app), https: false };
  const cert = process.env.TLS_CERT || path.join(__dirname, 'certs', 'localhost.crt');
  const key = process.env.TLS_KEY || path.join(__dirname, 'certs', 'localhost.key');
  if (!fs.existsSync(cert) || !fs.existsSync(key)) {
    console.error('HTTPS activado pero no hay certificado. Ejecute primero: npm run cert');
    process.exit(1);
  }
  return { servidor: https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key), minVersion: 'TLSv1.2' }, app), https: true };
}
app.crearServidor = crearServidor;

if (require.main === module) {
  programarCronDiario();
  const { servidor, https: seguro } = crearServidor();
  servidor.listen(PORT, () => {
    const esquema = seguro ? 'https' : 'http';
    console.log('=================================================================');
    console.log(' SERVIDOR NÚCLEO CRM - ATLANTIC CITY INICIADO');
    console.log(` Abre en tu navegador: ${esquema}://localhost:${PORT}`);
    console.log(` Portal de clientes:   ${esquema}://localhost:${PORT}/portal.html`);
    console.log(seguro ? ' Cifrado en tránsito: HTTPS (TLS)' : ' Cifrado en tránsito: desactivado (HTTP local). Para HTTPS: npm run cert y luego npm run start:https');
    const bd = dom.info();
    console.log(` Base de datos: ${bd.motor} · ${bd.tablas} tablas · ${bd.persistente ? path.relative(process.cwd(), bd.archivo) || bd.archivo : 'solo en memoria (PERSIST=off)'}`);
    console.log(' Datos de contacto y saldo del cliente: cifrados con AES-256-GCM (por columna)');
    console.log(` Usuarios de demostración (clave: ${auth.DEMO_PASSWORD}):`);
    auth.USUARIOS.forEach(u => console.log(`   - ${u.correo}  [${auth.ROLES[u.rol]}]`));
    console.log('=================================================================');
  });
  // Al cerrar (Ctrl+C) se cierra la base de datos de forma ordenada (cada cambio ya está guardado: SQLite escribe al confirmar)
  const salir = () => { dom.cerrar(); process.exit(0); };
  process.on('SIGINT', salir);
  process.on('SIGTERM', salir);
}

module.exports = app;
