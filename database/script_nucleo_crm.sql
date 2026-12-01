-- ============================================================================
-- PROYECTO: NÚCLEO CRM - ATLANTIC CITY (PILOTO WEB)
-- SCRIPT DE BASE DE DATOS RELACIONAL (3FN - ORACLE)
-- Basado en el Modelo Relacional Físico (Diapositiva 8 - Grupo 4), con los ajustes del piloto.
--
-- ESTE SCRIPT ES EL ESQUEMA OFICIAL:
--   * El piloto lo ejecuta (traducido a SQLite) para crear sus tablas: backend/db.js lee la parte
--     de definición (DDL) que va ANTES de la sección "DATOS INICIALES".
--   * La sección de datos iniciales es para Oracle (SQL Developer / XE); el piloto carga sus datos
--     de ejemplo desde backend/data.js con las mismas fechas relativas.
--   * Verificación: python database/verificar_sql.py ejecuta el script completo en SQLite
--     (tablas, llaves foráneas, restricciones). La sintaxis exclusiva de Oracle (INTERVAL,
--     SYSTIMESTAMP, TO_DATE) NO se ha ejecutado en Oracle: pruébelo en su motor.
--
-- AJUSTES RESPECTO A LA DIAPOSITIVA 8:
--   promocion.id_sede, promocion_emision             -> validación por sede y tasa de canje (HU-04, HU-11)
--   visita.monto                                     -> gasto, segmentación y rentabilidad (HU-03, HU-10)
--   incidencia.fecha_ultimo_cambio, incidencia_historial -> SLA de 24 h e historial (HU-05, HU-06)
--   usuario.id_sede, rol.codigo                      -> RBAC y sede operativa
--   cliente.direccion / preferencias / estado_visita -> perfil completo (HU-09)
--   tipo_documento 'RUC'                             -> prototipo de Stitch
--   configuracion, api_canal, error_api              -> reglas de segmentación, salud de APIs y log de errores
--   bitacora_acceso.usuario                          -> actor de cada acción (usuario, sistema o portal)
--
-- CIFRADO (piloto): en cliente, las columnas correo, telefono, direccion y saldo_disponible se guardan
-- cifradas con AES-256-GCM a nivel de columna (backend/cripto.js). En Oracle el equivalente es TDE.
-- ============================================================================

-- 1. TABLAS MAESTRAS (CATÁLOGOS)
CREATE TABLE tipo_documento (
    id_tipo_documento NUMBER(2) PRIMARY KEY,
    nombre VARCHAR2(30) NOT NULL UNIQUE
);

CREATE TABLE nivel_membresia (
    id_nivel NUMBER(2) PRIMARY KEY,
    nombre VARCHAR2(30) NOT NULL UNIQUE
);

CREATE TABLE segmento (
    id_segmento NUMBER(3) PRIMARY KEY,
    nombre VARCHAR2(30) NOT NULL UNIQUE,
    regla VARCHAR2(200)
);

CREATE TABLE sede (
    id_sede NUMBER(3) PRIMARY KEY,
    nombre VARCHAR2(50) NOT NULL UNIQUE
);

CREATE TABLE rol (
    id_rol NUMBER(2) PRIMARY KEY,
    codigo VARCHAR2(20) NOT NULL UNIQUE,       -- CAJA, MKT, SAC, GERENCIA (RBAC)
    nombre VARCHAR2(40) NOT NULL UNIQUE
);

-- 2. TABLA USUARIO (CONTROL RBAC)
CREATE TABLE usuario (
    id_usuario NUMBER(6) PRIMARY KEY,
    id_rol NUMBER(2) NOT NULL,
    id_sede NUMBER(3),
    nombre VARCHAR2(100) NOT NULL,
    correo VARCHAR2(100) NOT NULL UNIQUE,
    password_hash VARCHAR2(255) NOT NULL,   -- scrypt + sal (nunca texto plano)
    CONSTRAINT fk_usuario_rol FOREIGN KEY (id_rol) REFERENCES rol(id_rol),
    CONSTRAINT fk_usuario_sede FOREIGN KEY (id_sede) REFERENCES sede(id_sede)
);

