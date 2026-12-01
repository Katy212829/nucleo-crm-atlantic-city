/**
 * PRUEBAS UNITARIAS  (npm test)
 * Prueban cada componente por separado, sin levantar el servidor: validaciones (HU-02), reglas de segmentación (HU-03),
 * vigencia de promociones (HU-04), semáforo SLA (HU-06), fechas, cifrado AES-256-GCM, autenticación JWT y permisos RBAC.
 * Las pruebas de integración (API + base de datos) están en api.test.js y basedatos.test.js.
 */
process.env.PERSIST = 'off';
const path = require('path');
const dom = require(path.join(__dirname, '..', 'data.js'));
const cripto = require(path.join(__dirname, '..', 'cripto.js'));
const auth = require(path.join(__dirname, '..', 'auth.js'));

let pass = 0, fail = 0;
const falla = [];
const REG = [];
const ok = (c, n, extra) => { REG.push([n, !!c]); if (c) pass++; else { fail++; falla.push(n + (extra ? ' -> ' + extra : '')); } };
const lanza = fn => { try { fn(); return null; } catch (e) { return e; } };
const iso = d => d.toISOString();

// ====================================================================== UNIDAD: validación de documentos (HU-01 / HU-02)
ok(dom.validarDocumento('DNI', '45891234') === null, 'DNI de 8 dígitos es válido');
ok(dom.validarDocumento('DNI', '4589123') !== null, 'DNI de 7 dígitos es inválido');
ok(dom.validarDocumento('DNI', '4589123A') !== null, 'DNI con letras es inválido');
ok(dom.validarDocumento('DNI', '') !== null, 'DNI vacío es inválido');
ok(dom.validarDocumento('CE', '001928374') === null, 'CE de 9 caracteres es válido');
ok(dom.validarDocumento('CE', '12345678') !== null, 'CE de 8 caracteres es inválido');
ok(dom.validarDocumento('Pasaporte', 'AB123456') === null, 'Pasaporte alfanumérico de 8 es válido');
ok(dom.validarDocumento('Pasaporte', 'AB12') !== null, 'Pasaporte de 4 caracteres es inválido');
ok(dom.validarDocumento('RUC', '20512345678') === null, 'RUC con prefijo 20 es válido');
ok(dom.validarDocumento('RUC', '10456789012') === null, 'RUC con prefijo 10 es válido');
ok(dom.validarDocumento('RUC', '12345678901') !== null, 'RUC con prefijo 12 es inválido');
ok(dom.validarDocumento('RUC', '2051234567') !== null, 'RUC de 10 dígitos es inválido');
ok(dom.validarDocumento('Licencia', '12345678') === 'Tipo de documento no válido.', 'tipo de documento desconocido');

// ====================================================================== UNIDAD: validación del formulario de cliente
const base = { tipo_documento: 'DNI', numero_documento: '45891234', nombres: 'Ana María', apellidos: 'Pérez Soto', fecha_nacimiento: '1990-05-10', correo: 'ana@correo.pe', telefono: '987654321', direccion: 'Av. Lima 123', consentimiento_optin: true };
ok(Object.keys(dom.validarCliente(base).errores).length === 0, 'cliente válido no produce errores');
ok(dom.validarCliente({ ...base, consentimiento_optin: false }).errores.consentimiento_optin, 'sin opt-in produce error (Ley N.° 29733)');
ok(dom.validarCliente({ ...base, consentimiento_optin: 'true' }).errores.consentimiento_optin === undefined, 'opt-in "true" (texto) se acepta');
ok(dom.validarCliente({ ...base, nombres: '<b>x</b>' }).errores.nombres, 'nombre con HTML es rechazado');
ok(dom.validarCliente({ ...base, nombres: 'A' }).errores.nombres, 'nombre de un solo carácter es rechazado');
ok(dom.validarCliente({ ...base, nombres: "O'Neil-Smith" }).errores.nombres === undefined, 'nombre con apóstrofo y guion es válido');
ok(dom.validarCliente({ ...base, fecha_nacimiento: '2999-01-01' }).errores.fecha_nacimiento, 'fecha de nacimiento futura es rechazada');
ok(dom.validarCliente({ ...base, fecha_nacimiento: '2026-02-30' }).errores.fecha_nacimiento, 'fecha inexistente (30 de febrero) es rechazada');
ok(dom.validarCliente({ ...base, correo: 'sin-arroba' }).errores.correo, 'correo sin arroba es rechazado');
ok(dom.validarCliente({ ...base, correo: '' }).errores.correo === undefined, 'el correo es opcional');
ok(dom.validarCliente({ ...base, telefono: 'abc' }).errores.telefono, 'teléfono inválido es rechazado');
ok(dom.validarCliente({ ...base, direccion: '<script>' }).errores.direccion, 'dirección con HTML es rechazada');
ok(dom.validarCliente({ ...base, preferencia_juego: 'Dados' }).errores.preferencia_juego, 'preferencia fuera del catálogo es rechazada');
ok(dom.validarCliente({ ...base, preferencia_juego: 'Póker', preferencia_gastronomia: 'Parrilla' }).errores.preferencia_juego === undefined, 'preferencias del catálogo se aceptan');
ok(dom.validarCliente(null).errores.numero_documento, 'cuerpo nulo no rompe la validación');
ok(dom.validarCliente({ ...base, nombres: '  Ana   María  ' }).datos.nombres === 'Ana María', 'se normalizan los espacios del nombre');

