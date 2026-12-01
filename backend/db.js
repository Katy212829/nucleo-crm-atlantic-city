/**
 * CAPA DE ACCESO A DATOS: SQLite (módulo integrado de Node.js)
 * Proyecto: Núcleo CRM - Atlantic City (Grupo 4)
 *
 * - Motor: SQLite mediante `node:sqlite` (incluido en Node.js 22.13 o superior; no requiere instalar nada).
 * - Esquema: se crea ejecutando el MISMO script del proyecto (database/script_nucleo_crm.sql), parte DDL,
 *   con una traducción mecánica de los tipos de Oracle. Lo que se verifica es lo que corre.
 * - Archivo: backend/data/crm.db (variable DB_FILE / DATA_DIR). Con PERSIST=off la base vive solo en memoria
 *   (la usan las pruebas automáticas).
 * - Todas las consultas usan parámetros (?), nunca se concatenan valores en el SQL.
 */
'use strict';

const fs = require('fs');
const path = require('path');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (e) {
  throw new Error(`Este piloto usa el SQLite integrado de Node.js: se requiere Node.js 22.13 o superior (versión actual: ${process.version}).`);
}

const PERSISTE = process.env.PERSIST !== 'off';
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ARCHIVO = PERSISTE ? (process.env.DB_FILE || path.join(DIR, 'crm.db')) : ':memory:';
const SCRIPT_SQL = process.env.SCHEMA_FILE || path.join(__dirname, '..', 'database', 'script_nucleo_crm.sql');

const normalizar = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Traducción mecánica de los tipos y atajos de Oracle a SQLite (los mismos que usa database/verificar_sql.py) */
function traducirOracle(sql) {
  return sql
    .replace(/DEFAULT SYSDATE/g, 'DEFAULT CURRENT_DATE')
    .replace(/NUMBER\(\d+\) PRIMARY KEY/g, 'INTEGER PRIMARY KEY')      // equivale a la identidad/secuencia de Oracle
    .replace(/NUMBER\(\d+(?:,\d+)?\)/g, 'NUMERIC')
    .replace(/VARCHAR2\(\d+\)/g, 'TEXT')
    .replace(/\bTIMESTAMP\b(?! DEFAULT)/g, 'TEXT');
}

/** Parte de definición (DDL) del script: todo lo que va antes de la sección de datos iniciales */
function leerDDL() {
  const sql = fs.readFileSync(SCRIPT_SQL, 'utf8');
  const i = sql.search(/^-- DATOS INICIALES/m);
  return i < 0 ? sql : sql.slice(0, i);
}

let conexion = null;
const preparadas = new Map();

function abrir() {
  if (conexion) return conexion;
  if (PERSISTE) fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
  conexion = new DatabaseSync(ARCHIVO);
  conexion.exec('PRAGMA foreign_keys = ON');
  conexion.exec('PRAGMA synchronous = NORMAL');
  conexion.function('normalizar', { deterministic: true }, v => normalizar(v));   // comparar sin tildes ni mayúsculas
  const existe = conexion.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='cliente'").get();
  if (!existe) {
    conexion.exec('BEGIN');
    try { conexion.exec(traducirOracle(leerDDL())); conexion.exec('COMMIT'); } catch (e) { conexion.exec('ROLLBACK'); throw e; }
  }
  return conexion;
}

const limpiar = params => params.map(p => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

function preparar(sql) {
  let s = preparadas.get(sql);
  if (!s) { s = abrir().prepare(sql); preparadas.set(sql, s); }
  return s;
}

/** Una fila (objeto) o undefined */
const get = (sql, ...params) => preparar(sql).get(...limpiar(params));
/** Todas las filas (arreglo de objetos) */
const all = (sql, ...params) => preparar(sql).all(...limpiar(params));
/** INSERT / UPDATE / DELETE: devuelve { changes, id } */
function run(sql, ...params) {
  const r = preparar(sql).run(...limpiar(params));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}

/** Ejecuta varias operaciones como una transacción (todo o nada). Admite anidamiento simple. */
let profundidad = 0;
function tx(fn) {
  abrir();
  if (profundidad > 0) return fn();
  profundidad++;
  conexion.exec('BEGIN');
  try {
    const r = fn();
    conexion.exec('COMMIT');
    return r;
  } catch (e) {
    conexion.exec('ROLLBACK');
    throw e;
  } finally {
    profundidad--;
  }
}

function cerrar() {
  if (!conexion) return;
  preparadas.clear();
  try { conexion.close(); } catch (e) { /* ya cerrada */ }
  conexion = null;
}

/** Borra el archivo de la base (npm run reset). El servidor debe estar apagado. */
function reiniciar() {
  cerrar();
  let borrado = false;
  for (const f of [ARCHIVO, `${ARCHIVO}-journal`, `${ARCHIVO}-wal`, `${ARCHIVO}-shm`]) {
    if (PERSISTE && fs.existsSync(f)) { fs.unlinkSync(f); borrado = true; }
  }
  return borrado;
}

module.exports = { abrir, get, all, run, tx, cerrar, reiniciar, normalizar, traducirOracle, leerDDL, PERSISTE, ARCHIVO, SCRIPT_SQL };
