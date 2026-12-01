/**
 * AUTENTICACIÓN (JWT HS256) Y CONTROL DE ACCESO POR ROLES (RBAC)
 * Proyecto: Núcleo CRM - Atlantic City (Grupo 4)
 *
 * - Los tokens JWT se firman con HMAC-SHA256 usando solo el módulo `crypto` de Node.
 * - Las contraseñas se guardan con scrypt + sal (nunca en texto plano).
 * - Cada endpoint declara el permiso que exige; el frontend solo refleja lo que el backend decide.
 */
'use strict';

const crypto = require('crypto');

const ROLES = {
  CAJA: 'Recepcionista / Caja',
  MKT: 'Analista / Gerente Marketing',
  SAC: 'Servicio al Cliente',
  GERENCIA: 'Gerente General / TI'
};

// Matriz RBAC: permiso -> roles autorizados (Ley N.° 29733: el gasto y datos financieros solo para Marketing y Gerencia)
const PERMISOS = {
  'clientes:ver':            ['CAJA', 'MKT', 'SAC', 'GERENCIA'],
  'clientes:crear':          ['CAJA', 'GERENCIA'],
  'clientes:finanzas':       ['MKT', 'GERENCIA'],
  'promociones:ver':         ['CAJA', 'MKT', 'GERENCIA'],
  'promociones:validar':     ['CAJA', 'GERENCIA'],
  'promociones:gestionar':   ['MKT', 'GERENCIA'],
  'segmentacion:ver':        ['MKT', 'GERENCIA'],
  'segmentacion:configurar': ['MKT', 'GERENCIA'],
  'incidencias:ver':         ['CAJA', 'SAC', 'GERENCIA'],
  'incidencias:crear':       ['CAJA', 'SAC', 'GERENCIA'],
  'incidencias:gestionar':   ['SAC', 'GERENCIA'],
  'integraciones:ver':       ['MKT', 'GERENCIA'],
  'integraciones:gestionar': ['GERENCIA'],
  'automatizacion:ejecutar': ['MKT', 'GERENCIA'],
  'bitacora:ver':            ['GERENCIA'],
  'kpis:ver':                ['MKT', 'GERENCIA'],
  'reportes:canje':          ['MKT', 'GERENCIA'],
  'ranking:ver':             ['GERENCIA'],
  'documentacion:ver':       ['GERENCIA']
};

const DEMO_PASSWORD = 'Demo2026!';

const SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_SEG = 8 * 60 * 60;

// ---------------------------------------------------------------- contraseñas
function hashPassword(password) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, sal, 64).toString('hex');
  return `${sal}:${hash}`;
}

function verificarPassword(password, guardado) {
  const [sal, hash] = guardado.split(':');
  const calculado = crypto.scryptSync(password, sal, 64);
  const esperado = Buffer.from(hash, 'hex');
  return calculado.length === esperado.length && crypto.timingSafeEqual(calculado, esperado);
}

// Usuarios de DEMOSTRACIÓN: se cargan en la tabla `usuario` al crear la base de datos (con su hash scrypt).
// El inicio de sesión consulta la base, no esta lista.
const USUARIOS = [
  { id_usuario: 1, correo: 'cmendoza@atlanticcity.com.pe', nombre: 'Carlos Mendoza (Recepción)', rol: 'CAJA', sede: 'Sede Principal Miraflores' },
  { id_usuario: 2, correo: 'vtorres@atlanticcity.com.pe', nombre: 'Valeria Torres (Gerencia)', rol: 'GERENCIA', sede: 'Sede Principal Miraflores' },
  { id_usuario: 3, correo: 'mrojas@atlanticcity.com.pe', nombre: 'Andrea Rojas (Marketing)', rol: 'MKT', sede: 'Sede Principal Miraflores' },
  { id_usuario: 4, correo: 'dparedes@atlanticcity.com.pe', nombre: 'Diego Paredes (Servicio al Cliente)', rol: 'SAC', sede: 'Sede Norte' }
];

// Búsqueda de usuarios: la inyecta server.js (consulta a la base de datos)
let buscarUsuario = () => null;
function configurar({ buscarUsuario: fn }) { buscarUsuario = fn; }
let hashFicticio = null;   // se calcula una sola vez, para que "correo inexistente" tarde lo mismo que "clave incorrecta"

