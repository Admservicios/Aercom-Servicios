import { computationTotals, computationLineTypes, serviceLineTypes, warehouseLabels } from './workflow-model.js';

const xmlEscape = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
  .replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[character]);
const workbookNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function workbookZip(files) {
  const encode = new TextEncoder();
  const table = Uint32Array.from({length:256}, (_, i) => {
    for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
    return i;
  });
  const segments = [];
  const directory = [];
  let length = 0;
  let directoryLength = 0;
  for (const [name, text] of Object.entries(files)) {
    const filename = encode.encode(name);
    const bytes = encode.encode(text);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = new Uint8Array(30 + filename.length);
    const header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, bytes.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, filename.length, true);
    local.set(filename, 30);
    const central = new Uint8Array(46 + filename.length);
    const info = new DataView(central.buffer);
    info.setUint32(0, 0x02014b50, true);
    info.setUint16(4, 20, true);
    info.setUint16(6, 20, true);
    info.setUint16(14, 33, true);
    info.setUint32(16, crc, true);
    info.setUint32(20, bytes.length, true);
    info.setUint32(24, bytes.length, true);
    info.setUint16(28, filename.length, true);
    info.setUint32(42, length, true);
    central.set(filename, 46);
    segments.push(local, bytes);
    directory.push(central);
    length += local.length + bytes.length;
    directoryLength += central.length;
  }
  const tail = new Uint8Array(22);
  const end = new DataView(tail.buffer);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, directory.length, true);
  end.setUint16(10, directory.length, true);
  end.setUint32(12, directoryLength, true);
  end.setUint32(16, length, true);
  const result = new Uint8Array(length + directoryLength + tail.length);
  let offset = 0;
  for (const bytes of [...segments, ...directory, tail]) {
    result.set(bytes, offset);
    offset += bytes.length;
  }
  return result;
}

const styles = `<styleSheet xmlns="${workbookNamespace}">
  <fonts count="3"><font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><color rgb="FFFFFFFF"/><sz val="10"/><name val="Calibri"/></font>
    <font><b/><color rgb="FF10284C"/><sz val="14"/><name val="Calibri"/></font></fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF075A98"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE4EEF8"/><bgColor indexed="64"/></patternFill></fill></fills>
  <borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"><color rgb="FFD3DCE6"/></left><right style="thin"><color rgb="FFD3DCE6"/></right>
    <top style="thin"><color rgb="FFD3DCE6"/></top><bottom style="thin"><color rgb="FFD3DCE6"/></bottom><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5"><xf xfId="0" numFmtId="0" fontId="0" fillId="0" borderId="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf xfId="0" numFmtId="0" fontId="1" fillId="2" borderId="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf xfId="0" numFmtId="0" fontId="2" fillId="3" borderId="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf xfId="0" numFmtId="4" fontId="0" fillId="0" borderId="1" applyNumberFormat="1"/>
    <xf xfId="0" numFmtId="4" fontId="0" fillId="3" borderId="1" applyNumberFormat="1"/></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function workSheet(widths, printer = {}) {
  const rows = new Map();
  const merges = [];
  const heights = new Map();
  function cell(column, row, value = '', style = 0, formula) {
    if (!rows.has(row)) rows.set(row, new Map());
    const reference = column + row;
    const opening = `<c r="${reference}" s="${style}"`;
    const entry = formula ? `${opening}${value == null ? ' t="str"' : ''}><f>${xmlEscape(formula)}</f><v>${value ?? ''}</v></c>` :
      typeof value === 'number' ? `${opening}><v>${value}</v></c>` :
        `${opening} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    rows.get(row).set(column, entry);
  }
  function span(from, to, value, style, formula) {
    const [,column,number] = /^([A-Z]+)(\d+)$/.exec(from);
    cell(column, Number(number), value, style, formula);
    merges.push(from + ':' + to);
  }
  function bytes(last) {
    const data = [...rows].sort(([a], [b]) => a - b).map(([n, columns]) =>
      `<row r="${n}"${heights.has(n) ? ` ht="${heights.get(n)}" customHeight="1"` : ''}>${[...columns].sort(([a],[b]) =>
        a.length - b.length || a.localeCompare(b)).map(([,entry]) => entry).join('')}</row>`).join('');
    const xml = `<worksheet xmlns="${workbookNamespace}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
      <sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/>
      <cols>${widths.map((width,index) => `<col min="${index+1}" max="${index+1}" width="${width}" customWidth="1"/>`).join('')}</cols>
      <sheetData>${data}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map(range => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>` : ''}
      <pageMargins left="0.25" right="0.25" top="0.35" bottom="0.35" header="0.12" footer="0.12"/>
      <pageSetup paperSize="9" fitToWidth="1" fitToHeight="0" orientation="${printer.orientation ?? 'portrait'}"/></worksheet>`;
    return workbookZip({
      '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
        <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
      '_rels/.rels':`<Relationships xmlns="${relNamespace}"><Relationship Id="rId1" Type="${officeRel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml':`<workbook xmlns="${workbookNamespace}" xmlns:r="${officeRel}"><sheets><sheet name="FV" sheetId="1" r:id="rId1"/></sheets>
        <definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">FV!$${printer.first ?? 'C'}$1:$M$${last}</definedName></definedNames><calcPr fullCalcOnLoad="1"/></workbook>`,
      'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${relNamespace}"><Relationship Id="rId1" Type="${officeRel}/worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="${officeRel}/styles" Target="styles.xml"/></Relationships>`,
      'xl/worksheets/sheet1.xml':xml,
      'xl/styles.xml':styles,
    });
  }
  return {cell, span, heights, bytes};
}