-- 3. ENTIDAD CENTRAL: CLIENTE (CON RESTRICCIÓN ANTI-DUPLICIDAD Y LEY 29733)
CREATE TABLE cliente (
    id_cliente NUMBER(10) PRIMARY KEY,
    id_tipo_documento NUMBER(2) NOT NULL,
    numero_documento VARCHAR2(20) NOT NULL,
    nombres VARCHAR2(80) NOT NULL,
    apellidos VARCHAR2(80) NOT NULL,
    fecha_nacimiento DATE,
    correo VARCHAR2(100),                               -- cifrado AES-256-GCM en el piloto
    telefono VARCHAR2(20),                              -- cifrado AES-256-GCM en el piloto
    direccion VARCHAR2(150),                            -- cifrado AES-256-GCM en el piloto
    preferencia_juego VARCHAR2(30),                     -- Tragamonedas, Ruleta, Póker, Blackjack, Bingo, Eventos y shows
    preferencia_gastronomia VARCHAR2(30),               -- Restaurante, Parrilla, Comida criolla, Cafetería, Bar y tragos, Menú saludable
    id_nivel NUMBER(2) DEFAULT 1,
    id_segmento NUMBER(3) DEFAULT 1,
    saldo_disponible NUMBER(10,2) DEFAULT 0.00,         -- cifrado AES-256-GCM en el piloto
    estado_visita VARCHAR2(15) DEFAULT 'Sin visitas',   -- Activo / Inactivo / Sin visitas (HU-09)
    origen_registro VARCHAR2(30) NOT NULL,              -- 'Caja', 'Web', 'Excel_ETL'
    consentimiento_optin NUMBER(1) NOT NULL CHECK (consentimiento_optin IN (0, 1)),
    fecha_consentimiento DATE DEFAULT SYSDATE,
    fecha_alta DATE DEFAULT SYSDATE NOT NULL,
    CONSTRAINT uq_cliente_doc UNIQUE (id_tipo_documento, numero_documento),
    CONSTRAINT fk_cliente_tipo_doc FOREIGN KEY (id_tipo_documento) REFERENCES tipo_documento(id_tipo_documento),
    CONSTRAINT fk_cliente_nivel FOREIGN KEY (id_nivel) REFERENCES nivel_membresia(id_nivel),
    CONSTRAINT fk_cliente_segmento FOREIGN KEY (id_segmento) REFERENCES segmento(id_segmento),
    CONSTRAINT chk_cliente_origen CHECK (origen_registro IN ('Caja', 'Web', 'Excel_ETL'))
);

-- ÍNDICE B-TREE PARA BÚSQUEDAS < 2 SEGUNDOS (RNF01 / HU-01) y revisión de homónimos (HU-02)
CREATE INDEX ix_cliente_nombre ON cliente(apellidos, nombres);

-- 4. TABLAS OPERATIVAS Y TRANSACCIONALES
CREATE TABLE promocion (
    id_promocion NUMBER(6) PRIMARY KEY,
    id_segmento NUMBER(3) NOT NULL,
    id_sede NUMBER(3),                         -- NULL = válida en todas las sedes
    nombre VARCHAR2(100) NOT NULL,
    fecha_inicio DATE NOT NULL,
    fecha_fin DATE NOT NULL,
    -- El total de cupones emitidos NO es una columna (3NF): es la suma de promocion_emision.emitidos
    CONSTRAINT chk_promo_fechas CHECK (fecha_fin >= fecha_inicio),
    CONSTRAINT fk_promocion_segmento FOREIGN KEY (id_segmento) REFERENCES segmento(id_segmento),
    CONSTRAINT fk_promocion_sede FOREIGN KEY (id_sede) REFERENCES sede(id_sede)
);

-- Cupones emitidos por sede (para la tasa de canje desglosada por sede, HU-11)
CREATE TABLE promocion_emision (
    id_promocion NUMBER(6) NOT NULL,
    id_sede NUMBER(3) NOT NULL,
    emitidos NUMBER(8) NOT NULL,
    CONSTRAINT pk_promocion_emision PRIMARY KEY (id_promocion, id_sede),
    CONSTRAINT fk_emision_promocion FOREIGN KEY (id_promocion) REFERENCES promocion(id_promocion),
    CONSTRAINT fk_emision_sede FOREIGN KEY (id_sede) REFERENCES sede(id_sede)
);

