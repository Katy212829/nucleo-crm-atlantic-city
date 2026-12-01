/**
 * Crea un certificado TLS autofirmado para localhost (solo para desarrollo / demostración).
 *   npm run cert        -> genera backend/certs/localhost.crt y localhost.key
 *   npm run start:https -> inicia el servidor con HTTPS
 * El navegador mostrará una advertencia porque el certificado no lo emite una autoridad reconocida;
 * en producción se usa un certificado real (TLS_CERT / TLS_KEY).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const selfsigned = require('selfsigned');

(async () => {
  const dias = 365;
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'localhost' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate: new Date(Date.now() + dias * 864e5),
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, { type: 7, ip: '::1' }] }
    ]
  });
  const dir = path.join(__dirname, '..', 'certs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'localhost.crt'), pems.cert);
  fs.writeFileSync(path.join(dir, 'localhost.key'), pems.private, { mode: 0o600 });
  console.log(`Certificado creado (válido ${dias} días) en ${dir}`);
  console.log('Inicie con HTTPS:  npm run start:https   ->  https://localhost:4000');
})().catch(e => { console.error('No se pudo crear el certificado:', e.message); process.exit(1); });