// ---------------------------------------------------------------- JWT HS256
const b64u = data => Buffer.from(data).toString('base64url');

function firmarToken(usuario) {
  const ahora = Math.floor(Date.now() / 1000);
  const cabecera = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const cuerpo = b64u(JSON.stringify({
    sub: usuario.id_usuario,
    correo: usuario.correo,
    nombre: usuario.nombre,
    rol: usuario.rol,
    sede: usuario.sede,
    iat: ahora,
    exp: ahora + TOKEN_TTL_SEG
  }));
  const firma = crypto.createHmac('sha256', SECRET).update(`${cabecera}.${cuerpo}`).digest('base64url');
  return `${cabecera}.${cuerpo}.${firma}`;
}

function verificarToken(token) {
  const partes = String(token || '').split('.');
  if (partes.length !== 3) return null;
  const [cabecera, cuerpo, firma] = partes;
  const esperada = crypto.createHmac('sha256', SECRET).update(`${cabecera}.${cuerpo}`).digest();
  const recibida = Buffer.from(firma, 'base64url');
  if (recibida.length !== esperada.length || !crypto.timingSafeEqual(recibida, esperada)) return null;
  try {
    const payload = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------- RBAC
function tiene(usuario, permiso) {
  return !!usuario && Array.isArray(PERMISOS[permiso]) && PERMISOS[permiso].includes(usuario.rol);
}

function permisosDe(rol) {
  return Object.keys(PERMISOS).filter(p => PERMISOS[p].includes(rol));
}

function usuarioPublico(payloadOUsuario) {
  const u = payloadOUsuario;
  return {
    id_usuario: u.id_usuario || u.sub,
    correo: u.correo,
    nombre: u.nombre,
    rol: u.rol,
    rol_nombre: ROLES[u.rol],
    sede: u.sede,
    permisos: permisosDe(u.rol)
  };
}

// ---------------------------------------------------------------- inicio de sesión con límite de intentos
const intentos = new Map(); // clave -> { n, desde }
const VENTANA_MS = 5 * 60 * 1000;
const MAX_INTENTOS = 10;

function iniciarSesion(correo, password, ip) {
  const clave = `${String(correo).toLowerCase()}|${ip}`;
  const reg = intentos.get(clave);
  if (reg && Date.now() - reg.desde < VENTANA_MS && reg.n >= MAX_INTENTOS) {
    return { status: 429, error: 'Demasiados intentos fallidos. Espere unos minutos e inténtelo de nuevo.' };
  }
  const usuario = buscarUsuario(String(correo).trim());
  // Se calcula siempre el hash para no revelar por tiempo si el correo existe
  if (!hashFicticio) hashFicticio = hashPassword('contraseña-ficticia');
  const guardado = usuario ? usuario.password_hash : hashFicticio;
  const correcto = verificarPassword(String(password), guardado) && !!usuario;
  if (!correcto) {
    const vigente = reg && Date.now() - reg.desde < VENTANA_MS ? reg : { n: 0, desde: Date.now() };
    vigente.n += 1;
    intentos.set(clave, vigente);
    return { status: 401, error: 'Correo o contraseña incorrectos.' };
  }
  intentos.delete(clave);
  return { status: 200, token: firmarToken(usuario), usuario: usuarioPublico(usuario), nombre_usuario: usuario.nombre };
}

// ---------------------------------------------------------------- middlewares
function autenticar(req, res, next) {
  const cabecera = req.headers.authorization || '';
  const token = cabecera.startsWith('Bearer ') ? cabecera.slice(7) : '';
  const payload = verificarToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Sesión no válida o expirada. Inicie sesión nuevamente.' });
  }
  req.user = payload;
  next();
}

function permitir(permiso) {
  return (req, res, next) => {
    if (!tiene(req.user, permiso)) {
      return res.status(403).json({
        error: `Acceso denegado: el perfil "${ROLES[req.user.rol]}" no tiene permiso para esta operación.`,
        permiso_requerido: permiso
      });
    }
    next();
  };
}

module.exports = {
  ROLES, PERMISOS, DEMO_PASSWORD, USUARIOS, hashPassword, configurar,
  iniciarSesion, verificarToken, autenticar, permitir, tiene, permisosDe, usuarioPublico
};
