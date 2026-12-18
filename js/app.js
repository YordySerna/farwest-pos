/* ============================================================
   FAR WEST POS v2 (NUBE SUPABASE) — Cliente PWA/APK sin librerías
   3 Puertas · Supabase Auth + RLS · Pago dividido · Conteo físico
   Cierre por turno y Resumen Mensual con PDF/Excel en el navegador
   ============================================================ */
(function () {
  'use strict';

  var API = window.FW_API;
  var REP = window.FW_REPORTES;

  function $(s, c) { return (c || document).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = String(txt);
    return n;
  }

  function peso(n) {
    var v = Math.round(Number(n) || 0);
    var neg = v < 0 ? '-' : '';
    return neg + '$' + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function norm(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  function fmtCrono(segs) {
    var s = Math.max(0, Math.floor(segs));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function nuevaClaveCliente() {
    return 'fw-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
  }

  var PAGOS = {
    efectivo: 'Efectivo',
    mp_debito: 'MP Débito',
    mp_credito: 'MP Crédito',
    transferencia: 'Transferencia'
  };

  var ROLES_TXT = {
    cocina: 'Monitor Cocina / Barra',
    mesero: 'Mesero / Salón',
    caja: 'Caja Turno',
    bodega: 'Bodega e Inventario',
    admin: 'Administración (Dueños)'
  };

  var UNIDADES_TXT = {
    unid: 'Unidades',
    paq: 'Paquetes / Bolsas',
    bot: 'Botellas',
    caja: 'Cajas / Packs',
    porc: 'Porciones'
  };

  var mesaAvisoListo = '';

  var toastsBox = $('#toasts');
  function avisar(msg) {
    if (!toastsBox) return;
    var t = el('div', 'toast', msg);
    toastsBox.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
  }

  var sonidoOn = true;
  function sonarTimbre(tipo) {
    if (!sonidoOn) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tipo === 'listo' ? 880 : 660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(tipo === 'listo' ? 1175 : 880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.44);
    } catch (e) {}
  }

  /* ---------- Estado ---------- */
  var usuarioActual = null;
  var vistaActual = 'login';
  var catalogo = [];
  var catElegida = 'Todas';
  var mesasCache = [];
  var mesasListasPrev = {};
  var mesaElegida = '';
  var carrito = [];
  var clientKeyPendiente = '';
  var enviandoComanda = false;
  var estacionTv = 'todo';
  var comandasTv = [];
  var idsTvVistos = {};

  var mesaCajaSel = '';
  var metodoCaja = 'efectivo';
  var propinaPct = 0;
  var modoDividido = false;
  var filasPago = [];

  var bodegaCache = [];
  var movsCache = [];
  var filtroBodega = 'todos';

  var turnosCache = [];
  var turnoSelId = 0;
  var resumenActual = null;
  var resumenMensualActual = null;
  var adminTab = 'ventas';
  var usuariosCache = [];

  function manejarErrorRed(err) {
    if (err && err.status === 401) {
      cerrarSesionLocal(err.message || 'Sesión expirada o cuenta desactivada.');
      return;
    }
    if (err && err.message) avisar(err.message);
  }

  function marcarEstadoRed(ok) {
    $('#estadoVivo').classList.toggle('offline', !ok);
    $('#estadoVivoTxt').textContent = ok ? 'Nube activa' : 'Reconectando…';
  }

  function cerrarSesionLocal(motivo) {
    usuarioActual = null;
    catalogo = [];
    mesasCache = [];
    comandasTv = [];
    bodegaCache = [];
    API.logout();
    mostrarVista('login');
    if (motivo) avisar(motivo);
  }

  /* ============================================================
     1. LOGIN NUBE (SUPABASE AUTH) Y 3 PUERTAS (HUB)
     ============================================================ */
  var inputUsuario = $('#loginUsuario');
  var inputClave = $('#loginClave');
  var pinError = $('#pinError');

  var ROLE_CARD_META = {
    camila: { cls: 'role-accent--mesero', chip: 'Mesero / Salón' },
    caja: { cls: 'role-accent--caja', chip: 'Caja Turno' },
    bodega: { cls: 'role-accent--bodega', chip: 'Bodega e Inventario' },
    cocina: { cls: 'role-accent--cocina', chip: 'Monitor Cocina / TV' },
    dueno: { cls: 'role-accent--admin', chip: 'Dueños · Administración' }
  };

  $('#quickUsers').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-pickusr]');
    if (!b) return;
    var usr = b.getAttribute('data-pickusr');
    inputUsuario.value = usr;
    inputClave.value = '';
    inputClave.focus();
    pinError.hidden = true;
    $$('#quickUsers .role-card').forEach(function (x) { x.classList.toggle('is-picked', x === b); });
    var meta = ROLE_CARD_META[usr] || ROLE_CARD_META.dueno;
    var card = $('#loginCard');
    if (card) card.className = 'login-der ' + meta.cls;
    if ($('#loginRoleChip')) $('#loginRoleChip').textContent = meta.chip;
  });

  $('#btnVerPass').addEventListener('click', function () {
    var esPass = inputClave.type === 'password';
    inputClave.type = esPass ? 'text' : 'password';
    $('#btnVerPass').textContent = esPass ? 'Ocultar' : 'Ver';
  });

  $('#formLogin').addEventListener('submit', function (e) {
    e.preventDefault();
    pinError.hidden = true;
    var btn = $('#btnEntrarLogin');
    btn.disabled = true;
    btn.textContent = 'Verificando…';
    API.login(inputUsuario.value, inputClave.value).then(function (u) {
      usuarioActual = u;
      inputClave.value = '';
      entrarApp();
    }).catch(function (err) {
      pinError.textContent = err.message || 'Credenciales incorrectas.';
      pinError.hidden = false;
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Entrar al sistema';
    });
  });

  $('#btnSalir').addEventListener('click', function () { cerrarSesionLocal('Sesión cerrada'); });

  function permisosRol(rol) {
    return {
      hub: rol !== 'cocina',
      mesero: rol === 'mesero' || rol === 'caja' || rol === 'admin',
      cocina: rol === 'cocina' || rol === 'mesero' || rol === 'caja' || rol === 'admin',
      caja: rol === 'caja' || rol === 'admin',
      bodega: rol === 'bodega' || rol === 'admin',
      admin: rol === 'admin'
    };
  }

  function configurarNavPorRol() {
    var rol = usuarioActual ? usuarioActual.rol : '';
    var p = permisosRol(rol);
    $('#badgeRol').textContent = usuarioActual ? usuarioActual.nombre : 'Far West';
    $$('#navModulos button[data-vista]').forEach(function (b) {
      var v = b.getAttribute('data-vista');
      b.hidden = !p[v];
    });
  }

  function pintarPulsoHub(datos) {
    var box = $('#hubPulso');
    if (!box) return;
    box.textContent = '';
    function addChip(lbl, val, cls) {
      var c = el('span', 'pulso-chip' + (cls ? (' ' + cls) : ''));
      c.appendChild(document.createTextNode(lbl + ': '));
      c.appendChild(el('strong', '', val));
      box.appendChild(c);
    }
    if (datos.mesasActivas !== undefined) {
      addChip('Mesas abiertas', String(datos.mesasActivas), datos.mesasActivas > 0 ? 'pulso-chip--cobre' : '');
    }
    if (datos.listos !== undefined && datos.listos > 0) {
      addChip('Listos cocina', String(datos.listos), 'pulso-chip--ok');
    }
    if (datos.alertas !== undefined) {
      addChip('Alertas bodega', String(datos.alertas), datos.alertas > 0 ? 'pulso-chip--warn' : 'pulso-chip--ok');
    }
    if (datos.turnoEstado) {
      addChip('Caja', datos.turnoEstado, datos.turnoEstado === 'ABIERTO' ? 'pulso-chip--ok' : '');
    }
  }

  function pintarHub() {
    if (!usuarioActual) return;
    var rol = usuarioActual.rol;
    var p = permisosRol(rol);
    $('#hubSaludo').textContent = 'Hola, ' + usuarioActual.nombre;
    $('#hubRolSub').textContent = (ROLES_TXT[rol] || rol) + ' · Far West Bistro & Pub, Loncoche';

    var puedeServ = p.mesero || p.caja;
    $('#doorServicio').classList.toggle('is-locked', !puedeServ);
    $('#lockServicio').hidden = puedeServ;
    $$('#hubAccionesServicio button[data-go]').forEach(function (btn) {
      var dst = btn.getAttribute('data-go');
      btn.hidden = !p[dst];
      btn.disabled = !p[dst];
    });

    $('#doorBodega').classList.toggle('is-locked', !p.bodega);
    $('#lockBodega').hidden = p.bodega;
    $('#btnEntrarBodega').disabled = !p.bodega;
    $('#btnEntrarBodega').hidden = !p.bodega;

    $('#doorAdmin').classList.toggle('is-locked', !p.admin);
    $('#lockAdmin').hidden = p.admin;
    $('#btnEntrarAdmin').disabled = !p.admin;
    $('#btnEntrarAdmin').hidden = !p.admin;

    var pulso = {};
    if (puedeServ) {
      API.getMesas().then(function (d) {
        mesasCache = d.mesas || [];
        pulso.mesasActivas = mesasCache.filter(function (m) { return m.estado === 'ocupada'; }).length;
        pulso.listos = mesasCache.filter(function (m) { return m.tiene_listo; }).length;
        pintarPulsoHub(pulso);
      }).catch(function () {});
    }
    if (p.bodega) {
      API.getBodega().then(function (d) {
        bodegaCache = d.insumos || [];
        movsCache = d.movimientos || [];
        actualizarBadgesBodega();
        pulso.alertas = bodegaCache.filter(function (i) { return i.nivel === 'rojo' || i.nivel === 'amarillo'; }).length;
        pintarPulsoHub(pulso);
      }).catch(function () {});
    }
    if (p.admin) {
      API.getTurnos().then(function (d) {
        turnosCache = d.turnos || [];
        var abierto = turnosCache.some(function (t) { return t.estado === 'abierto'; });
        pulso.turnoEstado = abierto ? 'ABIERTO' : 'CERRADO';
        pintarPulsoHub(pulso);
      }).catch(function () {});
    }
  }

  $('#vistaHub').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-go]');
    if (!b || b.disabled) return;
    mostrarVista(b.getAttribute('data-go'));
  });

  function mostrarVista(nombre) {
    vistaActual = nombre;
    $('#vistaLogin').hidden = (nombre !== 'login');
    $('#appShell').hidden = (nombre === 'login');
    $('#vistaHub').hidden = (nombre !== 'hub');
    $('#vistaMesero').hidden = (nombre !== 'mesero');
    $('#vistaCocina').hidden = (nombre !== 'cocina');
    $('#vistaCaja').hidden = (nombre !== 'caja');
    $('#vistaBodega').hidden = (nombre !== 'bodega');
    $('#vistaAdmin').hidden = (nombre !== 'admin');

    $$('#navModulos button[data-vista]').forEach(function (b) {
      b.classList.toggle('is-on', b.getAttribute('data-vista') === nombre);
    });

    if (nombre === 'hub') { pintarHub(); }
    else if (nombre === 'mesero') { cargarCatalogo(false); cargarMesas(); }
    else if (nombre === 'cocina') { cargarCatalogo(false); cargarCocina(false); }
    else if (nombre === 'caja') { cargarMesas(); }
    else if (nombre === 'bodega') { cargarCatalogo(false); cargarBodega(); }
    else if (nombre === 'admin') { cargarTurnosYResumen(); cargarMensual(); cargarUsuarios(); cargarBodega(); }
  }

  $('#navModulos').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-vista]');
    if (!b || b.hidden) return;
    mostrarVista(b.getAttribute('data-vista'));
  });

  function entrarApp() {
    configurarNavPorRol();
    marcarEstadoRed(true);
    if (usuarioActual.rol === 'cocina' || window.location.hash === '#cocina') {
      mostrarVista('cocina');
    } else {
      mostrarVista('hub');
    }
  }

  function marcarMesaEntregada(mesa) {
    API.marcarEntregado(mesa).then(function () {
      avisar(mesa + ' entregada · Queda en espera de pago en Caja');
      cargarMesas();
      if (vistaActual === 'cocina') cargarCocina(false);
    }).catch(manejarErrorRed);
  }

  function pintarAvisosListos() {
    var box = $('#avisoListo');
    if (!box) return;
    var listas = mesasCache.filter(function (m) { return m.tiene_listo; });
    box.textContent = '';
    if (!listas.length) {
      box.hidden = true;
      return;
    }
    listas.forEach(function (m) {
      var card = el('div', 'aviso-listo');
      var izq = el('div', 'aviso-listo__in');
      var txt = el('div');
      txt.appendChild(el('strong', '', '¡Listo para retirar en cocina: ' + m.mesa + '!'));
      var resumen = (m.items || []).map(function (i) { return i.cantidad + '× ' + i.nombre; }).join(' · ');
      if (resumen) txt.appendChild(el('small', '', resumen));
      izq.appendChild(txt);

      var btns = el('div', 'aviso-listo__btns');
      var bEnt = el('button', 'btn-aviso-ent', '✓ Entregado en ' + m.mesa);
      bEnt.type = 'button';
      bEnt.addEventListener('click', function () {
        bEnt.disabled = true;
        marcarMesaEntregada(m.mesa);
      });
      btns.appendChild(bEnt);

      card.appendChild(izq);
      card.appendChild(btns);
      box.appendChild(card);
    });
    box.hidden = false;
  }

  /* ============================================================
     2. MESERO (FOTOS + AGOTADOS + MOVER MESA + ANULAR AUDITADO)
     ============================================================ */
  function cargarCatalogo(forzar) {
    if (catalogo.length && !forzar) {
      if (vistaActual === 'mesero') pintarCatalogo();
      actualizarBotonAgotados();
      return Promise.resolve();
    }
    return API.getCatalogo().then(function (d) {
      catalogo = d.productos || [];
      marcarEstadoRed(true);
      pintarCats();
      if (vistaActual === 'mesero') pintarCatalogo();
      actualizarBotonAgotados();
    }).catch(function (err) { marcarEstadoRed(false); manejarErrorRed(err); });
  }

  function actualizarBotonAgotados() {
    var cnt = catalogo.filter(function (p) { return p.agotado === true || p.agotado === 1; }).length;
    var bTv = $('#btnAgotadosTv');
    if (bTv) bTv.textContent = cnt > 0 ? ('Agotados (' + cnt + ')') : 'Agotados';
    var bBo = $('#btnAgotadosBodega');
    if (bBo) bBo.textContent = cnt > 0 ? ('Agotados en Carta (' + cnt + ')') : 'Agotados en Carta';
  }

  function pintarCats() {
    var box = $('#catTabs');
    box.textContent = '';
    var cats = ['Todas'];
    catalogo.forEach(function (p) { if (cats.indexOf(p.categoria) === -1) cats.push(p.categoria); });
    cats.forEach(function (c) {
      var b = el('button', c === catElegida ? 'is-on' : '', c);
      b.type = 'button';
      b.setAttribute('data-cat', c);
      box.appendChild(b);
    });
  }

  $('#catTabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-cat]');
    if (!b) return;
    catElegida = b.getAttribute('data-cat');
    pintarCats();
    pintarCatalogo();
  });

  $('#busqProd').addEventListener('input', pintarCatalogo);

  function cantEnCarrito(pid) {
    var it = carrito.filter(function (c) { return c.producto_id === pid; })[0];
    return it ? it.cantidad : 0;
  }

  function pintarCatalogo() {
    var grid = $('#gridProductos');
    grid.textContent = '';
    var q = norm($('#busqProd').value);
    var lista = catalogo.filter(function (p) {
      return (catElegida === 'Todas' || p.categoria === catElegida) && (!q || norm(p.nombre + ' ' + p.categoria).indexOf(q) !== -1);
    });
    if (!lista.length) {
      grid.appendChild(el('p', 'vacio', 'Sin productos en esa búsqueda.'));
      return;
    }
    lista.forEach(function (p) {
      var qty = cantEnCarrito(p.id);
      var ago = !!(p.agotado === true || p.agotado === 1);
      var card = el('button', 'prod-card' + (qty > 0 ? ' en-carrito' : '') + (ago ? ' es-agotado' : ''));
      card.type = 'button';
      card.setAttribute('data-pid', String(p.id));

      var media = el('div', 'prod-card__media');
      var img = el('img');
      img.src = p.foto || 'images/menu-dia.jpg';
      img.alt = p.nombre;
      img.loading = 'lazy';
      media.appendChild(img);
      if (ago) media.appendChild(el('span', 'tag-agotado', 'AGOTADO'));
      media.appendChild(el('span', 'tag-est tag-est--' + p.estacion, p.estacion));
      if (qty > 0 && !ago) media.appendChild(el('span', 'prod-card__qty', qty + '×'));
      card.appendChild(media);

      var body = el('div', 'prod-card__body');
      body.appendChild(el('span', 'prod-card__nom', p.nombre));
      body.appendChild(el('span', 'prod-card__precio', peso(p.precio)));
      card.appendChild(body);
      grid.appendChild(card);
    });
  }

  $('#gridProductos').addEventListener('click', function (e) {
    var card = e.target.closest('.prod-card[data-pid]');
    if (!card) return;
    var pid = parseInt(card.getAttribute('data-pid'), 10);
    var prod = catalogo.filter(function (x) { return x.id === pid; })[0];
    if (!prod) return;
    if (prod.agotado === true || prod.agotado === 1) {
      avisar('Agotado hoy: ' + prod.nombre);
      return;
    }
    if (!mesaElegida) {
      mesaElegida = 'Mesa 1';
      pintarMesasMesero();
    }
    if (!clientKeyPendiente) clientKeyPendiente = nuevaClaveCliente();
    var ex = carrito.filter(function (c) { return c.producto_id === pid; })[0];
    if (ex) ex.cantidad += 1;
    else carrito.push({ producto_id: prod.id, nombre: prod.nombre, precio: prod.precio, cantidad: 1, nota: '' });
    pintarCarrito();
    pintarCatalogo();
  });

  function cargarMesas() {
    if (!usuarioActual) return;
    API.getMesas().then(function (d) {
      mesasCache = d.mesas || [];
      marcarEstadoRed(true);
      var sonoNuevo = false;
      mesasCache.forEach(function (m) {
        if (m.tiene_listo && !mesasListasPrev[m.mesa] && vistaActual === 'mesero') {
          sonoNuevo = true;
        }
        mesasListasPrev[m.mesa] = !!m.tiene_listo;
      });
      if (sonoNuevo) sonarTimbre('listo');
      if (vistaActual === 'mesero') { pintarAvisosListos(); pintarMesasMesero(); }
      if (vistaActual === 'caja') pintarMesasCaja();
    }).catch(function (err) { marcarEstadoRed(false); manejarErrorRed(err); });
  }

  function obtenerMesaObj(nombre) {
    return mesasCache.filter(function (x) { return x.mesa === nombre; })[0] || null;
  }

  function pintarMesasMesero() {
    var grid = $('#gridMesasMesero');
    grid.textContent = '';
    mesasCache.forEach(function (m) {
      var cls = 'mesa-btn';
      var etq = 'Libre';
      if (m.estado_servicio === 'listo' || m.tiene_listo) {
        cls += ' lista';
        etq = '¡LISTO!';
      } else if (m.estado_servicio === 'por_pagar') {
        cls += ' por-pagar';
        etq = 'Por pagar';
      } else if (m.estado === 'ocupada') {
        cls += ' ocupada';
        etq = 'En cocina';
      }
      if (m.mesa === mesaElegida) cls += ' activa';
      var b = el('button', cls);
      b.type = 'button';
      b.setAttribute('data-mesa', m.mesa);
      b.appendChild(el('strong', '', m.mesa));
      b.appendChild(el('span', '', etq));
      grid.appendChild(b);
    });
    $('#mesaElegidaTxt').textContent = mesaElegida || 'Elige una mesa';

    var obj = obtenerMesaObj(mesaElegida);
    var ocup = !!(obj && obj.estado === 'ocupada' && obj.items && obj.items.length);
    $('#mesaTools').hidden = !ocup;
    $('#btnMarcarEntregado').hidden = !(ocup && obj.tiene_listo);
    $('#cntAbiertos').textContent = ocup ? String(obj.items.length) : '0';
  }

  $('#btnMarcarEntregado').addEventListener('click', function () {
    if (!mesaElegida) return;
    marcarMesaEntregada(mesaElegida);
  });

  $('#gridMesasMesero').addEventListener('click', function (e) {
    var b = e.target.closest('.mesa-btn[data-mesa]');
    if (!b) return;
    mesaElegida = b.getAttribute('data-mesa');
    pintarMesasMesero();
    pintarCarrito();
  });

  $('#btnMoverMesa').addEventListener('click', function () {
    var obj = obtenerMesaObj(mesaElegida);
    if (!obj || obj.estado !== 'ocupada') return;
    abrirModalGenerico('Mover pedidos de ' + obj.mesa, true, 'Mover mesa', function (body) {
      body.appendChild(el('p', '', 'Todos los pedidos abiertos de ' + obj.mesa + ' pasarán a la mesa elegida en Cocina y Caja.'));
      var lbl = el('label', 'campo-lbl');
      lbl.appendChild(el('span', '', 'Mesa de destino'));
      var sel = el('select');
      mesasCache.forEach(function (m) {
        if (m.mesa === obj.mesa) return;
        var o = el('option', '', m.mesa + (m.estado === 'ocupada' ? ' (ocupada — se unirán)' : ' (libre)'));
        o.value = m.mesa;
        sel.appendChild(o);
      });
      lbl.appendChild(sel);
      body.appendChild(lbl);
      return function () {
        var dest = sel.value;
        API.moverMesa(obj.mesa, dest).then(function () {
          modal.close();
          mesaElegida = dest;
          avisar('Pedidos movidos a ' + dest);
          cargarMesas();
        }).catch(manejarErrorRed);
      };
    });
  });

  $('#btnVerAbiertos').addEventListener('click', function () {
    var obj = obtenerMesaObj(mesaElegida);
    if (!obj || !obj.items || !obj.items.length) return;
    abrirModalGenerico('Pedidos abiertos · ' + obj.mesa, false, '', function (body) {
      body.appendChild(el('p', '', 'Anular un ítem exige motivo obligatorio y queda guardado en la auditoría de Administración.'));
      var list = el('div', 'modal-list');
      obj.items.forEach(function (it) {
        var row = el('div', 'modal-item-row');
        var izq = el('div');
        izq.appendChild(el('strong', '', it.cantidad + '× ' + it.nombre));
        izq.appendChild(el('small', '', peso(it.precio * it.cantidad) + (it.nota ? ' · ' + it.nota : '')));
        var bAnu = el('button', 'btn btn--crit btn--mini', 'Anular');
        bAnu.type = 'button';
        bAnu.addEventListener('click', function () {
          modal.close();
          abrirModalAnularItem(obj.mesa, it);
        });
        row.appendChild(izq);
        row.appendChild(bAnu);
        list.appendChild(row);
      });
      body.appendChild(list);
      return null;
    });
  });

  function abrirModalAnularItem(mesa, it) {
    abrirModalGenerico('Anular: ' + it.cantidad + '× ' + it.nombre, true, 'Confirmar anulación', function (body) {
      body.appendChild(el('p', '', 'Mesa: ' + mesa + ' · Monto: ' + peso(it.precio * it.cantidad) + '. Quedará auditado bajo tu cuenta.'));
      var lbl = el('label', 'campo-lbl');
      lbl.appendChild(el('span', '', 'Motivo obligatorio (mín. 4 caracteres)'));
      var inp = el('input');
      inp.type = 'text';
      inp.required = true;
      inp.minLength = 4;
      inp.placeholder = 'Ej. Cliente cambió de plato / error al marcar';
      lbl.appendChild(inp);
      body.appendChild(lbl);
      return function () {
        API.anularItem(it.id, inp.value).then(function () {
          modal.close();
          avisar('Ítem anulado y guardado en auditoría');
          cargarMesas();
        }).catch(manejarErrorRed);
      };
    });
  }

  function pintarCarrito() {
    var box = $('#listaCarrito');
    box.textContent = '';
    var tot = 0;
    var unids = 0;
    carrito.forEach(function (it) { tot += it.precio * it.cantidad; unids += it.cantidad; });

    $('#carritoTotal').textContent = peso(tot);
    $('#fabCarrito').hidden = (unids === 0);
    $('#fabCarritoTxt').textContent = (mesaElegida || 'Comanda') + ' · ' + unids + (unids === 1 ? ' ítem' : ' ítems');
    $('#fabCarritoTot').textContent = peso(tot);

    if (!carrito.length) {
      box.appendChild(el('p', 'vacio', 'Toca platos o tragos para armar la comanda de ' + (mesaElegida || 'la mesa') + '.'));
      $('#panelComanda').classList.remove('mob-open');
      return;
    }

    carrito.forEach(function (it, idx) {
      var row = el('div', 'cart-item');
      var top = el('div', 'cart-item__top');
      top.appendChild(el('span', 'cart-item__nom', it.nombre));
      var ctrl = el('div', 'cart-item__ctrl');
      var bMen = el('button', '', '−'); bMen.type = 'button'; bMen.setAttribute('data-cm', String(idx));
      var q = el('span', '', it.cantidad);
      var bMas = el('button', '', '+'); bMas.type = 'button'; bMas.setAttribute('data-cp', String(idx));
      ctrl.appendChild(bMen); ctrl.appendChild(q); ctrl.appendChild(bMas);
      top.appendChild(ctrl);
      row.appendChild(top);

      var inp = el('input', 'cart-item__nota');
      inp.type = 'text';
      inp.placeholder = 'Nota para cocina/barra…';
      inp.value = it.nota;
      inp.setAttribute('data-cn', String(idx));
      row.appendChild(inp);
      box.appendChild(row);
    });
  }

  $('#fabCarrito').addEventListener('click', function () { $('#panelComanda').classList.add('mob-open'); });
  $('#btnCerrarCarritoMob').addEventListener('click', function () { $('#panelComanda').classList.remove('mob-open'); });

  $('#listaCarrito').addEventListener('click', function (e) {
    var cm = e.target.closest('[data-cm]');
    if (cm) {
      var i = parseInt(cm.getAttribute('data-cm'), 10);
      carrito[i].cantidad -= 1;
      if (carrito[i].cantidad <= 0) carrito.splice(i, 1);
      if (!carrito.length) clientKeyPendiente = '';
      pintarCarrito(); pintarCatalogo();
      return;
    }
    var cp = e.target.closest('[data-cp]');
    if (cp) {
      var j = parseInt(cp.getAttribute('data-cp'), 10);
      carrito[j].cantidad += 1;
      pintarCarrito(); pintarCatalogo();
    }
  });

  $('#listaCarrito').addEventListener('input', function (e) {
    var inp = e.target.closest('[data-cn]');
    if (!inp) return;
    var i = parseInt(inp.getAttribute('data-cn'), 10);
    if (carrito[i]) carrito[i].nota = inp.value;
  });

  $('#notasRapidas').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-nota]');
    if (!b || !carrito.length) return;
    var ult = carrito[carrito.length - 1];
    var txt = b.getAttribute('data-nota');
    ult.nota = ult.nota ? (ult.nota + ', ' + txt) : txt;
    pintarCarrito();
  });

  $('#btnLimpiarCarrito').addEventListener('click', function () {
    carrito = [];
    clientKeyPendiente = '';
    pintarCarrito();
    pintarCatalogo();
  });

  $('#btnEnviarComanda').addEventListener('click', function () {
    if (enviandoComanda) return;
    if (!mesaElegida) { avisar('Primero elige una mesa'); return; }
    if (!carrito.length) { avisar('Agrega al menos un producto'); return; }
    if (!clientKeyPendiente) clientKeyPendiente = nuevaClaveCliente();
    enviandoComanda = true;
    var btn = $('#btnEnviarComanda');
    btn.disabled = true;
    btn.textContent = 'Enviando…';

    API.crearComanda({ mesa: mesaElegida, items: carrito, client_key: clientKeyPendiente }).then(function () {
      avisar('Enviado a Cocina / Barra (' + mesaElegida + ')');
      carrito = [];
      clientKeyPendiente = '';
      $('#panelComanda').classList.remove('mob-open');
      pintarCarrito();
      pintarCatalogo();
      cargarMesas();
    }).catch(function (err) {
      manejarErrorRed(err);
      cargarCatalogo(true);
    }).then(function () {
      enviandoComanda = false;
      btn.disabled = false;
      btn.textContent = 'Enviar a Cocina / Barra';
    });
  });

  /* ============================================================
     3. MONITOR TV COCINA / BARRA + AGOTADOS
     ============================================================ */
  function abrirModalAgotados() {
    cargarCatalogo(true).then(function () {
      abrirModalGenerico('Disponibilidad en Carta (Agotados)', false, '', function (body) {
        body.appendChild(el('p', '', 'Marca como agotado cualquier plato o trago. Se bloquea al instante para todos los meseros.'));
        var busq = el('input', 'input-busq');
        busq.type = 'search';
        busq.placeholder = 'Filtrar producto…';
        body.appendChild(busq);
        var list = el('div', 'modal-list');
        body.appendChild(list);

        function pintarListaAgot() {
          list.textContent = '';
          var q = norm(busq.value);
          catalogo.filter(function (p) { return !q || norm(p.nombre + ' ' + p.categoria).indexOf(q) !== -1; })
            .forEach(function (p) {
              var ago = !!(p.agotado === true || p.agotado === 1);
              var row = el('div', 'modal-item-row');
              var izq = el('div');
              izq.appendChild(el('strong', '', p.nombre));
              izq.appendChild(el('small', '', p.categoria + ' · ' + p.estacion));
              var bTog = el('button', 'btn btn--mini ' + (ago ? 'btn--crit' : 'btn--ok'), ago ? 'AGOTADO' : 'Disponible');
              bTog.type = 'button';
              bTog.addEventListener('click', function () {
                var nuevo = !ago;
                API.toggleAgotado(p.id, nuevo).then(function () {
                  p.agotado = nuevo;
                  avisar(p.nombre + (nuevo ? ' marcado AGOTADO' : ' disponible nuevamente'));
                  actualizarBotonAgotados();
                  pintarListaAgot();
                }).catch(manejarErrorRed);
              });
              row.appendChild(izq);
              row.appendChild(bTog);
              list.appendChild(row);
            });
        }
        busq.addEventListener('input', pintarListaAgot);
        pintarListaAgot();
        return null;
      });
    });
  }

  $('#btnAgotadosTv').addEventListener('click', abrirModalAgotados);
  $('#btnAgotadosBodega').addEventListener('click', abrirModalAgotados);

  function cargarCocina(sonarSiHayNueva) {
    if (!usuarioActual) return;
    API.getCocina(estacionTv).then(function (d) {
      comandasTv = d.comandas || [];
      marcarEstadoRed(true);
      var hayNueva = false;
      comandasTv.forEach(function (c) {
        if (!idsTvVistos[c.id]) {
          idsTvVistos[c.id] = true;
          if (c.estado === 'pendiente') hayNueva = true;
        }
      });
      if (sonarSiHayNueva && hayNueva) sonarTimbre('nueva');
      pintarCocina();
    }).catch(function (err) { marcarEstadoRed(false); manejarErrorRed(err); });
  }

  function pintarCocina() {
    var gridCola = $('#gridCocinaCola');
    var gridListos = $('#gridCocinaListos');
    gridCola.textContent = '';
    gridListos.textContent = '';

    var enCurso = comandasTv.filter(function (c) { return c.estado === 'preparando' || c.estado === 'pendiente'; });
    var listos = comandasTv.filter(function (c) { return c.estado === 'listo'; });
    var cntHac = enCurso.filter(function (c) { return c.estado === 'preparando'; }).length;
    var cntCol = enCurso.filter(function (c) { return c.estado === 'pendiente'; }).length;

    $('#cntHaciendo').textContent = String(cntHac);
    $('#cntEnCola').textContent = String(cntCol);
    $('#cntListos').textContent = String(listos.length);

    if (!enCurso.length) {
      gridCola.appendChild(el('p', 'vacio-tv', 'Sin comandas en preparación ni en cola. Los pedidos aparecerán aquí al instante.'));
    } else {
      enCurso.forEach(function (c) {
        var mins = Math.floor((c.segundos || 0) / 60);
        var cls = 'kds-card';
        if (mins >= 20) cls += ' kds--crit';
        else if (mins >= 12) cls += ' kds--warn';
        else if (c.estado === 'preparando') cls += ' kds--haciendo';

        var card = el('article', cls);
        var head = el('div', 'kds-head');
        var izq = el('div');
        izq.appendChild(el('div', 'kds-mesa', c.mesa));
        var sub = el('div', 'kds-sub');
        sub.appendChild(el('span', 'kds-estado-pill', c.estado === 'preparando' ? 'HACIENDO AHORA' : 'EN COLA'));
        sub.appendChild(el('span', '', '#' + c.id + ' · ' + c.mesero));
        izq.appendChild(sub);
        head.appendChild(izq);
        var tm = el('div', 'kds-tiempo', fmtCrono(c.segundos || 0));
        tm.setAttribute('data-segs', String(c.segundos || 0));
        head.appendChild(tm);
        card.appendChild(head);

        var ul = el('ul', 'kds-items');
        (c.items || []).forEach(function (it) {
          var li = el('li', 'kds-item');
          var ln = el('div', 'kds-item__linea');
          ln.appendChild(el('span', 'kds-cant', it.cantidad + '×'));
          ln.appendChild(el('span', '', it.nombre));
          li.appendChild(ln);
          if (it.nota) li.appendChild(el('div', 'kds-nota', 'Nota: ' + it.nota));
          ul.appendChild(li);
        });
        card.appendChild(ul);

        var acc = el('div', 'kds-acciones');
        var bPrep = el('button', 'btn btn--cobre', c.estado === 'preparando' ? 'Preparando…' : 'Iniciar / Hacer');
        bPrep.type = 'button'; bPrep.setAttribute('data-cid', String(c.id)); bPrep.setAttribute('data-est', 'preparando');
        var bListo = el('button', 'btn btn--ok', '✓ Marcar Listo');
        bListo.type = 'button'; bListo.setAttribute('data-cid', String(c.id)); bListo.setAttribute('data-est', 'listo');
        acc.appendChild(bPrep); acc.appendChild(bListo);
        card.appendChild(acc);
        gridCola.appendChild(card);
      });
    }

    if (!listos.length) {
      gridListos.appendChild(el('p', 'kds-ready-empty', 'Sin pedidos listos esperando retiro.'));
    } else {
      listos.forEach(function (c) {
        var rc = el('article', 'kds-ready-card');
        var top = el('div', 'kds-ready-card__top');
        top.appendChild(el('span', 'kds-ready-card__mesa', c.mesa));
        top.appendChild(el('span', 'kds-ready-card__meta', '#' + c.id + ' · ' + c.mesero));
        rc.appendChild(top);

        var resumenItems = (c.items || []).map(function (it) { return it.cantidad + '× ' + it.nombre; }).join(' · ');
        rc.appendChild(el('div', 'kds-ready-card__items', resumenItems));

        var foot = el('div', 'kds-ready-card__foot');
        foot.appendChild(el('span', 'kds-ready-card__wait', 'Esperando mesero'));
        var bRet = el('button', 'btn btn--ok btn--mini', '✓ Entregado');
        bRet.type = 'button';
        bRet.setAttribute('data-cid', String(c.id));
        bRet.setAttribute('data-est', 'entregado');
        foot.appendChild(bRet);
        rc.appendChild(foot);
        gridListos.appendChild(rc);
      });
    }
  }

  function manejarClickCocina(e) {
    var b = e.target.closest('button[data-cid]');
    if (!b) return;
    API.setCocinaEstado(parseInt(b.getAttribute('data-cid'), 10), b.getAttribute('data-est'))
      .then(function () { cargarCocina(false); })
      .catch(manejarErrorRed);
  }
  $('#gridCocinaCola').addEventListener('click', manejarClickCocina);
  $('#gridCocinaListos').addEventListener('click', manejarClickCocina);

  $('#filtrosTv').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-est]');
    if (!b) return;
    estacionTv = b.getAttribute('data-est');
    $$('#filtrosTv button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
    cargarCocina(false);
  });

  $('#btnSonidoTv').addEventListener('click', function () {
    sonidoOn = !sonidoOn;
    $('#btnSonidoTv').textContent = 'Timbre: ' + (sonidoOn ? 'ON' : 'OFF');
    if (sonidoOn) sonarTimbre('nueva');
  });

  $('#btnPantallaFull').addEventListener('click', function () {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(function () {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  });

  /* ============================================================
     4. CAJA PRIVADA (PAGO SIMPLE + PAGO DIVIDIDO)
     ============================================================ */
  function iniciarFilasDivididas(total) {
    var mitad = Math.floor(total / 2);
    filasPago = [
      { metodo: 'efectivo', monto: mitad },
      { metodo: 'mp_debito', monto: total - mitad }
    ];
  }

  function pintarMesasCaja() {
    var list = $('#listaMesasCaja');
    list.textContent = '';
    var abiertas = mesasCache.filter(function (m) { return m.estado === 'ocupada'; });
    if (!abiertas.length) {
      list.appendChild(el('p', 'vacio', 'No hay mesas abiertas por cobrar.'));
      mesaCajaSel = '';
      pintarPanelCobro();
      return;
    }
    if (!mesaCajaSel || !abiertas.some(function (a) { return a.mesa === mesaCajaSel; })) {
      mesaCajaSel = abiertas[0].mesa;
      modoDividido = false;
      propinaPct = 0;
    }
    abiertas.forEach(function (m) {
      var b = el('button', 'mesa-abierta-btn' + (m.mesa === mesaCajaSel ? ' is-on' : ''));
      b.type = 'button';
      b.setAttribute('data-cmesa', m.mesa);
      var izq = el('div');
      izq.appendChild(el('strong', '', m.mesa));
      var estTxt = m.estado_servicio === 'por_pagar' ? 'Entregado · Por pagar'
        : (m.estado_servicio === 'listo' ? 'Listo en cocina' : 'En cocina');
      izq.appendChild(el('small', '', estTxt + ' · ' + m.mesero + ' (' + m.items.length + ' ítems)'));
      b.appendChild(izq);
      b.appendChild(el('span', 'precio', peso(m.total)));
      list.appendChild(b);
    });
    pintarPanelCobro();
  }

  $('#listaMesasCaja').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-cmesa]');
    if (!b) return;
    mesaCajaSel = b.getAttribute('data-cmesa');
    modoDividido = false;
    propinaPct = 0;
    pintarMesasCaja();
  });

  function pintarPanelCobro() {
    var panel = $('#panelCobro');
    panel.textContent = '';
    var m = mesasCache.filter(function (x) { return x.mesa === mesaCajaSel && x.estado === 'ocupada'; })[0];
    if (!m) {
      panel.appendChild(el('p', 'vacio', 'Selecciona una mesa abierta a la izquierda para cobrar.'));
      return;
    }
    var head = el('div', 'cobro-head');
    head.appendChild(el('h3', '', m.mesa));
    head.appendChild(el('span', '', 'Atendida por ' + m.mesero));
    panel.appendChild(head);

    var lista = el('div', 'cobro-lista');
    m.items.forEach(function (it) {
      var ln = el('div', 'cobro-linea');
      ln.appendChild(el('span', '', it.cantidad + '× ' + it.nombre));
      ln.appendChild(el('span', '', peso(it.precio * it.cantidad)));
      lista.appendChild(ln);
    });
    panel.appendChild(lista);

    var propWrap = el('div', 'cobro-propina');
    propWrap.appendChild(el('span', '', 'Propina:'));
    [0, 10].forEach(function (pct) {
      var bt = el('button', pct === propinaPct ? 'is-on' : '', pct === 0 ? 'Sin propina' : '+ 10 %');
      bt.type = 'button';
      bt.addEventListener('click', function () {
        propinaPct = pct;
        if (modoDividido) {
          var nt = m.total + Math.round(m.total * (propinaPct / 100));
          iniciarFilasDivididas(nt);
        }
        pintarPanelCobro();
      });
      propWrap.appendChild(bt);
    });
    panel.appendChild(propWrap);

    var propina = Math.round(m.total * (propinaPct / 100));
    var finalTot = m.total + propina;

    var modoBar = el('div', 'cobro-modo-bar');
    modoBar.appendChild(el('p', 'mini-lbl', modoDividido ? 'Pago dividido (varios medios)' : 'Método de pago'));
    var bToggle = el('button', 'btn btn--mini ' + (modoDividido ? 'btn--cobre' : 'btn--borde'), modoDividido ? 'Volver a pago simple' : 'Dividir pago');
    bToggle.type = 'button';
    bToggle.addEventListener('click', function () {
      modoDividido = !modoDividido;
      if (modoDividido) iniciarFilasDivididas(finalTot);
      pintarPanelCobro();
    });
    modoBar.appendChild(bToggle);
    panel.appendChild(modoBar);

    var sumaValida = true;

    if (!modoDividido) {
      var pagos = el('div', 'cobro-pagos');
      ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].forEach(function (k) {
        var bp = el('button', k === metodoCaja ? 'is-on' : '', PAGOS[k]);
        bp.type = 'button';
        bp.addEventListener('click', function () { metodoCaja = k; pintarPanelCobro(); });
        pagos.appendChild(bp);
      });
      panel.appendChild(pagos);
    } else {
      var sbox = el('div', 'split-box');
      var suma = 0;
      filasPago.forEach(function (fp, idx) {
        suma += Math.max(0, Math.round(Number(fp.monto) || 0));
        var row = el('div', 'split-row');
        var sel = el('select');
        ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].forEach(function (k) {
          var op = el('option', '', PAGOS[k]);
          op.value = k;
          if (k === fp.metodo) op.selected = true;
          sel.appendChild(op);
        });
        sel.addEventListener('change', function () { fp.metodo = sel.value; });

        var inp = el('input');
        inp.type = 'number';
        inp.min = '0';
        inp.step = '100';
        inp.value = String(fp.monto);
        inp.addEventListener('input', function () {
          fp.monto = Math.max(0, parseInt(inp.value, 10) || 0);
          actualizarEstadoSplit(finalTot);
        });

        var bDel = el('button', 'btn btn--borde btn--mini', '✕');
        bDel.type = 'button';
        bDel.disabled = filasPago.length <= 1;
        bDel.addEventListener('click', function () {
          filasPago.splice(idx, 1);
          pintarPanelCobro();
        });

        row.appendChild(sel);
        row.appendChild(inp);
        row.appendChild(bDel);
        sbox.appendChild(row);
      });

      var sfoot = el('div', 'split-foot');
      var bAdd = el('button', 'btn btn--borde btn--mini', '+ Agregar medio');
      bAdd.type = 'button';
      bAdd.addEventListener('click', function () {
        var falta = Math.max(0, finalTot - filasPago.reduce(function (a, x) { return a + (parseInt(x.monto, 10) || 0); }, 0));
        filasPago.push({ metodo: 'transferencia', monto: falta });
        pintarPanelCobro();
      });

      var saldoSpan = el('span', 'split-saldo', '');
      saldoSpan.id = 'splitSaldoTxt';
      sfoot.appendChild(bAdd);
      sfoot.appendChild(saldoSpan);
      sbox.appendChild(sfoot);
      panel.appendChild(sbox);
      sumaValida = (suma === finalTot && filasPago.every(function (x) { return (parseInt(x.monto, 10) || 0) > 0; }));
    }

    var totDiv = el('div', 'cobro-total-final');
    totDiv.appendChild(el('span', '', 'Total a cobrar' + (propina ? (' (propina ' + peso(propina) + ')') : '')));
    totDiv.appendChild(el('strong', '', peso(finalTot)));
    panel.appendChild(totDiv);

    var btnCobrar = el('button', 'btn btn--ok btn--grande', modoDividido
      ? ('Cobrar pago dividido · ' + peso(finalTot))
      : ('Cobrar ' + peso(finalTot) + ' · ' + PAGOS[metodoCaja]));
    btnCobrar.type = 'button';
    btnCobrar.id = 'btnConfirmarCobro';
    btnCobrar.disabled = !sumaValida;
    btnCobrar.addEventListener('click', function () {
      var pagosArr = modoDividido
        ? filasPago.map(function (x) { return { metodo: x.metodo, monto: parseInt(x.monto, 10) || 0 }; })
        : [{ metodo: metodoCaja, monto: finalTot }];
      btnCobrar.disabled = true;
      API.cobrarMesa(m.mesa, propina, pagosArr).then(function (r) {
        avisar('Venta #' + r.venta_id + ' cobrada (' + (r.metodo_pago === 'mixto' ? 'Pago dividido' : PAGOS[r.metodo_pago]) + '). Stock descontado.');
        propinaPct = 0;
        modoDividido = false;
        cargarMesas();
      }).catch(function (err) {
        manejarErrorRed(err);
        btnCobrar.disabled = false;
      });
    });
    panel.appendChild(btnCobrar);

    if (modoDividido) actualizarEstadoSplit(finalTot);
  }

  function actualizarEstadoSplit(finalTot) {
    var sp = $('#splitSaldoTxt');
    var btn = $('#btnConfirmarCobro');
    if (!sp || !btn) return;
    var suma = filasPago.reduce(function (a, x) { return a + Math.max(0, parseInt(x.monto, 10) || 0); }, 0);
    var dif = finalTot - suma;
    var todosPos = filasPago.length > 0 && filasPago.every(function (x) { return (parseInt(x.monto, 10) || 0) > 0; });
    sp.classList.remove('ok', 'falta', 'paso');
    if (dif === 0 && todosPos) {
      sp.textContent = '✓ Cuadrado exacto';
      sp.classList.add('ok');
      btn.disabled = false;
    } else if (dif > 0) {
      sp.textContent = 'Falta por cubrir: ' + peso(dif);
      sp.classList.add('falta');
      btn.disabled = true;
    } else if (dif < 0) {
      sp.textContent = 'Se pasó por: ' + peso(Math.abs(dif));
      sp.classList.add('paso');
      btn.disabled = true;
    } else {
      sp.textContent = 'Cada medio debe ser mayor a $0';
      sp.classList.add('falta');
      btn.disabled = true;
    }
  }

  /* ============================================================
     5. BODEGA (PUERTA 2 — + CONTEO FÍSICO MENSUAL)
     ============================================================ */
  function cargarBodega() {
    var rol = usuarioActual ? usuarioActual.rol : '';
    if (rol !== 'bodega' && rol !== 'admin') return;
    API.getBodega().then(function (d) {
      bodegaCache = d.insumos || [];
      movsCache = d.movimientos || [];
      actualizarBadgesBodega();
      if (vistaActual === 'bodega') pintarBodega();
    }).catch(manejarErrorRed);
  }

  function actualizarBadgesBodega() {
    var tot = bodegaCache.filter(function (i) { return i.nivel === 'rojo' || i.nivel === 'amarillo'; }).length;
    $('#navAlertas').textContent = String(tot);
    $('#navAlertas').hidden = (tot === 0);
    var hb = $('#hubBodegaBadge');
    if (hb) {
      hb.textContent = tot + (tot === 1 ? ' alerta' : ' alertas');
      hb.hidden = (tot === 0);
    }
  }

  function pintarBodega() {
    var rojos = bodegaCache.filter(function (i) { return i.nivel === 'rojo'; });
    var amarillos = bodegaCache.filter(function (i) { return i.nivel === 'amarillo'; });
    var totAlertas = rojos.length + amarillos.length;

    var banner = $('#bannerAlertas');
    if (totAlertas > 0) {
      banner.hidden = false;
      $('#bannerAlertasTxt').textContent =
        rojos.length + ' crítico(s) en rojo y ' + amarillos.length + ' en alerta amarilla (stock bajo en mostrador o bodega).';
    } else {
      banner.hidden = true;
    }

    var lista = bodegaCache.filter(function (i) {
      if (filtroBodega === 'todos') return true;
      if (filtroBodega === 'alertas') return i.nivel === 'rojo' || i.nivel === 'amarillo';
      if (filtroBodega.indexOf('u:') === 0) return i.unidad === filtroBodega.slice(2);
      return true;
    });

    var grid = $('#gridBodega');
    grid.textContent = '';
    if (!lista.length) {
      grid.appendChild(el('p', 'vacio', 'Sin insumos en este filtro.'));
    }
    lista.forEach(function (ins) {
      var card = el('article', 'ins-card lvl-' + ins.nivel);
      var head = el('div', 'ins-head');
      var izq = el('div');
      izq.appendChild(el('div', 'ins-nom', ins.nombre));
      izq.appendChild(el('div', 'ins-cat', ins.categoria + ' · Formato: ' + (UNIDADES_TXT[ins.unidad] || ins.unidad)));
      head.appendChild(izq);
      var etq = ins.nivel === 'rojo' ? 'CRÍTICO' : (ins.nivel === 'amarillo' ? '⚠ STOCK BAJO' : 'OK');
      head.appendChild(el('span', 'ins-badge ins-badge--' + ins.nivel, etq));
      card.appendChild(head);

      var pctNivel = ins.min_mostrador > 0 ? Math.min(100, Math.round((ins.stock_mostrador / (ins.min_mostrador * 1.5)) * 100)) : 100;
      var prog = el('progress', 'ins-prog');
      prog.value = Math.max(4, pctNivel);
      prog.max = 100;
      card.appendChild(prog);

      var nums = el('div', 'ins-nums');
      var bBox = el('div', 'ins-num-box' + (ins.stock_bodega < ins.min_bodega ? ' bajo' : ''));
      bBox.appendChild(el('span', '', 'En Bodega'));
      bBox.appendChild(el('strong', '', ins.stock_bodega + ' ' + ins.unidad));
      bBox.appendChild(el('small', '', 'Mín: ' + ins.min_bodega));

      var mCls = ins.stock_mostrador <= 0 ? ' crit' : (ins.stock_mostrador < ins.min_mostrador ? ' bajo' : '');
      var mBox = el('div', 'ins-num-box' + mCls);
      mBox.appendChild(el('span', '', 'En Mostrador'));
      mBox.appendChild(el('strong', '', ins.stock_mostrador + ' ' + ins.unidad));
      mBox.appendChild(el('small', '', 'Mín: ' + ins.min_mostrador));
      nums.appendChild(bBox);
      nums.appendChild(mBox);
      card.appendChild(nums);

      var acc = el('div', 'ins-acciones');
      var bCom = el('button', '', '+ Llegó Bodega'); bCom.type = 'button';
      bCom.addEventListener('click', function () { abrirModalMovimiento(ins, 'compra'); });
      var bTra = el('button', '', '→ A Mostrador'); bTra.type = 'button';
      bTra.addEventListener('click', function () { abrirModalMovimiento(ins, 'traspaso'); });
      var bMer = el('button', '', '− Consumo'); bMer.type = 'button';
      bMer.addEventListener('click', function () { abrirModalMovimiento(ins, 'merma'); });
      var bCon = el('button', 'btn-conteo', 'Cuadrar conteo'); bCon.type = 'button';
      bCon.addEventListener('click', function () { abrirModalConteo(ins); });
      acc.appendChild(bCom); acc.appendChild(bTra); acc.appendChild(bMer); acc.appendChild(bCon);
      card.appendChild(acc);
      grid.appendChild(card);
    });

    var ml = $('#listaMovs');
    ml.textContent = '';
    movsCache.forEach(function (mv) {
      var r = el('div', 'mov-row');
      var signo = mv.tipo === 'compra' ? '+' : (mv.tipo === 'traspaso' ? '→ ' : (mv.tipo === 'ajuste' && mv.cantidad > 0 ? '+' : ''));
      r.appendChild(el('span', '', mv.insumo_nombre + ' (' + signo + mv.cantidad + ') — ' + mv.detalle + ' · ' + mv.usuario));
      var ts = String(mv.creado_en || '').slice(0, 16).replace('T', ' ');
      r.appendChild(el('small', '', ts));
      ml.appendChild(r);
    });
  }

  $('#filtrosBodega').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-bf]');
    if (!b) return;
    filtroBodega = b.getAttribute('data-bf');
    $$('#filtrosBodega button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
    pintarBodega();
  });

  $('#btnListaWa').addEventListener('click', function () {
    var falt = bodegaCache.filter(function (i) { return i.nivel === 'rojo' || i.nivel === 'amarillo'; });
    if (!falt.length) { avisar('No hay productos en alerta'); return; }
    var lines = ['*LISTA DE REPOSICIÓN · FAR WEST*'];
    falt.forEach(function (i) {
      var tag = i.nivel === 'rojo' ? '[URGENTE]' : '[BAJO]';
      lines.push('• ' + tag + ' ' + i.nombre + ' — Bodega: ' + i.stock_bodega + ' ' + i.unidad + ' | Mostrador: ' + i.stock_mostrador + ' ' + i.unidad);
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join('\n')).then(function () { avisar('Lista de compras copiada para WhatsApp'); });
    }
  });

  function abrirModalMovimiento(ins, tipo) {
    var tits = {
      compra: '+ Ingreso a Bodega · ' + ins.nombre,
      traspaso: '→ Pasar a Mostrador · ' + ins.nombre,
      merma: '− Consumo / Merma · ' + ins.nombre
    };
    abrirModalGenerico(tits[tipo] || ins.nombre, true, 'Guardar', function (body) {
      body.appendChild(el('p', '', 'Actual — Bodega: ' + ins.stock_bodega + ' ' + ins.unidad + ' · Mostrador: ' + ins.stock_mostrador + ' ' + ins.unidad));
      var l1 = el('label', 'campo-lbl'); l1.appendChild(el('span', '', 'Cantidad (' + ins.unidad + ')'));
      var iCant = el('input'); iCant.type = 'number'; iCant.step = '0.1'; iCant.min = '0.1'; iCant.value = '5'; iCant.required = true;
      l1.appendChild(iCant);
      var l2 = el('label', 'campo-lbl'); l2.appendChild(el('span', '', 'Nota / proveedor (opcional)'));
      var iDet = el('input'); iDet.type = 'text'; iDet.placeholder = tipo === 'compra' ? 'Ej. Proveedor CCU' : 'Ej. Reposición turno viernes';
      l2.appendChild(iDet);
      body.appendChild(l1); body.appendChild(l2);
      return function () {
        API.movimientoBodega({
          insumo_id: ins.id, tipo: tipo, cantidad: parseFloat(iCant.value) || 0, detalle: iDet.value
        }).then(function () { modal.close(); avisar('Stock actualizado'); cargarBodega(); })
          .catch(manejarErrorRed);
      };
    });
  }

  function abrirModalConteo(ins) {
    abrirModalGenerico('Cuadre físico · ' + ins.nombre, true, 'Guardar conteo real', function (body) {
      var prev = el('div', 'cuadre-preview');
      prev.appendChild(el('span', '', 'Sistema dice — Bodega: ' + ins.stock_bodega + ' ' + ins.unidad + ' · Mostrador: ' + ins.stock_mostrador + ' ' + ins.unidad));
      var difTxt = el('strong', '', 'Diferencia: 0 ' + ins.unidad);
      prev.appendChild(difTxt);
      body.appendChild(prev);

      var dob = el('div', 'campo-doble');
      var lB = el('label', 'campo-lbl'); lB.appendChild(el('span', '', 'Conteo real Bodega (' + ins.unidad + ')'));
      var iB = el('input'); iB.type = 'number'; iB.step = '0.1'; iB.min = '0'; iB.value = String(ins.stock_bodega); iB.required = true;
      lB.appendChild(iB);

      var lM = el('label', 'campo-lbl'); lM.appendChild(el('span', '', 'Conteo real Mostrador (' + ins.unidad + ')'));
      var iM = el('input'); iM.type = 'number'; iM.step = '0.1'; iM.min = '0'; iM.value = String(ins.stock_mostrador); iM.required = true;
      lM.appendChild(iM);
      dob.appendChild(lB); dob.appendChild(lM);

      var lD = el('label', 'campo-lbl'); lD.appendChild(el('span', '', 'Observación del inventario (opcional)'));
      var iD = el('input'); iD.type = 'text'; iD.placeholder = 'Ej. Toma de inventario fin de mes';
      lD.appendChild(iD);

      function actDif() {
        var rb = parseFloat(iB.value) || 0;
        var rm = parseFloat(iM.value) || 0;
        var dt = Math.round(((rb - ins.stock_bodega) + (rm - ins.stock_mostrador)) * 100) / 100;
        difTxt.textContent = 'Diferencia total: ' + (dt > 0 ? '+' : '') + dt + ' ' + ins.unidad
          + (dt === 0 ? ' (Sin fuga)' : (dt < 0 ? ' (Faltante / merma)' : ' (Sobrante)'));
      }
      iB.addEventListener('input', actDif);
      iM.addEventListener('input', actDif);

      body.appendChild(dob); body.appendChild(lD);
      return function () {
        API.conteoBodega({
          insumo_id: ins.id,
          real_bodega: parseFloat(iB.value) || 0,
          real_mostrador: parseFloat(iM.value) || 0,
          detalle: iD.value
        }).then(function () {
          modal.close();
          avisar('Conteo físico guardado en historial');
          cargarBodega();
        }).catch(manejarErrorRed);
      };
    });
  }

  $('#btnNuevoInsumo').addEventListener('click', function () {
    abrirModalGenerico('+ Nuevo producto en Bodega', true, 'Crear insumo', function (body) {
      var lNom = el('label', 'campo-lbl'); lNom.appendChild(el('span', '', 'Nombre y medida (ej. Lata 350cc, Bolsa 1kg)'));
      var iNom = el('input'); iNom.type = 'text'; iNom.placeholder = 'Ej. Cerveza Kunstmann 330cc o Queso paq 1kg'; iNom.required = true;
      lNom.appendChild(iNom);

      var dob1 = el('div', 'campo-doble');
      var lCat = el('label', 'campo-lbl'); lCat.appendChild(el('span', '', 'Categoría'));
      var sCat = el('select');
      ['Barra', 'Licores', 'Bebidas', 'Carnes', 'Cocina', 'Postres'].forEach(function (c) { var o = el('option', '', c); o.value = c; sCat.appendChild(o); });
      lCat.appendChild(sCat);
      var lUni = el('label', 'campo-lbl'); lUni.appendChild(el('span', '', 'Se cuenta por'));
      var iUni = el('select');
      [
        ['unid', 'Unidades (unid)'],
        ['paq', 'Paquetes / Bolsas (paq)'],
        ['bot', 'Botellas (bot)'],
        ['caja', 'Cajas / Packs (caja)'],
        ['porc', 'Porciones (porc)']
      ].forEach(function (par) { var o = el('option', '', par[1]); o.value = par[0]; iUni.appendChild(o); });
      lUni.appendChild(iUni);
      dob1.appendChild(lCat); dob1.appendChild(lUni);

      var dob2 = el('div', 'campo-doble');
      var lB = el('label', 'campo-lbl'); lB.appendChild(el('span', '', 'Stock inicial Bodega'));
      var iB = el('input'); iB.type = 'number'; iB.step = '0.5'; iB.value = '20'; lB.appendChild(iB);
      var lM = el('label', 'campo-lbl'); lM.appendChild(el('span', '', 'Stock inicial Mostrador'));
      var iM = el('input'); iM.type = 'number'; iM.step = '0.5'; iM.value = '10'; lM.appendChild(iM);
      dob2.appendChild(lB); dob2.appendChild(lM);

      var dob3 = el('div', 'campo-doble');
      var lMinB = el('label', 'campo-lbl'); lMinB.appendChild(el('span', '', 'Mínimo Bodega'));
      var iMinB = el('input'); iMinB.type = 'number'; iMinB.value = '10'; lMinB.appendChild(iMinB);
      var lMinM = el('label', 'campo-lbl'); lMinM.appendChild(el('span', '', 'Mínimo Mostrador'));
      var iMinM = el('input'); iMinM.type = 'number'; iMinM.value = '6'; lMinM.appendChild(iMinM);
      dob3.appendChild(lMinB); dob3.appendChild(lMinM);

      body.appendChild(lNom); body.appendChild(dob1); body.appendChild(dob2); body.appendChild(dob3);
      return function () {
        API.crearInsumo({
          nombre: iNom.value, categoria: sCat.value, unidad: iUni.value,
          stock_bodega: parseFloat(iB.value) || 0, stock_mostrador: parseFloat(iM.value) || 0,
          min_bodega: parseFloat(iMinB.value) || 10, min_mostrador: parseFloat(iMinM.value) || 5
        }).then(function () { modal.close(); avisar('Insumo agregado'); cargarBodega(); })
          .catch(manejarErrorRed);
      };
    });
  });

  /* ============================================================
     6. ADMINISTRACIÓN (TURNO + RESUMEN MENSUAL + AUDITORÍA + USUARIOS)
     ============================================================ */
  var hoyDate = new Date();
  var mesDef = hoyDate.getFullYear() + '-' + (hoyDate.getMonth() + 1 < 10 ? '0' : '') + (hoyDate.getMonth() + 1);
  $('#mesResumen').value = mesDef;
  $('#mesResumen').addEventListener('change', cargarMensual);

  function cargarTurnosYResumen() {
    if (!usuarioActual || usuarioActual.rol !== 'admin') return;
    API.getTurnos().then(function (d) {
      turnosCache = d.turnos || [];
      var sel = $('#selectTurno');
      sel.textContent = '';
      if (!turnosCache.length) {
        turnoSelId = 0;
        cargarResumenTurno();
        return;
      }
      if (!turnoSelId || !turnosCache.some(function (t) { return t.id === turnoSelId; })) {
        turnoSelId = turnosCache[0].id;
      }
      turnosCache.forEach(function (t) {
        var o = el('option', '', (t.estado === 'abierto' ? '● ' : '✓ ') + t.nombre);
        o.value = String(t.id);
        if (t.id === turnoSelId) o.selected = true;
        sel.appendChild(o);
      });
      var hayAbierto = turnosCache.some(function (t) { return t.estado === 'abierto'; });
      $('#btnCerrarTurno').hidden = !hayAbierto;
      $('#btnAbrirTurno').hidden = hayAbierto;
      cargarResumenTurno();
    }).catch(manejarErrorRed);
  }

  $('#selectTurno').addEventListener('change', function () {
    turnoSelId = parseInt($('#selectTurno').value, 10) || 0;
    cargarResumenTurno();
  });

  function cargarResumenTurno() {
    if (!usuarioActual || usuarioActual.rol !== 'admin') return;
    API.getResumenTurno(turnoSelId).then(function (d) {
      resumenActual = d;
      if (d.turno) turnoSelId = d.turno.id;
      pintarAdminResumen(d);
    }).catch(manejarErrorRed);
  }

  function pintarAdminResumen(d) {
    var t = d.turno;
    var strip = $('#turnoStrip');
    strip.textContent = '';
    var izq = el('div');
    izq.appendChild(el('span', 'turno-pill turno-pill--' + t.estado, t.estado.toUpperCase()));
    izq.appendChild(el('strong', '', t.nombre));
    izq.appendChild(el('span', '', ' · Abierto: ' + String(t.abierto_en || '').replace('T', ' ') + ' · Fondo inicial: ' + peso(t.fondo_inicial)));
    strip.appendChild(izq);
    if (t.estado === 'cerrado' && t.efectivo_contado !== null) {
      strip.appendChild(el('strong', '', 'Contado: ' + peso(t.efectivo_contado) + ' · Diferencia: ' + peso(t.diferencia)));
    } else {
      strip.appendChild(el('strong', '', 'Efectivo esperado en caja: ' + peso(d.efectivo_esperado)));
    }

    var kpis = $('#kpiVentas');
    kpis.textContent = '';
    function addKpi(tit, val, sub, dest) {
      var k = el('div', 'kpi' + (dest ? ' kpi--dest' : ''));
      k.appendChild(el('span', '', tit));
      k.appendChild(el('strong', '', val));
      k.appendChild(el('small', '', sub));
      kpis.appendChild(k);
    }

    var pm = d.por_metodo || {};
    addKpi('Total turno', peso(d.total_dia), d.cantidad_ventas + ' ventas · propinas ' + peso(d.total_propinas), true);
    addKpi('Efectivo esperado', peso(d.efectivo_esperado), 'Fondo ' + peso(t.fondo_inicial) + ' + Efectivo ' + peso((pm.efectivo && pm.efectivo.total) || 0), false);

    var barras = $('#barrasPago');
    barras.textContent = '';
    ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].forEach(function (m) {
      var r = pm[m] || { cantidad: 0, total: 0 };
      addKpi(PAGOS[m], peso(r.total), r.cantidad + (r.cantidad === 1 ? ' pago' : ' pagos'), false);

      var pct = d.total_dia > 0 ? Math.round((r.total / d.total_dia) * 100) : 0;
      var row = el('div', 'barra-m');
      row.appendChild(el('span', '', PAGOS[m] + ' (' + pct + '%)'));
      var pr = el('progress', 'barra-m__prog fill-' + m);
      pr.value = pct;
      pr.max = 100;
      row.appendChild(pr);
      row.appendChild(el('span', 'barra-m__val', peso(r.total)));
      barras.appendChild(row);
    });

    var tb = $('#tbodyVentas');
    tb.textContent = '';
    if (!d.ventas || !d.ventas.length) {
      var trV = el('tr');
      var tdV = el('td', '', 'Sin ventas registradas en este turno todavía.');
      tdV.colSpan = 7;
      trV.appendChild(tdV);
      tb.appendChild(trV);
    } else {
      d.ventas.forEach(function (v) {
        var tr = el('tr');
        tr.appendChild(el('td', '', '#' + v.id));
        tr.appendChild(el('td', '', v.hora));
        tr.appendChild(el('td', '', v.mesa));
        tr.appendChild(el('td', '', v.mesero));
        var tdP = el('td');
        (v.pagos || []).forEach(function (p) {
          var txt = (PAGOS[p.metodo] || p.metodo) + (v.pagos.length > 1 ? (' ' + peso(p.monto)) : '');
          tdP.appendChild(el('span', 'badge-pago bp-' + p.metodo, txt));
        });
        tr.appendChild(tdP);
        var det = (v.items || []).map(function (i) { return i.cantidad + '× ' + i.nombre; }).join(' · ');
        tr.appendChild(el('td', '', det));
        tr.appendChild(el('td', 'num', peso(v.total)));
        tb.appendChild(tr);
      });
    }

    var anuls = d.anulaciones || [];
    $('#cntAnulaciones').textContent = String(anuls.length);
    var tba = $('#tbodyAnulaciones');
    tba.textContent = '';
    if (!anuls.length) {
      var tra0 = el('tr');
      var tda0 = el('td', '', 'Sin anulaciones registradas en este turno.');
      tda0.colSpan = 6;
      tra0.appendChild(tda0);
      tba.appendChild(tra0);
    } else {
      anuls.forEach(function (a) {
        var tr = el('tr');
        tr.appendChild(el('td', '', String(a.creado_en || '').replace('T', ' ')));
        tr.appendChild(el('td', '', a.mesa));
        tr.appendChild(el('td', '', a.cantidad + '× ' + a.producto));
        tr.appendChild(el('td', '', a.motivo));
        tr.appendChild(el('td', '', a.usuario + ' (' + a.rol + ')'));
        tr.appendChild(el('td', 'num', peso(a.monto_perdido)));
        tba.appendChild(tr);
      });
    }
  }

  function cargarMensual() {
    if (!usuarioActual || usuarioActual.rol !== 'admin') return;
    var val = $('#mesResumen').value || mesDef;
    var parts = val.split('-');
    var anio = parseInt(parts[0], 10) || hoyDate.getFullYear();
    var mes = parseInt(parts[1], 10) || (hoyDate.getMonth() + 1);
    API.getResumenMensual(anio, mes).then(function (d) {
      resumenMensualActual = d;
      pintarMensual(d);
    }).catch(manejarErrorRed);
  }

  function pintarMensual(d) {
    var kpis = $('#kpiMensual');
    kpis.textContent = '';
    function addK(tit, val, sub, dest) {
      var k = el('div', 'kpi' + (dest ? ' kpi--dest' : ''));
      k.appendChild(el('span', '', tit));
      k.appendChild(el('strong', '', val));
      k.appendChild(el('small', '', sub));
      kpis.appendChild(k);
    }
    var pm = d.por_metodo || {};
    addK('Total del mes', peso(d.total_mes), (d.cantidad_ventas || 0) + ' ventas · propinas ' + peso(d.total_propinas), true);
    ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].forEach(function (m) {
      var r = pm[m] || { cantidad: 0, total: 0 };
      addK(PAGOS[m], peso(r.total), r.cantidad + ' pagos', false);
    });

    var tb = $('#tbodyBodegaMes');
    tb.textContent = '';
    (d.bodega_mes || []).forEach(function (b) {
      var tr = el('tr');
      tr.appendChild(el('td', '', b.insumo));
      tr.appendChild(el('td', '', b.categoria));
      tr.appendChild(el('td', 'num', b.stock_bodega + ' / ' + b.stock_mostrador + ' ' + b.unidad));
      tr.appendChild(el('td', 'num', '+' + b.compras));
      tr.appendChild(el('td', 'num', '-' + b.ventas_consumo));
      tr.appendChild(el('td', 'num', '-' + b.mermas));
      tr.appendChild(el('td', 'num', (b.ajustes_conteo > 0 ? '+' : '') + b.ajustes_conteo));
      tb.appendChild(tr);
    });
  }

  $('#adminTabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-atab]');
    if (!b) return;
    adminTab = b.getAttribute('data-atab');
    $$('#adminTabs button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
    $('#panelAdminVentas').hidden = (adminTab !== 'ventas');
    $('#panelAdminMensual').hidden = (adminTab !== 'mensual');
    $('#panelAdminAnulaciones').hidden = (adminTab !== 'anulaciones');
    $('#panelAdminUsuarios').hidden = (adminTab !== 'usuarios');
    if (adminTab === 'mensual') cargarMensual();
    if (adminTab === 'usuarios') cargarUsuarios();
  });

  $('#btnCerrarTurno').addEventListener('click', function () {
    if (!resumenActual) return;
    var esp = resumenActual.efectivo_esperado || 0;
    abrirModalGenerico('Cerrar Caja / Turno actual', true, 'Cerrar turno y cuadrar', function (body) {
      var prev = el('div', 'cuadre-preview');
      prev.appendChild(el('span', '', 'Efectivo esperado en caja (Fondo + Ventas Efectivo): ' + peso(esp)));
      var difEl = el('strong', '', 'Diferencia: $0');
      prev.appendChild(difEl);
      body.appendChild(prev);

      var l1 = el('label', 'campo-lbl'); l1.appendChild(el('span', '', 'Efectivo real contado en caja (CLP)'));
      var iCont = el('input'); iCont.type = 'number'; iCont.min = '0'; iCont.step = '100'; iCont.value = String(esp); iCont.required = true;
      l1.appendChild(iCont);

      var l2 = el('label', 'campo-lbl'); l2.appendChild(el('span', '', 'Observación de cierre (opcional)'));
      var iNota = el('input'); iNota.type = 'text'; iNota.placeholder = 'Ej. Noche viernes con banda, cuadre OK';
      l2.appendChild(iNota);

      iCont.addEventListener('input', function () {
        var val = parseInt(iCont.value, 10) || 0;
        var dif = val - esp;
        difEl.textContent = 'Diferencia: ' + peso(dif) + (dif === 0 ? ' (Cuadre exacto)' : (dif > 0 ? ' (Sobrante)' : ' (Faltante)'));
      });

      body.appendChild(l1); body.appendChild(l2);
      return function () {
        API.cerrarTurno(parseInt(iCont.value, 10) || 0, iNota.value).then(function () {
          modal.close();
          avisar('Turno cerrado. Ya puedes descargar el PDF y Excel.');
          cargarTurnosYResumen();
        }).catch(manejarErrorRed);
      };
    });
  });

  $('#btnAbrirTurno').addEventListener('click', function () {
    abrirModalGenerico('Abrir Nuevo Turno de Caja', true, 'Abrir turno', function (body) {
      var nomDef = 'Turno ' + new Date().toLocaleDateString('es-CL');
      var l1 = el('label', 'campo-lbl'); l1.appendChild(el('span', '', 'Nombre del turno'));
      var iNom = el('input'); iNom.type = 'text'; iNom.value = nomDef; iNom.required = true;
      l1.appendChild(iNom);
      var l2 = el('label', 'campo-lbl'); l2.appendChild(el('span', '', 'Fondo inicial en caja (CLP)'));
      var iFon = el('input'); iFon.type = 'number'; iFon.min = '0'; iFon.step = '1000'; iFon.value = '50000'; iFon.required = true;
      l2.appendChild(iFon);
      body.appendChild(l1); body.appendChild(l2);
      return function () {
        API.abrirTurno(iNom.value, parseInt(iFon.value, 10) || 0).then(function () {
          modal.close();
          avisar('Nuevo turno abierto');
          turnoSelId = 0;
          cargarTurnosYResumen();
        }).catch(manejarErrorRed);
      };
    });
  });

  $('#btnExportPdf').addEventListener('click', function () {
    if (resumenActual) { REP.pdfTurno(resumenActual); return; }
    API.getResumenTurno(turnoSelId).then(function (d) { resumenActual = d; REP.pdfTurno(d); }).catch(manejarErrorRed);
  });
  $('#btnExportExcel').addEventListener('click', function () {
    if (resumenActual) { REP.excelTurno(resumenActual); return; }
    API.getResumenTurno(turnoSelId).then(function (d) { resumenActual = d; REP.excelTurno(d); }).catch(manejarErrorRed);
  });
  $('#btnPdfMes').addEventListener('click', function () {
    if (resumenMensualActual) { REP.pdfMensual(resumenMensualActual); return; }
    var parts = ($('#mesResumen').value || mesDef).split('-');
    API.getResumenMensual(parseInt(parts[0], 10), parseInt(parts[1], 10)).then(function (d) { resumenMensualActual = d; REP.pdfMensual(d); }).catch(manejarErrorRed);
  });
  $('#btnExcelMes').addEventListener('click', function () {
    if (resumenMensualActual) { REP.excelMensual(resumenMensualActual); return; }
    var parts = ($('#mesResumen').value || mesDef).split('-');
    API.getResumenMensual(parseInt(parts[0], 10), parseInt(parts[1], 10)).then(function (d) { resumenMensualActual = d; REP.excelMensual(d); }).catch(manejarErrorRed);
  });

  /* ---------- Gestión de usuarios ---------- */
  function cargarUsuarios() {
    if (!usuarioActual || usuarioActual.rol !== 'admin') return;
    API.getUsuarios().then(function (d) {
      usuariosCache = d.usuarios || [];
      pintarUsuarios();
    }).catch(manejarErrorRed);
  }

  function pintarUsuarios() {
    var tb = $('#tbodyUsuarios');
    tb.textContent = '';
    usuariosCache.forEach(function (u) {
      var tr = el('tr');
      tr.appendChild(el('td', '', u.usuario));
      tr.appendChild(el('td', '', u.nombre));
      tr.appendChild(el('td', '', ROLES_TXT[u.rol] || u.rol));
      var tdEst = el('td');
      tdEst.appendChild(el('span', 'badge-pago ' + (u.activo ? 'bp-activo' : 'bp-inactivo'), u.activo ? 'Activo' : 'Desactivado'));
      tr.appendChild(tdEst);

      var tdAcc = el('td');
      if (usuarioActual && u.id === usuarioActual.id) {
        tdAcc.appendChild(el('span', 'chip-priv', 'Tu cuenta'));
      } else {
        var bTog = el('button', 'btn btn--mini ' + (u.activo ? 'btn--crit' : 'btn--ok'), u.activo ? 'Desactivar' : 'Reactivar');
        bTog.type = 'button';
        bTog.addEventListener('click', function () {
          API.estadoUsuario(u.id, !u.activo).then(function () {
            avisar(u.nombre + (u.activo ? ' desactivado (bloqueado al instante)' : ' reactivado'));
            cargarUsuarios();
          }).catch(manejarErrorRed);
        });
        tdAcc.appendChild(bTog);
      }
      tr.appendChild(tdAcc);
      tb.appendChild(tr);
    });
  }

  $('#btnNuevoUsuario').addEventListener('click', function () {
    abrirModalGenerico('+ Crear credencial en la nube', true, 'Crear trabajador', function (body) {
      var dob1 = el('div', 'campo-doble');
      var lU = el('label', 'campo-lbl'); lU.appendChild(el('span', '', 'Usuario (sin espacios)'));
      var iU = el('input'); iU.type = 'text'; iU.placeholder = 'ej: diego o cocina'; iU.required = true; lU.appendChild(iU);
      var lP = el('label', 'campo-lbl'); lP.appendChild(el('span', '', 'Clave (mín. 6 caracteres)'));
      var iP = el('input'); iP.type = 'password'; iP.minLength = 6; iP.placeholder = 'ej: 112233'; iP.required = true; lP.appendChild(iP);
      dob1.appendChild(lU); dob1.appendChild(lP);

      var lN = el('label', 'campo-lbl'); lN.appendChild(el('span', '', 'Nombre visible'));
      var iN = el('input'); iN.type = 'text'; iN.placeholder = 'Ej. Diego (Mesero)'; iN.required = true; lN.appendChild(iN);

      var lR = el('label', 'campo-lbl'); lR.appendChild(el('span', '', 'Rol y permisos'));
      var sR = el('select');
      [
        ['mesero', 'Mesero (Puerta 1: Comandas + TV)'],
        ['caja', 'Caja (Puerta 1: Cobros sin ver totales)'],
        ['cocina', 'Monitor TV Cocina (solo pedidos, sin dinero)'],
        ['bodega', 'Bodega (Puerta 2: Inventario y conteo)'],
        ['admin', 'Administración (3 Puertas completas)']
      ].forEach(function (par) { var o = el('option', '', par[1]); o.value = par[0]; sR.appendChild(o); });
      lR.appendChild(sR);

      body.appendChild(dob1); body.appendChild(lN); body.appendChild(lR);
      return function () {
        API.crearUsuario({ usuario: iU.value, nombre: iN.value, rol: sR.value, password: iP.value }).then(function () {
          modal.close();
          avisar('Cuenta creada en Supabase y lista para usar');
          cargarUsuarios();
        }).catch(manejarErrorRed);
      };
    });
  });

  /* ============================================================
     7. MODAL GENÉRICO
     ============================================================ */
  var modal = $('#modalApp');
  var modalBody = $('#modalBody');
  var modalFoot = $('#modalFoot');
  var modalGuardar = $('#modalGuardar');
  var modalAccion = null;

  function abrirModalGenerico(titulo, conSubmit, textoBoton, construirFn) {
    $('#modalTitulo').textContent = titulo;
    modalBody.textContent = '';
    modalFoot.hidden = !conSubmit;
    if (conSubmit) modalGuardar.textContent = textoBoton || 'Guardar';
    modalAccion = construirFn(modalBody);
    modal.showModal();
  }

  $('#formModal').addEventListener('submit', function (e) {
    e.preventDefault();
    if (typeof modalAccion === 'function') modalAccion();
  });
  $('#modalCerrar').addEventListener('click', function () { modal.close(); });
  $('#modalCancelar').addEventListener('click', function () { modal.close(); });

  /* ============================================================
     8. SINCRONIZACIÓN EN VIVO, RELOJ Y ARRANQUE
     ============================================================ */
  function actualizarReloj() {
    var d = new Date();
    $('#relojTop').textContent = (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    if (vistaActual === 'cocina') {
      $$('.kds-tiempo[data-segs]').forEach(function (elT) {
        var s = parseInt(elT.getAttribute('data-segs'), 10) + 1;
        elT.setAttribute('data-segs', String(s));
        elT.textContent = fmtCrono(s);
      });
    }
  }
  setInterval(actualizarReloj, 1000);
  actualizarReloj();

  function refrescarVistaActiva() {
    if (!usuarioActual || document.hidden) return;
    if (vistaActual === 'cocina') cargarCocina(true);
    else if (vistaActual === 'mesero' || vistaActual === 'caja') cargarMesas();
    else if (vistaActual === 'bodega') cargarBodega();
  }
  setInterval(refrescarVistaActiva, 3500);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refrescarVistaActiva();
  });

  var guardada = API.cargarSesionGuardada();
  if (guardada && guardada.usuario) {
    API.verificarPerfilVivo().then(function (u) {
      if (u) { usuarioActual = u; entrarApp(); }
      else mostrarVista('login');
    }).catch(function () { mostrarVista('login'); });
  } else {
    mostrarVista('login');
  }
})();
