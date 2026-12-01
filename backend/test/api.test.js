/**
 * PRUEBAS AUTOMÁTICAS DE LA API  (ejecutar con: npm test)
 * Levantan la app en un puerto aleatorio, por lo que no interfieren con el servidor del puerto 4000.
 * Cubren autenticación, RBAC, validaciones, SLA, segmentación, webhook, automatización y KPIs.
 */
process.env.PERSIST = 'off';   // estas pruebas no escriben archivos de datos
const path = require('path');
const app = require(path.join(__dirname, '..', 'server.js'));
const { DEMO_PASSWORD } = require(path.join(__dirname, '..', 'auth.js'));

let pass = 0, fail = 0;
const falla = [];
const REG = [];
function ok(cond, nombre, extra) {
  REG.push([nombre, !!cond]);
  if (cond) { pass++; } else { fail++; falla.push(nombre + (extra ? ' -> ' + extra : '')); }
}

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, url, { token, body, headers } = {}) => {
    const r = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(headers || {}) },
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
    });
    let data = null; try { data = await r.json(); } catch (e) {}
    return { status: r.status, data };
  };
  const login = async correo => (await call('POST', '/api/auth/login', { body: { correo, password: DEMO_PASSWORD } })).data.token;

  const caja = await login('cmendoza@atlanticcity.com.pe');
  const ger = await login('vtorres@atlanticcity.com.pe');
  const mkt = await login('mrojas@atlanticcity.com.pe');
  const sac = await login('dparedes@atlanticcity.com.pe');
  ok(caja && ger && mkt && sac, 'login de los 4 roles');

  // --- Autenticación
  ok((await call('GET', '/api/clientes')).status === 401, 'sin token -> 401');
  ok((await call('GET', '/api/clientes', { token: 'abc.def.ghi' })).status === 401, 'token falso -> 401');
  const tokAlterado = ger.slice(0, -3) + 'AAA';
  ok((await call('GET', '/api/clientes', { token: tokAlterado })).status === 401, 'token con firma alterada -> 401');
  ok((await call('POST', '/api/auth/login', { body: { correo: 'cmendoza@atlanticcity.com.pe', password: 'mala' } })).status === 401, 'clave incorrecta -> 401');
  ok((await call('POST', '/api/auth/login', { body: {} })).status === 400, 'login vacío -> 400');
  ok((await call('POST', '/api/clientes', { token: caja, body: '{malformado' })).status === 400, 'JSON malformado -> 400');

  // --- RBAC
  ok((await call('GET', '/api/kpis', { token: caja })).status === 403, 'CAJA no ve KPIs');
  ok((await call('GET', '/api/kpis', { token: sac })).status === 403, 'SAC no ve KPIs');
  ok((await call('GET', '/api/kpis', { token: mkt })).status === 200, 'MKT ve KPIs');
  ok((await call('GET', '/api/reportes/top-clientes', { token: mkt })).status === 403, 'MKT no ve ranking (solo Gerencia)');
  ok((await call('GET', '/api/reportes/top-clientes', { token: ger })).status === 200, 'GERENCIA ve ranking');
  ok((await call('GET', '/api/segmentacion', { token: caja })).status === 403, 'CAJA no ve segmentación');
  ok((await call('GET', '/api/bitacora', { token: mkt })).status === 403, 'MKT no ve bitácora');
  ok((await call('POST', '/api/promociones', { token: caja, body: {} })).status === 403, 'CAJA no crea campañas');
  ok((await call('POST', '/api/promociones/validar', { token: mkt, body: {} })).status === 403, 'MKT no valida en caja');
  ok((await call('PUT', '/api/incidencias/501/estado', { token: caja, body: { estado: 'Resuelto' } })).status === 403, 'CAJA no resuelve tickets');
  ok((await call('POST', '/api/clientes', { token: sac, body: {} })).status === 403, 'SAC no registra clientes');
  ok((await call('GET', '/api/integraciones', { token: caja })).status === 403, 'CAJA no ve integraciones');

  // --- Datos financieros ocultos
  const bCaja = (await call('GET', '/api/clientes/buscar?tipo=DNI&numero=45891234', { token: caja })).data;
  const bMkt = (await call('GET', '/api/clientes/buscar?tipo=DNI&numero=45891234', { token: mkt })).data;
  ok(bCaja.encontrado && bCaja.cliente.saldo_disponible === undefined && bCaja.cliente.gasto_mes === undefined, 'CAJA no recibe saldo ni gasto');
  ok(bMkt.cliente.saldo_disponible !== undefined && bMkt.cliente.gasto_mes > 2000, 'MKT recibe saldo y gasto');
  const lista = (await call('GET', '/api/clientes', { token: sac })).data;
  ok(lista.every(c => c.saldo_disponible === undefined), 'SAC: listado sin saldo');
  const fichaCaja = (await call('GET', '/api/clientes/1001/ficha', { token: caja })).data;
  ok(fichaCaja.visitas.length > 0 && fichaCaja.visitas.every(v => v.monto === undefined) && fichaCaja.resumen.gasto_30d === undefined, 'ficha 360 de CAJA sin montos');
  ok((await call('GET', '/api/clientes', { token: caja })).status === 200 && lista.length >= 4, 'listado de clientes');

  // --- HU-01
  ok((await call('GET', '/api/clientes/buscar?tipo=CE&numero=45891234', { token: caja })).status === 400, 'búsqueda con formato inválido -> 400');
  ok((await call('GET', '/api/clientes/buscar?tipo=DNI&numero=99999999', { token: caja })).data.encontrado === false, 'DNI inexistente -> no encontrado');
  ok((await call('GET', '/api/clientes/buscar?tipo=DNI', { token: caja })).status === 400, 'búsqueda sin número -> 400 (ya no filtra el padrón)');
  ok((await call('GET', '/api/clientes/sugerencias?q=4589', { token: caja })).data.length === 1, 'autocompletado por documento');
  ok((await call('GET', '/api/clientes/sugerencias?q=ramos', { token: caja })).data.length === 1, 'autocompletado por apellido');
  ok((await call('GET', '/api/clientes/sugerencias?q=ab', { token: caja })).data.length === 0, 'autocompletado exige 3 caracteres');

  // --- HU-02
  const nuevo = { tipo_documento: 'DNI', numero_documento: '12345678', nombres: 'Pedro Luis', apellidos: 'Soto Mena', fecha_nacimiento: '1990-02-03', correo: 'pedro@correo.com', telefono: '987654322', consentimiento_optin: true };
  let r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, numero_documento: '45891234' } });
  ok(r.status === 409 && r.data.existente.id_cliente === 1001, 'DNI duplicado -> 409', JSON.stringify(r.data));
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, consentimiento_optin: false } });
  ok(r.status === 400 && /autorización/.test(r.data.error), 'sin opt-in -> 400', JSON.stringify(r.data));
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, numero_documento: 'abc' } });
  ok(r.status === 400 && r.data.campos.numero_documento, 'DNI "abc" rechazado', JSON.stringify(r.data));
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, numero_documento: '1234567' } });
  ok(r.status === 400, 'DNI de 7 dígitos rechazado');
  r = await call('POST', '/api/clientes', { token: caja, body: { tipo_documento: 'DNI', nombres: 'Z' } });
  ok(r.status === 400, 'cuerpo incompleto -> 400 (antes era 500)', String(r.status));
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, nombres: '<script>alert(1)</script>' } });
  ok(r.status === 400 && r.data.campos.nombres, 'nombre con HTML rechazado');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, fecha_nacimiento: '2999-01-01' } });
  ok(r.status === 400 && r.data.campos.fecha_nacimiento, 'fecha de nacimiento futura rechazada');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, correo: 'no-es-correo' } });
  ok(r.status === 400 && r.data.campos.correo, 'correo inválido rechazado');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, nombres: 'Carlos Alberto', apellidos: 'Ramos Silva', fecha_nacimiento: '1988-05-14' } });
  ok(r.status === 422 && r.data.alerta_homonimo, 'homónimo -> 422');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, nombres: 'carlos  alberto', apellidos: 'RAMOS silva', fecha_nacimiento: '1988-05-14' } });
  ok(r.status === 422, 'homónimo detectado ignorando mayúsculas/espacios');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, origen_registro: 'Excel_ETL' } });
  ok(r.status === 201 && r.data.cliente.origen_registro === 'Caja', 'alta válida; el origen lo fija el servidor', JSON.stringify(r.data));
  const idNuevo = r.data.cliente.id_cliente;
  ok(r.data.cliente.id_cliente === 1005, 'id correlativo');
  r = await call('POST', '/api/clientes', { token: caja, body: nuevo });
  ok(r.status === 409, 'reintento del mismo documento -> 409');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...nuevo, numero_documento: '87654321', confirmar_homonimo: true } });
  ok(r.status === 201, 'homónimo confirmado se registra');
  const kp0 = (await call('GET', '/api/kpis', { token: ger })).data;
  ok(kp0.duplicados.detectados === 1, 'KPI de duplicados refleja el homónimo confirmado', JSON.stringify(kp0.duplicados));

  // --- Perfil completo: dirección, preferencias y RUC (funciones básicas del caso)
  const cat = (await call('GET', '/api/catalogos', { token: caja })).data;
  ok(cat.tipos_documento.includes('RUC') && cat.preferencia_juego.length >= 5 && cat.preferencia_gastronomia.length >= 5, 'catálogos incluyen RUC y preferencias');
  const empresa = { ...nuevo, tipo_documento: 'RUC', numero_documento: '20512345678', nombres: 'Inversiones Delta', apellidos: 'SAC', fecha_nacimiento: '2001-03-04', direccion: 'Av. Javier Prado 1500, San Isidro', preferencia_juego: 'Póker', preferencia_gastronomia: 'Parrilla' };
  r = await call('POST', '/api/clientes', { token: caja, body: { ...empresa, numero_documento: '12345678901' } });
  ok(r.status === 400 && r.data.campos.numero_documento, 'RUC con prefijo inválido rechazado', JSON.stringify(r.data));
  r = await call('POST', '/api/clientes', { token: caja, body: { ...empresa, numero_documento: '2051234567' } });
  ok(r.status === 400, 'RUC de 10 dígitos rechazado');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...empresa, preferencia_juego: 'Dados' } });
  ok(r.status === 400 && r.data.campos.preferencia_juego, 'preferencia fuera del catálogo rechazada');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...empresa, direccion: '<script>alert(1)</script>' } });
  ok(r.status === 400 && r.data.campos.direccion, 'dirección con HTML rechazada');
  r = await call('POST', '/api/clientes', { token: caja, body: { ...empresa, preferencia_juego: '', preferencia_gastronomia: '', direccion: '' } });
  ok(r.status === 201, 'dirección y preferencias son opcionales');
  const idRucSinPref = r.data.cliente.id_cliente;
  r = await call('POST', '/api/clientes', { token: caja, body: { ...empresa, numero_documento: '20512345679', nombres: 'Inversiones Omega' } });
  ok(r.status === 201 && r.data.cliente.tipo_documento === 'RUC' && r.data.cliente.direccion.includes('Javier Prado') && r.data.cliente.preferencia_juego === 'Póker', 'alta con RUC, dirección y preferencias', JSON.stringify(r.data));
  const idRuc = r.data.cliente.id_cliente;
  const fRuc = (await call('GET', `/api/clientes/${idRuc}/ficha`, { token: sac })).data;
  ok(fRuc.cliente.direccion.includes('San Isidro') && fRuc.cliente.preferencia_gastronomia === 'Parrilla', 'la ficha 360° devuelve dirección y preferencias');
  ok((await call('GET', '/api/clientes/buscar?tipo=RUC&numero=20512345679', { token: caja })).data.encontrado === true, 'búsqueda por RUC');
  ok((await call('GET', '/api/clientes/1001/ficha', { token: caja })).data.cliente.preferencia_juego === 'Póker', 'cliente de ejemplo con preferencias');
  const segPref = (await call('GET', '/api/segmentacion?preferencia=' + encodeURIComponent('Póker'), { token: mkt })).data;
  ok(segPref.clientes.length >= 2 && segPref.clientes.every(c => c.preferencia_juego === 'Póker') && segPref.clientes.some(c => c.nombre.includes('Carlos')), 'segmentación filtrada por preferencia de juego');
  ok((await call('GET', '/api/segmentacion?preferencia=Bingo', { token: mkt })).data.clientes.length === 0, 'filtro por preferencia sin coincidencias');
  void idRucSinPref;

  // --- Portal público de clientes (sin inicio de sesión)
  const pub = (m, u, body) => call(m, u, { body });
  const pcat = (await pub('GET', '/api/portal/catalogos')).data;
  ok(pcat.tipos_documento.includes('RUC') && pcat.preferencia_juego.length >= 5 && !pcat.sedes, 'catálogos públicos (sin datos internos)');
  const reg = { tipo_documento: 'DNI', numero_documento: '61234567', nombres: 'Mario Ernesto', apellidos: 'Salas Peña', fecha_nacimiento: '1985-09-10', correo: 'mario@correo.pe', telefono: '955111222', direccion: 'Av. Brasil 100, Lima', preferencia_juego: 'Bingo', preferencia_gastronomia: 'Cafetería', consentimiento_optin: true };
  r = await pub('POST', '/api/portal/registro', reg);
  const msgPortal = r.data.mensaje;
  ok(r.status === 202 && /Recibimos/.test(msgPortal), 'portal: registro aceptado (202)', JSON.stringify(r.data));
  const creado = (await call('GET', '/api/clientes/buscar?tipo=DNI&numero=61234567', { token: caja })).data;
  ok(creado.encontrado && creado.cliente.origen_registro === 'Web' && creado.cliente.direccion.includes('Brasil') && creado.cliente.preferencia_juego === 'Bingo', 'portal: la ficha se crea con Origen: Web y sus preferencias');
  r = await pub('POST', '/api/portal/registro', reg);
  ok(r.status === 202 && r.data.mensaje === msgPortal && Object.keys(r.data).length === 1, 'portal: documento repetido recibe la MISMA respuesta (no revela si existe)');
  ok((await call('GET', '/api/clientes?texto=61234567', { token: caja })).data.length === 1, 'portal: no se duplica la ficha');
  r = await pub('POST', '/api/portal/registro', { ...reg, numero_documento: '61234568', consentimiento_optin: false });
  ok(r.status === 400 && r.data.campos.consentimiento_optin, 'portal: exige opt-in');
  r = await pub('POST', '/api/portal/registro', { ...reg, numero_documento: '6123' });
  ok(r.status === 400 && r.data.campos.numero_documento, 'portal: valida el formato del documento');
  r = await pub('POST', '/api/portal/registro', { ...reg, numero_documento: '62345678', sitio_web: 'http://spam.example' });
  ok(r.status === 202, 'portal: el campo trampa recibe respuesta normal');
  ok((await call('GET', '/api/clientes/buscar?tipo=DNI&numero=62345678', { token: caja })).data.encontrado === false, 'portal: el bot (campo trampa) no crea ficha');
  r = await pub('POST', '/api/portal/registro', { ...reg, numero_documento: '63456789', nombres: 'Carlos Alberto', apellidos: 'Ramos Silva', fecha_nacimiento: '1988-05-14' });
  ok(r.status === 202 && !JSON.stringify(r.data).includes('Ramos') && !JSON.stringify(r.data).includes('1001'), 'portal: homónimo no se crea y no filtra datos del cliente existente');
  ok((await call('GET', '/api/clientes/buscar?tipo=DNI&numero=63456789', { token: caja })).data.encontrado === false, 'portal: el homónimo queda para revisión manual');
  ok((await call('GET', '/api/bitacora?limite=60', { token: ger })).data.some(b => /Revisión manual pendiente/.test(b.accion)), 'portal: revisión manual registrada en bitácora');
  r = await pub('POST', '/api/portal/consulta-reclamo', { codigo: 'inc-0501', tipo_documento: 'DNI', numero_documento: '45891234' });
  ok(r.status === 200 && r.data.codigo === 'INC-0501' && r.data.estado && r.data.mensaje && !r.data.cliente_nombre && !r.data.descripcion && !r.data.id_cliente, 'portal: consulta de reclamo devuelve solo lo mínimo');
  r = await pub('POST', '/api/portal/consulta-reclamo', { codigo: 'INC-0501', tipo_documento: 'DNI', numero_documento: '71234567' });
  ok(r.status === 404, 'portal: documento que no es del titular -> 404 genérico');
  r = await pub('POST', '/api/portal/consulta-reclamo', { codigo: 'INC-9999', tipo_documento: 'DNI', numero_documento: '45891234' });
  ok(r.status === 404, 'portal: código inexistente -> 404 genérico');
  r = await pub('POST', '/api/portal/consulta-reclamo', { codigo: 'INC-0501' });
  ok(r.status === 400, 'portal: consulta incompleta -> 400');
  await call('POST', '/api/integraciones/apis/webhook-web/falla', { token: ger });
  r = await pub('POST', '/api/portal/registro', { ...reg, numero_documento: '64567890' });
  ok(r.status === 503, 'portal: con el canal web caído responde 503');
  await call('POST', '/api/integraciones/apis/webhook-web/recuperar', { token: ger });
  let limitado = false;
  for (let i = 0; i < 12 && !limitado; i++) limitado = (await pub('POST', '/api/portal/registro', {})).status === 429;
  ok(limitado, 'portal: el límite de solicitudes por IP responde 429');

  // --- HU-04
  const proms = (await call('GET', '/api/promociones', { token: caja })).data;
  const vip = proms.find(p => p.segmento === 'VIP'), cena = proms.find(p => p.segmento === 'Frecuente'), vencida = proms.find(p => p.estado === 'Vencida');
  ok(vip && cena && vencida, 'promociones de ejemplo: vigente, vigente y vencida');
  r = await call('POST', '/api/promociones/validar', { token: caja, body: { id_promocion: vencida.id_promocion, sede_actual: 'Sede Norte' } });
  ok(r.data.valido === false && /venció/.test(r.data.mensaje), 'vencida rechazada');
  r = await call('POST', '/api/promociones/validar', { token: caja, body: { id_promocion: cena.id_promocion, sede_actual: 'Sede Norte' } });
  ok(r.data.valido === false && /solo en/.test(r.data.mensaje), 'sede incorrecta rechazada');
  r = await call('POST', '/api/promociones/validar', { token: caja, body: { id_promocion: vip.id_promocion, sede_actual: 'Sede Sur', tipo_documento: 'DNI', numero_documento: '71234567' } });
  ok(r.data.valido === false && /segmento/.test(r.data.mensaje), 'cliente de otro segmento rechazado');
  r = await call('POST', '/api/promociones/validar', { token: caja, body: { id_promocion: vip.id_promocion, sede_actual: 'Sede Sur', tipo_documento: 'DNI', numero_documento: '45891234' } });
  ok(r.data.valido === true, 'cupón válido aplicado');
  r = await call('POST', '/api/promociones/validar', { token: caja, body: { id_promocion: 999, sede_actual: 'Sede Sur' } });
  ok(r.status === 404, 'promoción inexistente -> 404');
  const bit = (await call('GET', '/api/bitacora?limite=50', { token: ger })).data;
  ok(bit.some(b => /RECHAZADO/.test(b.accion)), 'intento rechazado queda en la bitácora');
  ok(bit.some(b => b.usuario === 'cmendoza@atlanticcity.com.pe'), 'bitácora usa el usuario real del token');
  const hoy = new Date(); const f = d => new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + d);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  r = await call('POST', '/api/promociones', { token: mkt, body: { nombre: 'Prueba Flash', segmento: 'Nuevo', sede: 'Sede Sur', fecha_inicio: iso(f(-1)), fecha_fin: iso(f(5)), emitidos: 30 } });
  ok(r.status === 201 && r.data.estado === 'Vigente', 'MKT crea campaña', JSON.stringify(r.data));
  r = await call('POST', '/api/promociones', { token: mkt, body: { nombre: 'Mala', segmento: 'Nuevo', sede: 'Sede Sur', fecha_inicio: iso(f(5)), fecha_fin: iso(f(1)), emitidos: 30 } });
  ok(r.status === 400, 'campaña con fin < inicio rechazada');
  r = await call('POST', '/api/promociones', { token: mkt, body: { nombre: 'Futura', segmento: 'VIP', sede: 'Todas', fecha_inicio: iso(f(3)), fecha_fin: iso(f(9)), emitidos: 10 } });
  const futuraId = r.data.id_promocion;
  ok(r.data.estado === 'Programada', 'campaña futura queda Programada');
  r = await call('POST', '/api/promociones/validar', { token: caja, body: { id_promocion: futuraId, sede_actual: 'Sede Sur' } });
  ok(r.data.valido === false && /inicia/.test(r.data.mensaje), 'campaña programada rechazada en caja');

  // --- HU-05 / HU-06
  let inc = (await call('GET', '/api/incidencias', { token: sac })).data;
  const t501 = inc.find(i => i.id_incidencia === 501);
  ok(t501.sla === 'rojo' && t501.prioridad === 'Crítica' && t501.horas_transcurridas > 28, 'INC-0501 en rojo por horas reales', JSON.stringify(t501));
  ok(inc.find(i => i.id_incidencia === 503).sla === 'ambar', 'INC-0503 en ámbar (16 h)');
  ok(inc.find(i => i.id_incidencia === 504).sla === 'verde', 'INC-0504 en verde (3 h)');
  ok(inc[0].sla === 'rojo', 'la bandeja ordena por criticidad');
  ok((await call('GET', '/api/incidencias/resumen', { token: sac })).data.rojo === 1, 'resumen SLA');
  r = await call('POST', '/api/incidencias', { token: sac, body: { numero_documento: '45891234', sede: 'Sede Norte', categoria: 'Restaurante', urgencia: 'Baja', descripcion: 'Prueba de ticket nuevo' } });
  ok(r.status === 201 && r.data.estado === 'Pendiente' && r.data.horas_transcurridas < 0.1 && /^INC-\d{4}$/.test(r.data.codigo) && r.data.fecha_registro, 'ticket nuevo: código único, Pendiente, con fecha/hora', JSON.stringify(r.data));
  const idTk = r.data.id_incidencia;
  r = await call('POST', '/api/incidencias', { token: sac, body: { numero_documento: '00000000', sede: 'Sede Norte', categoria: 'Restaurante', urgencia: 'Baja', descripcion: 'Cliente inexistente' } });
  ok(r.status === 404, 'ticket de cliente inexistente -> 404');
  r = await call('POST', '/api/incidencias', { token: sac, body: { numero_documento: '45891234', sede: 'X', categoria: 'Restaurante', urgencia: 'Baja', descripcion: 'sede mala' } });
  ok(r.status === 400, 'ticket con sede inválida -> 400');
  r = await call('PUT', `/api/incidencias/${idTk}/estado`, { token: sac, body: { estado: 'En Proceso' } });
  ok(r.status === 200 && r.data.estado === 'En Proceso', 'Pendiente -> En Proceso');
  r = await call('PUT', `/api/incidencias/${idTk}/estado`, { token: sac, body: { estado: 'Resuelto' } });
  ok(r.status === 200 && r.data.estado === 'Resuelto' && r.data.historial.length === 3, 'En Proceso -> Resuelto con historial');
  r = await call('PUT', `/api/incidencias/${idTk}/estado`, { token: sac, body: { estado: 'En Proceso' } });
  ok(r.status === 409, 'no se reabre un ticket resuelto');
  r = await call('PUT', '/api/incidencias/501/estado', { token: sac, body: { estado: 'En Proceso' } });
  ok(r.status === 200 && r.data.sla === 'verde', 'al cambiar de estado el SLA se reinicia');
  ok((await call('GET', '/api/incidencias/resumen', { token: sac })).data.rojo === 0, 'resumen SLA sin rojos tras atender');
  const f1 = (await call('GET', '/api/clientes/1001/ficha', { token: sac })).data;
  ok(f1.incidencias.length >= 2 && new Date(f1.incidencias[0].fecha_registro) <= new Date(f1.incidencias[1].fecha_registro), 'historial cronológico por cliente');

  // --- HU-03
  let seg = (await call('GET', '/api/segmentacion', { token: mkt })).data;
  ok(seg.resumen.VIP === 1 && seg.clientes.length >= 4, 'segmentación con resumen');
  seg = (await call('GET', '/api/segmentacion?segmento=VIP', { token: mkt })).data;
  ok(seg.clientes.length === 1 && seg.clientes[0].nombre.includes('Carlos'), 'filtro por segmento');
  r = await call('PUT', '/api/segmentacion/reglas', { token: mkt, body: { vip_visitas: 3, vip_gasto: 500, frecuente_visitas: 2 } });
  ok(r.status === 200, 'MKT cambia reglas');
  seg = (await call('GET', '/api/segmentacion', { token: mkt })).data;
  ok(seg.clientes.find(c => c.nombre.includes('Lucía')).segmento_sugerido === 'VIP', 'segmento sugerido refleja las reglas nuevas antes del cierre');
  r = await call('POST', '/api/segmentacion/cierre-diario', { token: mkt });
  ok(r.status === 200 && r.data.reclasificados >= 1, 'cierre diario reclasifica', JSON.stringify(r.data));
  r = await call('PUT', '/api/segmentacion/reglas', { token: mkt, body: { vip_visitas: 1, vip_gasto: 0, frecuente_visitas: 5 } });
  ok(r.status === 400, 'reglas incoherentes rechazadas');
  await call('PUT', '/api/segmentacion/reglas', { token: mkt, body: { vip_visitas: 6, vip_gasto: 2000, frecuente_visitas: 2 } });
  await call('POST', '/api/segmentacion/cierre-diario', { token: mkt });

  // --- HU-07
  const web = { tipo_documento: 'DNI', numero_documento: '33445566', nombres: 'Ana María', apellidos: 'Lead Digital', fecha_nacimiento: '1993-04-05', correo: 'ana@web.pe', telefono: '999111222', consentimiento_optin: true };
  r = await call('POST', '/api/webhook/formulario-web', { body: web });
  ok(r.status === 401, 'webhook sin clave -> 401');
  r = await call('POST', '/api/webhook/formulario-web', { body: web, headers: { 'X-Webhook-Key': 'incorrecta' } });
  ok(r.status === 401, 'webhook con clave errónea -> 401');
  r = await call('POST', '/api/webhook/formulario-web', { body: web, headers: { 'X-Webhook-Key': 'demo-webhook-key' } });
  ok(r.status === 201 && r.data.cliente.origen_registro === 'Web' && r.data.procesado_en_ms < 3000, 'webhook crea cliente con Origen: Web en < 3 s', JSON.stringify(r.data));
  r = await call('POST', '/api/webhook/formulario-web', { body: { ...web, consentimiento_optin: false }, headers: { 'X-Webhook-Key': 'demo-webhook-key' } });
  ok(r.status === 400, 'webhook sin opt-in rechazado');
  const visible = (await call('GET', '/api/clientes/buscar?tipo=DNI&numero=33445566', { token: caja })).data;
  ok(visible.encontrado && visible.cliente.origen_registro === 'Web', 'el lead web ya es visible en caja');

  // --- HU-08 / HU-09
  r = await call('POST', '/api/integraciones/apis/caja-norte/falla', { token: ger });
  ok(r.status === 200 && r.data.estado === 'Con falla', 'GERENCIA simula falla de API');
  let integ = (await call('GET', '/api/integraciones', { token: ger })).data;
  ok(integ.errores.some(e => /Sede Norte/.test(e.api)) && integ.apis.find(a => a.id === 'caja-norte').estado === 'Con falla', 'la falla queda en el log de errores');
  ok((await call('POST', '/api/integraciones/apis/caja-norte/falla', { token: mkt })).status === 403, 'MKT no puede alterar APIs');
  r = await call('POST', '/api/webhook/formulario-web', { body: web, headers: { 'X-Webhook-Key': 'demo-webhook-key' } });
  await call('POST', '/api/integraciones/apis/webhook-web/falla', { token: ger });
  r = await call('POST', '/api/webhook/formulario-web', { body: { ...web, numero_documento: '33445500' }, headers: { 'X-Webhook-Key': 'demo-webhook-key' } });
  ok(r.status === 503, 'con el canal web caído el webhook responde 503');
  await call('POST', '/api/integraciones/apis/webhook-web/recuperar', { token: ger });
  await call('POST', '/api/integraciones/apis/caja-norte/recuperar', { token: ger });
  const a1 = (await call('GET', '/api/automatizacion', { token: ger })).data;
  ok(a1.tareas.some(t => t.tipo === 'Saludo de cumpleaños'), 'saludo de cumpleaños generado para el cliente que cumple hoy');
  const n1 = a1.tareas.filter(t => t.tipo === 'Saludo de cumpleaños').length;
  r = await call('POST', '/api/automatizacion/ejecutar', { token: mkt });
  ok(r.status === 200 && r.data.cumpleanos_enviados === 0 && r.data.cumpleanos_omitidos_duplicado >= 1, 'segunda ejecución NO duplica el saludo', JSON.stringify(r.data));
  const a2 = (await call('GET', '/api/automatizacion', { token: ger })).data;
  ok(a2.tareas.filter(t => t.tipo === 'Saludo de cumpleaños').length === n1, 'un solo saludo por cumpleaños');
  ok(a2.tareas.filter(t => t.tipo === 'Alerta SLA 24h').length === 1, 'una sola alerta SLA por ticket');
  ok((await call('POST', '/api/automatizacion/ejecutar', { token: caja })).status === 403, 'CAJA no ejecuta automatizaciones');

  // --- HU-10 / 11 / 12
  const k = (await call('GET', '/api/kpis', { token: ger })).data;
  ok(k.clientes_activos >= 4 && k.visitas_por_dia.length === 30 && k.ingresos_por_sede.length === 3, 'KPIs globales');
  ok(k.calculado_en_ms < 3000, 'KPIs calculados en < 3 s');
  const kS = (await call('GET', '/api/kpis?sede=Sede%20Sur', { token: ger })).data;
  ok(kS.ingresos_por_sede.length === 1 && kS.visitas_total < k.visitas_total, 'filtro por sede');
  const kR = (await call('GET', '/api/kpis?desde=2000-01-01&hasta=2000-01-10', { token: ger })).data;
  ok(kR.visitas_total === 0 && kR.visitas_por_dia.length === 10, 'filtro por rango de fechas');
  ok((await call('GET', '/api/kpis?desde=2026-13-45', { token: ger })).status === 400, 'rango inválido -> 400');
  ok((await call('GET', '/api/kpis?desde=2026-05-10&hasta=2026-05-01', { token: ger })).status === 400, 'desde > hasta -> 400');
  ok((await call('GET', '/api/kpis?sede=Atlantis', { token: ger })).status === 400, 'sede inválida -> 400');
  const rc = (await call('GET', '/api/reportes/canje', { token: mkt })).data;
  const pv = rc.promociones.find(p => p.segmento === 'VIP');
  ok(pv.por_sede.length === 3 && pv.canjes >= 48 && Math.abs(pv.tasa_pct - 80) < 5, 'reporte de canje por sede', JSON.stringify(pv));
  ok(rc.por_segmento.length === 3, 'reporte de canje por segmento');
  const top = (await call('GET', '/api/reportes/top-clientes?orden=gasto', { token: ger })).data;
  ok(top.clientes[0].nombre.includes('Carlos') && top.clientes[0].gasto >= top.clientes[1].gasto, 'top clientes por gasto');
  const top2 = (await call('GET', '/api/reportes/top-clientes?orden=visitas', { token: ger })).data;
  ok(top2.clientes[0].visitas >= top2.clientes[1].visitas, 'top clientes por visitas');

  // --- documentación técnica (diccionario de datos en vivo)
  const esq = await call('GET', '/api/documentacion/esquema', { token: ger });
  ok(esq.status === 200 && esq.data.tablas.length === 18 && esq.data.relaciones >= 20, 'documentación: el esquema real tiene 18 tablas y sus relaciones', JSON.stringify(esq.data).slice(0, 80));
  const tCliente = esq.data.tablas.find(t => t.nombre === 'cliente');
  ok(tCliente.columnas.find(c => c.nombre === 'id_cliente').pk && tCliente.columnas.find(c => c.nombre === 'id_segmento').fk.tabla === 'segmento', 'documentación: indica llaves primarias y foráneas');
  ok(tCliente.columnas.find(c => c.nombre === 'correo').cifrada && !tCliente.columnas.find(c => c.nombre === 'nombres').cifrada, 'documentación: marca las columnas cifradas');
  ok(tCliente.columnas.find(c => c.nombre === 'saldo_disponible').tipo === 'NUMBER(10,2)', 'documentación: muestra el tipo de diseño (NUMBER(10,2))');
  ok(!esq.data.tablas.find(t => t.nombre === 'promocion').columnas.some(c => c.nombre === 'emitidos'), '3NF: promocion no guarda el total emitido (se calcula)');
  ok(esq.data.tablas.find(t => t.nombre === 'incidencia_historial').columnas.find(c => c.nombre === 'id_usuario').fk.tabla === 'usuario', '3NF: el historial referencia al usuario por llave foránea');
  ok((await call('GET', '/api/documentacion/esquema', { token: mkt })).status === 403 && (await call('GET', '/api/documentacion/esquema', { token: caja })).status === 403, 'documentación: solo Gerencia accede al esquema');

  // --- permisos para el frontend
  const yo = (await call('GET', '/api/auth/yo', { token: caja })).data.usuario;
  ok(yo.rol === 'CAJA' && yo.permisos.includes('clientes:crear') && !yo.permisos.includes('kpis:ver'), '/auth/yo devuelve permisos del rol');
  ok((await call('GET', '/api/no-existe', { token: ger })).status === 404, 'ruta desconocida -> 404 JSON');

  // --- cabeceras de seguridad
  const h = await fetch(base + '/');
  ok(h.status === 200 && h.headers.get('content-security-policy') && h.headers.get('x-frame-options') === 'DENY', 'cabeceras de seguridad (CSP, X-Frame-Options)');
  const csp = h.headers.get('content-security-policy');
  ok(!/https?:\/\//.test(csp), 'CSP sin dominios externos (todo se sirve localmente)', csp);
  const cssBs = await fetch(base + '/vendor/bootstrap/css/bootstrap.min.css');
  const fuente = await fetch(base + '/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2');
  const jsBs = await fetch(base + '/vendor/bootstrap/js/bootstrap.bundle.min.js');
  ok(cssBs.status === 200 && fuente.status === 200 && jsBs.status === 200, 'Bootstrap y Bootstrap Icons se sirven localmente');
  const htmls = await Promise.all(['/', '/portal.html'].map(async u => (await fetch(base + u)).text()));
  ok(htmls.every(t => !/cdn\.jsdelivr|https?:\/\/(?!localhost)/.test(t.replace(/<!--[\s\S]*?-->/g, ''))), 'las páginas no cargan recursos de internet');
  ok((await fetch(base + '/portal.html')).status === 200, 'el portal de clientes se sirve sin sesión');

  // --- HTTPS (solo si existe el certificado local: npm run cert)
  const fsx = require('fs');
  const certPath = path.join(__dirname, '..', 'certs', 'localhost.crt');
  if (fsx.existsSync(certPath) && fsx.existsSync(path.join(__dirname, '..', 'certs', 'localhost.key'))) {
    process.env.HTTPS = '1';
    const { servidor, https: esSeguro } = app.crearServidor();
    delete process.env.HTTPS;
    await new Promise(res => servidor.listen(0, res));
    const resp = await new Promise((res, rej) => {
      require('https').get({ host: '127.0.0.1', port: servidor.address().port, path: '/api/salud', rejectUnauthorized: false }, r2 => {
        const proto = r2.socket.getProtocol();
        let cuerpo = ''; r2.on('data', d => { cuerpo += d; }); r2.on('end', () => res({ status: r2.statusCode, headers: r2.headers, proto, cuerpo }));
      }).on('error', rej);
    });
    ok(esSeguro && resp.status === 200 && JSON.parse(resp.cuerpo).ok === true, 'HTTPS: el servidor responde por TLS');
    ok(/^TLSv1\.[23]$/.test(resp.proto), 'HTTPS: protocolo TLS 1.2 o superior', resp.proto);
    ok(!!resp.headers['strict-transport-security'], 'HTTPS: cabecera HSTS presente');
    await new Promise(res => servidor.close(res));
  } else {
    console.log('(prueba HTTPS omitida: ejecute "npm run cert" para generar el certificado)');
  }

  srv.close();
  require('./_registro').guardar('api', REG);
  console.log(`\nRESULTADO:${pass} pruebas OK, ${fail} fallas`);
  falla.forEach(f => console.log('  FALLA: ' + f));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('Error en la prueba', e); process.exit(2); });
