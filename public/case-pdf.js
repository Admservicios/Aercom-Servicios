import { billingLabels, serviceOrderLabels, serviceLineTypes, warehouseStatus, warehouseLabels } from './workflow-model.js';

const reportLabels = {
  'Solicitar cotización':'Cotización', 'Pedir servicio':'Pedido de servicio',
  'Agendar visita':'Visita técnica', 'Pendiente técnico':'Pendiente técnico',
  'Solicitar facturación':'Solicitud de facturación',
};
const reportName = action => (reportLabels[action.kind] ?? action.kind) + ' #' + action.id;
const reportDate = new Intl.DateTimeFormat('es-AR', {timeZone:'America/Argentina/Buenos_Aires', dateStyle:'short', timeStyle:'short'});
const reportWhen = value => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split('-').reverse().join('/');
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? reportDate.format(date) : String(value);
};

export function caseRelationships(row) {
  const actions = new Map(row.actions.map(action => [action.id,action]));
  const relations = [];
  const linked = new Set();
  for (const action of row.actions) {
    const work = action.workflow ?? {};
    const source = actions.get(action.source_action_id || action.service_order_id);
    if (source) {
      relations.push([reportName(source), reportName(action)]);
      linked.add(source.id);
      linked.add(action.id);
    }
    if (work.order_computation_id) {
      relations.push(['Cómputo #' + work.order_computation_id + ' v' + work.order_computation_version, reportName(action)]);
      linked.add(action.id);
    }
    const warehouse = warehouseStatus(work.order_lines);
    if (warehouse) {
      relations.push([reportName(action), 'Almacén · ' + warehouseLabels[warehouse]]);
      linked.add(action.id);
    }
  }
  return {relations, direct:row.actions.filter(action => !linked.has(action.id)).map(reportName)};
}

// El PDF usa la codificación WinAnsi de las fuentes estándar.
const reportWinAnsi = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
function reportCharacters(value) {
  return Array.from(String(value ?? '').replace(/→/g,'->').replace(/\u00a0/g,' '), character => {
    const code = character.codePointAt(0);
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255) || reportWinAnsi.includes(character) || character === '\n') return character;
    if (character === '\t') return ' ';
    return '[U+' + code.toString(16).toUpperCase() + ']';
  }).join('');
}

function pdfText(value) {
  return '<' + Array.from(value, character => {
    const special = reportWinAnsi.indexOf(character);
    return (special >= 0 ? 128 + special : character.charCodeAt(0)).toString(16).padStart(2,'0');
  }).join('') + '>';
}

function wrapReport(value, size, width) {
  const limit = Math.floor(width / (size * 0.57));
  return reportCharacters(value).split('\n').flatMap(paragraph => {
    const lines = [];
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      if (line && line.length + word.length + 1 > limit) {
        lines.push(line);
        line = '';
      }
      if (word.length > limit) {
        for (let start=0; start<word.length; start+=limit) lines.push(word.slice(start,start+limit));
      } else line += (line ? ' ' : '') + word;
    }
    if (line || !lines.length) lines.push(line);
    return lines;
  });
}

function writePdf(pages) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_,index) => (5 + index*2) + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  for (const commands of pages) {
    const contents = commands.join('\n') + '\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' +
      (objects.length + 2) + ' 0 R >>', '<< /Length ' + contents.length + ' >>\nstream\n' + contents + 'endstream');
  }
  let pdf = '%PDF-1.4\n% Aercom Servicios\n';
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const [index,object] of objects.entries()) {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  return new TextEncoder().encode(pdf + xref + 'trailer\n<< /Root 1 0 R /Size ' + (objects.length + 1) + ' >>\nstartxref\n' + pdf.length + '\n%%EOF\n');
}

