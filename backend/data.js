/**
 * CAPA DE LÓGICA DE NEGOCIO sobre SQLite
 * Proyecto: Núcleo CRM - Atlantic City (Grupo 4)
 *
 * Reglas del dominio (HU-01 a HU-12) con consultas SQL reales (JOIN, GROUP BY, subconsultas, transacciones).
 * El esquema es el de database/script_nucleo_crm.sql (ver db.js). Los datos de ejemplo se cargan una sola vez
 * al crear la base, con fechas RELATIVAS a "hoy": el SLA > 24 h, las promociones vigentes/vencidas y los KPIs
 * funcionan el día de la creación (use `npm run reset` para recrearlos antes de una demostración).
 *
 * Cifrado: correo, teléfono, dirección y saldo del cliente se guardan cifrados con AES-256-GCM (cripto.js).
 */
'use strict';

const db = require('./db');
const cripto = require('./cripto');
const auth = require('./auth');

const { normalizar } = db;

const SEDES = ['Sede Principal Miraflores', 'Sede Norte', 'Sede Sur'];
const CATEGORIAS = ['Canje de Puntos', 'Atención en Caja', 'Máquinas / Sala', 'Restaurante', 'Otro'];
const URGENCIAS = ['Alta', 'Media', 'Baja'];
const SEGMENTOS = ['Nuevo', 'Frecuente', 'VIP'];
const TIPOS_DOC = ['DNI', 'CE', 'Pasaporte', 'RUC'];
// Preferencias del cliente (perfil: "preferencias de juego / gastronomía" del caso)
const PREF_JUEGO = ['Tragamonedas', 'Ruleta', 'Póker', 'Blackjack', 'Bingo', 'Eventos y shows'];
const PREF_GASTRONOMIA = ['Restaurante', 'Parrilla', 'Comida criolla', 'Cafetería', 'Bar y tragos', 'Menú saludable'];
const ESTADOS_INC = ['Pendiente', 'En Proceso', 'Resuelto'];
const NIVELES = ['Estándar', 'Oro', 'VIP'];

// Los catálogos se cargan en este orden, así que su posición + 1 es su id en la base
const ID_TIPO = Object.fromEntries(TIPOS_DOC.map((n, i) => [n, i + 1]));
const ID_SEGMENTO = Object.fromEntries(SEGMENTOS.map((n, i) => [n, i + 1]));
const ID_NIVEL = Object.fromEntries(NIVELES.map((n, i) => [n, i + 1]));
const idSede = nombre => SEDES.indexOf(nombre) + 1;