CREATE TABLE visita (
    id_visita NUMBER(12) PRIMARY KEY,
    id_cliente NUMBER(10) NOT NULL,
    id_sede NUMBER(3) NOT NULL,
    fecha DATE DEFAULT SYSDATE NOT NULL,
    area_visitada VARCHAR2(60),
    monto NUMBER(10,2) DEFAULT 0 NOT NULL,
    CONSTRAINT fk_visita_cliente FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente),
    CONSTRAINT fk_visita_sede FOREIGN KEY (id_sede) REFERENCES sede(id_sede)
);

CREATE INDEX ix_visita_sede_fecha ON visita(id_sede, fecha);
CREATE INDEX ix_visita_cliente ON visita(id_cliente, fecha);

CREATE TABLE canje_promocion (
    id_canje NUMBER(12) PRIMARY KEY,
    id_cliente NUMBER(10),                     -- opcional: el cajero puede canjear sin identificar al cliente
    id_promocion NUMBER(6) NOT NULL,
    id_sede NUMBER(3) NOT NULL,
    fecha DATE DEFAULT SYSDATE NOT NULL,
    CONSTRAINT fk_canje_cliente FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente),
    CONSTRAINT fk_canje_promo FOREIGN KEY (id_promocion) REFERENCES promocion(id_promocion),
    CONSTRAINT fk_canje_sede FOREIGN KEY (id_sede) REFERENCES sede(id_sede)
);

CREATE INDEX ix_canje_promocion ON canje_promocion(id_promocion, id_sede);

CREATE TABLE incidencia (
    id_incidencia NUMBER(10) PRIMARY KEY,
    id_cliente NUMBER(10) NOT NULL,
    id_sede NUMBER(3) NOT NULL,
    id_usuario NUMBER(6) NOT NULL,
    categoria VARCHAR2(40) NOT NULL,
    urgencia VARCHAR2(10) NOT NULL,
    estado VARCHAR2(15) DEFAULT 'Pendiente' NOT NULL,
    descripcion VARCHAR2(300),
    fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
    fecha_ultimo_cambio TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,  -- base del SLA de 24 h (HU-06)
    fecha_respuesta TIMESTAMP,
    CONSTRAINT chk_inc_estado CHECK (estado IN ('Pendiente', 'En Proceso', 'Resuelto')),
    CONSTRAINT chk_inc_urgencia CHECK (urgencia IN ('Alta', 'Media', 'Baja')),
    CONSTRAINT fk_inc_cliente FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente),
    CONSTRAINT fk_inc_sede FOREIGN KEY (id_sede) REFERENCES sede(id_sede),
    CONSTRAINT fk_inc_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id_usuario)
);

CREATE INDEX ix_inc_estado ON incidencia(estado, fecha_registro);
CREATE INDEX ix_inc_cliente ON incidencia(id_cliente);

-- Historial cronológico de cada ticket (HU-05)
CREATE TABLE incidencia_historial (
    id_historial NUMBER(12) PRIMARY KEY,
    id_incidencia NUMBER(10) NOT NULL,
    fecha TIMESTAMP NOT NULL,
    estado VARCHAR2(15) NOT NULL,
    id_usuario NUMBER(6) NOT NULL,             -- quién hizo el cambio (llave foránea, no un nombre repetido)
    nota VARCHAR2(200),
    CONSTRAINT fk_historial_incidencia FOREIGN KEY (id_incidencia) REFERENCES incidencia(id_incidencia),
    CONSTRAINT fk_historial_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id_usuario)
);

CREATE INDEX ix_historial_incidencia ON incidencia_historial(id_incidencia, fecha);

CREATE TABLE tarea_automatica (
    id_tarea NUMBER(12) PRIMARY KEY,
    id_cliente NUMBER(10),
    tipo VARCHAR2(40) NOT NULL,                -- Saludo de cumpleaños / Alerta SLA 24h / Actualización de estado de visitas
    estado VARCHAR2(30) NOT NULL,
    detalle VARCHAR2(200),
    fecha_ejecucion TIMESTAMP NOT NULL,
    referencia VARCHAR2(60),                   -- clave de idempotencia: un saludo por cliente y año, una alerta por ticket
    CONSTRAINT fk_tarea_cliente FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente)
);

CREATE UNIQUE INDEX ux_tarea_referencia ON tarea_automatica(referencia);

