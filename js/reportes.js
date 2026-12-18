/* ============================================================
   FAR WEST POS — Generador de Excel (.xls) y Reporte PDF local
   (100% en el navegador, sin servidor ni librerías externas)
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

  function abrirHtmlImprimible(htmlDoc) {
    var blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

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

  var CSS_PRINT = ''
    + '*{box-sizing:border-box;margin:0;padding:0}'
    + 'body{font-family:system-ui,-apple-system,sans-serif;color:#18130F;background:#fff;padding:28px;max-width:980px;margin:auto;font-size:13px;line-height:1.45}'
    + '.top{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #18130F;padding-bottom:14px;margin-bottom:18px}'
    + '.top h1{font-size:21px;letter-spacing:.04em}.top small{display:block;color:#5A4F45;margin-top:3px}'
    + '.btn-print{padding:10px 18px;background:#18130F;color:#fff;border:none;border-radius:4px;font-weight:700;cursor:pointer}'
    + '.resumen{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-bottom:20px}'
    + '.box{border:1px solid #D6CEC2;padding:14px;border-radius:4px}'
    + '.box h2{font-size:12.5px;text-transform:uppercase;letter-spacing:.06em;color:#A83619;margin-bottom:8px}'
    + 'table{width:100%;border-collapse:collapse;margin-top:8px}'
    + 'th,td{padding:7px 8px;border-bottom:1px solid #E2DBD0;text-align:left;vertical-align:top}'
    + 'th{background:#F4EFE8;font-size:11px;text-transform:uppercase}'
    + '.r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.c{text-align:center}'
    + '.tot td{font-weight:700;border-top:2px solid #18130F;background:#F4EFE8}'
    + 'h3{margin:20px 0 8px;font-size:14px;text-transform:uppercase;color:#18130F}'
    + '@media print{.no-print{display:none}body{padding:0}}';

  function tablaVentasHtml(ventas) {
    if (!ventas || !ventas.length) return '<tr><td colspan="7">Sin ventas registradas.</td></tr>';
    return ventas.map(function (v) {
      var pTxt = (v.pagos || []).map(function (p) { return (ETIQ[p.metodo] || p.metodo) + ' ' + clp(p.monto); }).join(' + ');
      var dTxt = (v.items || []).map(function (i) { return i.cantidad + 'x ' + i.nombre; }).join(' · ');
      return '<tr><td>#' + v.id + '</td><td>' + esc((v.fecha ? v.fecha + ' ' : '') + (v.hora || '')) + '</td><td>' + esc(v.mesa)
        + '</td><td>' + esc(v.mesero) + '</td><td>' + esc(pTxt) + '</td><td>' + esc(dTxt)
        + '</td><td class="r"><strong>' + clp(v.total) + '</strong></td></tr>';
    }).join('');
  }

  function tablaAnulHtml(anuls) {
    if (!anuls || !anuls.length) return '<tr><td colspan="6">Sin anulaciones registradas.</td></tr>';
    return anuls.map(function (a) {
      return '<tr><td>' + esc(String(a.creado_en || '').replace('T', ' ')) + '</td><td>' + esc(a.mesa)
        + '</td><td>' + a.cantidad + 'x ' + esc(a.producto) + '</td><td>' + esc(a.motivo)
        + '</td><td>' + esc(a.usuario) + '</td><td class="r">' + clp(a.monto_perdido) + '</td></tr>';
    }).join('');
  }

  function pdfTurno(res) {
    var t = res.turno;
    var pm = res.por_metodo || {};
    var fM = ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].map(function (k) {
      var r = pm[k] || { cantidad: 0, total: 0 };
      return '<tr><td>' + esc(ETIQ[k]) + '</td><td class="c">' + r.cantidad + '</td><td class="r">' + clp(r.total) + '</td></tr>';
    }).join('');
    var cuadreExtra = '';
    if (t.efectivo_contado !== null && t.efectivo_contado !== undefined) {
      cuadreExtra = '<p><strong>Efectivo contado:</strong> ' + clp(t.efectivo_contado) + ' · <strong>Diferencia:</strong> ' + clp(t.diferencia) + '</p>';
      if (t.nota_cierre) cuadreExtra += '<p><strong>Observación:</strong> ' + esc(t.nota_cierre) + '</p>';
    }
    var doc = '<!DOCTYPE html><html lang="es-CL"><head><meta charset="utf-8">'
      + '<title>Cierre de Caja · ' + esc(t.nombre) + ' · Far West</title><style>' + CSS_PRINT + '</style></head><body>'
      + '<div class="top"><div><h1>FAR WEST LONCOCHE · CIERRE DE CAJA</h1>'
      + '<small>' + esc(t.nombre) + ' · Estado: ' + esc(String(t.estado || '').toUpperCase()) + ' · Abierto: ' + esc(String(t.abierto_en || '').replace('T', ' ')) + '</small></div>'
      + '<button class="btn-print no-print" onclick="window.print()">Guardar / Imprimir PDF</button></div>'
      + '<div class="resumen">'
      + '<div class="box"><h2>Desglose por método de pago</h2><table><thead><tr><th>Método</th><th class="c">Cant.</th><th class="r">Total</th></tr></thead>'
      + '<tbody>' + fM + '<tr class="tot"><td>TOTAL VENTAS</td><td class="c">' + (res.cantidad_ventas || 0) + '</td><td class="r">' + clp(res.total_dia || 0) + '</td></tr></tbody></table></div>'
      + '<div class="box"><h2>Cuadre de caja (Efectivo)</h2>'
      + '<p><strong>Fondo inicial:</strong> ' + clp(t.fondo_inicial) + '</p>'
      + '<p><strong>Ventas en efectivo:</strong> ' + clp((pm.efectivo && pm.efectivo.total) || 0) + '</p>'
      + '<p><strong>Efectivo esperado:</strong> ' + clp(res.efectivo_esperado) + '</p>'
      + '<p><strong>Propinas registradas:</strong> ' + clp(res.total_propinas) + '</p>' + cuadreExtra + '</div></div>'
      + '<h3>Detalle venta por venta</h3><table><thead><tr><th>#</th><th>Fecha/Hora</th><th>Mesa</th><th>Mesero</th><th>Método(s)</th><th>Detalle</th><th class="r">Total</th></tr></thead><tbody>'
      + tablaVentasHtml(res.ventas) + '</tbody></table>'
      + '<h3>Auditoría de anulaciones</h3><table><thead><tr><th>Fecha/Hora</th><th>Mesa</th><th>Producto</th><th>Motivo</th><th>Usuario</th><th class="r">Monto</th></tr></thead><tbody>'
      + tablaAnulHtml(res.anulaciones) + '</tbody></table></body></html>';
    abrirHtmlImprimible(doc);
  }

  function pdfMensual(res) {
    var pm = res.por_metodo || {};
    var titMes = (MESES[res.mes] || res.mes) + ' ' + res.anio;
    var fM = ['efectivo', 'mp_debito', 'mp_credito', 'transferencia'].map(function (k) {
      var r = pm[k] || { cantidad: 0, total: 0 };
      return '<tr><td>' + esc(ETIQ[k]) + '</td><td class="c">' + r.cantidad + '</td><td class="r">' + clp(r.total) + '</td></tr>';
    }).join('');
    var fBod = (res.bodega_mes || []).map(function (b) {
      return '<tr><td>' + esc(b.insumo) + '</td><td>' + esc(b.categoria) + '</td><td class="r">' + b.stock_bodega + ' / ' + b.stock_mostrador + ' ' + esc(b.unidad)
        + '</td><td class="r">+' + b.compras + '</td><td class="r">-' + b.ventas_consumo + '</td><td class="r">-' + b.mermas + '</td><td class="r">' + b.ajustes_conteo + '</td></tr>';
    }).join('') || '<tr><td colspan="7">Sin movimientos en el mes.</td></tr>';

    var doc = '<!DOCTYPE html><html lang="es-CL"><head><meta charset="utf-8">'
      + '<title>Resumen Mensual · ' + esc(titMes) + ' · Far West</title><style>' + CSS_PRINT + '</style></head><body>'
      + '<div class="top"><div><h1>FAR WEST LONCOCHE · RESUMEN MENSUAL</h1>'
      + '<small>Período: ' + esc(titMes) + ' · Ventas: ' + (res.cantidad_ventas || 0) + ' · Total: ' + clp(res.total_mes || 0) + '</small></div>'
      + '<button class="btn-print no-print" onclick="window.print()">Guardar / Imprimir PDF</button></div>'
      + '<div class="box"><h2>Totales del mes por método de pago</h2><table><thead><tr><th>Método</th><th class="c">Cant.</th><th class="r">Total</th></tr></thead>'
      + '<tbody>' + fM + '<tr class="tot"><td>TOTAL MES</td><td class="c">' + (res.cantidad_ventas || 0) + '</td><td class="r">' + clp(res.total_mes || 0) + '</td></tr></tbody></table></div>'
      + '<h3>Movimiento de Bodega del Mes</h3><table><thead><tr><th>Insumo</th><th>Cat.</th><th class="r">Actual (Bod/Most)</th><th class="r">Compras</th><th class="r">Ventas</th><th class="r">Mermas</th><th class="r">Conteo físico</th></tr></thead><tbody>'
      + fBod + '</tbody></table>'
      + '<h3>Detalle de Ventas del Mes</h3><table><thead><tr><th>#</th><th>Fecha/Hora</th><th>Mesa</th><th>Mesero</th><th>Método(s)</th><th>Detalle</th><th class="r">Total</th></tr></thead><tbody>'
      + tablaVentasHtml(res.ventas) + '</tbody></table>'
      + '<h3>Anulaciones del Mes</h3><table><thead><tr><th>Fecha/Hora</th><th>Mesa</th><th>Producto</th><th>Motivo</th><th>Usuario</th><th class="r">Monto</th></tr></thead><tbody>'
      + tablaAnulHtml(res.anulaciones) + '</tbody></table></body></html>';
    abrirHtmlImprimible(doc);
  }

  window.FW_REPORTES = {
    excelTurno: excelTurno,
    excelMensual: excelMensual,
    pdfTurno: pdfTurno,
    pdfMensual: pdfMensual
  };
})();
