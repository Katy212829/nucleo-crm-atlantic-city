/**
 * PRUEBAS DE LA BASE DE DATOS SQLITE  (npm test)
 * Esquema fiel al script SQL, restricciones, persistencia entre reinicios, cifrado por columna (AES-256-GCM),
 * transacciones e inyección SQL. Usan una carpeta temporal: no tocan los datos reales del piloto.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncrm-'));
process.env.DATA_DIR = dir;
process.env.DATA_KEY = 'clave-de-prueba-1';
delete process.env.PERSIST;
const archivo = path.join(dir, 'crm.db');

let pass = 0, fail = 0;
const falla = [];
const REG = [];
const ok = (c, n, extra) => { REG.push([n, !!c]); if (c) pass++; else { fail++; falla.push(n + (extra ? ' -> ' + extra : '')); } };

// Vuelve a cargar los módulos como si se reiniciara el servidor
function reiniciarServidor() {
  for (const k of Object.keys(require.cache)) if (/backend[\\/](data|db|cripto|auth)\.js$/.test(k)) delete require.cache[k];
  return { dom: require('../data'), db: require('../db') };
}
const cliente = (doc, extra = {}) => ({ tipo_documento: 'DNI', numero_documento: doc, nombres: 'Persona Prueba', apellidos: 'Persistente', fecha_nacimiento: '1990-01-01', correo: 'prueba.secreta@correo.pe', telefono: '999888777', direccion: 'Calle Reservada 123, Lima', consentimiento_optin: true, ...extra });
const lanza = fn => { try { fn(); return null; } catch (e) { return e; } };

(function () {
  // ------------------------------------------------------------------ 1) Esquema y datos de ejemplo
  let { dom, db } = reiniciarServidor();
  const tablas = db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(r => r.name);
  ok(tablas.length === 18, 'el esquema crea las 18 tablas del script SQL', String(tablas.length));
  ok(db.get('PRAGMA foreign_keys').foreign_keys === 1, 'las llaves foráneas están activas');
  ok(db.all('PRAGMA foreign_key_check').length === 0, 'los datos de ejemplo no violan ninguna llave foránea');
  ok(db.get('PRAGMA integrity_check').integrity_check === 'ok', 'integridad de la base de datos');
  const n = t => Number(db.get(`SELECT COUNT(*) AS n FROM ${t}`).n);
  ok(n('cliente') === 4 && n('visita') === 15 && n('promocion') === 3 && n('canje_promocion') === 148 && n('usuario') === 4 && n('api_canal') === 5 && n('incidencia') === 4, 'datos de ejemplo cargados con SQL');
  ok(Number(db.get("SELECT COUNT(*) AS n FROM bitacora_acceso").n) >= 3, 'la bitácora de auditoría se guarda en la base');

  // ------------------------------------------------------------------ 2) El esquema de la app ES el del script
  const ddl = db.leerDDL();
  const esperado = {};
  for (const bloque of ddl.split(/CREATE TABLE /).slice(1)) {
    const nombre = bloque.split(/\s|\(/)[0].toLowerCase();
    const cuerpo = bloque.slice(bloque.indexOf('(') + 1, bloque.search(/\n\);/));
    esperado[nombre] = cuerpo.split('\n').map(l => l.replace(/--.*$/, '').trim())
      .filter(l => l && !/^CONSTRAINT\b/i.test(l)).map(l => l.split(/\s+/)[0].toLowerCase()).sort();
  }
  const reales = {};
  for (const t of tablas) reales[t] = db.all(`PRAGMA table_info(${t})`).map(c => c.name).sort();
  ok(JSON.stringify(Object.keys(esperado).sort()) === JSON.stringify(tablas), 'las tablas coinciden con el script SQL', Object.keys(esperado).join(','));
  ok(tablas.every(t => JSON.stringify(esperado[t]) === JSON.stringify(reales[t])), 'las columnas de cada tabla coinciden con el script SQL');

  // ------------------------------------------------------------------ 3) Restricciones de la base
  const rechaza = (nombre, sql, ...p) => { const e = lanza(() => db.run(sql, ...p)); ok(e && /constraint/i.test(e.message), 'restricción: ' + nombre, e ? e.message : 'se aceptó'); };
  const base = 'INSERT INTO cliente (id_tipo_documento,numero_documento,nombres,apellidos,origen_registro,consentimiento_optin) VALUES ';
  rechaza('documento duplicado (UNIQUE)', base + "(1,'45891234','X','Y','Caja',1)");
  rechaza('opt-in fuera de 0/1 (CHECK)', base + "(1,'11112222','X','Y','Caja',5)");
  rechaza('origen no permitido (CHECK)', base + "(1,'11113333','X','Y','Fax',1)");
  rechaza('tipo de documento inexistente (FK)', base + "(99,'11114444','X','Y','Caja',1)");
  rechaza('estado de incidencia inválido (CHECK)', "INSERT INTO incidencia (id_cliente,id_sede,id_usuario,categoria,urgencia,estado) VALUES (1001,1,4,'Otro','Alta','Cerrado')");
  rechaza('promoción con fin < inicio (CHECK)', "INSERT INTO promocion (id_segmento,nombre,fecha_inicio,fecha_fin) VALUES (1,'Mala','2026-12-10','2026-12-01')");
  rechaza('visita de cliente inexistente (FK)', 'INSERT INTO visita (id_cliente,id_sede) VALUES (424242,1)');
  rechaza('correo de usuario repetido (UNIQUE)', "INSERT INTO usuario (id_rol,nombre,correo,password_hash) VALUES (1,'Dup','cmendoza@atlanticcity.com.pe','x')");
  rechaza('estado de API inválido (CHECK)', "UPDATE api_canal SET estado = 'Roto' WHERE id_api = 'caja-sur'");
  rechaza('tarea automática duplicada (UNIQUE referencia)', "INSERT INTO tarea_automatica (tipo,estado,fecha_ejecucion,referencia) SELECT tipo,estado,fecha_ejecucion,referencia FROM tarea_automatica WHERE referencia IS NOT NULL LIMIT 1");

  // ------------------------------------------------------------------ 4) Consultas reales: JOIN, búsqueda sin tildes, idempotencia
  ok(dom.sugerencias('gomez').length === 1 && dom.sugerencias('GÓMEZ')[0].nombre.includes('Lucía'), 'SQL: búsqueda sin distinguir tildes ni mayúsculas');
  const a1 = dom.ejecutarAutomatizaciones('Prueba 1');
  ok(a1.cumpleanos_enviados === 0 && a1.cumpleanos_omitidos_duplicado >= 1, 'SQL: la clave UNIQUE evita saludos duplicados', JSON.stringify(a1));
  ok(dom.kpis({ desde: dom.sumarDias(dom.hoy(), -29), hasta: dom.hoy(), sede: 'Todas' }).visitas_total === 15, 'SQL: KPIs con GROUP BY');

  // ------------------------------------------------------------------ 5) Transacción: todo o nada
  const antes = n('sede');
  const err = lanza(() => db.tx(() => {
    db.run("INSERT INTO sede (nombre) VALUES ('Sede Transitoria')");
    db.run('INSERT INTO visita (id_cliente,id_sede) VALUES (424242,1)');     // falla por la FK
  }));
  ok(err && n('sede') === antes, 'transacción: si falla un paso se deshace todo');

  // ------------------------------------------------------------------ 6) Inyección SQL
  const malicioso = "' OR '1'='1'; DROP TABLE cliente; --";
  ok(dom.buscarPorDocumento('DNI', malicioso) === undefined && n('cliente') === 4, 'inyección SQL: la búsqueda por documento usa parámetros');
  ok(dom.sugerencias("%' OR 1=1 --").length === 0 && dom.sugerencias('_____').length === 0, 'inyección SQL: sugerencias no interpretan comodines ni comillas');
  const rInj = dom.registrarCliente(cliente('55550000', { nombres: "Robert'); DROP TABLE cliente;--" }), { origen: 'Caja', actor: 't', sede: 1 });
  ok(rInj.status === 400 && n('cliente') === 4, 'inyección SQL: el nombre malicioso se rechaza y la tabla sigue existiendo');

  // ------------------------------------------------------------------ 7) Persistencia entre reinicios
  const r1 = dom.registrarCliente(cliente('55550001'), { origen: 'Caja', actor: 'test@x', sede: 1 });
  ok(r1.status === 201, 'alta de cliente de prueba');
  const idNuevo = r1.body.cliente.id_cliente;
  const inc501 = db.get('SELECT fecha_registro FROM incidencia WHERE id_incidencia = 501').fecha_registro;
  dom.cerrar();
  ok(fs.existsSync(archivo), 'se crea el archivo crm.db');

  // ------------------------------------------------------------------ 8) Cifrado de columnas (el archivo no muestra datos de contacto)
  const bytes = fs.readFileSync(archivo).toString('latin1');
  ok(!bytes.includes('prueba.secreta') && !bytes.includes('999888777') && !bytes.includes('Calle Reservada'), 'AES-256-GCM: correo, teléfono y dirección no aparecen en claro en el archivo');
  ok(!bytes.includes('carlos.ramos@gmail.com') && !bytes.includes('987654321') && !bytes.includes('Av. Larco'), 'AES-256-GCM: tampoco los datos de ejemplo');
  ok(bytes.includes('enc1:'), 'las celdas protegidas guardan el formato cifrado (enc1:)');
  ok(bytes.includes('45891234'), 'el documento queda en claro a propósito (se busca con SQL)');

  ({ dom, db } = reiniciarServidor());
  ok(n('cliente') === 5, 'tras reiniciar se conservan los clientes', String(n('cliente')));
  const guardado = dom.buscarPorDocumento('DNI', '55550001');
  ok(guardado && guardado.correo === 'prueba.secreta@correo.pe' && guardado.telefono === '999888777' && guardado.direccion.includes('Reservada'), 'los datos cifrados se descifran correctamente al leer');
  const crudo = db.get("SELECT correo, saldo_disponible FROM cliente WHERE numero_documento = '55550001'");
  ok(crudo.correo.startsWith('enc1:') && crudo.saldo_disponible.startsWith('enc1:'), 'en la base las columnas protegidas están cifradas (correo y saldo)');
  ok(db.get('SELECT fecha_registro FROM incidencia WHERE id_incidencia = 501').fecha_registro === inc501, 'las fechas de los tickets se conservan (el SLA sigue corriendo)');
  const r2 = dom.registrarCliente(cliente('55550002', { nombres: 'Otra Persona' }), { origen: 'Caja', actor: 'test@x', sede: 1 });
  ok(r2.status === 201 && r2.body.cliente.id_cliente === idNuevo + 1, 'los ids correlativos continúan sin repetirse', JSON.stringify(r2.body).slice(0, 100));
  ok(db.all("SELECT 1 FROM bitacora_acceso WHERE accion LIKE '%Servidor reiniciado%'").length >= 1, 'el reinicio queda en la bitácora');
  ok(Number(db.get('SELECT COUNT(*) AS n FROM usuario').n) === 4 && dom.buscarUsuarioPorCorreo('VTORRES@atlanticcity.com.pe').rol === 'GERENCIA', 'los usuarios y su rol viven en la base (login consulta la tabla usuario)');

  // ------------------------------------------------------------------ 9) Una celda alterada se detecta
  db.run("UPDATE cliente SET correo = substr(correo, 1, length(correo) - 3) || 'AAA' WHERE numero_documento = '71234567'");
  const eAlterada = lanza(() => dom.buscarPorDocumento('DNI', '71234567'));
  ok(eAlterada !== null, 'una celda cifrada alterada no se puede leer (GCM la autentica)');
  dom.cerrar();

  // ------------------------------------------------------------------ 10) Clave de cifrado incorrecta
  process.env.DATA_KEY = 'otra-clave-distinta';
  const eClave = lanza(() => { reiniciarServidor(); });
  ok(eClave && /no corresponde a la base de datos/.test(eClave.message), 'clave incorrecta: el servidor se niega a arrancar con un mensaje claro', eClave ? eClave.message.slice(0, 80) : 'arrancó');
  try { require('../db').cerrar(); } catch (e) { /* ya cerrada */ }

  // ------------------------------------------------------------------ 11) Reinicio manual (npm run reset)
  process.env.DATA_KEY = 'clave-de-prueba-1';
  for (const k of Object.keys(require.cache)) if (/backend[\\/](data|db|cripto|auth)\.js$/.test(k)) delete require.cache[k];
  const dbReset = require('../db');
  ok(dbReset.reiniciar() === true && !fs.existsSync(archivo), 'reset: el archivo de la base se elimina');
  ({ dom, db } = reiniciarServidor());
  ok(n('cliente') === 4, 'reset: la base se recrea con los datos de ejemplo');
  dom.cerrar();

  fs.rmSync(dir, { recursive: true, force: true });
  require('./_registro').guardar('basedatos', REG);
  console.log(`RESULTADO BASE DE DATOS: ${pass} pruebas OK, ${fail} fallas`);
  falla.forEach(f => console.log('  FALLA: ' + f));
  process.exit(fail ? 1 : 0);
})();