// ====================================================================== UNIDAD: segmentación (HU-03)
const reglas = { vip_visitas: 6, vip_gasto: 2000, frecuente_visitas: 2 };
ok(dom.calcularSegmento(0, 0, reglas) === 'Nuevo', 'segmento: 0 visitas es Nuevo');
ok(dom.calcularSegmento(1, 500, reglas) === 'Nuevo', 'segmento: 1 visita es Nuevo');
ok(dom.calcularSegmento(2, 100, reglas) === 'Frecuente', 'segmento: 2 visitas es Frecuente (límite inferior)');
ok(dom.calcularSegmento(6, 100, reglas) === 'Frecuente', 'segmento: 6 visitas sigue siendo Frecuente');
ok(dom.calcularSegmento(7, 100, reglas) === 'VIP', 'segmento: más de 6 visitas es VIP');
ok(dom.calcularSegmento(1, 2001, reglas) === 'VIP', 'segmento: gasto mayor a S/ 2,000 es VIP');
ok(dom.calcularSegmento(1, 2000, reglas) === 'Nuevo', 'segmento: gasto de exactamente S/ 2,000 no alcanza VIP');
ok(dom.calcularSegmento(3, 0, { vip_visitas: 2, vip_gasto: 10, frecuente_visitas: 1 }) === 'VIP', 'segmento: respeta reglas configuradas');

// ====================================================================== UNIDAD: vigencia de promociones (HU-04)
ok(dom.estadoPromocion({ fecha_inicio: '2026-11-01', fecha_fin: '2026-11-30' }, '2026-10-31') === 'Programada', 'promoción: antes del inicio es Programada');
ok(dom.estadoPromocion({ fecha_inicio: '2026-11-01', fecha_fin: '2026-11-30' }, '2026-11-01') === 'Vigente', 'promoción: el día de inicio ya es Vigente');
ok(dom.estadoPromocion({ fecha_inicio: '2026-11-01', fecha_fin: '2026-11-30' }, '2026-11-30') === 'Vigente', 'promoción: el día de fin sigue Vigente');
ok(dom.estadoPromocion({ fecha_inicio: '2026-11-01', fecha_fin: '2026-11-30' }, '2026-12-01') === 'Vencida', 'promoción: al día siguiente del fin es Vencida');