export function budgetWorkbook(body, {reference = body.budget_number, date = ''} = {}) {
  const sheet = workSheet([2,2,49,12,17,17,13,13,15,3,13,12,10]);
  const {cell, span, heights} = sheet;
  span('D3', 'J3', 'PRESUPUESTOS SAP - CÓMPUTO DE VALORES', 2);
  span('K3', 'M3', reference, 2);
  heights.set(3, 28);
  cell('C', 5, 'Responsable', 1);
  span('D5', 'E5', body.responsible);
  cell('F', 5, 'Cliente', 1);
  span('G5', 'H5', body.client);
  cell('I', 5, 'Fecha', 1);
  span('J5', 'M5', date);
  cell('C', 7, 'Tipo de servicio', 1);
  span('D7', 'I7', body.service);
  span('C9', 'M9', 'EQUIPOS ASOCIADOS', 1);
  span('C10', 'M11', body.equipment);
  span('C14', 'M14', 'VALORES DE REPUESTOS Y RECURSOS ASOCIADOS', 1);
  const totals = computationTotals(body);
  const usdCells = [];
  const rateCells = [];
  const pesoCells = [];
  let start = 18;
  for (const [index, block] of body.blocks.entries()) {
    const summary = totals.blocks[index];
    span('C' + (start-2), 'I' + (start-2), [block.label, block.equipment].filter(Boolean).join(' · '), 2);
    const headers = ['Descripción','Cantidad / horas','Código SAP','Código original','Costo','Precio','Sub-Total'];
    headers.forEach((label, column) => cell('CDEFGHI'[column], start, label, 1));
    heights.set(start, 28);
    const first = start + 1;
    const length = Math.max(block.lines.length, 15);
    const last = start + length;
    for (let offset = 0; offset < length; offset++) {
      const row = first + offset;
      const line = block.lines[offset];
      cell('C', row, line ? computationLineTypes[line.type] + ' · ' + line.description : '');
      cell('D', row, line?.quantity);
      cell('E', row, line?.sap_code);
      cell('F', row, line?.original_code);
      cell('G', row, line?.cost ?? '', 3);
      cell('H', row, line?.unit_price ?? '', 3);
      cell('I', row, summary.subtotals[offset] ?? 0, 3, 'H' + row + '*D' + row);
      if (line && line.description.length > 62) heights.set(row, Math.min(70, 17 * Math.ceil(line.description.length / 60)));
    }
    const side = (offset, label, value, formula) => {
      const row = start + offset;
      span('K' + row, 'M' + row, label, 1);
      span('K' + (row+1), 'M' + (row+2), value, 4, formula);
    };
    side(0, 'TOTAL (USD)', summary.usd, 'ROUND(SUM(I' + first + ':I' + last + '),0)');
    side(4, 'COTIZACIÓN DÓLAR', block.exchange_rate ?? '');
    const usd = 'K' + (start+1);
    const rate = 'K' + (start+5);
    side(8, 'TOTAL ($) sin IVA', summary.pesos, 'IF(ISNUMBER(' + rate + '),' + rate + '*' + usd + ',"")');
    side(12, 'Recargo financiero', block.financial_markup ?? '');
    usdCells.push(usd);
    rateCells.push(rate);
    pesoCells.push('K' + (start+9));
    start = last + 4;
  }
  span('C' + start, 'I' + start, 'TOTAL DEL CÓMPUTO', 2);
  span('K' + start, 'M' + start, totals.usd, 4, 'SUM(' + usdCells.join(',') + ')');
  span('C' + (start+1), 'I' + (start+1), 'TOTAL EN PESOS SIN IVA', 1);
  span('K' + (start+1), 'M' + (start+1), totals.pesos, 4,
    'IF(COUNT(' + rateCells.join(',') + ')=' + rateCells.length + ',SUM(' + pesoCells.join(',') + '),"")');
  return sheet.bytes(start + 1);
}

function sheetDate(value) {
  if (!value) return '';
  if (value.length === 10) return value.split('-').reverse().join('/');
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat('es-AR', {
    dateStyle:'short', timeStyle:'short', timeZone:'America/Argentina/Buenos_Aires',
  }).format(date) : value;
}

