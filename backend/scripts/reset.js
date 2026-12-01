/**
 * Restaura los datos de ejemplo: borra el archivo de la base de datos SQLite (backend/data/crm.db).
 * Ejecutar con el servidor APAGADO:  npm run reset
 * Úselo antes de la sustentación para que el SLA, las promociones y los tickets vuelvan al estado de la demostración.
 * (La clave de cifrado data/store.key se conserva.)
 */
'use strict';
const db = require('../db');

if (!db.PERSISTE) {
  console.log('PERSIST=off: la base vive solo en memoria, no hay archivo que borrar.');
} else if (db.reiniciar()) {
  console.log('Base de datos restaurada: se borró', db.ARCHIVO);
  console.log('Al iniciar el servidor se creará de nuevo con los datos de ejemplo.');
} else {
  console.log('No había base de datos que borrar:', db.ARCHIVO);
}