-- Bitácora de auditoría (Ley N.° 29733): quién consulta o modifica cada dato
CREATE TABLE bitacora_acceso (
    id_bitacora NUMBER(12) PRIMARY KEY,
    id_usuario NUMBER(6),                      -- NULL cuando actúa el sistema, el webhook o el portal
    usuario VARCHAR2(100) NOT NULL,            -- correo del usuario o actor (Sistema, Portal_Web, Formulario_Web)
    id_cliente NUMBER(10),
    accion VARCHAR2(400) NOT NULL,
    fecha_hora TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT fk_bitacora_usuario FOREIGN KEY (id_usuario) REFERENCES usuario(id_usuario),
    CONSTRAINT fk_bitacora_cliente FOREIGN KEY (id_cliente) REFERENCES cliente(id_cliente)
);

CREATE INDEX ix_bitacora_fecha ON bitacora_acceso(fecha_hora);

-- 5. CONFIGURACIÓN E INTEGRACIONES
CREATE TABLE configuracion (
    clave VARCHAR2(40) PRIMARY KEY,
    valor VARCHAR2(500)
);

CREATE TABLE api_canal (
    id_api VARCHAR2(30) PRIMARY KEY,
    nombre VARCHAR2(100) NOT NULL,
    tipo VARCHAR2(20) NOT NULL,                -- REST, Webhook, Batch
    latencia_base NUMBER(4),
    estado VARCHAR2(15) DEFAULT 'Conectado' NOT NULL,
    CONSTRAINT chk_api_estado CHECK (estado IN ('Conectado', 'Con falla'))
);

CREATE TABLE error_api (
    id_error NUMBER(10) PRIMARY KEY,
    fecha TIMESTAMP NOT NULL,
    api VARCHAR2(100) NOT NULL,
    mensaje VARCHAR2(200) NOT NULL
);

-- ============================================================================
-- DATOS INICIALES (SEED DATA PARA DEMOSTRACIÓN EN ORACLE)
-- Las fechas son relativas a SYSDATE, igual que en el backend, para que el SLA y las
-- vigencias funcionen el día de la sustentación.
-- Los canjes de promoción de la demostración (148 registros) los genera la aplicación.
-- ============================================================================
INSERT INTO tipo_documento (id_tipo_documento, nombre) VALUES (1, 'DNI');
INSERT INTO tipo_documento (id_tipo_documento, nombre) VALUES (2, 'CE');
INSERT INTO tipo_documento (id_tipo_documento, nombre) VALUES (3, 'Pasaporte');
INSERT INTO tipo_documento (id_tipo_documento, nombre) VALUES (4, 'RUC');

INSERT INTO nivel_membresia (id_nivel, nombre) VALUES (1, 'Estándar');
INSERT INTO nivel_membresia (id_nivel, nombre) VALUES (2, 'Oro');
INSERT INTO nivel_membresia (id_nivel, nombre) VALUES (3, 'VIP');

INSERT INTO segmento (id_segmento, nombre, regla) VALUES (1, 'Nuevo', 'Menos de 2 visitas en los últimos 30 días');
INSERT INTO segmento (id_segmento, nombre, regla) VALUES (2, 'Frecuente', 'De 2 a 6 visitas en los últimos 30 días');
INSERT INTO segmento (id_segmento, nombre, regla) VALUES (3, 'VIP', 'Más de 6 visitas o gasto mayor a S/ 2,000 en 30 días');

INSERT INTO sede (id_sede, nombre) VALUES (1, 'Sede Principal Miraflores');
INSERT INTO sede (id_sede, nombre) VALUES (2, 'Sede Norte');
INSERT INTO sede (id_sede, nombre) VALUES (3, 'Sede Sur');

INSERT INTO rol (id_rol, codigo, nombre) VALUES (1, 'CAJA', 'Recepcionista / Caja');
INSERT INTO rol (id_rol, codigo, nombre) VALUES (2, 'MKT', 'Analista / Gerente Marketing');
INSERT INTO rol (id_rol, codigo, nombre) VALUES (3, 'SAC', 'Servicio al Cliente');
INSERT INTO rol (id_rol, codigo, nombre) VALUES (4, 'GERENCIA', 'Gerente General / TI');

