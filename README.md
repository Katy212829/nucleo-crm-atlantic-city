# Núcleo CRM - Atlantic City (Sistema Piloto Web - Grupo 4)

Piloto del curso **Desarrollo de los componentes de la capa de vista**. Implementa las 12 Historias de Usuario (HU-01 a HU-12) y las 11 pantallas (UI-01 a UI-11) de la presentación de la Fase 3, con arquitectura en 3 capas:

| Capa | Carpeta | Tecnología |
|---|---|---|
| **Vista (Frontend)** | `frontend/` | HTML5, CSS3, Bootstrap 5, JavaScript ES6+ (framework de interfaz: Bootstrap 5; un módulo JS por pantalla) |
| **Lógica de negocio (Backend)** | `backend/` | Node.js + Express.js, API RESTful (JSON), autenticación JWT HS256 y RBAC |
| **Datos** | `database/` y `backend/db.js`, `backend/data.js` | Base de datos **SQLite** (archivo `backend/data/crm.db`) con 18 tablas, llaves foráneas y restricciones. Su esquema se crea ejecutando el mismo script SQL del proyecto (`database/script_nucleo_crm.sql`, diseñado en dialecto Oracle). La lógica de negocio usa consultas SQL con parámetros |
| **Portal del cliente** | `frontend/portal.html` | Página pública (sin login) de registro en línea y consulta de reclamos |

---

## Cómo ejecutar (Visual Studio Code)

0. **Requisito:** Node.js **22.13 o superior** (comprueba con `node --version`). La base de datos SQLite viene integrada en Node.js: no se instala nada más.
1. Abre la carpeta `Nucleo_CRM_Atlantic_City` en VS Code y una terminal (`Ctrl + Ñ`).
2. Instala dependencias e inicia el servidor:
   ```bash
   cd backend
   npm install
   npm start
   ```
3. Abre **http://localhost:4000** (sistema interno) y **http://localhost:4000/portal.html** (portal de clientes) en Chrome o Edge. El frontend lo sirve el mismo servidor; no abras los `.html` con doble clic. **No se necesita internet**: Bootstrap se instala con `npm install` y se sirve localmente.
4. Pruebas automáticas (277 verificaciones: 86 unitarias, 149 de API/portal/TLS y 42 de base de datos): `npm test`.

## Documentación entregable (carpeta `docs/`)

| Archivo | Contenido |
|---|---|
| `Plan_de_Pruebas.docx` | Plan de pruebas (Word): estrategia, 58 casos, resultados de las 277 pruebas, defectos corregidos y plantillas de validación |
| `Documentacion_Tecnica.docx` | Análisis de necesidades, arquitectura, diagrama de base de datos, 3FN, diccionario de datos, seguridad, API y control de versiones |
| `Manual_de_Usuario.docx` | Manual con capturas por perfil, portal, mensajes frecuentes y glosario |
| `Libreto_Sustentacion.docx` | Guion para 5 expositores, preguntas probables y plan B |
| `img/` | Capturas del sistema y diagramas (PNG) |

Los diagramas del sistema se vuelven a generar con `npm run diagramas`. Para exportar a PDF, abra cada `.docx` en Word y use *Guardar como → PDF*.

| Comando (dentro de `backend`) | Qué hace |
|---|---|
| `npm start` | Inicia el servidor en HTTP (puerto 4000) |
| `npm run cert` y luego `npm run start:https` | Crea un certificado local y sirve todo por **HTTPS (TLS)** en `https://localhost:4000` (el navegador avisará que el certificado es autofirmado) |
| `npm run reset` | Con el servidor apagado, borra la base de datos (`backend/data/crm.db`); al iniciar se recrea con los datos de ejemplo |
| `npm test` | Ejecuta todas las pruebas |
| `npm run informe` | Ejecuta las pruebas y guarda los resultados en `backend/test/resultados/` |
| `npm run diagramas` | Regenera los diagramas de arquitectura y de base de datos desde el esquema real |
| `python ../database/verificar_sql.py` | Ejecuta el script SQL en SQLite y verifica tablas, llaves y restricciones |

Si el puerto 4000 está ocupado: `$env:PORT=4100; npm start` (PowerShell) y entra a `http://localhost:4100`.