export function serviceOrderWorkbook(row, action) {
  const order = action.workflow ?? {};
  const lines = order.order_lines ?? [];
  const sheet = workSheet([2,2,2,23,31,18,20,17,23,11,12,12,12], {first:'D',orientation:'landscape'});
  const {cell, span, heights} = sheet;
  span('E4','L5','PEDIDO DE SERVICIO',2);
  heights.set(4,21);
  cell('D',11,'Responsable',1);
  cell('E',11,action.owner);
  cell('F',11,'Pedido Nº',1);
  span('G11','J11',order.order_number || String(action.id));
  cell('K',11,'Fecha',1);
  span('L11','M11',sheetDate(order.order_date || action.pending_since));
  span('D13','M13','ESPECIFICACIONES DEL SERVICIO',1);
  const specification = [
    [15,'Tipo de servicio',order.order_service,'Código de presupuesto',order.order_budget_number,'Fecha de ejecución',sheetDate(order.order_execution)],
    [17,'Cliente (razón social)',row.client,'Contacto',order.order_contact,'Dirección de realización',order.order_address],
    [20,'Facturado',order.order_billed,'Cobra técnico',order.order_cash,'Requisitos de ingreso',order.order_access],
  ];
  for (const [y,l1,v1,l2,v2,l3,v3] of specification) {
    cell('D',y,l1,1); cell('E',y,v1); cell('F',y,l2,1); span('G'+y,'H'+y,v2);
    span('I'+y,'J'+y,l3,1); span('K'+y,'M'+y,v3);
    heights.set(y,29);
  }
  span('D23','M23','EQUIPOS ASOCIADOS',1);
  const units = [...new Set([row.equipment,...lines.map(line => line.equipment)].filter(Boolean))];
  const equipmentStart = 24;
  for (let index = 0; index < Math.max(4,units.length); index++) {
    const y = equipmentStart + index * 2;
    cell('D',y,(index + 1) + ' - Descripción',1);
    cell('F',y,'Teléfono y sitio',1);
    cell('H',y,'Modelo',1);
    cell('J',y,'Nº serie / referencia',1);
    cell('L',y,'Horómetro',1);
    span('D'+(y+1),'E'+(y+1),units[index] ?? '');
    span('F'+(y+1),'G'+(y+1),index === 0 ? row.equipment_plant ?? '' : '');
    span('H'+(y+1),'I'+(y+1),'');
    span('J'+(y+1),'K'+(y+1),index === 0 ? row.equipment_reference ?? '' : '');
    span('L'+(y+1),'M'+(y+1),'');
    heights.set(y+1,20);
  }
  const shift = Math.max(0,(units.length-4)*2);
  span('D'+(33+shift),'D'+(39+shift),'Falla y observaciones',1);
  span('E'+(33+shift),'M'+(35+shift),order.order_fault || action.note);
  span('E'+(36+shift),'M'+(39+shift),order.order_observation);
  for (let y=33+shift; y<=39+shift; y++) heights.set(y,18);
  span('D'+(41+shift),'M'+(41+shift),'REPUESTOS, MAQUINARIA, HERRAMIENTAS Y EPP NECESARIOS ASOCIADOS',1);
  const header = 43+shift;
  const headers = ['Equipo asociado Nº','Descripción','Cantidad / horas','Código original','Código SAP','Motivo / Almacén'];
  headers.forEach((label,index) => cell('DEFGHI'[index],header,label,1));
  span('J'+header,'K'+header,'Firma recibido (Técnico)',1);
  span('L'+header,'M'+header,'Firma devuelto (Almacenes)',1);
  heights.set(header,32);
  const length = Math.max(11,lines.length);
  for (let index=0; index<length; index++) {
    const line = lines[index];
    const y = header+1+index;
    const equipo = units.indexOf(line?.equipment);
    const reason = line ? [line.reason,warehouseLabels[line.warehouse_status],line.missing_note,line.warehouse_by,sheetDate(line.warehouse_at)].filter(Boolean).join(' · ') : '';
    cell('D',y,equipo >= 0 ? equipo+1 : '');
    cell('E',y,line ? serviceLineTypes[line.type] + ' · ' + line.description : '');
    cell('F',y,line?.quantity);
    cell('G',y,line?.original_code);
    cell('H',y,line?.sap_code);
    cell('I',y,reason);
    span('J'+y,'K'+y,line ? [line.received_by,sheetDate(line.received_at)].filter(Boolean).join(' · ') : '');
    span('L'+y,'M'+y,line ? [line.returned_by,sheetDate(line.returned_at)].filter(Boolean).join(' · ') : '');
    if (line) heights.set(y,Math.max(24,Math.min(110,16*Math.ceil(Math.max(line.description.length/38,reason.length/26)))));
  }
  const bottom = header+length+2;
  cell('D',bottom,'Nivel de prioridad',1);
  cell('E',bottom,order.order_priority);
  span('F'+bottom,'G'+bottom,'Revisó',1);
  cell('H',bottom,order.order_reviewed);
  span('I'+bottom,'M'+bottom,'CONTROL FINAL',1);
  span('I'+(bottom+1),'M'+(bottom+4),order.order_control);
  span('I'+(bottom+5),'M'+(bottom+5),'Firma',1);
  return sheet.bytes(bottom+5);
}

export function workflowFilename(prefix, reference, caseId, extension) {
  const clean = String(reference || ('Caso-' + caseId)).replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0,90);
  return prefix + '-' + clean + '.' + extension;
}
