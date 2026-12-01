# Ejecuta script_nucleo_crm.sql en SQLite traduciendo SOLO la sintaxis propia de Oracle.
# Verifica: orden de creación, llaves foráneas, restricciones (CHECK/UNIQUE/NOT NULL) y datos de ejemplo.
#
# Uso:  python verificar_sql.py            (verifica script_nucleo_crm.sql de esta carpeta)
# Importante: es una verificación ESTRUCTURAL en SQLite. La sintaxis exclusiva de Oracle
# (INTERVAL, SYSTIMESTAMP, TO_DATE...) se traduce aquí, así que sigue siendo necesario probar el script en Oracle.
import os, re, sqlite3, sys

ruta = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'script_nucleo_crm.sql')
sql = open(ruta, encoding='utf-8').read()

def traducir(s):
    s = re.sub(r'\bCOMMIT;', '', s)
    s = re.sub(r"TO_DATE\('(\d{4})-' \|\| TO_CHAR\(SYSDATE, 'MM-DD'\), 'YYYY-MM-DD'\)", r"('\1-' || strftime('%m-%d','now'))", s)
    s = re.sub(r"SYSTIMESTAMP - INTERVAL '(\d+)' HOUR", r"datetime('now','-\1 hours')", s)
    s = re.sub(r"SYSTIMESTAMP - INTERVAL '(\d+)' MINUTE", r"datetime('now','-\1 minutes')", s)
    s = re.sub(r"TRUNC\(SYSDATE\) - (\d+)", r"date('now','-\1 day')", s)
    s = re.sub(r"TRUNC\(SYSDATE\) \+ (\d+)", r"date('now','+\1 day')", s)
    s = re.sub(r"TRUNC\(SYSDATE\)", "date('now')", s)
    s = re.sub(r"DEFAULT SYSDATE", "DEFAULT CURRENT_DATE", s)
    s = re.sub(r"DATE '(\d{4}-\d{2}-\d{2})'", r"'\1'", s)
    s = re.sub(r"NUMBER\(\d+\) PRIMARY KEY", "INTEGER PRIMARY KEY", s)   # igual que backend/db.js
    s = re.sub(r"NUMBER\(\d+(?:,\d+)?\)", "NUMERIC", s)
    s = re.sub(r"VARCHAR2\(\d+\)", "TEXT", s)
    s = re.sub(r"\bTIMESTAMP\b(?! DEFAULT)", "TEXT", s)
    return s

t = traducir(sql)
restos = [l for l in t.splitlines() if re.search(r'SYSDATE|SYSTIMESTAMP|INTERVAL|TRUNC\(|TO_DATE|TO_CHAR|NUMBER\(|VARCHAR2', l) and not l.strip().startswith('--')]
if restos:
    print('SIN TRADUCIR:', *restos, sep='\n  ')

con = sqlite3.connect(':memory:')
con.execute('PRAGMA foreign_keys = ON')
try:
    con.executescript(t)
except Exception as e:
    print('ERROR AL EJECUTAR:', e); sys.exit(1)

tablas = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
print(len(tablas), 'tablas creadas:', ', '.join(tablas))
for tb in tablas:
    print('  %-18s %3d filas' % (tb, con.execute(f'SELECT COUNT(*) FROM {tb}').fetchone()[0]))
print('Índices:', ', '.join(r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'ix_%'")))

fk = con.execute('PRAGMA foreign_key_check').fetchall()
print('Violaciones de llaves foráneas en los datos de ejemplo:', len(fk))

# --- Restricciones: cada intento debe FALLAR
def debe_fallar(nombre, sentencia):
    try:
        con.execute(sentencia)
        print('  FALLA (se aceptó):', nombre)
        return False
    except sqlite3.IntegrityError as e:
        print('  OK  rechazado:', nombre, '->', str(e)[:70])
        return True
print('Restricciones:')
casos = [
  ("documento duplicado (uq_cliente_doc)", "INSERT INTO cliente (id_cliente,id_tipo_documento,numero_documento,nombres,apellidos,origen_registro,consentimiento_optin) VALUES (9001,1,'45891234','X','Y','Caja',1)"),
  ("sin opt-in válido (CHECK 0/1)", "INSERT INTO cliente (id_cliente,id_tipo_documento,numero_documento,nombres,apellidos,origen_registro,consentimiento_optin) VALUES (9002,1,'11112222','X','Y','Caja',5)"),
  ("origen no permitido", "INSERT INTO cliente (id_cliente,id_tipo_documento,numero_documento,nombres,apellidos,origen_registro,consentimiento_optin) VALUES (9003,1,'11113333','X','Y','Fax',1)"),
  ("tipo de documento inexistente (FK)", "INSERT INTO cliente (id_cliente,id_tipo_documento,numero_documento,nombres,apellidos,origen_registro,consentimiento_optin) VALUES (9004,99,'11114444','X','Y','Caja',1)"),
  ("estado de incidencia inválido", "INSERT INTO incidencia (id_incidencia,id_cliente,id_sede,id_usuario,categoria,urgencia,estado) VALUES (9005,1001,1,4,'Otro','Alta','Cerrado')"),
  ("urgencia inválida", "INSERT INTO incidencia (id_incidencia,id_cliente,id_sede,id_usuario,categoria,urgencia,estado) VALUES (9006,1001,1,4,'Otro','Urgentísima','Pendiente')"),
  ("promoción con fin < inicio", "INSERT INTO promocion (id_promocion,id_segmento,nombre,fecha_inicio,fecha_fin) VALUES (9007,1,'Mala','2026-12-10','2026-12-01')"),
  ("visita de cliente inexistente (FK)", "INSERT INTO visita (id_visita,id_cliente,id_sede) VALUES (9008,424242,1)"),
  ("correo de usuario repetido", "INSERT INTO usuario (id_usuario,id_rol,nombre,correo,password_hash) VALUES (9009,1,'Dup','cmendoza@atlanticcity.com.pe','x')"),
  ("nombre de sede repetido", "INSERT INTO sede (id_sede,nombre) VALUES (9,'Sede Norte')"),
]
bien = sum(debe_fallar(n, s) for n, s in casos)
print('Restricciones verificadas: %d de %d' % (bien, len(casos)))

# --- Consultas de referencia con los datos de ejemplo
print('Consultas de referencia:')
for fila in con.execute("""SELECT c.numero_documento, c.nombres, COUNT(v.id_visita) AS visitas, SUM(v.monto) AS gasto
    FROM cliente c LEFT JOIN visita v ON v.id_cliente = c.id_cliente AND v.fecha >= date('now','-29 day')
    GROUP BY c.id_cliente ORDER BY gasto DESC"""):
    print('  segmentación:', fila)
print('  SLA > 24 h:', con.execute("""SELECT id_incidencia, estado FROM incidencia
    WHERE estado <> 'Resuelto' AND fecha_ultimo_cambio < datetime('now','-24 hours')""").fetchall())
print('  cumpleaños hoy:', con.execute("SELECT nombres FROM cliente WHERE strftime('%m-%d', fecha_nacimiento) = strftime('%m-%d','now')").fetchall())
print('  promociones vigentes:', [r[0] for r in con.execute("SELECT nombre FROM promocion WHERE date('now') BETWEEN fecha_inicio AND fecha_fin")])
sys.exit(0 if (not restos and not fk and bien == len(casos)) else 1)
