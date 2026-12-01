/**
 * NÚCLEO DE LA APLICACIÓN: inicio de sesión, navegación entre vistas y permisos (RBAC visual)
 * El backend es quien decide los permisos; aquí solo se refleja lo que el servidor informa.
 */
(function () {
  'use strict';
  const A = window.App;
  const $ = A.$;
  let vistaActual = null;
  let timerSalud = null;
  let timerReloj = null;

  /** Cada módulo registra { init(), show(), hide() } */
  A.registrar = (nombre, def) => { A.vistas[nombre] = { iniciada: false, ...def }; };

  // ---------------------------------------------------------------- permisos en pantalla
  A.aplicarPermisos = (raiz = document) => {
    raiz.querySelectorAll('[data-perm]').forEach(el => {
      const visible = A.tiene(el.dataset.perm);
      if (el.tagName === 'BUTTON' && el.closest('#menuNav')) el.closest('li').classList.toggle('d-none', !visible);
      else el.classList.toggle('d-none', !visible);
    });
  };

  const vistasPermitidas = () => [...document.querySelectorAll('#menuNav button[data-vista]')]
    .filter(b => !b.dataset.perm || A.tiene(b.dataset.perm)).map(b => b.dataset.vista);

  // ---------------------------------------------------------------- navegación
  A.navegar = function (nombre, { actualizarHash = true, silencioso = false } = {}) {
    const permitidas = vistasPermitidas();
    if (!permitidas.includes(nombre)) {
      // Al iniciar sesión, un módulo guardado en la URL por otro usuario no es un error: se abre el primero permitido
      if (nombre && !silencioso) A.toast('Su perfil no tiene acceso a ese módulo.', 'warning');
      nombre = permitidas[0];
    }
    if (vistaActual && A.vistas[vistaActual] && A.vistas[vistaActual].hide) A.vistas[vistaActual].hide();
    document.querySelectorAll('.vista').forEach(s => s.classList.toggle('d-none', s.dataset.vista !== nombre));
    document.querySelectorAll('#menuNav .nav-link').forEach(b => {
      const activo = b.dataset.vista === nombre;
      b.classList.toggle('active', activo);
      if (activo) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    vistaActual = nombre;
    const v = A.vistas[nombre];
    if (v) {
      if (!v.iniciada) { v.iniciada = true; if (v.init) v.init(); }
      if (v.show) v.show();
    }
    if (actualizarHash && location.hash !== '#' + nombre) history.replaceState(null, '', '#' + nombre);
    const menu = document.getElementById('menuLateral');
    const oc = menu && window.bootstrap ? bootstrap.Offcanvas.getInstance(menu) : null;
    if (oc) oc.hide();
    window.scrollTo({ top: 0 });
  };

  // ---------------------------------------------------------------- ciclo de sesión
  async function iniciarApp(usuario) {
    A.usuario = usuario;
    $('vistaLogin').classList.add('d-none');
    $('vistaApp').classList.remove('d-none');
    $('usuarioNombre').textContent = usuario.nombre;
    $('usuarioRol').textContent = usuario.rol_nombre;
    $('usuarioSede').textContent = usuario.sede;
    $('sedeOperativa').textContent = usuario.sede;
    $('movilUsuario').textContent = usuario.rol_nombre;
    A.aplicarPermisos();

    const cat = await A.api('/catalogos');
    if (cat.ok) A.llenarCatalogos(cat.data);

    Object.values(A.vistas).forEach(v => { v.iniciada = false; });
    const hash = location.hash.replace('#', '');
    A.navegar(hash || vistasPermitidas()[0], { silencioso: true });

    pingSalud();
    clearInterval(timerSalud);
    timerSalud = setInterval(pingSalud, 20000);
    actualizarReloj();
    clearInterval(timerReloj);
    timerReloj = setInterval(actualizarReloj, 30000);
  }

  A.cerrarSesion = function (mensaje) {
    if (vistaActual && A.vistas[vistaActual] && A.vistas[vistaActual].hide) A.vistas[vistaActual].hide();
    vistaActual = null;
    A.borrarToken();
    A.usuario = null;
    clearInterval(timerSalud); clearInterval(timerReloj);
    document.querySelectorAll('.modal.show').forEach(m => bootstrap.Modal.getInstance(m)?.hide());
    $('vistaApp').classList.add('d-none');
    $('vistaLogin').classList.remove('d-none');
    $('loginPassword').value = '';
    const err = $('loginError');
    if (mensaje) { err.textContent = mensaje; err.classList.remove('d-none'); } else { err.classList.add('d-none'); }
  };

  async function pingSalud() {
    const r = await A.api('/salud', { auth: false });
    const b = $('estadoConexion');
    b.className = 'badge ' + (r.ok ? 'bg-success' : 'bg-danger');
    b.innerHTML = `<i class="bi bi-circle-fill me-1"></i>${r.ok ? 'Sistema en línea' : 'Sin conexión con el servidor'}`;
  }

  function actualizarReloj() {
    $('relojSistema').textContent = new Date().toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
  }

  // ---------------------------------------------------------------- arranque
  document.addEventListener('DOMContentLoaded', async () => {
    if (location.protocol === 'file:') {
      const av = $('loginAviso');
      av.classList.remove('d-none');
      av.innerHTML = 'Abra el sistema desde el servidor: <strong>http://localhost:4000</strong> (no haciendo doble clic en el archivo).';
    }

    $('formLogin').addEventListener('submit', async e => {
      e.preventDefault();
      const correo = $('loginCorreo').value.trim();
      const password = $('loginPassword').value;
      const err = $('loginError');
      err.classList.add('d-none');
      if (!correo || !password) { err.textContent = 'Ingrese su correo y contraseña.'; err.classList.remove('d-none'); return; }
      A.ocupado($('btnLogin'), true, 'Ingresando…');
      const r = await A.api('/auth/login', { method: 'POST', body: { correo, password }, auth: false });
      A.ocupado($('btnLogin'), false);
      if (!r.ok) { err.textContent = r.data.error || 'No fue posible iniciar sesión.'; err.classList.remove('d-none'); return; }
      A.guardarToken(r.data.token);
      iniciarApp(r.data.usuario);
    });

    $('demoUsuarios').addEventListener('click', e => {
      const b = e.target.closest('[data-correo]');
      if (!b) return;
      $('loginCorreo').value = b.dataset.correo;
      $('loginPassword').focus();
    });

    $('btnLogout').addEventListener('click', () => {
      A.cerrarSesion();
      history.replaceState(null, '', location.pathname);
    });

    $('menuNav').addEventListener('click', e => {
      const b = e.target.closest('[data-vista]');
      if (b) A.navegar(b.dataset.vista);
    });

    window.addEventListener('hashchange', () => {
      if (A.usuario) A.navegar(location.hash.replace('#', ''), { actualizarHash: false });
    });

    // Restaurar sesión si hay token vigente
    if (A.token()) {
      const r = await A.api('/auth/yo');
      if (r.ok && r.data.usuario) iniciarApp(r.data.usuario); else A.borrarToken();
    }
  });
})();