-- password_hash: valores de ejemplo. El backend genera los hash reales (scrypt + sal) al crear su base.
INSERT INTO usuario (id_usuario, id_rol, id_sede, nombre, correo, password_hash) VALUES (1, 1, 1, 'Carlos Mendoza (Recepción)', 'cmendoza@atlanticcity.com.pe', 'hash_demo');
INSERT INTO usuario (id_usuario, id_rol, id_sede, nombre, correo, password_hash) VALUES (2, 4, 1, 'Valeria Torres (Gerencia)', 'vtorres@atlanticcity.com.pe', 'hash_demo');
INSERT INTO usuario (id_usuario, id_rol, id_sede, nombre, correo, password_hash) VALUES (3, 2, 1, 'Andrea Rojas (Marketing)', 'mrojas@atlanticcity.com.pe', 'hash_demo');
INSERT INTO usuario (id_usuario, id_rol, id_sede, nombre, correo, password_hash) VALUES (4, 3, 2, 'Diego Paredes (Servicio al Cliente)', 'dparedes@atlanticcity.com.pe', 'hash_demo');

INSERT INTO cliente (id_cliente, id_tipo_documento, numero_documento, nombres, apellidos, fecha_nacimiento, correo, telefono, direccion, preferencia_juego, preferencia_gastronomia, id_nivel, id_segmento, saldo_disponible, estado_visita, origen_registro, consentimiento_optin, fecha_consentimiento, fecha_alta)
VALUES (1001, 1, '45891234', 'Carlos Alberto', 'Ramos Silva', DATE '1988-05-14', 'carlos.ramos@gmail.com', '987654321', 'Av. Larco 1301, Miraflores, Lima', 'Póker', 'Parrilla', 3, 3, 1450.00, 'Activo', 'Caja', 1, DATE '2026-10-01', DATE '2026-10-01');
INSERT INTO cliente (id_cliente, id_tipo_documento, numero_documento, nombres, apellidos, fecha_nacimiento, correo, telefono, direccion, preferencia_juego, preferencia_gastronomia, id_nivel, id_segmento, saldo_disponible, estado_visita, origen_registro, consentimiento_optin, fecha_consentimiento, fecha_alta)
VALUES (1002, 1, '71234567', 'Lucía Fernanda', 'Gómez Paredes', DATE '1995-11-22', 'lucia.gomez@hotmail.com', '912345678', 'Jr. Los Pinos 245, Independencia, Lima', 'Tragamonedas', 'Comida criolla', 2, 2, 320.50, 'Activo', 'Web', 1, DATE '2026-11-10', DATE '2026-11-10');
INSERT INTO cliente (id_cliente, id_tipo_documento, numero_documento, nombres, apellidos, fecha_nacimiento, correo, telefono, direccion, preferencia_juego, preferencia_gastronomia, id_nivel, id_segmento, saldo_disponible, estado_visita, origen_registro, consentimiento_optin, fecha_consentimiento, fecha_alta)
VALUES (1003, 2, '001928374', 'Mateo Andrés', 'Vargas Castro', DATE '1982-03-09', 'mvargas@empresa.pe', '998877665', 'Av. Primavera 890, Santiago de Surco, Lima', 'Blackjack', 'Bar y tragos', 1, 1, 50.00, 'Activo', 'Excel_ETL', 1, DATE '2026-09-15', DATE '2026-09-15');
-- Cliente que cumple años HOY (demuestra el saludo automático de HU-09)
INSERT INTO cliente (id_cliente, id_tipo_documento, numero_documento, nombres, apellidos, fecha_nacimiento, correo, telefono, direccion, preferencia_juego, preferencia_gastronomia, id_nivel, id_segmento, saldo_disponible, estado_visita, origen_registro, consentimiento_optin, fecha_consentimiento, fecha_alta)
VALUES (1004, 1, '70123456', 'Sofía Alejandra', 'Quispe Ríos', TO_DATE('1992-' || TO_CHAR(SYSDATE, 'MM-DD'), 'YYYY-MM-DD'), 'sofia.quispe@gmail.com', '945123678', 'Calle Las Magnolias 112, Chorrillos, Lima', 'Ruleta', 'Restaurante', 1, 2, 120.00, 'Activo', 'Caja', 1, TRUNC(SYSDATE), TRUNC(SYSDATE) - 12);