// ====================================================================== UNIDAD: semáforo SLA (HU-06)
const hace = h => iso(new Date(Date.now() - h * 3600e3));
const tk = (estado, hCambio, extra = {}) => ({ id_incidencia: 7, estado, urgencia: 'Media', fecha_registro: hace(hCambio), fecha_ultimo_cambio: hace(hCambio), fecha_respuesta: null, ...extra });
ok(dom.serializarIncidencia(tk('Pendiente', 3)).sla === 'verde', 'SLA: 3 h sin atención es verde');
ok(dom.serializarIncidencia(tk('Pendiente', 11.9)).sla === 'verde', 'SLA: 11,9 h sigue verde');
ok(dom.serializarIncidencia(tk('Pendiente', 12.1)).sla === 'ambar', 'SLA: 12,1 h es ámbar (en riesgo)');
ok(dom.serializarIncidencia(tk('En Proceso', 23.9)).sla === 'ambar', 'SLA: 23,9 h sigue ámbar');
const rojo = dom.serializarIncidencia(tk('Pendiente', 24.1));
ok(rojo.sla === 'rojo' && rojo.prioridad === 'Crítica', 'SLA: más de 24 h es rojo y prioridad crítica');
ok(dom.serializarIncidencia(tk('Pendiente', 30, { urgencia: 'Baja' })).prioridad === 'Crítica', 'SLA: la prioridad crítica prevalece sobre la urgencia baja');
ok(dom.serializarIncidencia(tk('Pendiente', 3, { urgencia: 'Alta' })).prioridad === 'Alta', 'SLA: dentro de plazo conserva la urgencia original');
const resuelta = dom.serializarIncidencia(tk('Resuelto', 40, { fecha_respuesta: hace(10) }));
ok(resuelta.sla === 'resuelto' && resuelta.horas_transcurridas === 30, 'SLA: un ticket resuelto mide su tiempo de resolución y no se pone rojo');
ok(dom.serializarIncidencia(tk('Pendiente', 3)).codigo === 'INC-0007', 'el código del ticket se forma con 4 dígitos');
ok(Array.isArray(dom.serializarIncidencia(tk('Pendiente', 3)).historial), 'el ticket siempre devuelve un historial (aunque esté vacío)');

// ====================================================================== UNIDAD: fechas y texto
ok(dom.sumarDias('2026-11-30', 1) === '2026-12-01', 'sumarDias cruza de mes');
ok(dom.sumarDias('2026-01-01', -1) === '2025-12-31', 'sumarDias cruza de año');
ok(dom.sumarDias('2028-02-28', 1) === '2028-02-29', 'sumarDias respeta el año bisiesto');
ok(dom.diasEntre('2026-11-01', '2026-11-30') === 29, 'diasEntre cuenta la diferencia');
ok(dom.fechaValida('2026-11-30') && !dom.fechaValida('2026-02-30') && !dom.fechaValida('30/11/2026') && !dom.fechaValida(null), 'fechaValida acepta solo fechas reales AAAA-MM-DD');
ok(dom.normalizar('  ÁÉÍÓÚ  Ñandú ') === 'aeiou nandu', 'normalizar quita tildes, mayúsculas y espacios');
ok(dom.normalizar(null) === '', 'normalizar tolera valores nulos');

