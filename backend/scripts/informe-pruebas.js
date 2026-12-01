/**
 * Ejecuta todas las pruebas y guarda sus resultados en backend/test/resultados/*.json
 *   npm run informe
 * Esos archivos son la evidencia de ejecución que se anexa al Plan de Pruebas.
 */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const suites = ['unitarias', 'api', 'basedatos'];
let fallo = false;
for (const s of suites) {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'test', `${s === 'api' ? 'api' : s}.test.js`)],
    { env: { ...process.env, GUARDAR_RESULTADOS: '1' }, encoding: 'utf8' });
  process.stdout.write(r.stdout || '');
  if (r.status !== 0) { fallo = true; process.stderr.write(r.stderr || ''); }
}
let total = 0, aprobadas = 0;
for (const s of suites) {
  const f = path.join(__dirname, '..', 'test', 'resultados', `${s}.json`);
  if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  total += j.total; aprobadas += j.aprobadas;
}
console.log(`\nTOTAL: ${aprobadas}/${total} pruebas aprobadas. Evidencia en backend/test/resultados/`);
process.exit(fallo ? 1 : 0);