// ============================================================================ utilidades de fecha
const pad = n => String(n).padStart(2, '0');
const fechaISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hoy = () => fechaISO(new Date());
function sumarDias(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return fechaISO(new Date(y, m - 1, d + n));
}
function diasEntre(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
}
function fechaValida(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
const haceHoras = h => new Date(Date.now() - h * 3600e3).toISOString();
const horasDesde = iso => (Date.now() - new Date(iso).getTime()) / 3600e3;
const redondear = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

// ============================================================================ bitácora de auditoría
/** Toda operación que consulta o modifica datos deja rastro: quién, qué y cuándo (Ley N.° 29733) */
function registrarBitacora(usuario, accion, id_cliente = null) {
  const actor = String(usuario);
  const u = db.get('SELECT id_usuario FROM usuario WHERE lower(correo) = lower(?)', actor);
  db.run('INSERT INTO bitacora_acceso (id_usuario, usuario, id_cliente, accion, fecha_hora) VALUES (?, ?, ?, ?, ?)',
    u ? u.id_usuario : null, actor.slice(0, 100), id_cliente, String(accion).slice(0, 400), new Date().toISOString());
}

function listarBitacora(limite = 30) {
  return db.all('SELECT id_bitacora AS id, usuario, accion, id_cliente, fecha_hora AS fecha FROM bitacora_acceso ORDER BY id_bitacora DESC LIMIT ?', Math.min(Number(limite) || 30, 200));
}

// ============================================================================ usuarios (RBAC)
function buscarUsuarioPorCorreo(correo) {
  return db.get(`SELECT u.id_usuario, u.correo, u.nombre, u.password_hash, r.codigo AS rol, s.nombre AS sede
                 FROM usuario u JOIN rol r ON r.id_rol = u.id_rol LEFT JOIN sede s ON s.id_sede = u.id_sede
                 WHERE lower(u.correo) = lower(?)`, correo);
}

// ============================================================================ validaciones (HU-02)
const DOC_REGLAS = {
  DNI: { re: /^\d{8}$/, msg: 'El DNI debe tener exactamente 8 dígitos.' },
  CE: { re: /^[A-Za-z0-9]{9,12}$/, msg: 'El CE debe tener entre 9 y 12 caracteres alfanuméricos.' },
  Pasaporte: { re: /^[A-Za-z0-9]{6,12}$/, msg: 'El pasaporte debe tener entre 6 y 12 caracteres alfanuméricos.' },
  RUC: { re: /^(10|15|17|20)\d{9}$/, msg: 'El RUC debe tener 11 dígitos y comenzar con 10, 15, 17 o 20.' }
};
const RE_DIRECCION = /^[^<>]{3,150}$/;
const RE_NOMBRE = /^[\p{L}][\p{L}' .-]{1,79}$/u;
const RE_CORREO = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const RE_TELEFONO = /^\+?[\d\s()-]{7,15}$/;

function validarDocumento(tipo, numero) {
  if (!TIPOS_DOC.includes(tipo)) return 'Tipo de documento no válido.';
  const n = String(numero ?? '').trim();
  if (!n) return 'Ingrese el número de documento.';
  if (!DOC_REGLAS[tipo].re.test(n)) return DOC_REGLAS[tipo].msg;
  return null;
}

function validarCliente(body) {
  const b = body && typeof body === 'object' ? body : {};
  const errores = {};
  const tipo = String(b.tipo_documento ?? '').trim();
  const numero = String(b.numero_documento ?? '').trim();
  const nombres = String(b.nombres ?? '').trim().replace(/\s+/g, ' ');
  const apellidos = String(b.apellidos ?? '').trim().replace(/\s+/g, ' ');
  const fecha = String(b.fecha_nacimiento ?? '').trim();
  const correo = String(b.correo ?? '').trim();
  const telefono = String(b.telefono ?? '').trim();
  const direccion = String(b.direccion ?? '').trim().replace(/\s+/g, ' ');
  const preferencia_juego = String(b.preferencia_juego ?? '').trim();
  const preferencia_gastronomia = String(b.preferencia_gastronomia ?? '').trim();

  const errDoc = validarDocumento(tipo, numero);
  if (errDoc) errores.numero_documento = errDoc;
  if (!RE_NOMBRE.test(nombres)) errores.nombres = 'Ingrese los nombres (solo letras, mínimo 2 caracteres).';
  if (!RE_NOMBRE.test(apellidos)) errores.apellidos = 'Ingrese los apellidos (solo letras, mínimo 2 caracteres).';
  if (!fechaValida(fecha)) errores.fecha_nacimiento = 'Ingrese una fecha de nacimiento válida.';
  else if (fecha > hoy() || fecha < '1900-01-01') errores.fecha_nacimiento = 'La fecha de nacimiento no es coherente.';
  if (correo && (!RE_CORREO.test(correo) || correo.length > 100)) errores.correo = 'El correo electrónico no es válido.';
  if (telefono && !RE_TELEFONO.test(telefono)) errores.telefono = 'El teléfono no es válido.';
  if (direccion && !RE_DIRECCION.test(direccion)) errores.direccion = 'La dirección debe tener entre 3 y 150 caracteres y no puede contener < ni >.';
  if (preferencia_juego && !PREF_JUEGO.includes(preferencia_juego)) errores.preferencia_juego = 'Seleccione una preferencia de juego válida.';
  if (preferencia_gastronomia && !PREF_GASTRONOMIA.includes(preferencia_gastronomia)) errores.preferencia_gastronomia = 'Seleccione una preferencia de gastronomía válida.';
  if (!(b.consentimiento_optin === true || b.consentimiento_optin === 1 || b.consentimiento_optin === 'true')) {
    errores.consentimiento_optin = 'Debe marcar la casilla de autorización de datos del cliente para continuar.';
  }
  return {
    errores,
    datos: { tipo_documento: tipo, numero_documento: numero, nombres, apellidos, fecha_nacimiento: fecha, correo, telefono, direccion, preferencia_juego, preferencia_gastronomia }
  };
}

// ============================================================================ clientes
const FROM_CLIENTE = `FROM cliente c
  JOIN tipo_documento t ON t.id_tipo_documento = c.id_tipo_documento
  JOIN nivel_membresia n ON n.id_nivel = c.id_nivel
  JOIN segmento s ON s.id_segmento = c.id_segmento`;
// Versión completa (descifra datos de contacto) y ligera (sin columnas cifradas)
const SELECT_CLIENTE = `SELECT c.id_cliente, c.numero_documento, c.nombres, c.apellidos, c.fecha_nacimiento, c.correo, c.telefono, c.direccion,
  c.preferencia_juego, c.preferencia_gastronomia, c.saldo_disponible, c.estado_visita, c.origen_registro, c.consentimiento_optin,
  c.fecha_consentimiento, c.fecha_alta, t.nombre AS tipo_documento, n.nombre AS nivel, s.nombre AS segmento ${FROM_CLIENTE}`;
const SELECT_CLIENTE_LIGERO = `SELECT c.id_cliente, c.numero_documento, c.nombres, c.apellidos, c.preferencia_juego, c.preferencia_gastronomia,
  t.nombre AS tipo_documento, n.nombre AS nivel, s.nombre AS segmento ${FROM_CLIENTE}`;

/** Convierte una fila de la base en el objeto del dominio, descifrando las columnas protegidas */
function filaCliente(r) {
  if (!r) return undefined;
  return {
    id_cliente: r.id_cliente,
    tipo_documento: r.tipo_documento,
    numero_documento: r.numero_documento,
    nombres: r.nombres,
    apellidos: r.apellidos,
    fecha_nacimiento: r.fecha_nacimiento,
    correo: cripto.descifrar(r.correo),
    telefono: cripto.descifrar(r.telefono),
    direccion: cripto.descifrar(r.direccion),
    preferencia_juego: r.preferencia_juego || '',
    preferencia_gastronomia: r.preferencia_gastronomia || '',
    nivel: r.nivel,
    segmento: r.segmento,
    saldo_disponible: Number(cripto.descifrar(r.saldo_disponible) || 0),
    estado_visita: r.estado_visita || 'Sin visitas',
    origen_registro: r.origen_registro,
    consentimiento_optin: Number(r.consentimiento_optin),
    fecha_consentimiento: r.fecha_consentimiento,
    fecha_alta: r.fecha_alta
  };
}

const clientePorId = id => filaCliente(db.get(`${SELECT_CLIENTE} WHERE c.id_cliente = ?`, Number(id)));

function estadisticasCliente(id_cliente, hasta = hoy(), dias = 30) {
  const desde = sumarDias(hasta, -(dias - 1));
  const r = db.get('SELECT COUNT(*) AS visitas, COALESCE(SUM(monto), 0) AS gasto FROM visita WHERE id_cliente = ? AND fecha >= ? AND fecha <= ?', id_cliente, desde, hasta);
  const u = db.get('SELECT MAX(fecha) AS ultima FROM visita WHERE id_cliente = ?', id_cliente);
  return { visitas: Number(r.visitas), gasto: redondear(Number(r.gasto), 2), ultima: u.ultima || null };
}

function serializarCliente(c, finanzas) {
  const est = estadisticasCliente(c.id_cliente);
  const out = {
    id_cliente: c.id_cliente,
    tipo_documento: c.tipo_documento,
    numero_documento: c.numero_documento,
    nombres: c.nombres,
    apellidos: c.apellidos,
    fecha_nacimiento: c.fecha_nacimiento,
    correo: c.correo,
    telefono: c.telefono,
    direccion: c.direccion || '',
    preferencia_juego: c.preferencia_juego || '',
    preferencia_gastronomia: c.preferencia_gastronomia || '',
    nivel: c.nivel,
    segmento: c.segmento,
    origen_registro: c.origen_registro,
    consentimiento_optin: c.consentimiento_optin,
    fecha_consentimiento: c.fecha_consentimiento,
    fecha_alta: c.fecha_alta,
    estado_visita: c.estado_visita || 'Sin visitas',
    visitas_mes: est.visitas,
    ultima_visita: est.ultima
  };
  if (finanzas) {
    out.saldo_disponible = c.saldo_disponible;
    out.gasto_mes = est.gasto;
  }
  return out;
}

const nombreCompleto = c => `${c.nombres} ${c.apellidos}`;

function buscarPorDocumento(tipo, numero) {
  const n = String(numero).trim();
  return tipo
    ? filaCliente(db.get(`${SELECT_CLIENTE} WHERE lower(c.numero_documento) = lower(?) AND t.nombre = ?`, n, tipo))
    : filaCliente(db.get(`${SELECT_CLIENTE} WHERE lower(c.numero_documento) = lower(?) ORDER BY c.id_cliente LIMIT 1`, n));
}

function sugerencias(q) {
  const t = normalizar(q);
  if (t.length < 3) return [];
  return db.all(`${SELECT_CLIENTE_LIGERO}
      WHERE substr(lower(c.numero_documento), 1, ?) = ? OR instr(normalizar(c.nombres || ' ' || c.apellidos), ?) > 0
      ORDER BY c.id_cliente LIMIT 6`, t.length, t, t)
    .map(c => ({ id_cliente: c.id_cliente, tipo_documento: c.tipo_documento, numero_documento: c.numero_documento, nombre: nombreCompleto(c), nivel: c.nivel }));
}

function listarClientes({ texto, origen, nivel } = {}, finanzas = false) {
  const t = normalizar(texto);
  const filas = db.all(`${SELECT_CLIENTE}
      WHERE (? = '' OR ? = 'Todos' OR c.origen_registro = ?)
        AND (? = '' OR ? = 'Todos' OR n.nombre = ?)
        AND (? = '' OR instr(normalizar(c.nombres || ' ' || c.apellidos || ' ' || c.numero_documento), ?) > 0)
      ORDER BY c.id_cliente`,
    origen || '', origen || '', origen || '', nivel || '', nivel || '', nivel || '', t, t);
  return filas.map(f => serializarCliente(filaCliente(f), finanzas));
}

/** HU-02 / HU-07: alta única con anti-duplicidad (documento), control de homónimos y opt-in (Ley N.° 29733) */
function registrarCliente(body, { origen, actor, sede, confirmarHomonimo = false }) {
  const { errores, datos } = validarCliente(body);
  if (Object.keys(errores).length) {
    const primero = errores.consentimiento_optin && Object.keys(errores).length === 1
      ? errores.consentimiento_optin : 'Revise los datos del formulario.';
    return { status: 400, body: { error: primero, campos: errores } };
  }

  const dup = buscarPorDocumento(datos.tipo_documento, datos.numero_documento);
  if (dup) {
    registrarBitacora(actor, `Intento de registro duplicado bloqueado: ${datos.tipo_documento} ${datos.numero_documento}`, dup.id_cliente);
    return {
      status: 409,
      body: {
        error: `Registro existente: el ${datos.tipo_documento} ${datos.numero_documento} ya pertenece a ${nombreCompleto(dup)} (ID: ${dup.id_cliente}).`,
        existente: { id_cliente: dup.id_cliente, nombre: nombreCompleto(dup), tipo_documento: dup.tipo_documento, numero_documento: dup.numero_documento }
      }
    };
  }

  const homonimo = filaCliente(db.get(`${SELECT_CLIENTE}
      WHERE normalizar(c.nombres) = ? AND normalizar(c.apellidos) = ? AND c.fecha_nacimiento = ? ORDER BY c.id_cliente LIMIT 1`,
    normalizar(datos.nombres), normalizar(datos.apellidos), datos.fecha_nacimiento));
  if (homonimo && !confirmarHomonimo) {
    return {
      status: 422,
      body: {
        alerta_homonimo: true,
        mensaje: `Posible homónimo: ${nombreCompleto(homonimo)}, nacido el ${homonimo.fecha_nacimiento}, ya existe con ${homonimo.tipo_documento} ${homonimo.numero_documento}. ¿Es otra persona?`,
        existente: { id_cliente: homonimo.id_cliente, nombre: nombreCompleto(homonimo), tipo_documento: homonimo.tipo_documento, numero_documento: homonimo.numero_documento }
      }
    };
  }

  // Alta y primera visita en una sola transacción: o se guardan las dos cosas o ninguna
  const conVisita = origen === 'Caja' && !!sede;
  const id = db.tx(() => {
    const r = db.run(`INSERT INTO cliente (id_tipo_documento, numero_documento, nombres, apellidos, fecha_nacimiento, correo, telefono, direccion,
        preferencia_juego, preferencia_gastronomia, id_nivel, id_segmento, saldo_disponible, estado_visita, origen_registro,
        consentimiento_optin, fecha_consentimiento, fecha_alta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ID_TIPO[datos.tipo_documento], datos.numero_documento, datos.nombres, datos.apellidos, datos.fecha_nacimiento,
      cripto.cifrar(datos.correo), cripto.cifrar(datos.telefono), cripto.cifrar(datos.direccion),
      datos.preferencia_juego || null, datos.preferencia_gastronomia || null, ID_NIVEL['Estándar'], ID_SEGMENTO.Nuevo,
      cripto.cifrar('0'), conVisita ? 'Activo' : 'Sin visitas', origen, 1, hoy(), hoy());
    // Un alta en recepción implica una primera visita en la sede de quien registra
    if (conVisita) db.run('INSERT INTO visita (id_cliente, id_sede, fecha, area_visitada, monto) VALUES (?, ?, ?, ?, ?)', r.id, sede, hoy(), 'Recepción', 0);
    return r.id;
  });
  const nuevo = clientePorId(id);
  registrarBitacora(actor, `Registro único creado: ${nombreCompleto(nuevo)} (${nuevo.tipo_documento} ${nuevo.numero_documento}) - Origen: ${origen}`, nuevo.id_cliente);
  return { status: 201, body: { mensaje: 'Cliente registrado exitosamente en el repositorio central.', cliente: nuevo } };
}

/** Posibles duplicados activos: registros adicionales dentro de un mismo grupo (nombre + apellidos + fecha de nacimiento) */
function detectarDuplicados() {
  const total = Number(db.get('SELECT COUNT(*) AS n FROM cliente').n);
  const detectados = Number(db.get(`SELECT COALESCE(SUM(n - 1), 0) AS d FROM (
      SELECT COUNT(*) AS n FROM cliente GROUP BY normalizar(nombres), normalizar(apellidos), fecha_nacimiento HAVING COUNT(*) > 1)`).d);
  return { detectados, total, tasa_pct: total ? redondear((detectados / total) * 100, 1) : 0 };
}

// ============================================================================ segmentación (HU-03)
function obtenerReglas() {
  const m = Object.fromEntries(db.all("SELECT clave, valor FROM configuracion WHERE clave LIKE 'seg_%'").map(r => [r.clave, Number(r.valor)]));
  return { vip_visitas: m.seg_vip_visitas ?? 6, vip_gasto: m.seg_vip_gasto ?? 2000, frecuente_visitas: m.seg_frecuente_visitas ?? 2 };
}

function guardarReglas({ vip_visitas, vip_gasto, frecuente_visitas }) {
  db.tx(() => {
    for (const [clave, valor] of [['seg_vip_visitas', vip_visitas], ['seg_vip_gasto', vip_gasto], ['seg_frecuente_visitas', frecuente_visitas]]) {
      db.run('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', clave, String(valor));
    }
  });
  return obtenerReglas();
}

function calcularSegmento(visitas, gasto, reglas = obtenerReglas()) {
  if (visitas > reglas.vip_visitas || gasto > reglas.vip_gasto) return 'VIP';
  if (visitas >= reglas.frecuente_visitas) return 'Frecuente';
  return 'Nuevo';
}

function cierreDiario(actor = 'Sistema') {
  const reglas = obtenerReglas();
  const clientes = db.all(`${SELECT_CLIENTE_LIGERO} ORDER BY c.id_cliente`);
  const cambios = [];
  db.tx(() => {
    for (const c of clientes) {
      const est = estadisticasCliente(c.id_cliente);
      const nuevo = calcularSegmento(est.visitas, est.gasto, reglas);
      if (nuevo !== c.segmento) {
        db.run('UPDATE cliente SET id_segmento = ? WHERE id_cliente = ?', ID_SEGMENTO[nuevo], c.id_cliente);
        cambios.push({ id_cliente: c.id_cliente, nombre: nombreCompleto(c), de: c.segmento, a: nuevo });
      }
    }
  });
  registrarBitacora(actor, `Cierre diario de segmentación: ${cambios.length} cliente(s) reclasificado(s) de ${clientes.length}`);
  return { total: clientes.length, reclasificados: cambios.length, cambios, ejecutado: new Date().toISOString() };
}

function segmentacion({ segmento, sede, texto, preferencia }) {
  const t = normalizar(texto);
  const reglas = obtenerReglas();
  const desde30 = sumarDias(hoy(), -29);
  const filas = [];
  for (const c of db.all(`${SELECT_CLIENTE_LIGERO} ORDER BY c.id_cliente`)) {
    const est = estadisticasCliente(c.id_cliente);
    const p = db.get(`SELECT id_sede FROM visita WHERE id_cliente = ? AND fecha >= ? GROUP BY id_sede ORDER BY COUNT(*) DESC, id_sede LIMIT 1`, c.id_cliente, desde30);
    const sedePrincipal = p ? SEDES[p.id_sede - 1] : null;
    if (segmento && segmento !== 'Todos' && c.segmento !== segmento) continue;
    if (sede && sede !== 'Todas' && sedePrincipal !== sede) continue;
    if (t && !normalizar(nombreCompleto(c) + ' ' + c.numero_documento).includes(t)) continue;
    if (preferencia && preferencia !== 'Todas' && c.preferencia_juego !== preferencia) continue;
    filas.push({
      preferencia_juego: c.preferencia_juego || '',
      preferencia_gastronomia: c.preferencia_gastronomia || '',
      id_cliente: c.id_cliente, tipo_documento: c.tipo_documento, numero_documento: c.numero_documento,
      nombre: nombreCompleto(c), nivel: c.nivel, segmento: c.segmento,
      segmento_sugerido: calcularSegmento(est.visitas, est.gasto, reglas),
      visitas_mes: est.visitas, gasto_mes: est.gasto, ultima_visita: est.ultima, sede_principal: sedePrincipal
    });
  }
  filas.sort((a, b) => b.gasto_mes - a.gasto_mes);
  const resumen = { Nuevo: 0, Frecuente: 0, VIP: 0 };
  for (const r of db.all('SELECT s.nombre AS segmento, COUNT(*) AS n FROM cliente c JOIN segmento s ON s.id_segmento = c.id_segmento GROUP BY s.nombre')) resumen[r.segmento] = Number(r.n);
  return { reglas, resumen, total_filtrado: filas.length, clientes: filas };
}

// ============================================================================ promociones (HU-04 / HU-11)
const SELECT_PROMO = `SELECT p.id_promocion, p.nombre, p.fecha_inicio, p.fecha_fin,
  (SELECT COALESCE(SUM(pe.emitidos), 0) FROM promocion_emision pe WHERE pe.id_promocion = p.id_promocion) AS emitidos,
  s.nombre AS segmento,
  COALESCE(se.nombre, 'Todas') AS sede,
  (SELECT COUNT(*) FROM canje_promocion cp WHERE cp.id_promocion = p.id_promocion) AS canjes
  FROM promocion p JOIN segmento s ON s.id_segmento = p.id_segmento LEFT JOIN sede se ON se.id_sede = p.id_sede`;

function estadoPromocion(p, ref = hoy()) {
  if (ref < p.fecha_inicio) return 'Programada';
  if (ref > p.fecha_fin) return 'Vencida';
  return 'Vigente';
}

function serializarPromocion(p) {
  const canjes = Number(p.canjes);
  return {
    id_promocion: p.id_promocion, nombre: p.nombre, segmento: p.segmento, sede: p.sede,
    fecha_inicio: p.fecha_inicio, fecha_fin: p.fecha_fin, estado: estadoPromocion(p),
    emitidos: p.emitidos, canjes, tasa_pct: p.emitidos ? redondear((canjes / p.emitidos) * 100, 1) : 0
  };
}

const listarPromociones = () => db.all(`${SELECT_PROMO} ORDER BY p.id_promocion`).map(serializarPromocion);

function crearPromocion(body, actor) {
  const b = body && typeof body === 'object' ? body : {};
  const errores = {};
  const nombre = String(b.nombre ?? '').trim();
  const segmento = String(b.segmento ?? '').trim();
  const sede = String(b.sede ?? '').trim();
  const emitidos = Number(b.emitidos ?? 100);
  if (nombre.length < 3 || nombre.length > 100) errores.nombre = 'El nombre debe tener entre 3 y 100 caracteres.';
  if (!SEGMENTOS.includes(segmento)) errores.segmento = 'Seleccione un segmento válido.';
  if (sede !== 'Todas' && !SEDES.includes(sede)) errores.sede = 'Seleccione una sede válida.';
  if (!fechaValida(b.fecha_inicio)) errores.fecha_inicio = 'Fecha de inicio no válida.';
  if (!fechaValida(b.fecha_fin)) errores.fecha_fin = 'Fecha de fin no válida.';
  if (!errores.fecha_inicio && !errores.fecha_fin && b.fecha_fin < b.fecha_inicio) {
    errores.fecha_fin = 'La fecha de fin no puede ser menor a la fecha de inicio.';
  }
  if (!Number.isInteger(emitidos) || emitidos < 1 || emitidos > 100000) errores.emitidos = 'Los cupones a emitir deben ser un entero entre 1 y 100000.';
  if (Object.keys(errores).length) {
    return { status: 400, body: { error: Object.values(errores)[0], campos: errores } };
  }
  const sedes = sede === 'Todas' ? SEDES : [sede];
  const id = db.tx(() => {
    // El total de cupones emitidos NO se guarda: se calcula sumando promocion_emision (así no puede quedar inconsistente)
    const r = db.run('INSERT INTO promocion (id_segmento, id_sede, nombre, fecha_inicio, fecha_fin) VALUES (?, ?, ?, ?, ?)',
      ID_SEGMENTO[segmento], sede === 'Todas' ? null : idSede(sede), nombre, b.fecha_inicio, b.fecha_fin);
    sedes.forEach((s, i) => {
      db.run('INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (?, ?, ?)',
        r.id, idSede(s), Math.floor(emitidos / sedes.length) + (i < emitidos % sedes.length ? 1 : 0));
    });
    return r.id;
  });
  registrarBitacora(actor, `Nueva campaña creada: ${nombre} (${segmento}, ${sede})`);
  return { status: 201, body: serializarPromocion(db.get(`${SELECT_PROMO} WHERE p.id_promocion = ?`, id)) };
}

/** HU-04: el validador de caja rechaza por vigencia o sede y registra el intento */
function validarCupon({ id_promocion, sede_actual, numero_documento, tipo_documento }, actor) {
  const promo = db.get(`${SELECT_PROMO} WHERE p.id_promocion = ?`, Number(id_promocion));
  if (!promo) return { status: 404, body: { valido: false, mensaje: 'Promoción no encontrada.' } };
  if (!SEDES.includes(sede_actual)) return { status: 400, body: { valido: false, mensaje: 'Seleccione la sede de caja.' } };

  const rechazo = motivo => {
    registrarBitacora(actor, `Intento de canje RECHAZADO (${promo.nombre} en ${sede_actual}): ${motivo}`);
    return { status: 200, body: { valido: false, mensaje: `RECHAZADO EN CAJA: ${motivo}` } };
  };
  const hoyISO = hoy();
  const dmy = iso => iso.split('-').reverse().join('/');
  if (hoyISO > promo.fecha_fin) return rechazo(`la promoción "${promo.nombre}" venció el ${dmy(promo.fecha_fin)}.`);
  if (hoyISO < promo.fecha_inicio) return rechazo(`la promoción "${promo.nombre}" inicia el ${dmy(promo.fecha_inicio)}.`);
  if (promo.sede !== 'Todas' && promo.sede !== sede_actual) return rechazo(`promoción válida solo en ${promo.sede}.`);

  let cliente = null;
  if (numero_documento) {
    cliente = buscarPorDocumento(tipo_documento, numero_documento);
    if (!cliente) return rechazo('el cliente no está registrado en el padrón.');
    if (cliente.segmento !== promo.segmento) return rechazo(`la promoción está dirigida al segmento ${promo.segmento} y el cliente es ${cliente.segmento}.`);
  }
  db.run('INSERT INTO canje_promocion (id_cliente, id_promocion, id_sede, fecha) VALUES (?, ?, ?, ?)',
    cliente ? cliente.id_cliente : null, promo.id_promocion, idSede(sede_actual), hoyISO);
  registrarBitacora(actor, `Canje válido aplicado: ${promo.nombre} en ${sede_actual}`, cliente ? cliente.id_cliente : null);
  return { status: 200, body: { valido: true, mensaje: `CUPÓN VÁLIDO: descuento "${promo.nombre}" aplicado correctamente.` } };
}

/** HU-11: tasa de canje = cupones canjeados / emitidos, desglosada por sede y segmento */
function reporteCanje() {
  const porSegmento = {};
  SEGMENTOS.forEach(s => { porSegmento[s] = { segmento: s, emitidos: 0, canjes: 0 }; });
  const promociones = db.all(`${SELECT_PROMO} ORDER BY p.id_promocion`).map(p => {
    const por_sede = db.all(`SELECT se.nombre AS sede, pe.emitidos AS emitidos,
        (SELECT COUNT(*) FROM canje_promocion cp WHERE cp.id_promocion = pe.id_promocion AND cp.id_sede = pe.id_sede) AS canjes
        FROM promocion_emision pe JOIN sede se ON se.id_sede = pe.id_sede WHERE pe.id_promocion = ? ORDER BY pe.id_sede`, p.id_promocion)
      .map(r => ({ sede: r.sede, emitidos: Number(r.emitidos), canjes: Number(r.canjes), tasa_pct: r.emitidos ? redondear((Number(r.canjes) / r.emitidos) * 100, 1) : 0 }));
    const canjes = Number(p.canjes);
    porSegmento[p.segmento].emitidos += p.emitidos;
    porSegmento[p.segmento].canjes += canjes;
    return {
      id_promocion: p.id_promocion, nombre: p.nombre, segmento: p.segmento, estado: estadoPromocion(p),
      emitidos: p.emitidos, canjes, tasa_pct: p.emitidos ? redondear((canjes / p.emitidos) * 100, 1) : 0,
      por_sede
    };
  });
  const por_segmento = Object.values(porSegmento).map(s => ({ ...s, tasa_pct: s.emitidos ? redondear((s.canjes / s.emitidos) * 100, 1) : 0 }));
  return { promociones, por_segmento };
}

// ============================================================================ incidencias (HU-05 / HU-06)
const SLA_AMBAR_H = 12;
const SLA_ROJO_H = 24;

const SELECT_INC = `SELECT i.id_incidencia, i.id_cliente, i.categoria, i.urgencia, i.estado, i.descripcion, i.fecha_registro,
  i.fecha_ultimo_cambio, i.fecha_respuesta, c.nombres || ' ' || c.apellidos AS cliente_nombre, c.numero_documento AS cliente_documento,
  td.nombre AS cliente_tipo_documento, se.nombre AS sede, u.nombre AS usuario
  FROM incidencia i JOIN cliente c ON c.id_cliente = i.id_cliente JOIN tipo_documento td ON td.id_tipo_documento = c.id_tipo_documento
  JOIN sede se ON se.id_sede = i.id_sede JOIN usuario u ON u.id_usuario = i.id_usuario`;

/** Adjunta a cada incidencia su historial cronológico (una sola consulta para todas) */
function conHistorial(filas) {
  if (!filas.length) return [];
  const ids = filas.map(f => f.id_incidencia);
  const mapa = new Map();
  for (const h of db.all(`SELECT h.id_incidencia, h.fecha, h.estado, u.nombre AS usuario, h.nota
      FROM incidencia_historial h JOIN usuario u ON u.id_usuario = h.id_usuario
      WHERE h.id_incidencia IN (${ids.map(() => '?').join(',')}) ORDER BY h.id_historial`, ...ids)) {
    if (!mapa.has(h.id_incidencia)) mapa.set(h.id_incidencia, []);
    mapa.get(h.id_incidencia).push({ fecha: h.fecha, estado: h.estado, usuario: h.usuario, nota: h.nota });
  }
  return filas.map(f => ({ ...f, historial: mapa.get(f.id_incidencia) || [] }));
}

function serializarIncidencia(i) {
  const resuelta = i.estado === 'Resuelto';
  const horas = resuelta
    ? (new Date(i.fecha_respuesta) - new Date(i.fecha_registro)) / 3600e3
    : horasDesde(i.fecha_ultimo_cambio);
  let sla = 'resuelto';
  if (!resuelta) sla = horas > SLA_ROJO_H ? 'rojo' : horas >= SLA_AMBAR_H ? 'ambar' : 'verde';
  return {
    id_incidencia: i.id_incidencia,
    codigo: `INC-${String(i.id_incidencia).padStart(4, '0')}`,
    id_cliente: i.id_cliente, cliente_nombre: i.cliente_nombre, cliente_documento: i.cliente_documento,
    sede: i.sede, categoria: i.categoria, urgencia: i.urgencia, estado: i.estado, descripcion: i.descripcion,
    usuario: i.usuario, fecha_registro: i.fecha_registro, fecha_ultimo_cambio: i.fecha_ultimo_cambio,
    fecha_respuesta: i.fecha_respuesta || null,
    horas_transcurridas: redondear(horas, 1),
    sla,
    prioridad: sla === 'rojo' ? 'Crítica' : i.urgencia,
    historial: i.historial || []
  };
}

const incidenciaPorId = id => conHistorial([db.get(`${SELECT_INC} WHERE i.id_incidencia = ?`, Number(id))].filter(Boolean))[0];

function listarIncidencias({ estado, texto }) {
  const t = normalizar(texto);
  const orden = { rojo: 0, ambar: 1, verde: 2, resuelto: 3 };
  const filas = db.all(`${SELECT_INC} WHERE (? = '' OR ? = 'Todos' OR i.estado = ?)`, estado || '', estado || '', estado || '');
  return conHistorial(filas)
    .map(serializarIncidencia)
    .filter(i => !t || normalizar(`${i.cliente_nombre} ${i.cliente_documento} ${i.codigo}`).includes(t))
    .sort((a, b) => orden[a.sla] - orden[b.sla] || new Date(b.fecha_registro) - new Date(a.fecha_registro));
}

function resumenSLA() {
  const filas = db.all(`SELECT estado, fecha_registro, fecha_ultimo_cambio, fecha_respuesta FROM incidencia`);
  const r = { rojo: 0, ambar: 0, verde: 0, resuelto: 0, total: filas.length };
  filas.forEach(f => { r[serializarIncidencia(f).sla]++; });
  return r;
}

/** `usuario` = { id, nombre } de quien registra (sale del token de sesión) */
function crearIncidencia(body, actor, usuario) {
  const b = body && typeof body === 'object' ? body : {};
  const errores = {};
  const tipo = String(b.tipo_documento ?? '').trim() || null;
  const numero = String(b.numero_documento ?? '').trim();
  const descripcion = String(b.descripcion ?? '').trim();
  if (!numero) errores.numero_documento = 'Ingrese el documento del cliente.';
  if (!SEDES.includes(b.sede)) errores.sede = 'Seleccione una sede válida.';
  if (!CATEGORIAS.includes(b.categoria)) errores.categoria = 'Seleccione una categoría válida.';
  if (!URGENCIAS.includes(b.urgencia)) errores.urgencia = 'Seleccione la urgencia.';
  if (descripcion.length < 5 || descripcion.length > 300) errores.descripcion = 'El detalle debe tener entre 5 y 300 caracteres.';
  if (Object.keys(errores).length) return { status: 400, body: { error: Object.values(errores)[0], campos: errores } };

  const cliente = buscarPorDocumento(tipo, numero);
  if (!cliente) return { status: 404, body: { error: 'No existe un cliente registrado con ese número de documento.', campos: { numero_documento: 'Cliente no registrado.' } } };

  const ahora = new Date().toISOString();
  const id = db.tx(() => {
    const r = db.run(`INSERT INTO incidencia (id_cliente, id_sede, id_usuario, categoria, urgencia, estado, descripcion, fecha_registro, fecha_ultimo_cambio)
        VALUES (?, ?, ?, ?, ?, 'Pendiente', ?, ?, ?)`, cliente.id_cliente, idSede(b.sede), usuario.id, b.categoria, b.urgencia, descripcion, ahora, ahora);
    db.run('INSERT INTO incidencia_historial (id_incidencia, fecha, estado, id_usuario, nota) VALUES (?, ?, ?, ?, ?)', r.id, ahora, 'Pendiente', usuario.id, 'Ticket registrado');
    return r.id;
  });
  registrarBitacora(actor, `Incidencia INC-${String(id).padStart(4, '0')} creada para ${nombreCompleto(cliente)}`, cliente.id_cliente);
  return { status: 201, body: serializarIncidencia(incidenciaPorId(id)) };
}

/** `usuario` = { id, nombre } de quien cambia el estado (sale del token de sesión) */
function cambiarEstadoIncidencia(id, estado, actor, usuario) {
  const inc = db.get('SELECT id_incidencia, id_cliente, estado FROM incidencia WHERE id_incidencia = ?', Number(id));
  if (!inc) return { status: 404, body: { error: 'Incidencia no encontrada.' } };
  if (!ESTADOS_INC.includes(estado) || estado === 'Pendiente') return { status: 400, body: { error: 'Estado no válido. Use "En Proceso" o "Resuelto".' } };
  if (inc.estado === 'Resuelto') return { status: 409, body: { error: 'La incidencia ya está resuelta.' } };
  if (inc.estado === estado) return { status: 409, body: { error: `La incidencia ya está "${estado}".` } };
  const ahora = new Date().toISOString();
  db.tx(() => {
    db.run('UPDATE incidencia SET estado = ?, fecha_ultimo_cambio = ?, fecha_respuesta = CASE WHEN ? = \'Resuelto\' THEN ? ELSE fecha_respuesta END WHERE id_incidencia = ?',
      estado, ahora, estado, ahora, inc.id_incidencia);
    db.run('INSERT INTO incidencia_historial (id_incidencia, fecha, estado, id_usuario, nota) VALUES (?, ?, ?, ?, ?)',
      inc.id_incidencia, ahora, estado, usuario.id, estado === 'Resuelto' ? 'Incidencia resuelta' : 'Atención iniciada');
  });
  registrarBitacora(actor, `Incidencia INC-${String(inc.id_incidencia).padStart(4, '0')} marcada como ${estado}`, inc.id_cliente);
  return { status: 200, body: serializarIncidencia(incidenciaPorId(inc.id_incidencia)) };
}

/**
 * Consulta PÚBLICA del estado de un reclamo (portal de clientes).
 * Exige código + documento del titular y devuelve solo lo mínimo (sin nombre ni detalle del reclamo).
 */
function consultarReclamoPublico(codigo, tipo, numero) {
  const m = /^INC-(\d+)$/.exec(String(codigo ?? '').trim().toUpperCase());
  if (!m) return null;
  const inc = db.get(`${SELECT_INC} WHERE i.id_incidencia = ?`, Number(m[1]));
  if (!inc || inc.cliente_tipo_documento !== String(tipo ?? '').trim()
      || inc.cliente_documento.toLowerCase() !== String(numero ?? '').trim().toLowerCase()) return null;
  const s = serializarIncidencia(inc);
  const mensajes = {
    'Pendiente': 'Recibimos tu reclamo y está en la cola de atención.',
    'En Proceso': 'Un asesor ya está atendiendo tu reclamo.',
    'Resuelto': 'Tu reclamo fue resuelto. Gracias por tu paciencia.'
  };
  registrarBitacora('Portal_Web', `Consulta pública del reclamo ${s.codigo}`, inc.id_cliente);
  return { codigo: s.codigo, categoria: s.categoria, sede: s.sede, estado: s.estado, fecha_registro: s.fecha_registro, ultima_actualizacion: s.fecha_ultimo_cambio, mensaje: mensajes[s.estado] };
}

// ============================================================================ ficha 360° (UI-07)
function fichaCliente(id, finanzas) {
  const c = clientePorId(id);
  if (!c) return null;
  const est = estadisticasCliente(c.id_cliente);
  const visitas = db.all(`SELECT v.fecha, se.nombre AS sede, v.area_visitada, v.monto FROM visita v JOIN sede se ON se.id_sede = v.id_sede
      WHERE v.id_cliente = ? ORDER BY v.fecha DESC, v.id_visita DESC LIMIT 15`, c.id_cliente)
    .map(v => {
      const o = { fecha: v.fecha, sede: v.sede, area_visitada: v.area_visitada };
      if (finanzas) o.monto = v.monto;
      return o;
    });
  const incidencias = conHistorial(db.all(`${SELECT_INC} WHERE i.id_cliente = ? ORDER BY i.fecha_registro`, c.id_cliente)).map(serializarIncidencia);
  return {
    cliente: serializarCliente(c, finanzas),
    resumen: { visitas_30d: est.visitas, ultima_visita: est.ultima, ...(finanzas ? { gasto_30d: est.gasto } : {}) },
    visitas,
    incidencias,
    canjes: db.all(`SELECT p.nombre AS promocion, se.nombre AS sede, cp.fecha FROM canje_promocion cp
        JOIN promocion p ON p.id_promocion = cp.id_promocion JOIN sede se ON se.id_sede = cp.id_sede
        WHERE cp.id_cliente = ? ORDER BY cp.fecha, cp.id_canje`, c.id_cliente),
    tareas: db.all('SELECT tipo, estado, fecha_ejecucion, detalle FROM tarea_automatica WHERE id_cliente = ? ORDER BY id_tarea DESC', c.id_cliente)
  };
}

// ============================================================================ KPIs, ranking (HU-10 / HU-12)
function kpis(rango) {
  const t0 = process.hrtime.bigint();
  const idS = rango.sede && rango.sede !== 'Todas' ? idSede(rango.sede) : null;
  const filtro = idS ? ' AND id_sede = ?' : '';
  const params = idS ? [rango.desde, rango.hasta, idS] : [rango.desde, rango.hasta];

  const porDia = new Map();
  const dias = diasEntre(rango.desde, rango.hasta) + 1;
  for (let i = 0; i < dias; i++) porDia.set(sumarDias(rango.desde, i), 0);
  let visitasTotal = 0;
  for (const r of db.all(`SELECT fecha, COUNT(*) AS n FROM visita WHERE fecha >= ? AND fecha <= ?${filtro} GROUP BY fecha`, ...params)) {
    porDia.set(r.fecha, Number(r.n));
    visitasTotal += Number(r.n);
  }
  const porSede = new Map(SEDES.map(s => [s, { sede: s, ingresos: 0, visitas: 0 }]));
  for (const r of db.all(`SELECT id_sede, COUNT(*) AS visitas, COALESCE(SUM(monto), 0) AS ingresos FROM visita WHERE fecha >= ? AND fecha <= ?${filtro} GROUP BY id_sede`, ...params)) {
    const s = porSede.get(SEDES[r.id_sede - 1]);
    s.visitas = Number(r.visitas); s.ingresos = Number(r.ingresos);
  }
  const activos = Number(db.get(`SELECT COUNT(DISTINCT id_cliente) AS n FROM visita WHERE fecha >= ? AND fecha <= ?${filtro}`, ...params).n);
  const segmentos = { Nuevo: 0, Frecuente: 0, VIP: 0 };
  for (const r of db.all('SELECT s.nombre AS segmento, COUNT(*) AS n FROM cliente c JOIN segmento s ON s.id_segmento = c.id_segmento GROUP BY s.nombre')) segmentos[r.segmento] = Number(r.n);
  const sla = resumenSLA();
  const dup = detectarDuplicados();
  const sedesSalida = [...porSede.values()]
    .filter(s => !rango.sede || rango.sede === 'Todas' || s.sede === rango.sede)
    .map(s => ({ ...s, ingresos: redondear(s.ingresos, 2) }));
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return {
    filtros: rango,
    clientes_activos: activos,
    total_clientes: dup.total,
    visitas_total: visitasTotal,
    ingresos_total: redondear(sedesSalida.reduce((a, s) => a + s.ingresos, 0), 2),
    clientes_vip: segmentos.VIP,
    segmentos,
    incidencias_criticas: sla.rojo,
    duplicados: dup,
    visitas_por_dia: [...porDia.entries()].map(([fecha, visitas]) => ({ fecha, visitas })),
    ingresos_por_sede: sedesSalida,
    calculado_en_ms: redondear(ms, 2),
    generado: new Date().toISOString()
  };
}

function topClientes({ desde, hasta, orden, limite = 10 }) {
  const ordenSql = orden === 'gasto' ? 'gasto DESC, visitas DESC' : 'visitas DESC, gasto DESC';
  const filas = db.all(`SELECT id_cliente, COUNT(*) AS visitas, COALESCE(SUM(monto), 0) AS gasto FROM visita
      WHERE fecha >= ? AND fecha <= ? GROUP BY id_cliente ORDER BY ${ordenSql}, id_cliente LIMIT ?`, desde, hasta, Number(limite));
  return filas.map(f => {
    const c = clientePorId(f.id_cliente);
    return { id_cliente: c.id_cliente, nombre: nombreCompleto(c), documento: `${c.tipo_documento} ${c.numero_documento}`, nivel: c.nivel, segmento: c.segmento, visitas: Number(f.visitas), gasto: redondear(Number(f.gasto), 2), saldo_disponible: c.saldo_disponible };
  });
}

// ============================================================================ automatización (HU-09)
function ejecutarAutomatizaciones(origen = 'Cron diario') {
  const d = new Date();
  const mmdd = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const anio = d.getFullYear();
  const ahora = d.toISOString();
  const resumen = { cumpleanos_enviados: 0, cumpleanos_omitidos_duplicado: 0, cumpleanos_sin_optin: 0, alertas_sla: 0, estados_actualizados: 0 };
  // La clave única `referencia` hace idempotente cada tarea: si ya existe, INSERT OR IGNORE no inserta nada
  const nueva = (tipo, id_cliente, estado, detalle, ref) =>
    db.run('INSERT OR IGNORE INTO tarea_automatica (id_cliente, tipo, estado, detalle, fecha_ejecucion, referencia) VALUES (?, ?, ?, ?, ?, ?)', id_cliente, tipo, estado, detalle, ahora, ref).changes > 0;

  db.tx(() => {
    // 1) Saludo de cumpleaños: un único envío por cliente y año, solo con opt-in
    for (const f of db.all(`${SELECT_CLIENTE} WHERE substr(c.fecha_nacimiento, 6) = ? ORDER BY c.id_cliente`, mmdd)) {
      const c = filaCliente(f);
      if (c.consentimiento_optin !== 1) { resumen.cumpleanos_sin_optin++; continue; }
      const creada = nueva('Saludo de cumpleaños', c.id_cliente, 'Enviado (simulado)', `Saludo para ${nombreCompleto(c)} vía ${c.correo || c.telefono || 'canal registrado'}`, `cumple:${c.id_cliente}:${anio}`);
      if (creada) resumen.cumpleanos_enviados++; else resumen.cumpleanos_omitidos_duplicado++;
    }
    // 2) Alerta a supervisores: reclamos > 24 h sin cambio de estado (una sola alerta por ticket)
    for (const i of db.all(`${SELECT_INC} WHERE i.estado <> 'Resuelto'`)) {
      const s = serializarIncidencia(i);
      if (s.sla === 'rojo' && nueva('Alerta SLA 24h', i.id_cliente, 'Alerta emitida', `${s.codigo} lleva ${s.horas_transcurridas} h sin atención (${i.sede})`, `sla:${i.id_incidencia}`)) {
        registrarBitacora('Sistema', `ALERTA SLA: ${s.codigo} supera 24 h sin atención`, i.id_cliente);
        resumen.alertas_sla++;
      }
    }
    // 3) Actualización del estado de visitas (Activo si tuvo visita en los últimos 30 días)
    for (const c of db.all('SELECT id_cliente, estado_visita FROM cliente')) {
      const est = estadisticasCliente(c.id_cliente);
      const nuevo = est.visitas > 0 ? 'Activo' : est.ultima ? 'Inactivo' : 'Sin visitas';
      if (nuevo !== c.estado_visita) {
        db.run('UPDATE cliente SET estado_visita = ? WHERE id_cliente = ?', nuevo, c.id_cliente);
        resumen.estados_actualizados++;
      }
    }
    nueva('Actualización de estado de visitas', null, 'Ejecutada', `${resumen.estados_actualizados} cliente(s) con estado actualizado`, `visitas:${ahora}`);
    db.run('DELETE FROM tarea_automatica WHERE id_tarea NOT IN (SELECT id_tarea FROM tarea_automatica ORDER BY id_tarea DESC LIMIT 300)');
    for (const [clave, valor] of [['auto_ultima_ejecucion', ahora], ['auto_origen', origen], ['auto_resumen', JSON.stringify(resumen)]]) {
      db.run('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', clave, valor);
    }
  });
  registrarBitacora('Sistema', `Automatización ejecutada (${origen}): ${resumen.cumpleanos_enviados} saludo(s), ${resumen.alertas_sla} alerta(s) SLA, ${resumen.estados_actualizados} estado(s) de visita`);
  return { ejecutado: ahora, origen, ...resumen };
}

function estadoAutomatizacion() {
  const m = Object.fromEntries(db.all("SELECT clave, valor FROM configuracion WHERE clave LIKE 'auto_%'").map(r => [r.clave, r.valor]));
  return { ultima_ejecucion: m.auto_ultima_ejecucion || null, origen: m.auto_origen || null, resumen: m.auto_resumen ? JSON.parse(m.auto_resumen) : null };
}

const listarTareas = (limite = 20) =>
  db.all('SELECT id_tarea, id_cliente, tipo, estado, detalle, fecha_ejecucion FROM tarea_automatica ORDER BY id_tarea DESC LIMIT ?', Number(limite));

// ============================================================================ integraciones (HU-08)
function listarApis() {
  return db.all('SELECT id_api AS id, nombre, tipo, estado, latencia_base FROM api_canal ORDER BY rowid').map(a => ({
    id: a.id, nombre: a.nombre, tipo: a.tipo, estado: a.estado,
    latencia_ms: a.estado === 'Conectado' && a.latencia_base ? a.latencia_base + Math.floor(Math.random() * 12) - 4 : null,
    detalle: a.estado === 'Conectado' ? (a.tipo === 'Batch' ? 'Última carga: depurada (nocturno)' : 'HTTPS 200 OK') : 'HTTP 503 Service Unavailable'
  }));
}

const canalDisponible = id => (db.get('SELECT estado FROM api_canal WHERE id_api = ?', id) || {}).estado === 'Conectado';

function cambiarEstadoApi(id, falla, actor) {
  const api = db.get('SELECT id_api AS id, nombre, estado FROM api_canal WHERE id_api = ?', id);
  if (!api) return null;
  const nuevo = falla ? 'Con falla' : 'Conectado';
  if (api.estado === nuevo) return api;
  db.tx(() => {
    db.run('UPDATE api_canal SET estado = ? WHERE id_api = ?', nuevo, id);
    if (falla) db.run('INSERT INTO error_api (fecha, api, mensaje) VALUES (?, ?, ?)', new Date().toISOString(), api.nombre, 'HTTP 503 - sin respuesta de la API. Se reintentará automáticamente.');
  });
  registrarBitacora(actor, falla ? `ERROR API: ${api.nombre} sin respuesta (log de error registrado)` : `API restablecida: ${api.nombre}`);
  return { id: api.id, nombre: api.nombre, estado: nuevo };
}

const listarErroresApi = (limite = 10) =>
  db.all('SELECT id_error AS id, fecha, api, mensaje FROM error_api ORDER BY id_error DESC LIMIT ?', Number(limite));

// ============================================================================ datos de ejemplo
/** Carga los catálogos y los datos de demostración (solo cuando la base está vacía) */
function sembrar() {
  const h = hoy();
  const d = new Date();
  const cumpleHoy = `1992-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  db.tx(() => {
    // Catálogos
    TIPOS_DOC.forEach(n => db.run('INSERT INTO tipo_documento (id_tipo_documento, nombre) VALUES (?, ?)', ID_TIPO[n], n));
    NIVELES.forEach(n => db.run('INSERT INTO nivel_membresia (id_nivel, nombre) VALUES (?, ?)', ID_NIVEL[n], n));
    const reglas = { Nuevo: 'Menos de 2 visitas en los últimos 30 días', Frecuente: 'De 2 a 6 visitas en los últimos 30 días', VIP: 'Más de 6 visitas o gasto mayor a S/ 2,000 en 30 días' };
    SEGMENTOS.forEach(n => db.run('INSERT INTO segmento (id_segmento, nombre, regla) VALUES (?, ?, ?)', ID_SEGMENTO[n], n, reglas[n]));
    SEDES.forEach((n, i) => db.run('INSERT INTO sede (id_sede, nombre) VALUES (?, ?)', i + 1, n));
    const codigos = Object.keys(auth.ROLES);
    codigos.forEach((c, i) => db.run('INSERT INTO rol (id_rol, codigo, nombre) VALUES (?, ?, ?)', i + 1, c, auth.ROLES[c]));
    for (const u of auth.USUARIOS) {
      db.run('INSERT INTO usuario (id_usuario, id_rol, id_sede, nombre, correo, password_hash) VALUES (?, ?, ?, ?, ?, ?)',
        u.id_usuario, codigos.indexOf(u.rol) + 1, idSede(u.sede), u.nombre, u.correo, auth.hashPassword(auth.DEMO_PASSWORD));
    }
    for (const [clave, valor] of [['seg_vip_visitas', 6], ['seg_vip_gasto', 2000], ['seg_frecuente_visitas', 2]]) {
      db.run('INSERT INTO configuracion (clave, valor) VALUES (?, ?)', clave, String(valor));
    }
    [['caja-miraflores', 'API Caja - Sede Principal Miraflores', 'REST', 42], ['caja-norte', 'API Caja - Sede Norte', 'REST', 58],
     ['caja-sur', 'API Caja - Sede Sur', 'REST', 61], ['webhook-web', 'Formulario Web (Webhook POST)', 'Webhook', 35],
     ['etl-excel', 'Carga histórica Excel Marketing (ETL)', 'Batch', null]]
      .forEach(a => db.run("INSERT INTO api_canal (id_api, nombre, tipo, latencia_base, estado) VALUES (?, ?, ?, ?, 'Conectado')", ...a));

    // Clientes (correo, teléfono, dirección y saldo se guardan cifrados)
    const clientes = [
      [1001, 'DNI', '45891234', 'Carlos Alberto', 'Ramos Silva', '1988-05-14', 'carlos.ramos@gmail.com', '987654321', 'Av. Larco 1301, Miraflores, Lima', 'Póker', 'Parrilla', 'VIP', 'VIP', 1450.0, 'Caja', '2026-10-01', '2026-10-01'],
      [1002, 'DNI', '71234567', 'Lucía Fernanda', 'Gómez Paredes', '1995-11-22', 'lucia.gomez@hotmail.com', '912345678', 'Jr. Los Pinos 245, Independencia, Lima', 'Tragamonedas', 'Comida criolla', 'Oro', 'Frecuente', 320.5, 'Web', '2026-11-10', '2026-11-10'],
      [1003, 'CE', '001928374', 'Mateo Andrés', 'Vargas Castro', '1982-03-09', 'mvargas@empresa.pe', '998877665', 'Av. Primavera 890, Santiago de Surco, Lima', 'Blackjack', 'Bar y tragos', 'Estándar', 'Nuevo', 50.0, 'Excel_ETL', '2026-09-15', '2026-09-15'],
      [1004, 'DNI', '70123456', 'Sofía Alejandra', 'Quispe Ríos', cumpleHoy, 'sofia.quispe@gmail.com', '945123678', 'Calle Las Magnolias 112, Chorrillos, Lima', 'Ruleta', 'Restaurante', 'Estándar', 'Frecuente', 120.0, 'Caja', h, sumarDias(h, -12)]
    ];
    for (const [id, tipo, doc, nom, ape, nac, correo, tel, dir, pj, pg, nivel, seg, saldo, origen, consent, alta] of clientes) {
      db.run(`INSERT INTO cliente (id_cliente, id_tipo_documento, numero_documento, nombres, apellidos, fecha_nacimiento, correo, telefono, direccion,
          preferencia_juego, preferencia_gastronomia, id_nivel, id_segmento, saldo_disponible, estado_visita, origen_registro, consentimiento_optin,
          fecha_consentimiento, fecha_alta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sin visitas', ?, 1, ?, ?)`,
        id, ID_TIPO[tipo], doc, nom, ape, nac, cripto.cifrar(correo), cripto.cifrar(tel), cripto.cifrar(dir), pj, pg, ID_NIVEL[nivel], ID_SEGMENTO[seg],
        cripto.cifrar(String(saldo)), origen, consent, alta);
    }

    // Visitas: [días atrás, id_sede, área, monto S/]
    const visitasSeed = {
      1001: [[1, 1, 'Sala de juegos', 320], [3, 1, 'Restaurante', 180], [5, 1, 'Sala de juegos', 410], [8, 2, 'Sala de juegos', 300], [10, 1, 'Restaurante', 150], [14, 1, 'Sala de juegos', 450], [19, 2, 'Sala de juegos', 380], [24, 1, 'Restaurante', 210]],
      1002: [[2, 2, 'Restaurante', 120], [6, 2, 'Sala de juegos', 200], [12, 2, 'Restaurante', 140], [20, 1, 'Sala de juegos', 180]],
      1003: [[4, 3, 'Sala de juegos', 90]],
      1004: [[0, 3, 'Restaurante', 110], [9, 3, 'Sala de juegos', 160]]
    };
    let idVisita = 5000;
    for (const [id, lista] of Object.entries(visitasSeed)) {
      for (const [dias, sede, area, monto] of lista) {
        db.run('INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (?, ?, ?, ?, ?, ?)', ++idVisita, Number(id), sede, sumarDias(h, -dias), area, monto);
      }
    }

    // Promociones: dos vigentes y una vencida; emisión y canjes por sede
    const promos = [
      ['Bono Bienvenida VIP S/ 200', 'VIP', 'Todas', sumarDias(h, -20), sumarDias(h, 40), { [SEDES[0]]: 24, [SEDES[1]]: 20, [SEDES[2]]: 16 }, { [SEDES[0]]: 20, [SEDES[1]]: 16, [SEDES[2]]: 12 }],
      ['Cena 2x1 Restaurante Principal', 'Frecuente', SEDES[0], sumarDias(h, -20), sumarDias(h, 7), { [SEDES[0]]: 120 }, { [SEDES[0]]: 85 }],
      ['Sorteo Aniversario', 'Nuevo', SEDES[1], sumarDias(h, -60), sumarDias(h, -10), { [SEDES[1]]: 100 }, { [SEDES[1]]: 15 }]
    ];
    for (const [nombre, seg, sede, ini, fin, emision, canjes] of promos) {
      const id = db.run('INSERT INTO promocion (id_segmento, id_sede, nombre, fecha_inicio, fecha_fin) VALUES (?, ?, ?, ?, ?)',
        ID_SEGMENTO[seg], sede === 'Todas' ? null : idSede(sede), nombre, ini, fin).id;
      for (const [s, n] of Object.entries(emision)) db.run('INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (?, ?, ?)', id, idSede(s), n);
      const hasta = fin < h ? fin : h;
      const span = Math.max(1, diasEntre(ini, hasta) + 1);
      for (const [s, n] of Object.entries(canjes)) {
        for (let k = 0; k < n; k++) db.run('INSERT INTO canje_promocion (id_cliente, id_promocion, id_sede, fecha) VALUES (NULL, ?, ?, ?)', id, idSede(s), sumarDias(ini, k % span));
      }
    }

    // Incidencias para el semáforo SLA: crítica (29 h), resuelta, en riesgo (15 h sin cambio) y en plazo (3 h)
    const sac = auth.USUARIOS.find(u => u.rol === 'SAC');
    const inc = (id, cli, sede, cat, urg, estado, desc, regH, cambioH, hist) => {
      db.run(`INSERT INTO incidencia (id_incidencia, id_cliente, id_sede, id_usuario, categoria, urgencia, estado, descripcion, fecha_registro, fecha_ultimo_cambio, fecha_respuesta)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, cli, idSede(sede), sac.id_usuario, cat, urg, estado, desc, haceHoras(regH), haceHoras(cambioH), estado === 'Resuelto' ? haceHoras(cambioH) : null);
      hist.forEach(([hh, st, nota]) => db.run('INSERT INTO incidencia_historial (id_incidencia, fecha, estado, id_usuario, nota) VALUES (?, ?, ?, ?, ?)', id, haceHoras(hh), st, sac.id_usuario, nota));
    };
    inc(501, 1001, SEDES[0], 'Canje de Puntos', 'Alta', 'Pendiente', 'Demora en acreditación de bono VIP en sala 2', 29, 29, [[29, 'Pendiente', 'Ticket registrado']]);
    inc(502, 1002, SEDES[1], 'Atención en Caja', 'Media', 'Resuelto', 'Actualización de correo electrónico solicitada', 5, 4.5, [[5, 'Pendiente', 'Ticket registrado'], [4.5, 'Resuelto', 'Incidencia resuelta']]);
    inc(503, 1003, SEDES[2], 'Máquinas / Sala', 'Media', 'En Proceso', 'Máquina 14 no reconoce el ticket de crédito', 16, 15, [[16, 'Pendiente', 'Ticket registrado'], [15, 'En Proceso', 'Atención iniciada']]);
    inc(504, 1004, SEDES[2], 'Restaurante', 'Baja', 'Pendiente', 'Consulta por reserva de mesa para aniversario', 3, 3, [[3, 'Pendiente', 'Ticket registrado']]);

    // Marcas internas: la base ya fue sembrada y "canario" para detectar una clave de cifrado incorrecta
    db.run('INSERT INTO configuracion (clave, valor) VALUES (?, ?)', 'semilla', h);
    db.run('INSERT INTO configuracion (clave, valor) VALUES (?, ?)', 'canario', cripto.cifrar('crm-ok'));
  });

  registrarBitacora('Sistema', 'Piloto iniciado: base de datos creada con datos de ejemplo');
  cierreDiario('Sistema');
  ejecutarAutomatizaciones('Inicio del servidor');
}

/** Comprueba que la clave de cifrado actual corresponde a esta base (si no, no se podrían leer los datos) */
function verificarClave() {
  const c = db.get("SELECT valor FROM configuracion WHERE clave = 'canario'");
  let ok = false;
  try { ok = !!c && cripto.descifrar(c.valor) === 'crm-ok'; } catch (e) { ok = false; }
  if (!ok) {
    throw new Error(`La clave de cifrado (DATA_KEY o data/store.key) no corresponde a la base de datos ${db.ARCHIVO}. `
      + 'Use la clave original o ejecute "npm run reset" para crear una base nueva.');
  }
}

// ============================================================================ diccionario de datos (documentación técnica)
const COLUMNAS_CIFRADAS = { cliente: ['correo', 'telefono', 'direccion', 'saldo_disponible'] };

/**
 * Esquema REAL de la base (PRAGMA) combinado con los tipos y comentarios de diseño del script SQL.
 * Alimenta la vista "Documentación" de la página y los diagramas (backend/scripts/generar-diagramas.js).
 */
function esquema() {
  const diseno = {};
  for (const bloque of db.leerDDL().split(/CREATE TABLE /).slice(1)) {
    const tabla = bloque.split(/\s|\(/)[0].toLowerCase();
    const cuerpo = bloque.slice(bloque.indexOf('(') + 1, bloque.search(/\n\);/));
    diseno[tabla] = {};
    for (const l of cuerpo.split('\n')) {
      const m = /^\s*([a-z_0-9]+)\s+([A-Z0-9_]+(?:\(\d+(?:,\d+)?\))?)/.exec(l);
      if (!m) continue;
      const c = /--\s*(.*)$/.exec(l);
      diseno[tabla][m[1]] = { tipo: m[2], comentario: c ? c[1].trim() : '' };
    }
  }
  const tablas = db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").map(t => t.name);
  let relaciones = 0;
  const salida = tablas.map(nombre => {
    const fks = db.all(`PRAGMA foreign_key_list(${nombre})`);
    relaciones += fks.length;
    const unicos = db.all(`PRAGMA index_list(${nombre})`).filter(i => i.unique && i.origin !== 'pk')
      .map(i => db.all(`PRAGMA index_info(${i.name})`).map(c => c.name));
    return {
      nombre,
      filas: Number(db.get(`SELECT COUNT(*) AS n FROM ${nombre}`).n),
      columnas: db.all(`PRAGMA table_info(${nombre})`).map(c => {
        const fk = fks.find(f => f.from === c.name);
        const d = (diseno[nombre] || {})[c.name] || {};
        return {
          nombre: c.name, tipo: d.tipo || c.type, pk: c.pk > 0, obligatorio: c.notnull === 1 || c.pk > 0,
          defecto: c.dflt_value, fk: fk ? { tabla: fk.table, columna: fk.to } : null,
          cifrada: (COLUMNAS_CIFRADAS[nombre] || []).includes(c.name), comentario: d.comentario || ''
        };
      }),
      unicos,
      indices: db.all(`PRAGMA index_list(${nombre})`).filter(i => i.origin === 'c').map(i => i.name)
    };
  });
  return { motor: info().motor, tablas: salida, relaciones };
}

// ---------------------------------------------------------------- arranque
db.abrir();
if (!db.get("SELECT valor FROM configuracion WHERE clave = 'semilla'")) {
  sembrar();
} else {
  verificarClave();
  registrarBitacora('Sistema', 'Servidor reiniciado: base de datos abierta con sus datos conservados');
  ejecutarAutomatizaciones('Inicio del servidor');
}

const info = () => ({
  motor: `SQLite ${db.get('SELECT sqlite_version() AS v').v}`,
  archivo: db.ARCHIVO,
  persistente: db.PERSISTE,
  tablas: Number(db.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").n)
});

module.exports = {
  SEDES, CATEGORIAS, URGENCIAS, SEGMENTOS, TIPOS_DOC, ESTADOS_INC, PREF_JUEGO, PREF_GASTRONOMIA,
  hoy, sumarDias, diasEntre, fechaValida, normalizar, info, esquema, cerrar: db.cerrar,
  registrarBitacora, listarBitacora, buscarUsuarioPorCorreo,
  validarCliente, validarDocumento, estadoPromocion, buscarPorDocumento, sugerencias, listarClientes, serializarCliente, registrarCliente, detectarDuplicados,
  obtenerReglas, guardarReglas, calcularSegmento, cierreDiario, segmentacion,
  listarPromociones, serializarPromocion, crearPromocion, validarCupon, reporteCanje,
  serializarIncidencia, listarIncidencias, resumenSLA, crearIncidencia, cambiarEstadoIncidencia,
  consultarReclamoPublico, fichaCliente, kpis, topClientes,
  ejecutarAutomatizaciones, estadoAutomatizacion, listarTareas,
  listarApis, canalDisponible, cambiarEstadoApi, listarErroresApi
};
