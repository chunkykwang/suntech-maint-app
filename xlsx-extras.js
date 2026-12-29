/* เติมของที่ SheetJS เขียนเองไม่ได้ ลงในไฟล์ .xlsx ที่สร้างแล้ว:
 *   - ลบ attribute level="…" ที่เกินมาใน <col> (Excel ถือว่าไฟล์เสีย) ให้เหลือ outlineLevel
 *   - Excel Table (Format as Table) + Slicer ของคอลัมน์ที่เลือก (ต้องใช้ Excel 2013 ขึ้นไป)
 * XlsxExtras.patch(X, arrayBuffer, specs) -> Uint8Array
 *   specs: [{ sheet: 0-based, ref: 'A14:M40', headers: [...], slicerCol: 6 (1-based ในตาราง), caption: 'ผล', noGrid: true,
 *             anchor: { col, row, colOff, rowOff, toCol, toRow, toColOff, toRowOff } (คอลัมน์/แถวเริ่ม 0 · offset หน่วย EMU) }]
 */
(function () {
  'use strict';
  var NS = {
    rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    table: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/table',
    drawing: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing',
    slicer: 'http://schemas.microsoft.com/office/2007/relationships/slicer',
    slicerCache: 'http://schemas.microsoft.com/office/2007/relationships/slicerCache'
  };
  function xe(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function patch(X, buf, specs) {
    var z = X.CFB.read(new Uint8Array(buf), { type: 'array' }), dec = new TextDecoder(), enc = new TextEncoder();
    var idx = function (p) { return z.FullPaths.indexOf('Root Entry/' + p); };
    var get = function (p) { var i = idx(p); return i < 0 ? null : dec.decode(z.FileIndex[i].content); };
    var put = function (p, s) {
      var b = enc.encode(s), i = idx(p);
      if (i >= 0) { z.FileIndex[i].content = b; z.FileIndex[i].size = b.length; }
      else X.CFB.utils.cfb_add(z, p, b);
    };
    // 1) <col level="1"> -> ลบ level
    z.FullPaths.forEach(function (p, i) {
      if (!/xl\/worksheets\/sheet\d+\.xml$/.test(p)) return;
      var s = dec.decode(z.FileIndex[i].content);
      if (s.indexOf(' level="') >= 0) { var b = enc.encode(s.replace(/ level="\d+"/g, '')); z.FileIndex[i].content = b; z.FileIndex[i].size = b.length; }
    });
    specs = (specs || []).filter(function (s) { return s && s.ref && s.headers && s.headers.length; });
    if (!specs.length) return X.CFB.write(z, { fileType: 'zip', type: 'array' });

    var ct = get('[Content_Types].xml'), wb = get('xl/workbook.xml'), wbRels = get('xl/_rels/workbook.xml.rels');
    var ctAdd = '', wbRelAdd = '', cacheRefs = '', names = '', rid = 9000;
    specs.forEach(function (sp, k) {
      var n = k + 1, sheetPath = 'xl/worksheets/sheet' + (sp.sheet + 1) + '.xml', relPath = 'xl/worksheets/_rels/sheet' + (sp.sheet + 1) + '.xml.rels';
      var tName = 'PM_Items_' + n, sName = 'Result_' + n, cName = 'Slicer_Result_' + n;
      // ตาราง
      put('xl/tables/table' + n + '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="' + n + '" name="' + tName + '" displayName="' + tName + '" ref="' + sp.ref + '" totalsRowShown="0">' +
        '<autoFilter ref="' + sp.ref + '"/><tableColumns count="' + sp.headers.length + '">' +
        sp.headers.map(function (h, i) { return '<tableColumn id="' + (i + 1) + '" name="' + xe(h) + '"/>'; }).join('') +
        '</tableColumns><tableStyleInfo name="TableStyleLight1" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>');
      ctAdd += '<Override PartName="/xl/tables/table' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>';
      if (!sp.slicerCol) {
        var rels0 = get(relPath) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
        put(relPath, rels0.replace('</Relationships>', '<Relationship Id="rIdTb' + n + '" Type="' + NS.table + '" Target="../tables/table' + n + '.xml"/></Relationships>'));
        var sx0 = get(sheetPath);
        put(sheetPath, sx0.replace('</worksheet>', '<tableParts count="1"><tablePart r:id="rIdTb' + n + '"/></tableParts></worksheet>'));
        return;
      }
      var a = sp.anchor || { col: sp.headers.length + 1, row: 0 };
      // drawing ที่ถือ slicer
      put('xl/drawings/drawing' + n + '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
        '<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>' + a.col + '</xdr:col><xdr:colOff>' + (a.colOff || 0) + '</xdr:colOff><xdr:row>' + a.row + '</xdr:row><xdr:rowOff>' + (a.rowOff || 0) + '</xdr:rowOff></xdr:from>' +
        '<xdr:to><xdr:col>' + (a.toCol != null ? a.toCol : a.col + 2) + '</xdr:col><xdr:colOff>' + (a.toColOff || 0) + '</xdr:colOff><xdr:row>' + (a.toRow != null ? a.toRow : a.row + 8) + '</xdr:row><xdr:rowOff>' + (a.toRowOff || 0) + '</xdr:rowOff></xdr:to>' +
        '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:sle15="http://schemas.microsoft.com/office/drawing/2012/slicer" Requires="sle15">' +
        '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="' + (n + 1) + '" name="' + sName + '"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>' +
        '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2010/slicer">' +
        '<sle:slicer xmlns:sle="http://schemas.microsoft.com/office/drawing/2010/slicer" name="' + sName + '"/></a:graphicData></a:graphic></xdr:graphicFrame></mc:Choice>' +
        '<mc:Fallback><xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="0" name=""/><xdr:cNvSpPr><a:spLocks noTextEdit="1"/></xdr:cNvSpPr></xdr:nvSpPr>' +
        '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="2524125"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>' +
        '<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1100"/><a:t>Slicer ต้องใช้ Excel 2013 ขึ้นไป</a:t></a:r></a:p></xdr:txBody></xdr:sp></mc:Fallback></mc:AlternateContent>' +
        '<xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>');
      ctAdd += '<Override PartName="/xl/drawings/drawing' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';
      // slicer + cache
      put('xl/slicers/slicer' + n + '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<slicers xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<slicer name="' + sName + '" cache="' + cName + '" caption="' + xe(sp.caption || sp.headers[sp.slicerCol - 1]) + '" rowHeight="241300"/></slicers>');
      ctAdd += '<Override PartName="/xl/slicers/slicer' + n + '.xml" ContentType="application/vnd.ms-excel.slicer+xml"/>';
      put('xl/slicerCaches/slicerCache' + n + '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<slicerCacheDefinition xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="' + cName + '" sourceName="' + xe(sp.headers[sp.slicerCol - 1]) + '">' +
        '<extLst><x:ext uri="{2F2917AC-EB37-4324-AD4E-5DD8C200BD13}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><x15:tableSlicerCache tableId="' + n + '" column="' + sp.slicerCol + '"/></x:ext></extLst></slicerCacheDefinition>');
      ctAdd += '<Override PartName="/xl/slicerCaches/slicerCache' + n + '.xml" ContentType="application/vnd.ms-excel.slicerCache+xml"/>';
      wbRelAdd += '<Relationship Id="rIdSc' + (rid + n) + '" Type="' + NS.slicerCache + '" Target="slicerCaches/slicerCache' + n + '.xml"/>';
      cacheRefs += '<x14:slicerCache r:id="rIdSc' + (rid + n) + '"/>';
      names += '<definedName name="' + cName + '">#N/A</definedName>';
      // ความสัมพันธ์ของชีต
      var rels = get(relPath) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
      rels = rels.replace('</Relationships>', '<Relationship Id="rIdTb' + n + '" Type="' + NS.table + '" Target="../tables/table' + n + '.xml"/>' +
        '<Relationship Id="rIdDr' + n + '" Type="' + NS.drawing + '" Target="../drawings/drawing' + n + '.xml"/>' +
        '<Relationship Id="rIdSl' + n + '" Type="' + NS.slicer + '" Target="../slicers/slicer' + n + '.xml"/></Relationships>');
      put(relPath, rels);
      var sx = get(sheetPath);
      if (sp.noGrid) sx = sx.replace(/<sheetView /, '<sheetView showGridLines="0" ');      // ซ่อนเส้นตาราง
      sx = sx.replace('</worksheet>', '<drawing r:id="rIdDr' + n + '"/><tableParts count="1"><tablePart r:id="rIdTb' + n + '"/></tableParts>' +
        '<extLst><ext uri="{3A4CF648-6AED-40f4-86FF-DC5316D8AED3}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main">' +
        '<x14:slicerList xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:slicer r:id="rIdSl' + n + '"/></x14:slicerList></ext></extLst></worksheet>');
      put(sheetPath, sx);
    });
    put('[Content_Types].xml', ct.replace('</Types>', ctAdd + '</Types>'));
    if (wbRelAdd) {
      put('xl/_rels/workbook.xml.rels', wbRels.replace('</Relationships>', wbRelAdd + '</Relationships>'));
      if (/<definedNames>/.test(wb)) wb = wb.replace('</definedNames>', names + '</definedNames>');
      else wb = wb.replace('</sheets>', '</sheets><definedNames>' + names + '</definedNames>');
      wb = wb.replace('</workbook>', '<extLst><ext uri="{46BE6895-7355-4a93-B00E-2C351335B9C9}" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main">' +
        '<x15:slicerCaches xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' + cacheRefs + '</x15:slicerCaches></ext></extLst></workbook>');
      put('xl/workbook.xml', wb);
    }
    return X.CFB.write(z, { fileType: 'zip', type: 'array' });
  }
  window.XlsxExtras = { patch: patch };
})();
