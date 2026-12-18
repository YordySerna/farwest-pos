/* ============================================================
   FAR WEST POS — Cliente Supabase puro (fetch nativo, 0 librerías)
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.FW_SUPABASE || {};
  var BASE = String(CFG.url || '').replace(/\/+$/, '');
  var KEY = String(CFG.publishableKey || '');
  var DOM = String(CFG.emailDomain || 'farwest.local');
  var STORE_KEY = 'fw_sb_sesion_v2';

  var sesion = {
    access_token: '',
    refresh_token: '',
    expires_at: 0,
    usuario: null
  };

  function guardarSesion() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(sesion)); } catch (e) {}
  }

  function limpiarSesion() {
    sesion = { access_token: '', refresh_token: '', expires_at: 0, usuario: null };
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
  }

  function cargarSesionGuardada() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && s.access_token && s.usuario) {
        sesion = s;
        return sesion;
      }
    } catch (e) {}
    return null;
  }

  function nivelStock(ins) {
    var m = Number(ins.stock_mostrador) || 0;
    var b = Number(ins.stock_bodega) || 0;
    var minM = Number(ins.min_mostrador) || 5;
    var minB = Number(ins.min_bodega) || 10;
    if (m <= 0 || (m <= minM * 0.35 && b <= minB * 0.35)) return 'rojo';
    if (m < minM || b < minB) return 'amarillo';
    return 'ok';
  }

  function traducirError(msg, status) {
    var m = String(msg || '');
    if (m.indexOf('Invalid login credentials') !== -1) return 'Usuario o clave incorrectos.';
    if (m.indexOf('Email not confirmed') !== -1) return 'Cuenta sin confirmar en Auth.';
    if (status === 429) return 'Demasiados intentos. Espera un momento e intenta de nuevo.';
    return m || ('Error de conexión (' + status + ')');
  }

  function asegurarTokenVigente() {
    if (!sesion.access_token) return Promise.resolve('');
    var ahora = Math.floor(Date.now() / 1000);
    if (sesion.expires_at && sesion.expires_at - ahora > 90) {
      return Promise.resolve(sesion.access_token);
    }
    if (!sesion.refresh_token) return Promise.resolve(sesion.access_token);
    return fetch(BASE + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: sesion.refresh_token })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || !d.access_token) {
          limpiarSesion();
          var e = new Error('Sesión vencida. Inicia sesión nuevamente.');
          e.status = 401;
          throw e;
        }
        sesion.access_token = d.access_token;
        sesion.refresh_token = d.refresh_token || sesion.refresh_token;
        sesion.expires_at = Math.floor(Date.now() / 1000) + (d.expires_in || 3600);
        guardarSesion();
        return sesion.access_token;
      });
    });
  }

  function sbFetch(path, opts) {
    var o = opts || {};
    return asegurarTokenVigente().then(function (tok) {
      var headers = Object.assign({ 'apikey': KEY }, o.headers || {});
      if (tok) headers['Authorization'] = 'Bearer ' + tok;
      if (o.body !== undefined && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
      return fetch(BASE + path, {
        method: o.method || 'GET',
        headers: headers,
        body: o.body !== undefined ? JSON.stringify(o.body) : undefined
      }).then(function (r) {
        return r.text().then(function (txt) {
          var data = {};
          try { data = txt ? JSON.parse(txt) : {}; } catch (e) { data = { message: txt }; }
          if (!r.ok) {
            var err = new Error(traducirError(data.error_description || data.message || data.error || data.msg, r.status));
            err.status = r.status;
            throw err;
          }
          return data;
        });
      });
    });
  }

  function rpc(nombre, params) {
    return sbFetch('/rest/v1/rpc/' + nombre, { method: 'POST', body: params || {} });
  }

  function login(usuarioInput, password) {
    var u = String(usuarioInput || '').trim().toLowerCase();
    var p = String(password || '').trim();
    if (!u || !p) return Promise.reject(new Error('Ingresa tu usuario y tu clave.'));
    var email = u.indexOf('@') !== -1 ? u : (u + '@' + DOM);

    return fetch(BASE + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: p })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || !d.access_token || !d.user) {
          throw new Error(traducirError(d.error_description || d.msg || d.message, r.status));
        }
        sesion.access_token = d.access_token;
        sesion.refresh_token = d.refresh_token || '';
        sesion.expires_at = Math.floor(Date.now() / 1000) + (d.expires_in || 3600);

        return sbFetch('/rest/v1/perfiles?id=eq.' + encodeURIComponent(d.user.id) + '&select=id,usuario,nombre,rol,activo').then(function (rows) {
          if (!Array.isArray(rows) || !rows.length) {
            limpiarSesion();
            throw new Error('Tu cuenta existe pero no tiene rol asignado en perfiles.');
          }
          var pf = rows[0];
          if (!pf.activo) {
            limpiarSesion();
            throw new Error('Cuenta desactivada por Administración.');
          }
          sesion.usuario = { id: pf.id, usuario: pf.usuario, nombre: pf.nombre, rol: pf.rol };
          guardarSesion();
          return sesion.usuario;
        });
      });
    });
  }

  function verificarPerfilVivo() {
    if (!sesion.usuario || !sesion.access_token) return Promise.resolve(null);
    return sbFetch('/rest/v1/perfiles?id=eq.' + encodeURIComponent(sesion.usuario.id) + '&select=id,usuario,nombre,rol,activo')
      .then(function (rows) {
        if (!Array.isArray(rows) || !rows.length || !rows[0].activo) {
          limpiarSesion();
          var err = new Error('Cuenta desactivada por Administración.');
          err.status = 401;
          throw err;
        }
        sesion.usuario = { id: rows[0].id, usuario: rows[0].usuario, nombre: rows[0].nombre, rol: rows[0].rol };
        guardarSesion();
        return sesion.usuario;
      });
  }

  function logout() {
    var tok = sesion.access_token;
    limpiarSesion();
    if (!tok) return Promise.resolve();
    return fetch(BASE + '/auth/v1/logout', {
      method: 'POST',
      headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + tok }
    }).catch(function () {});
  }

  window.FW_API = {
    getSesion: function () { return sesion; },
    cargarSesionGuardada: cargarSesionGuardada,
    verificarPerfilVivo: verificarPerfilVivo,
    login: login,
    logout: logout,
    getCatalogo: function () {
      return sbFetch('/rest/v1/productos?select=id,nombre,categoria,precio,estacion,foto,agotado&order=id.asc')
        .then(function (rows) { return { productos: Array.isArray(rows) ? rows : [] }; });
    },
    getMesas: function () { return rpc('fw_mesas_abiertas'); },
    crearComanda: function (body) {
      return rpc('fw_crear_comanda', {
        p_mesa: body.mesa,
        p_client_key: body.client_key || '',
        p_items: body.items || []
      });
    },
    moverMesa: function (origen, destino) {
      return rpc('fw_mover_mesa', { p_origen: origen, p_destino: destino });
    },
    anularItem: function (itemId, motivo) {
      return rpc('fw_anular_item', { p_item_id: itemId, p_motivo: motivo });
    },
    toggleAgotado: function (productoId, agotado) {
      return rpc('fw_toggle_agotado', { p_producto_id: productoId, p_agotado: !!agotado });
    },
    getCocina: function (estacion) {
      return rpc('fw_cocina_comandas', { p_estacion: estacion || 'todo' });
    },
    setCocinaEstado: function (comandaId, estado) {
      return rpc('fw_cocina_estado', { p_comanda_id: comandaId, p_estado: estado });
    },
    marcarEntregado: function (mesa) {
      return rpc('fw_marcar_entregado', { p_mesa: mesa });
    },
    cobrarMesa: function (mesa, propina, pagos) {
      return rpc('fw_cobrar_mesa', { p_mesa: mesa, p_propina: propina || 0, p_pagos: pagos || [] });
    },
    getBodega: function () {
      return Promise.all([
        sbFetch('/rest/v1/insumos?select=*&order=categoria.asc,nombre.asc'),
        sbFetch('/rest/v1/movimientos_stock?select=*&order=id.desc&limit=40')
      ]).then(function (arr) {
        var ins = (Array.isArray(arr[0]) ? arr[0] : []).map(function (i) {
          i.stock_bodega = Number(i.stock_bodega) || 0;
          i.stock_mostrador = Number(i.stock_mostrador) || 0;
          i.min_bodega = Number(i.min_bodega) || 10;
          i.min_mostrador = Number(i.min_mostrador) || 5;
          i.nivel = nivelStock(i);
          return i;
        });
        var ord = { rojo: 0, amarillo: 1, ok: 2 };
        ins.sort(function (a, b) {
          if (ord[a.nivel] !== ord[b.nivel]) return ord[a.nivel] - ord[b.nivel];
          return (a.categoria + a.nombre).localeCompare(b.categoria + b.nombre);
        });
        return { insumos: ins, movimientos: Array.isArray(arr[1]) ? arr[1] : [] };
      });
    },
    movimientoBodega: function (d) {
      return rpc('fw_bodega_movimiento', {
        p_insumo_id: d.insumo_id,
        p_tipo: d.tipo,
        p_cantidad: d.cantidad,
        p_detalle: d.detalle || ''
      });
    },
    conteoBodega: function (d) {
      return rpc('fw_bodega_conteo', {
        p_insumo_id: d.insumo_id,
        p_real_bodega: d.real_bodega,
        p_real_mostrador: d.real_mostrador,
        p_detalle: d.detalle || ''
      });
    },
    crearInsumo: function (d) {
      return rpc('fw_bodega_crear', {
        p_nombre: d.nombre,
        p_categoria: d.categoria,
        p_unidad: d.unidad,
        p_stock_bodega: d.stock_bodega,
        p_stock_mostrador: d.stock_mostrador,
        p_min_bodega: d.min_bodega,
        p_min_mostrador: d.min_mostrador
      });
    },
    getTurnos: function () {
      return sbFetch('/rest/v1/turnos?select=*&order=id.desc&limit=30')
        .then(function (rows) { return { turnos: Array.isArray(rows) ? rows : [] }; });
    },
    getResumenTurno: function (turnoId) {
      return rpc('fw_resumen_turno', { p_turno_id: turnoId || 0 });
    },
    getResumenMensual: function (anio, mes) {
      return rpc('fw_resumen_mensual', { p_anio: anio, p_mes: mes });
    },
    abrirTurno: function (nombre, fondo) {
      return rpc('fw_abrir_turno', { p_nombre: nombre, p_fondo: fondo });
    },
    cerrarTurno: function (contado, nota) {
      return rpc('fw_cerrar_turno', { p_efectivo_contado: contado, p_nota: nota || '' });
    },
    getUsuarios: function () {
      return sbFetch('/rest/v1/perfiles?select=id,usuario,nombre,rol,activo,creado_en&order=rol.asc,usuario.asc')
        .then(function (rows) { return { usuarios: Array.isArray(rows) ? rows : [] }; });
    },
    crearUsuario: function (d) {
      return sbFetch('/functions/v1/crear-usuario', { method: 'POST', body: d });
    },
    estadoUsuario: function (id, activo) {
      return rpc('fw_estado_usuario', { p_user_id: id, p_activo: !!activo });
    }
  };
})();