> **Base de datos:** los datos viven en `backend/data/crm.db` (SQLite) y **se conservan al reiniciar el servidor**; cada cambio se confirma con una transacción. Las fechas de ejemplo son relativas al día en que se creó la base, por lo que **antes de la sustentación ejecuta `npm run reset`** para que el ticket en rojo, las promociones vigentes y los KPIs vuelvan a su estado de demostración.
>
> **Para ver las tablas y escribir tus propias consultas SQL:** abre `backend/data/crm.db` con la extensión *SQLite Viewer* de VS Code o con *DB Browser for SQLite* (si lo abres mientras el servidor corre, hazlo en modo solo lectura).
>
> Si en `backend/data` quedó un archivo `store.enc` de una versión anterior, ya no se usa: puedes borrarlo. Si quieres compartir la carpeta, elimina antes `backend/data` y `backend/certs` (contienen la clave local de demostración y la llave del certificado).

## Usuarios de demostración (clave: `Demo2026!`)

| Perfil | Correo | Qué puede hacer |
|---|---|---|
| Recepcionista / Caja | `cmendoza@atlanticcity.com.pe` | Buscar y registrar clientes, validar cupones, crear incidencias. **No ve saldo ni gasto.** |
| Servicio al Cliente | `dparedes@atlanticcity.com.pe` | Consultar clientes, crear/atender/resolver incidencias y ver el monitor SLA. |
| Marketing | `mrojas@atlanticcity.com.pe` | Segmentación, campañas, reporte de canje, KPIs. Ve saldo y gasto. |
| Gerencia General / TI | `vtorres@atlanticcity.com.pe` | Todo: KPIs, ranking Top clientes (HU-12), integraciones, bitácora de auditoría. |

El **permiso lo decide el servidor** (respuesta 403 si el perfil no corresponde); la interfaz solo oculta lo que el servidor no permite.

---

## Trazabilidad HU → pantalla

La matriz del PPT de la Fase 3 (historia de usuario → pantalla) se resume aquí. «Productivo» significa que el módulo usa la base de datos real del piloto; «Prototipo» significa que funciona con datos de ejemplo y sus conexiones externas están simuladas.

| HU | Pantalla | Dónde verla | Estado |
|---|---|---|---|
| HU-01 | UI-01 Buscador unificado con autocompletado | Perfiles y Registro | Productivo |
| HU-02 | UI-02 Registro único con modal de duplicidad/homónimo | Perfiles y Registro | Productivo |
| HU-03 | UI-03 Matriz de segmentación (filtros por segmento, sede y preferencia; reglas, CSV, cierre diario) | Segmentación | Prototipo |
| HU-04 | UI-04 Gestor de campañas con calendario + validador | Promociones y Canje | Prototipo |
| HU-05 | UI-05 Bandeja de incidencias con historial por cliente | Incidencias y SLA | Productivo |
| HU-06 | UI-06 Monitor SLA con semáforo | Incidencias y SLA | Productivo |
| HU-07 | UI-07 Ficha 360° con origen del dato + webhook | Perfiles / Canales | Productivo |
| HU-08 / 09 | UI-08 Salud de APIs y reglas de automatización | Canales y Automatización | Prototipo |
| HU-10 | UI-09 Dashboard con filtros por sede y fechas | Indicadores y Reportes | Prototipo |
| HU-11 | UI-10 Reporte de canje por sede y segmento | Indicadores y Reportes | Prototipo |
| HU-12 | UI-11 Top clientes (solo Gerencia) | Indicadores y Reportes | Prototipo |

## Guion sugerido para la sustentación