// ====================================================================== UNIDAD: cifrado AES-256-GCM
const secreto = 'ana@correo.pe';
const c1 = cripto.cifrar(secreto), c2 = cripto.cifrar(secreto);
ok(c1.startsWith('enc1:') && !c1.includes('ana@'), 'cifrar produce el formato enc1: sin dejar el texto en claro');
ok(cripto.descifrar(c1) === secreto, 'descifrar devuelve el valor original');
ok(c1 !== c2, 'cada cifrado usa un vector aleatorio distinto (el mismo texto no da el mismo resultado)');
ok(cripto.cifrar('') === null && cripto.cifrar(null) === null && cripto.cifrar(undefined) === null, 'vacío, null y undefined se guardan como NULL');
ok(cripto.descifrar(null) === '' && cripto.descifrar('') === '', 'descifrar NULL devuelve cadena vacía');
ok(cripto.descifrar(cripto.cifrar('Ñandú — S/ 1,450.50 ✓')) === 'Ñandú — S/ 1,450.50 ✓', 'el cifrado conserva tildes y símbolos');
const alterado = c1.slice(0, -4) + (c1.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA');
ok(lanza(() => cripto.descifrar(alterado)) !== null, 'un valor alterado no se puede descifrar (autenticación GCM)');
ok(lanza(() => cripto.descifrar('texto sin cifrar')) !== null, 'una columna protegida con texto plano es rechazada');
ok(cripto.esCifrado(c1) && !cripto.esCifrado('hola'), 'esCifrado distingue valores cifrados');

// ====================================================================== UNIDAD: autenticación (JWT) y RBAC
const hash = auth.hashPassword('Clave-Segura-1');
const usuarioPrueba = { id_usuario: 99, correo: 'prueba@x.pe', nombre: 'Usuario Prueba', rol: 'MKT', sede: 'Sede Norte', password_hash: hash };
auth.configurar({ buscarUsuario: correo => (correo.toLowerCase() === 'prueba@x.pe' ? usuarioPrueba : null) });
ok(hash.includes(':') && !hash.includes('Clave-Segura-1'), 'la contraseña se guarda con scrypt + sal, no en texto plano');
ok(auth.hashPassword('Clave-Segura-1') !== hash, 'la misma contraseña genera hashes distintos (sal aleatoria)');
const login = auth.iniciarSesion('prueba@x.pe', 'Clave-Segura-1', '10.0.0.1');
ok(login.status === 200 && login.usuario.rol === 'MKT' && login.token.split('.').length === 3, 'login correcto devuelve un JWT');
ok(auth.iniciarSesion('PRUEBA@X.PE', 'Clave-Segura-1', '10.0.0.2').status === 200, 'el correo no distingue mayúsculas');
ok(auth.iniciarSesion('prueba@x.pe', 'incorrecta', '10.0.0.3').status === 401, 'clave incorrecta devuelve 401');
ok(auth.iniciarSesion('nadie@x.pe', 'Clave-Segura-1', '10.0.0.4').status === 401, 'correo inexistente devuelve el mismo 401 (no revela si existe)');
const payload = auth.verificarToken(login.token);
ok(payload && payload.rol === 'MKT' && payload.sub === 99 && payload.exp > payload.iat, 'el token contiene rol, usuario y vencimiento');
ok(auth.verificarToken(login.token.slice(0, -2) + 'xx') === null, 'un token con la firma alterada es rechazado');
ok(auth.verificarToken('abc') === null && auth.verificarToken('') === null && auth.verificarToken(undefined) === null, 'tokens mal formados son rechazados');
const partes = login.token.split('.');
const cuerpoFalso = Buffer.from(JSON.stringify({ ...payload, rol: 'GERENCIA' })).toString('base64url');
ok(auth.verificarToken(`${partes[0]}.${cuerpoFalso}.${partes[2]}`) === null, 'cambiar el rol dentro del token invalida la firma');
let bloqueado = null;
for (let i = 0; i < 12; i++) bloqueado = auth.iniciarSesion('prueba@x.pe', 'mala', '10.9.9.9');
ok(bloqueado.status === 429, 'tras 10 intentos fallidos se bloquea el inicio de sesión (429)');
ok(auth.iniciarSesion('prueba@x.pe', 'Clave-Segura-1', '10.9.9.9').status === 429, 'durante el bloqueo ni la clave correcta entra');
ok(auth.tiene({ rol: 'CAJA' }, 'clientes:crear') && !auth.tiene({ rol: 'CAJA' }, 'kpis:ver'), 'RBAC: Caja registra clientes pero no ve KPIs');
ok(auth.tiene({ rol: 'GERENCIA' }, 'ranking:ver') && !auth.tiene({ rol: 'MKT' }, 'ranking:ver'), 'RBAC: el ranking es solo de Gerencia');
ok(!auth.tiene({ rol: 'CAJA' }, 'clientes:finanzas') && auth.tiene({ rol: 'MKT' }, 'clientes:finanzas'), 'RBAC: saldo y gasto solo para Marketing y Gerencia');
ok(!auth.tiene(null, 'clientes:ver') && !auth.tiene({ rol: 'CAJA' }, 'permiso:inexistente'), 'RBAC: sin usuario o con permiso desconocido se deniega');
ok(auth.permisosDe('SAC').includes('incidencias:gestionar') && !auth.permisosDe('SAC').includes('promociones:gestionar'), 'RBAC: permisos por rol');
const reqFalso = { user: { rol: 'CAJA' } };
let estado = null;
auth.permitir('kpis:ver')(reqFalso, { status: s => ({ json: () => { estado = s; } }) }, () => { estado = 'siguiente'; });
ok(estado === 403, 'el middleware permitir() responde 403 a un rol sin permiso');
auth.permitir('clientes:ver')(reqFalso, { status: () => ({ json: () => { estado = 'error'; } }) }, () => { estado = 'siguiente'; });
ok(estado === 'siguiente', 'el middleware permitir() deja pasar a un rol con permiso');

dom.cerrar();
require('./_registro').guardar('unitarias', REG);
console.log(`RESULTADO UNITARIAS: ${pass} pruebas OK, ${fail} fallas`);
falla.forEach(f => console.log('  FALLA: ' + f));
process.exit(fail ? 1 : 0);