export function casePdf(row) {
  const pages = [];
  const width = 515;
  let y;
  let commands;
  const text = (value,x,baseline,size,bold = false,color = '0.09 0.15 0.24') => {
    commands.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x} ${baseline} Tm ${pdfText(value)} Tj ET`);
  };
  function newPage() {
    commands = [];
    pages.push(commands);
    commands.push('0.03 0.16 0.31 rg 0 782 595 60 re f');
    text('AERCOM SERVICIOS',40,809,15,true,'1 1 1');
    text('Reporte del caso #' + row.id,40,791,10,false,'0.83 0.9 0.97');
    text('Caso #' + row.id + '   |   Página ' + pages.length,40,24,9,false,'0.32 0.4 0.49');
    y = 762;
  }
  function ensure(height) { if (y - height < 48) newPage(); }
  function paragraph(value, {size = 10, bold = false, space = 4, indent = 0, color} = {}) {
    const step = size + 4;
    for (const line of wrapReport(value,size,width-indent)) {
      ensure(step);
      text(line,40+indent,y,size,bold,color);
      y -= step;
    }
    y -= space;
  }
  function section(title) {
    ensure(42);
    y -= 8;
    paragraph(title,{size:13,bold:true,color:'0.03 0.35 0.6'});
  }
  const field = (label,value) => { if (value != null && value !== '') paragraph(label + ': ' + value); };
  function arrow(from, to) {
    ensure(47);
    const height = 34;
    commands.push(`0.89 0.94 0.98 rg 40 ${y-height} 224 ${height} re f 331 ${y-height} 224 ${height} re f`);
    const mid = y-17;
    commands.push(`0.03 0.35 0.6 RG 1.2 w 270 ${mid} m 325 ${mid} l S
      320 ${mid+4} m 325 ${mid} l 320 ${mid-4} l S`);
    wrapReport(from,10,205).forEach((line,index) => text(line,48,y-14-index*12,10,true));
    wrapReport(to,10,205).forEach((line,index) => text(line,339,y-14-index*12,10,true));
    y -= 42;
  }
  newPage();
  paragraph(row.subject,{size:21,bold:true,space:8});
  const state = row.closed_at ? 'Cerrado' : row.without_pending ? 'Sin pendientes' : 'Abierto';
  field('Estado',state);
  field('Trabajo',row.work_reference);
  field('Cliente u origen',row.client);
  field('Planta o ubicación',row.equipment_plant);
  field('Equipo',[row.equipment,row.equipment_reference].filter(Boolean).join(' · '));
  field('Responsable del caso',row.owner || 'Sin asignar');
  field('Alta',reportWhen(row.created_at));
  field('Cierre',reportWhen(row.closed_at));
  if (row.next?.kind) field('Próxima acción',reportName(row.next) + ' · ' + (row.next.owner || 'Sin asignar'));

  section('Mapa de relaciones');
  const map = caseRelationships(row);
  for (const [parent,child] of map.relations) arrow(parent,child);
  if (map.direct.length) paragraph('Acciones directas del caso: ' + map.direct.join(' · '));
  if (!map.direct.length && !map.relations.length) paragraph('Sin acciones registradas para este alcance.');

  section('Pendientes');
  const pending = !row.closed_at ? row.actions.filter(action => action.status !== 'Completada') : [];
  if (!pending.length) paragraph('Sin pendientes visibles.');
  for (const action of pending) paragraph([reportName(action),action.status,action.owner,reportWhen(action.due_date),
    action.waiting_for && 'En espera de ' + action.waiting_for].filter(Boolean).join(' · '));
  section('Detalle de acciones');
  if (!row.actions.length) paragraph('Sin acciones para mostrar.');
  for (const action of row.actions) {
    const work = action.workflow ?? {};
    ensure(58);
    paragraph(reportName(action),{size:11,bold:true});
    field('Estado', action.status === 'Completada' ? (action.kind === 'Agendar visita' ? 'Realizada' : 'Lista') : action.status);
    field(action.kind === 'Agendar visita' ? 'Técnico' : 'Responsable',action.owner);
    field('Fecha prevista',[reportWhen(action.due_date),action.start_time,action.end_time].filter(Boolean).join(' · '));
    field('Servicio y lugar',[action.service,action.visit_location,action.shift].filter(Boolean).join(' · '));
    field('Desde',reportWhen(action.pending_since));
    field('Resultado registrado',[action.completed_by,reportWhen(action.completed_at)].filter(Boolean).join(' · '));
    field('Detalle',action.note);
    field('Observación',action.observation);
    const labels = action.kind === 'Solicitar facturación' ? billingLabels : action.kind === 'Pedir servicio' ? serviceOrderLabels :
      {quote_stage:'Etapa',quote_reference:'Presupuesto en SAP',quote_purchase_order:'OC'};
    if (action.kind === 'Solicitar facturación') field('Tipo de factura',work.billing_type === 'monthly' ? 'Facturación mensual de abono' : 'Facturar un trabajo');
    for (const [key,label] of Object.entries(labels)) field(label,work[key]);
    if (action.kind === 'Solicitar cotización') {
      field('Seguimiento',action.followup_owner);
      field('Horas totales',action.quote_hours);
      field('Repuestos',action.quote_parts);
      field('Adicionales',action.quote_extras);
    }
    if (work.order_computation_id) field('Origen','Cómputo #' + work.order_computation_id + ' · versión ' + work.order_computation_version);
    for (const line of work.order_lines ?? []) {
      paragraph([serviceLineTypes[line.type],line.description,'Cantidad ' + line.quantity,line.equipment,
        line.sap_code && 'SAP ' + line.sap_code,line.original_code && 'Original ' + line.original_code,line.reason,
        warehouseLabels[line.warehouse_status],line.missing_note,line.warehouse_by,reportWhen(line.warehouse_at),
        line.received_by && 'Recibió ' + line.received_by + ' · ' + reportWhen(line.received_at),
        line.returned_by && 'Devolución ' + line.returned_by + ' · ' + reportWhen(line.returned_at),
      ].filter(Boolean).join(' · '),{indent:10});
    }
    y -= 4;
  }

  section('Índice de adjuntos');
  const files = row.actions.flatMap(action => (action.attachments ?? []).map(file => ({action,file})));
  if (!files.length) paragraph('Sin adjuntos para este alcance.');
  for (const {action,file} of files) paragraph(reportName(action) + ' · ' + file.name + ' · ' + file.size + ' bytes');
  section('Historial');
  if (!row.history.length) paragraph('Sin eventos disponibles para este perfil.');
  for (const event of row.history) {
    ensure(39);
    paragraph([reportWhen(event.timestamp),event.author].filter(Boolean).join(' · '),{bold:true});
    paragraph(event.description,{space:7});
  }
  return writePdf(pages);
}