1. **Login y RBAC** — Entra como *Caja*: solo sus módulos y sin saldo. Cierra sesión y entra como *Gerencia*: ve todo.
2. **HU-01** (Caja) — Escribe `ramos` en el buscador: aparece el autocompletado con la insignia VIP. Busca `45891234` y abre la **Ficha 360°**. Busca `99999999`: "no encontrado" y el botón *Registrar con este documento* precarga el formulario.
3. **HU-02** (Caja) — Intenta registrar con DNI `abc` (formato inválido), sin marcar el opt-in (error de Ley N.° 29733) y con `45891234` (modal de **documento duplicado**). Registra *Carlos Alberto / Ramos Silva / 14-05-1988* con otro DNI: aparece el modal de **posible homónimo**.
4. **HU-04** (Caja) — En *Promociones*, elige *Sorteo Aniversario* (vencida): la pre-validación avisa en tiempo real y caja la rechaza; elige la promoción VIP con el DNI `71234567` (segmento Frecuente): rechazada por segmento; con `45891234`: cupón válido. Los rechazos quedan en la bitácora.
5. **HU-05 / HU-06** (Servicio al Cliente) — El ticket `INC-0501` está en rojo (más de 24 h sin cambio): banner de alerta y semáforo. Crea un ticket, tómalo ("En Proceso") y resuélvelo; abre el historial cronológico del cliente.
6. **HU-07** (Gerencia) — En *Canales*, "Enviar al CRM" crea un cliente con **Origen: Web** y muestra el tiempo de respuesta (< 3 s). Una sesión de Caja abierta en otra pestaña lo ve aparecer en el padrón en segundos (se actualiza cada 10 s).
7. **HU-08 / HU-09** (Gerencia) — "Simular falla" en una API de caja registra el log de error. "Ejecutar ahora" en automatización: el saludo de cumpleaños **no se duplica** al repetir la ejecución.
8. **HU-03** (Marketing) — Cambia las reglas de segmentación, ejecuta el **cierre diario** y exporta el CSV.
9. **HU-10 / 11 / 12** (Gerencia) — Filtra el dashboard por sede y fechas; revisa la tasa de canje por sede y segmento; ordena el Top por gasto. Entra como *Marketing*: el Top aparece bloqueado (RBAC).
10. **Portal del cliente (HU-07 / HU-05)** — Abre `http://localhost:4000/portal.html` (sin iniciar sesión): regístrate como un cliente nuevo y, en el sistema interno, verás la ficha con **Origen: Web** (se actualiza sola en el padrón). Consulta el reclamo `INC-0501` con el DNI `45891234`; con otro documento responde un mensaje genérico (no revela datos).
11. **Persistencia y cifrado** — Con el servidor encendido registra un cliente, apágalo (`Ctrl + C`) y vuelve a iniciarlo: el cliente sigue ahí. Abre `backend/data/crm.db` con *SQLite Viewer* y ejecuta, por ejemplo, `SELECT nombres, apellidos, origen_registro, correo FROM cliente;`: los clientes aparecen en la tabla, pero **correo, teléfono, dirección y saldo se ven cifrados** (`enc1:...`, AES-256-GCM). Prueba también una consulta con `JOIN`, como `SELECT c.nombres, COUNT(v.id_visita) AS visitas, SUM(v.monto) AS gasto FROM cliente c JOIN visita v ON v.id_cliente = c.id_cliente GROUP BY c.id_cliente;`.

---

## API REST (resumen)

Todas las rutas (excepto `salud`, `login`, el webhook y las del portal público) exigen `Authorization: Bearer <token>`.

| Método y ruta | Permiso |
|---|---|
| `POST /api/auth/login` · `GET /api/auth/yo` · `GET /api/auth/permisos` | público / sesión |
| `GET /api/clientes/buscar` · `GET /api/clientes/sugerencias` · `GET /api/clientes` · `GET /api/clientes/:id/ficha` | `clientes:ver` |
| `POST /api/clientes` | `clientes:crear` |
| `GET /api/segmentacion` · `PUT /api/segmentacion/reglas` · `POST /api/segmentacion/cierre-diario` | `segmentacion:*` |
| `GET /api/promociones` · `POST /api/promociones` · `POST /api/promociones/validar` | `promociones:*` |
| `GET /api/incidencias` · `GET /api/incidencias/resumen` · `POST /api/incidencias` · `PUT /api/incidencias/:id/estado` | `incidencias:*` |
| `GET /api/integraciones` · `GET /api/automatizacion` · `POST /api/automatizacion/ejecutar` · `GET /api/bitacora` | `integraciones:*` / `bitacora:ver` |
| `GET /api/kpis` · `GET /api/reportes/canje` · `GET /api/reportes/top-clientes` | `kpis:ver` / `reportes:canje` / `ranking:ver` |
| `POST /api/webhook/formulario-web` | clave en cabecera `X-Webhook-Key` (demo: `demo-webhook-key`) |
| `GET /api/portal/catalogos` · `POST /api/portal/registro` · `POST /api/portal/consulta-reclamo` | público, con límite de solicitudes por IP |
| `GET /api/catalogos` | sesión iniciada |

## Reglas de negocio implementadas

- **Anti-duplicidad:** único por tipo + número de documento; formato validado (DNI 8 dígitos, CE 9-12, pasaporte 6-12 alfanuméricos y RUC de 11 dígitos con prefijo 10, 15, 17 o 20) en cliente **y** servidor. Revisión de **homónimos** por nombres + apellidos + fecha de nacimiento (sin distinguir mayúsculas ni tildes).
- **Ley N.° 29733:** el opt-in es obligatorio para registrar; la bitácora registra quién consulta o modifica cada dato; saldo y gasto solo para Marketing y Gerencia.
- **Perfil del cliente:** además de los datos de contacto, guarda la **dirección** y las **preferencias de juego y de gastronomía** (catálogos definidos en el servidor, opcionales). Se ven en la Ficha 360°, se capturan en el registro y en el webhook web, y la matriz de segmentación puede filtrar por preferencia de juego.
- **SLA:** las horas se calculan desde la fecha real del último cambio de estado. Más de 24 h = crítico (rojo), 12-24 h = en riesgo (ámbar). Cambiar de estado reinicia el contador.
- **Segmentación:** VIP si supera 6 visitas o S/ 2,000 en 30 días; Frecuente desde 2 visitas; Nuevo en otro caso (reglas editables).
- **Promociones:** se rechaza por vigencia (vencida o aún no iniciada), por sede y por segmento del cliente; todo intento rechazado queda en la bitácora.
- **Automatización:** cron diario (00:05) y ejecución manual; un único saludo por cliente y año, una sola alerta SLA por ticket.

