/**
 * Registro de resultados de las pruebas (evidencia para el Plan de Pruebas).
 * Si la variable GUARDAR_RESULTADOS está activa, cada suite escribe test/resultados/<suite>.json
 * con el nombre y el resultado de cada prueba. Se usa con:  npm run informe
 */
'use strict';
const fs = require('fs');
const path = require('path');

function guardar(suite, registro) {
  if (!process.env.GUARDAR_RESULTADOS) return;
  const dir = path.join(__dirname, 'resultados');
  fs.mkdirSync(dir, { recursive: true });
  const fallas = registro.filter(r => !r[1]).length;
  fs.writeFileSync(path.join(dir, `${suite}.json`), JSON.stringify({
    suite, ejecutado: new Date().toISOString(), node: process.version,
    total: registro.length, aprobadas: registro.length - fallas, fallas,
    pruebas: registro.map(([nombre, ok]) => ({ nombre, ok }))
  }, null, 1));
}

module.exports = { guardar };