-- Promociones: dos vigentes y una vencida (id_sede NULL = todas las sedes)
INSERT INTO promocion (id_promocion, id_segmento, id_sede, nombre, fecha_inicio, fecha_fin) VALUES (1, 3, NULL, 'Bono Bienvenida VIP S/ 200', TRUNC(SYSDATE) - 20, TRUNC(SYSDATE) + 40);
INSERT INTO promocion (id_promocion, id_segmento, id_sede, nombre, fecha_inicio, fecha_fin) VALUES (2, 2, 1, 'Cena 2x1 Restaurante Principal', TRUNC(SYSDATE) - 20, TRUNC(SYSDATE) + 7);
INSERT INTO promocion (id_promocion, id_segmento, id_sede, nombre, fecha_inicio, fecha_fin) VALUES (3, 1, 2, 'Sorteo Aniversario', TRUNC(SYSDATE) - 60, TRUNC(SYSDATE) - 10);
INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (1, 1, 24);
INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (1, 2, 20);
INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (1, 3, 16);
INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (2, 1, 120);
INSERT INTO promocion_emision (id_promocion, id_sede, emitidos) VALUES (3, 2, 100);

-- Visitas de los últimos 30 días (días atrás, sede, área, monto S/)
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5001, 1001, 1, TRUNC(SYSDATE) - 1, 'Sala de juegos', 320);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5002, 1001, 1, TRUNC(SYSDATE) - 3, 'Restaurante', 180);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5003, 1001, 1, TRUNC(SYSDATE) - 5, 'Sala de juegos', 410);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5004, 1001, 2, TRUNC(SYSDATE) - 8, 'Sala de juegos', 300);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5005, 1001, 1, TRUNC(SYSDATE) - 10, 'Restaurante', 150);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5006, 1001, 1, TRUNC(SYSDATE) - 14, 'Sala de juegos', 450);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5007, 1001, 2, TRUNC(SYSDATE) - 19, 'Sala de juegos', 380);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5008, 1001, 1, TRUNC(SYSDATE) - 24, 'Restaurante', 210);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5009, 1002, 2, TRUNC(SYSDATE) - 2, 'Restaurante', 120);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5010, 1002, 2, TRUNC(SYSDATE) - 6, 'Sala de juegos', 200);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5011, 1002, 2, TRUNC(SYSDATE) - 12, 'Restaurante', 140);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5012, 1002, 1, TRUNC(SYSDATE) - 20, 'Sala de juegos', 180);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5013, 1003, 3, TRUNC(SYSDATE) - 4, 'Sala de juegos', 90);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5014, 1004, 3, TRUNC(SYSDATE), 'Restaurante', 110);
INSERT INTO visita (id_visita, id_cliente, id_sede, fecha, area_visitada, monto) VALUES (5015, 1004, 3, TRUNC(SYSDATE) - 9, 'Sala de juegos', 160);

-- Incidencias para el semáforo SLA: crítica (29 h), resuelta, en riesgo (15 h sin cambio) y en plazo (3 h)
INSERT INTO incidencia (id_incidencia, id_cliente, id_sede, id_usuario, categoria, urgencia, estado, descripcion, fecha_registro, fecha_ultimo_cambio, fecha_respuesta)
VALUES (501, 1001, 1, 4, 'Canje de Puntos', 'Alta', 'Pendiente', 'Demora en acreditación de bono VIP en sala 2', SYSTIMESTAMP - INTERVAL '29' HOUR, SYSTIMESTAMP - INTERVAL '29' HOUR, NULL);
INSERT INTO incidencia (id_incidencia, id_cliente, id_sede, id_usuario, categoria, urgencia, estado, descripcion, fecha_registro, fecha_ultimo_cambio, fecha_respuesta)
VALUES (502, 1002, 2, 4, 'Atención en Caja', 'Media', 'Resuelto', 'Actualización de correo electrónico solicitada', SYSTIMESTAMP - INTERVAL '5' HOUR, SYSTIMESTAMP - INTERVAL '270' MINUTE, SYSTIMESTAMP - INTERVAL '270' MINUTE);
INSERT INTO incidencia (id_incidencia, id_cliente, id_sede, id_usuario, categoria, urgencia, estado, descripcion, fecha_registro, fecha_ultimo_cambio, fecha_respuesta)
VALUES (503, 1003, 3, 4, 'Máquinas / Sala', 'Media', 'En Proceso', 'Máquina 14 no reconoce el ticket de crédito', SYSTIMESTAMP - INTERVAL '16' HOUR, SYSTIMESTAMP - INTERVAL '15' HOUR, NULL);
INSERT INTO incidencia (id_incidencia, id_cliente, id_sede, id_usuario, categoria, urgencia, estado, descripcion, fecha_registro, fecha_ultimo_cambio, fecha_respuesta)
VALUES (504, 1004, 3, 4, 'Restaurante', 'Baja', 'Pendiente', 'Consulta por reserva de mesa para aniversario', SYSTIMESTAMP - INTERVAL '3' HOUR, SYSTIMESTAMP - INTERVAL '3' HOUR, NULL);