## Seguridad aplicada en el piloto

- **En reposo:** SQLite no cifra su archivo, así que el piloto cifra con **AES-256-GCM a nivel de columna** los datos de contacto y el saldo del cliente (**correo, teléfono, dirección y saldo**). Cada celda lleva su propio vector aleatorio y una etiqueta de autenticación: si alguien la altera, no se puede leer. **Nombre, documento y fecha de nacimiento quedan en claro** porque el sistema los busca con SQL; en producción se complementa con cifrado de disco (BitLocker) u Oracle TDE. La clave sale de `DATA_KEY`; si no existe se crea una clave local de demostración en `backend/data/store.key`. Si la clave no corresponde a la base, el servidor se niega a arrancar con un mensaje claro. Contraseñas con scrypt + sal (guardadas en la tabla `usuario`).
- **Consultas SQL:** todas usan parámetros (`?`), nunca se concatenan valores; las altas se hacen en transacciones (todo o nada). Hay pruebas de inyección SQL.
- **En tránsito:** HTTPS/TLS (1.2 o superior) con `npm run start:https`, con cabecera HSTS. Sin la bandera el piloto corre en HTTP sobre `localhost`.
- **Acceso:** JWT firmado (HS256, 8 h), RBAC aplicado por el servidor, límite de intentos de login.
- **Entradas y salidas:** validación y normalización en el servidor, escape de HTML en todo dato mostrado, origen del alta decidido por el servidor.
- **Navegador:** política de contenido (CSP) sin dominios externos, `X-Frame-Options`, `nosniff`, CORS restringido al mismo origen.
- **Portal público:** límite de solicitudes por IP, campo trampa contra bots y respuestas idénticas aunque el documento ya exista (no revela quién es cliente). La consulta de reclamos exige código + documento y devuelve solo lo mínimo.

## Limitaciones conocidas del piloto (decláralas en la sustentación)

- **El motor es SQLite, no Oracle ni SQL Server.** SQLite es una base de datos relacional real (SQL, llaves foráneas, transacciones), pero embebida en un archivo, sin servidor de red ni usuarios propios del motor. El esquema se crea con el mismo `database/script_nucleo_crm.sql` traducido mecánicamente (tipos `NUMBER`→`INTEGER/NUMERIC`, `VARCHAR2`→`TEXT`), y las pruebas comprueban que tablas y columnas coinciden con el script. Su sintaxis exclusiva de Oracle (`INTERVAL`, `SYSTIMESTAMP`, `TO_DATE`) y los datos iniciales para Oracle **no se han probado en Oracle**: ejecútalos en SQL Developer u Oracle XE antes de afirmarlo. Migrar al motor del curso implica reemplazar `backend/db.js` y adaptar algunas consultas (`ON CONFLICT`, `INSERT OR IGNORE`, `substr`, `instr`).
- **Requiere Node.js 22.13 o superior**, porque usa el módulo `node:sqlite` integrado (marcado como experimental por Node.js; por eso los scripts usan `--disable-warning=ExperimentalWarning`).
- **Cifrado parcial a propósito:** solo se cifran correo, teléfono, dirección y saldo (ver *Seguridad*).
- **El certificado HTTPS es autofirmado** (solo desarrollo): en producción se necesita uno emitido por una autoridad y la clave `DATA_KEY` en un gestor de secretos, no en archivo.
- **El portal no tiene CAPTCHA ni verificación de correo/teléfono:** usa límite por IP y un campo trampa. Para producción conviene añadir ambas cosas. El texto de autorización de datos es referencial y debe validarlo el área legal.
- **Frontend sin React:** el PPT menciona React.js como opción; el piloto usa JavaScript ES6+ modular.
- Los envíos (saludos de cumpleaños) y el estado de las APIs de caja están **simulados**. El webhook real recibe datos del portal y del simulador de *Canales*.
- Las pruebas automáticas cubren reglas de negocio, API y base de datos; la interfaz se verificó manualmente en el navegador (los casos manuales pendientes están marcados «Por ejecutar» en el Plan de pruebas).
Giancarlos Jesus Correa Palomino
