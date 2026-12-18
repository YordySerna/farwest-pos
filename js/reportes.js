/* ============================================================
   FAR WEST POS — Generador de Excel (.xls) y Vista PDF nativa
   (100% en el navegador, compatible con CSP estricta, 0 librerías)
   ============================================================ */
(function () {
  'use strict';

  var ETIQ = {
    efectivo: 'Efectivo',
    mp_debito: 'Mercado Pago Débito',
    mp_credito: 'Mercado Pago Crédito',
    transferencia: 'Transferencia'
  };

  var MESES = [
    '', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = String(txt);
    return n;
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function clp(n) {
    var v = Math.round(Number(n) || 0);
    return (v < 0 ? '-' : '') + '$' + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function cel(val, tipo, estilo) {
    var t = tipo || 'String';
    var st = estilo ? (' ss:StyleID="' + estilo + '"') : '';
    return '<Cell' + st + '><Data ss:Type="' + t + '">' + esc(val) + '</Data></Cell>';
  }

  function descargarBlob(contenido, mime, archivo) {
    if (window.FarWestAndroid && typeof window.FarWestAndroid.saveFile === 'function') {
      try {
        var bytes = new TextEncoder().encode(contenido);
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        window.FarWestAndroid.saveFile(archivo, mime, btoa(bin));
        return;
      } catch (e) {}
    }
    var blob = new Blob([contenido], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = archivo;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /* ==================== EXCEL (.xls SpreadsheetML) ==================== */
  function envolverWorkbook(hojas) {
    var xmlHojas = hojas.map(function (h) {
      return '<Worksheet ss:Name="' + esc(h.nombre) + '"><Table>' + h.filas.join('') + '</Table></Worksheet>';
    }).join('');
    return '<?xml version="1.0" encoding="UTF-8"?>'
      + '<?mso-application progid="Excel.Sheet"?>'
      + '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'
      + '<Styles>'
      + '<Style ss:ID="tit"><Font ss:Bold="1" ss:Size="14"/></Style>'
      + '<Style ss:ID="th"><Font ss:Bold="1"/><Interior ss:Color="#EFE7DC" ss:Pattern="Solid"/></Style>'
      + '<Style ss:ID="num"><NumberFormat ss:Format="$#,##0"/></Style>'
      + '</Styles>'
      + xmlHojas
      + '</Workbook>';
  }

  function filasDetalleVentas(ventas) {
    var out = [
      '<Row>' + ['Venta #', 'Fecha', 'Hora', 'Mesa', 'Mesero', 'Cajero', 'Pagos', 'Detalle', 'Subtotal', 'Propina', 'Total']
        .map(function (h) { return cel(h, 'String', 'th'); }).join('') + '</Row>'
    ];
    (ventas || []).forEach(function (v) {
      var pTxt = (v.pagos || []).map(function (p) { return (ETIQ[p.metodo] || p.metodo) + ' (' + clp(p.monto) + ')'; }).join(' + ');
      var dTxt = (v.items || []).map(function (i) { return i.cantidad + 'x ' + i.nombre; }).join(' | ');
      out.push('<Row>'
        + cel(v.id, 'Number') + cel(v.fecha || '') + cel(v.hora || '') + cel(v.mesa || '')
        + cel(v.mesero || '') + cel(v.cajero || '') + cel(pTxt) + cel(dTxt)
        + cel(v.subtotal || 0, 'Number', 'num') + cel(v.propina || 0, 'Number', 'num') + cel(v.total || 0, 'Number', 'num')
        + '</Row>');
    });
    return out;
  }

  function filasAnulaciones(anuls) {
    var out = [
      '<Row>' + ['Fecha/Hora', 'Mesa', 'Producto', 'Cant', 'Monto', 'Motivo', 'Usuario']
        .map(function (h) { return cel(h, 'String', 'th'); }).join('') + '</Row>'
    ];
    (anuls || []).forEach(function (a) {
      out.push('<Row>'
        + cel(String(a.creado_en || '').replace('T', ' ')) + cel(a.mesa || '') + cel(a.producto || '')
        + cel(a.cantidad || 0, 'Number') + cel(a.monto_perdido || 0, 'Number', 'num')
        + cel(a.motivo || '') + cel(a.usuario || '')
        + '</Row>');
    });
    return out;
  }

  function excelTurno(res) {
    var t = res.turno;
    var pm = res.por_metodo || {};
    var h1 = [
      '<Row>' + cel('FAR WEST LONCOCHE — CIERRE DE CAJA', 'String', 'tit') + '</Row>',
      '<Row>' + cel('Turno', 'String', 'th') + cel(t.nombre) + '</Row>',
      '<Row>' + cel('Estado', 'String', 'th') + cel(String(t.estado || '').toUpperCase()) + '</Row>',
      '<Row>' + cel('Abierto', 'String', 'th') + cel(String(t.abierto_en || '').replace('T', ' ')) + '</Row>',
      '<Row>' + cel('Cerrado', 'String', 'th') + cel(String(t.cerrado_en || 'En curso').replace('T', ' ')) + '</Row>',
      '<Row></Row>',
      '<Row>' + cel('MÉTODO DE PAGO', 'String', 'th') + cel('OPERACIONES', 'String', 'th') + cel('MONTO CLP', 'String', 'th') + '</Row>'
    ];
    ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].forEach(function (k) {
      var r = pm[k] || { cantidad: 0, total: 0 };
      h1.push('<Row>' + cel(ETIQ[k]) + cel(r.cantidad, 'Number') + cel(r.total, 'Number', 'num') + '</Row>');
    });
    h1.push('<Row>' + cel('TOTAL VENTAS', 'String', 'th') + cel(res.cantidad_ventas || 0, 'Number', 'th') + cel(res.total_dia || 0, 'Number', 'th') + '</Row>');
    h1.push('<Row></Row>');
    h1.push('<Row>' + cel('CUADRE DE EFECTIVO', 'String', 'th') + cel('MONTO CLP', 'String', 'th') + '</Row>');
    h1.push('<Row>' + cel('Fondo inicial') + cel(t.fondo_inicial || 0, 'Number', 'num') + '</Row>');
    h1.push('<Row>' + cel('Ventas en efectivo') + cel((pm.efectivo && pm.efectivo.total) || 0, 'Number', 'num') + '</Row>');
    h1.push('<Row>' + cel('Efectivo esperado', 'String', 'th') + cel(res.efectivo_esperado || 0, 'Number', 'th') + '</Row>');
    if (t.efectivo_contado !== null && t.efectivo_contado !== undefined) {
      h1.push('<Row>' + cel('Efectivo contado real') + cel(t.efectivo_contado, 'Number', 'num') + '</Row>');
      h1.push('<Row>' + cel('Diferencia', 'String', 'th') + cel(t.diferencia || 0, 'Number', 'th') + '</Row>');
    }

    var xml = envolverWorkbook([
      { nombre: 'Resumen Cierre', filas: h1 },
      { nombre: 'Detalle Ventas', filas: filasDetalleVentas(res.ventas) },
      { nombre: 'Anulaciones', filas: filasAnulaciones(res.anulaciones) }
    ]);
    descargarBlob(xml, 'application/vnd.ms-excel;charset=utf-8', 'farwest-cierre-turno-' + t.id + '.xls');
  }

  function excelMensual(res) {
    var pm = res.por_metodo || {};
    var titMes = (MESES[res.mes] || res.mes) + ' ' + res.anio;
    var h1 = [
      '<Row>' + cel('FAR WEST LONCOCHE — RESUMEN MENSUAL (' + titMes.toUpperCase() + ')', 'String', 'tit') + '</Row>',
      '<Row></Row>',
      '<Row>' + cel('MÉTODO DE PAGO', 'String', 'th') + cel('OPERACIONES', 'String', 'th') + cel('MONTO CLP', 'String', 'th') + '</Row>'
    ];
    ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].forEach(function (k) {
      var r = pm[k] || { cantidad: 0, total: 0 };
      h1.push('<Row>' + cel(ETIQ[k]) + cel(r.cantidad, 'Number') + cel(r.total, 'Number', 'num') + '</Row>');
    });
    h1.push('<Row>' + cel('TOTAL MES', 'String', 'th') + cel(res.cantidad_ventas || 0, 'Number', 'th') + cel(res.total_mes || 0, 'Number', 'th') + '</Row>');
    h1.push('<Row>' + cel('Propinas registradas') + cel('') + cel(res.total_propinas || 0, 'Number', 'num') + '</Row>');

    var hBod = [
      '<Row>' + ['Insumo', 'Categoría', 'Unidad', 'Stock Bodega', 'Stock Mostrador', 'Compras Mes', 'Traspasos Mes', 'Consumo Ventas', 'Mermas', 'Ajuste Conteo Físico']
        .map(function (h) { return cel(h, 'String', 'th'); }).join('') + '</Row>'
    ];
    (res.bodega_mes || []).forEach(function (b) {
      hBod.push('<Row>'
        + cel(b.insumo) + cel(b.categoria) + cel(b.unidad)
        + cel(b.stock_bodega, 'Number') + cel(b.stock_mostrador, 'Number')
        + cel(b.compras, 'Number') + cel(b.traspasos, 'Number')
        + cel(b.ventas_consumo, 'Number') + cel(b.mermas, 'Number') + cel(b.ajustes_conteo, 'Number')
        + '</Row>');
    });

    var xml = envolverWorkbook([
      { nombre: 'Resumen Mes', filas: h1 },
      { nombre: 'Ventas Mes', filas: filasDetalleVentas(res.ventas) },
      { nombre: 'Bodega Mes', filas: hBod },
      { nombre: 'Anulaciones Mes', filas: filasAnulaciones(res.anulaciones) }
    ]);
    var mm = res.mes < 10 ? ('0' + res.mes) : String(res.mes);
    descargarBlob(xml, 'application/vnd.ms-excel;charset=utf-8', 'farwest-mensual-' + res.anio + '-' + mm + '.xls');
  }

  /* ==================== REPORTE PDF IN-PAGE (100% CSP CLEAN) ==================== */
  function construirTabla(headers, filas, colClasses) {
    var wrap = el('div', 'hp-tabla-wrap');
    var tb = el('table', 'hp-tabla');
    var thead = el('thead');
    var trh = el('tr');
    headers.forEach(function (h, i) {
      trh.appendChild(el('th', (colClasses && colClasses[i]) || '', h));
    });
    thead.appendChild(trh);
    tb.appendChild(thead);

    var tbody = el('tbody');
    filas.forEach(function (fila) {
      var tr = el('tr', fila.cls || '');
      if (fila.vacio) {
        var td0 = el('td', '', fila.vacio);
        td0.colSpan = headers.length;
        tr.appendChild(td0);
      } else {
        fila.celdas.forEach(function (val, i) {
          tr.appendChild(el('td', (colClasses && colClasses[i]) || '', val));
        });
      }
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    wrap.appendChild(tb);
    return wrap;
  }

  function mostrarHojaPdf(tituloDoc, construirContenido) {
    var cont = document.getElementById('hojaImpresion');
    if (!cont) return;
    cont.textContent = '';

    var bar = el('div', 'hoja-print__bar');
    bar.appendChild(el('span', '', 'Vista previa lista para imprimir o elegir "Guardar como PDF"'));
    var btns = el('div', 'hoja-print__btns');
    var bPrint = el('button', 'btn btn--cobre', 'Guardar / Imprimir PDF');
    bPrint.type = 'button';
    bPrint.addEventListener('click', function () {
      var prevTit = document.title;
      document.title = tituloDoc;
      if (window.FarWestAndroid && typeof window.FarWestAndroid.printPage === 'function') {
        window.FarWestAndroid.printPage(tituloDoc);
      } else {
        window.print();
      }
      setTimeout(function () { document.title = prevTit; }, 1200);
    });
    var bCerrar = el('button', 'btn btn--borde', '✕ Volver');
    bCerrar.type = 'button';
    bCerrar.addEventListener('click', function () { cont.hidden = true; });
    btns.appendChild(bPrint);
    btns.appendChild(bCerrar);
    bar.appendChild(btns);
    cont.appendChild(bar);

    var papel = el('article', 'hoja-papel');
    construirContenido(papel);
    cont.appendChild(papel);

    cont.hidden = false;
    cont.scrollTop = 0;
  }

  function filasMetodos(pm, totalCant, totalMonto, labelTotal) {
    var rows = ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].map(function (k) {
      var r = (pm && pm[k]) || { cantidad: 0, total: 0 };
      return { celdas: [ETIQ[k], String(r.cantidad), clp(r.total)] };
    });
    rows.push({ cls: 'hp-tot', celdas: [labelTotal, String(totalCant || 0), clp(totalMonto || 0)] });
    return rows;
  }

  function filasVentasPdf(ventas) {
    if (!ventas || !ventas.length) return [{ vacio: 'Sin ventas registradas en este período.' }];
    return ventas.map(function (v) {
      var pTxt = (v.pagos || []).map(function (p) { return (ETIQ[p.metodo] || p.metodo) + ' ' + clp(p.monto); }).join(' + ');
      var dTxt = (v.items || []).map(function (i) { return i.cantidad + 'x ' + i.nombre; }).join(' · ');
      return {
        celdas: ['#' + v.id, (v.fecha ? v.fecha + ' ' : '') + (v.hora || ''), v.mesa || '', v.mesero || '', pTxt, dTxt, clp(v.total)]
      };
    });
  }

  function filasAnulPdf(anuls) {
    if (!anuls || !anuls.length) return [{ vacio: 'Sin anulaciones registradas.' }];
    return anuls.map(function (a) {
      return {
        celdas: [
          String(a.creado_en || '').replace('T', ' '),
          a.mesa || '',
          a.cantidad + 'x ' + (a.producto || ''),
          a.motivo || '',
          a.usuario || '',
          clp(a.monto_perdido)
        ]
      };
    });
  }

  function pdfTurno(res) {
    var t = res.turno;
    var pm = res.por_metodo || {};
    mostrarHojaPdf('Cierre-Caja-' + t.nombre + '-FarWest', function (papel) {
      var top = el('div', 'hp-top');
      var izq = el('div');
      izq.appendChild(el('h1', '', 'FAR WEST LONCOCHE · CIERRE DE CAJA'));
      izq.appendChild(el('small', '', t.nombre + ' · Estado: ' + String(t.estado || '').toUpperCase() + ' · Abierto: ' + String(t.abierto_en || '').replace('T', ' ')));
      top.appendChild(izq);
      top.appendChild(el('small', '', 'Emitido: ' + new Date().toLocaleString('es-CL')));
      papel.appendChild(top);

      var grid = el('div', 'hp-grid');
      var b1 = el('div', 'hp-box');
      b1.appendChild(el('h2', '', 'Desglose por método de pago'));
      b1.appendChild(construirTabla(['Método', 'Cant.', 'Total'], filasMetodos(pm, res.cantidad_ventas, res.total_dia, 'TOTAL VENTAS'), ['', 'c', 'r']));
      grid.appendChild(b1);

      var b2 = el('div', 'hp-box');
      b2.appendChild(el('h2', '', 'Cuadre de caja (Efectivo)'));
      b2.appendChild(el('p', '', 'Fondo inicial: ' + clp(t.fondo_inicial)));
      b2.appendChild(el('p', '', 'Ventas en efectivo: ' + clp((pm.efectivo && pm.efectivo.total) || 0)));
      b2.appendChild(el('p', '', 'Efectivo esperado en caja: ' + clp(res.efectivo_esperado)));
      b2.appendChild(el('p', '', 'Propinas registradas: ' + clp(res.total_propinas)));
      if (t.efectivo_contado !== null && t.efectivo_contado !== undefined) {
        b2.appendChild(el('p', '', 'Efectivo contado real: ' + clp(t.efectivo_contado)));
        b2.appendChild(el('p', '', 'Diferencia: ' + clp(t.diferencia)));
        if (t.nota_cierre) b2.appendChild(el('p', '', 'Observación: ' + t.nota_cierre));
      }
      grid.appendChild(b2);
      papel.appendChild(grid);

      papel.appendChild(el('h3', 'hp-sec-tit', 'Detalle venta por venta'));
      papel.appendChild(construirTabla(
        ['#', 'Fecha / Hora', 'Mesa', 'Mesero', 'Método(s)', 'Detalle', 'Total'],
        filasVentasPdf(res.ventas),
        ['', '', '', '', '', '', 'r']
      ));

      papel.appendChild(el('h3', 'hp-sec-tit', 'Auditoría de anulaciones'));
      papel.appendChild(construirTabla(
        ['Fecha / Hora', 'Mesa', 'Producto', 'Motivo', 'Usuario', 'Monto'],
        filasAnulPdf(res.anulaciones),
        ['', '', '', '', '', 'r']
      ));
    });
  }

  function pdfMensual(res) {
    var pm = res.por_metodo || {};
    var titMes = (MESES[res.mes] || res.mes) + ' ' + res.anio;
    mostrarHojaPdf('Resumen-Mensual-' + titMes + '-FarWest', function (papel) {
      var top = el('div', 'hp-top');
      var izq = el('div');
      izq.appendChild(el('h1', '', 'FAR WEST LONCOCHE · RESUMEN MENSUAL'));
      izq.appendChild(el('small', '', 'Período: ' + titMes + ' · Ventas: ' + (res.cantidad_ventas || 0) + ' · Total: ' + clp(res.total_mes || 0)));
      top.appendChild(izq);
      top.appendChild(el('small', '', 'Emitido: ' + new Date().toLocaleString('es-CL')));
      papel.appendChild(top);

      var b1 = el('div', 'hp-box');
      b1.appendChild(el('h2', '', 'Totales del mes por método de pago'));
      b1.appendChild(construirTabla(['Método', 'Cant.', 'Total'], filasMetodos(pm, res.cantidad_ventas, res.total_mes, 'TOTAL MES'), ['', 'c', 'r']));
      papel.appendChild(b1);

      papel.appendChild(el('h3', 'hp-sec-tit', 'Movimiento de Bodega del Mes'));
      var fBod = (res.bodega_mes || []).map(function (b) {
        return {
          celdas: [
            b.insumo, b.categoria,
            b.stock_bodega + ' / ' + b.stock_mostrador + ' ' + b.unidad,
            '+' + b.compras, '-' + b.ventas_consumo, '-' + b.mermas,
            (b.ajustes_conteo > 0 ? '+' : '') + b.ajustes_conteo
          ]
        };
      });
      papel.appendChild(construirTabla(
        ['Insumo', 'Cat.', 'Actual (Bod/Most)', 'Compras', 'Ventas', 'Mermas', 'Conteo físico'],
        fBod.length ? fBod : [{ vacio: 'Sin movimientos en este mes.' }],
        ['', '', 'r', 'r', 'r', 'r', 'r']
      ));

      papel.appendChild(el('h3', 'hp-sec-tit', 'Detalle de Ventas del Mes'));
      papel.appendChild(construirTabla(
        ['#', 'Fecha / Hora', 'Mesa', 'Mesero', 'Método(s)', 'Detalle', 'Total'],
        filasVentasPdf(res.ventas),
        ['', '', '', '', '', '', 'r']
      ));

      papel.appendChild(el('h3', 'hp-sec-tit', 'Auditoría de Anulaciones del Mes'));
      papel.appendChild(construirTabla(
        ['Fecha / Hora', 'Mesa', 'Producto', 'Motivo', 'Usuario', 'Monto'],
        filasAnulPdf(res.anulaciones),
        ['', '', '', '', '', 'r']
      ));
    });
  }

  window.FW_REPORTES = {
    excelTurno: excelTurno,
    excelMensual: excelMensual,
    pdfTurno: pdfTurno,
    pdfMensual: pdfMensual
  };
})();