INSERT INTO incidencia_historial (id_historial, id_incidencia, fecha, estado, id_usuario, nota) VALUES (1, 501, SYSTIMESTAMP - INTERVAL '29' HOUR, 'Pendiente', 4, 'Ticket registrado');
INSERT INTO incidencia_historial (id_historial, id_incidencia, fecha, estado, id_usuario, nota) VALUES (2, 502, SYSTIMESTAMP - INTERVAL '5' HOUR, 'Pendiente', 4, 'Ticket registrado');
INSERT INTO incidencia_historial (id_historial, id_incidencia, fecha, estado, id_usuario, nota) VALUES (3, 502, SYSTIMESTAMP - INTERVAL '270' MINUTE, 'Resuelto', 4, 'Incidencia resuelta');
INSERT INTO incidencia_historial (id_historial, id_incidencia, fecha, estado, id_usuario, nota) VALUES (4, 503, SYSTIMESTAMP - INTERVAL '16' HOUR, 'Pendiente', 4, 'Ticket registrado');
INSERT INTO incidencia_historial (id_historial, id_incidencia, fecha, estado, id_usuario, nota) VALUES (5, 503, SYSTIMESTAMP - INTERVAL '15' HOUR, 'En Proceso', 4, 'Atención iniciada');
INSERT INTO incidencia_historial (id_historial, id_incidencia, fecha, estado, id_usuario, nota) VALUES (6, 504, SYSTIMESTAMP - INTERVAL '3' HOUR, 'Pendiente', 4, 'Ticket registrado');

INSERT INTO configuracion (clave, valor) VALUES ('seg_vip_visitas', '6');
INSERT INTO configuracion (clave, valor) VALUES ('seg_vip_gasto', '2000');
INSERT INTO configuracion (clave, valor) VALUES ('seg_frecuente_visitas', '2');

INSERT INTO api_canal (id_api, nombre, tipo, latencia_base, estado) VALUES ('caja-miraflores', 'API Caja - Sede Principal Miraflores', 'REST', 42, 'Conectado');
INSERT INTO api_canal (id_api, nombre, tipo, latencia_base, estado) VALUES ('caja-norte', 'API Caja - Sede Norte', 'REST', 58, 'Conectado');
INSERT INTO api_canal (id_api, nombre, tipo, latencia_base, estado) VALUES ('caja-sur', 'API Caja - Sede Sur', 'REST', 61, 'Conectado');
INSERT INTO api_canal (id_api, nombre, tipo, latencia_base, estado) VALUES ('webhook-web', 'Formulario Web (Webhook POST)', 'Webhook', 35, 'Conectado');
INSERT INTO api_canal (id_api, nombre, tipo, latencia_base, estado) VALUES ('etl-excel', 'Carga histórica Excel Marketing (ETL)', 'Batch', NULL, 'Conectado');

COMMIT;

-- ============================================================================
-- CONSULTAS DE REFERENCIA (las mismas que ejecuta el backend contra SQLite)
-- ============================================================================
-- Semáforo SLA (HU-06): tickets sin cambio de estado por más de 24 horas
--   SELECT id_incidencia, estado FROM incidencia
--   WHERE estado <> 'Resuelto' AND fecha_ultimo_cambio < SYSTIMESTAMP - INTERVAL '24' HOUR;
--
-- Segmentación (HU-03): visitas y gasto de los últimos 30 días por cliente
--   SELECT c.id_cliente, COUNT(v.id_visita) AS visitas, NVL(SUM(v.monto), 0) AS gasto
--   FROM cliente c LEFT JOIN visita v ON v.id_cliente = c.id_cliente AND v.fecha >= TRUNC(SYSDATE) - 29
--   GROUP BY c.id_cliente;
--
-- Tasa de canje por promoción y sede (HU-11)
--   SELECT p.nombre, s.nombre AS sede, pe.emitidos,
--          (SELECT COUNT(*) FROM canje_promocion cp WHERE cp.id_promocion = pe.id_promocion AND cp.id_sede = pe.id_sede) AS canjes
--   FROM promocion_emision pe JOIN promocion p ON p.id_promocion = pe.id_promocion JOIN sede s ON s.id_sede = pe.id_sede;
