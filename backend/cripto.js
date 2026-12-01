/**
 * CIFRADO A NIVEL DE COLUMNA (AES-256-GCM)
 * Proyecto: Núcleo CRM - Atlantic City (Grupo 4)
 *
 * SQLite no cifra su archivo, así que los datos de contacto y el saldo del cliente se cifran ANTES de
 * guardarlos (correo, teléfono, dirección y saldo). Cada valor lleva su propio IV aleatorio y su etiqueta
 * de autenticación GCM: si alguien altera una celda, al leerla falla el descifrado.
 * Formato guardado:  enc1:<base64( iv(12) | etiqueta(16) | datos )>
 *
 * Clave: variable de entorno DATA_KEY (recomendado). Si no existe, se crea una clave local de demostración
 * en backend/data/store.key. Nombre, documento y fecha de nacimiento quedan en claro porque el sistema los
 * busca con SQL; en producción se complementa con cifrado de disco / TDE.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PREFIJO = 'enc1:';
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const KEYFILE = path.join(DIR, 'store.key');

let claveCache = null;

function obtenerClave() {
  if (claveCache) return claveCache;
  if (process.env.DATA_KEY) {
    claveCache = crypto.scryptSync(process.env.DATA_KEY, 'nucleo-crm-atlantic-city', 32);
  } else if (process.env.PERSIST === 'off') {
    claveCache = crypto.randomBytes(32);            // base en memoria: clave efímera
  } else {
    fs.mkdirSync(DIR, { recursive: true });
    if (fs.existsSync(KEYFILE)) {
      claveCache = Buffer.from(fs.readFileSync(KEYFILE, 'utf8').trim(), 'hex');
    } else {
      claveCache = crypto.randomBytes(32);
      fs.writeFileSync(KEYFILE, claveCache.toString('hex'), { mode: 0o600 });
      console.warn('[cripto] Se generó una clave local de demostración en data/store.key. En producción defina DATA_KEY.');
    }
  }
  return claveCache;
}

/** Cifra un valor; null o cadena vacía se guardan como NULL */
function cifrar(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', obtenerClave(), iv);
  const datos = Buffer.concat([cipher.update(String(valor), 'utf8'), cipher.final()]);
  return PREFIJO + Buffer.concat([iv, cipher.getAuthTag(), datos]).toString('base64');
}

/** Descifra un valor guardado; NULL devuelve cadena vacía. Lanza error si fue alterado o la clave no corresponde. */
function descifrar(guardado) {
  if (guardado === null || guardado === undefined || guardado === '') return '';
  const texto = String(guardado);
  if (!texto.startsWith(PREFIJO)) throw new Error('Valor sin cifrar en una columna protegida');
  const buf = Buffer.from(texto.slice(PREFIJO.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', obtenerClave(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

const esCifrado = v => typeof v === 'string' && v.startsWith(PREFIJO);

module.exports = { cifrar, descifrar, esCifrado, PREFIJO, KEYFILE };
