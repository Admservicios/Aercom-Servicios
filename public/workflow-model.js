export const workProfiles = Object.freeze({
  office: {label:'Oficina y Administración', routes:['/mis-pendientes','/','/facturacion','/abonados','/terceros','/equipos-internos']},
  coordination: {label:'Coordinación', routes:['/pedidos','/agenda','/mis-pendientes','/']},
  technical: {label:'Responsables técnicos', routes:['/cotizaciones','/mis-pendientes','/']},
  commercial: {label:'Comercial', routes:['/cotizaciones','/','/abonados','/terceros']},
  systems: {label:'Sistemas', routes:['/ajustes','/mis-pendientes','/']},
});

export function orderedWorkViews(views, profile = 'office') {
  const order = workProfiles[profile]?.routes ?? workProfiles.office.routes;
  return [...new Set([...order, ...views])].filter(route => views.includes(route) && route !== '/pantalla-oficina')
    .concat(views.includes('/pantalla-oficina') ? ['/pantalla-oficina'] : []);
}

export function workText(value, label, limit = 180) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > limit || !value.isWellFormed() ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error('Revisá el campo ' + label + '.');
  return value.trim();
}

export function workEmails(value) {
  const addresses = workText(value, 'correos de destino', 500).split(/[\s;,]+/).filter(Boolean);
  if (addresses.some(address => !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address))) {
    throw new Error('Ingresá direcciones de correo válidas.');
  }
  return [...new Set(addresses)].join('; ');
}

export const billingLabels = Object.freeze({
  billing_budget:'Número de presupuesto', billing_emails:'Correo del cliente para la factura',
  billing_cost_center:'Centro de costo', billing_exchange:'Tipo de cambio', billing_oc:'OC',
  billing_hes:'HES', billing_portal:'Portal', billing_period:'Período', billing_invoice:'Factura en SAP',
  billing_observations:'Observaciones de facturación',
});

export function billingWorkflow(input, previous, origin, completing = false) {
  const type = input.billing_type ?? previous.billing_type ?? 'work';
  if (!['work','monthly'].includes(type) || type === 'monthly' && origin !== 'Abonado') {
    throw new Error('La facturación mensual corresponde a un abonado.');
  }
  const updated = {billing_type:type};
  for (const [name,label] of Object.entries(billingLabels)) {
    const value = name === 'billing_invoice' && !completing ? previous[name] : input[name] ?? previous[name];
    const text = name === 'billing_emails' ? workEmails(value) :
      workText(value, label, name === 'billing_observations' ? 3000 : 180);
    if (text) updated[name] = text;
  }
  if (updated.billing_exchange && !['Divisa','Billete','Pesos'].includes(updated.billing_exchange)) throw new Error('Elegí un tipo de cambio válido.');
  if (type === 'monthly' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(updated.billing_period ?? '')) throw new Error('Indicá el mes de facturación del abono.');
  if (type === 'work') delete updated.billing_period;
  return updated;
}

export const quoteStages = Object.freeze(['Preparada','Enviada','Aprobada']);
export const quoteWorkflowLabels = Object.freeze({
  quote_stage:'Seguimiento de cotización', quote_reference:'Presupuesto en SAP', quote_purchase_order:'OC',
  quote_followup_owner_id:'Responsable de seguimiento',
});

export function quoteWorkflow(input, previous) {
  const stage = workText(input.quote_stage ?? previous.quote_stage, 'etapa de cotización', 30);
  if (stage && !quoteStages.includes(stage)) throw new Error('Elegí una etapa de cotización.');
  const data = {
    quote_stage:stage,
    quote_reference:workText(input.quote_reference ?? previous.quote_reference, 'referencia de presupuesto'),
    quote_purchase_order:workText(input.quote_purchase_order ?? previous.quote_purchase_order, 'orden de compra'),
  };
  const owner = Number(input.quote_followup_owner_id ?? previous.quote_followup_owner_id ?? 0);
  if (!Number.isSafeInteger(owner) || owner < 0) throw new Error('Elegí un responsable de seguimiento.');
  if (owner) data.quote_followup_owner_id = owner;
  return Object.fromEntries(Object.entries(data).filter(([,value]) => value));
}

export const computationLineTypes = Object.freeze({labor:'Mano de obra', part:'Repuesto', extra:'Adicional'});

export function workflowNumber(value, label) {
  if (value == null || value === '') return null;
  const text = typeof value === 'string' ? value.trim().replace(',', '.') : value;
  if (text === '') return null;
  if (typeof text !== 'number' && (typeof text !== 'string' || !/^\d+(?:\.\d{1,6})?$/.test(text))) {
    throw new Error('Ingresá un número válido para ' + label + '.');
  }
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000_000) {
    throw new Error('Revisá el importe o la cantidad de ' + label + '.');
  }
  return number;
}

export function normalizeComputation(data) {
  if (!data || !Array.isArray(data.blocks) || !data.blocks.length || data.blocks.length > 24) throw new Error('Agregá de 1 a 24 bloques.');
  return {
    responsible:workText(data.responsible, 'responsable'),
    client:workText(data.client, 'cliente'),
    service:workText(data.service, 'servicio'),
    equipment:workText(data.equipment, 'equipo'),
    budget_number:workText(data.budget_number, 'número de presupuesto'),
    blocks:data.blocks.map(block => {
      if (!block || !Array.isArray(block.lines) || block.lines.length > 60) throw new Error('Cada bloque admite hasta 60 renglones.');
      const label = workText(block.label, 'tarea o equipo del bloque');
      if (!label) throw new Error('Identificá la tarea o el equipo de cada bloque.');
      return {
        label,
        equipment:workText(block.equipment, 'equipo del bloque'),
        exchange_rate:workflowNumber(block.exchange_rate, 'cotización del dólar'),
        financial_markup:workflowNumber(block.financial_markup, 'recargo financiero'),
        lines:block.lines.map(line => {
          if (!line || !Object.hasOwn(computationLineTypes,line.type)) throw new Error('Elegí el tipo de renglón.');
          const description = workText(line.description, 'descripción', 350);
          const quantity = workflowNumber(line.quantity, 'cantidad u horas');
          if (!description || !quantity) throw new Error('Completá la descripción y una cantidad mayor que cero.');
          return {
            type:line.type, description, quantity,
            sap_code:workText(line.sap_code, 'código SAP', 80), original_code:workText(line.original_code, 'código original', 80),
            cost:workflowNumber(line.cost, 'costo'), unit_price:workflowNumber(line.unit_price, 'precio unitario'),
          };
        }),
      };
    }),
  };
}

export function computationTotals(body) {
  const blocks = body.blocks.map(block => {
    const subtotals = block.lines.map(line => line.quantity * (line.unit_price ?? 0));
    // La planilla redondea la suma de cada bloque antes de convertir a pesos.
    const usd = Math.round(subtotals.reduce((sum, amount) => sum + amount, 0));
    return {subtotals, usd, pesos:block.exchange_rate == null ? null : block.exchange_rate * usd};
  });
  return {blocks, usd:blocks.reduce((sum, block) => sum + block.usd, 0),
    pesos:blocks.every(block => block.pesos !== null) ? blocks.reduce((sum, block) => sum + block.pesos, 0) : null};
}

export const serviceLineTypes = Object.freeze({
  ...computationLineTypes, machine:'Maquinaria', tool:'Herramienta', ppe:'EPP',
});
export const warehouseLabels = Object.freeze({pending:'Pendiente', missing:'Faltantes', ready:'Listo para retirar'});
export const serviceOrderLabels = Object.freeze({
  order_number:'Número de pedido', order_date:'Fecha de emisión', order_budget_number:'Número de presupuesto',
  order_service:'Tipo de servicio', order_execution:'Fecha de ejecución', order_contact:'Contacto',
  order_address:'Dirección de realización', order_access:'Requisitos de ingreso',
  order_fault:'Falla', order_observation:'Observaciones', order_priority:'Prioridad',
  order_reviewed:'Revisó', order_control:'Control final', order_billed:'Facturado', order_cash:'Cobra técnico',
  order_warehouse_email:'Correo interno de Almacén',
});

export const materialLine = line => ['part','machine','tool','ppe'].includes(line.type);
export function warehouseStatus(lines = []) {
  const materials = lines.filter(materialLine);
  if (!materials.length) return '';
  if (materials.every(line => line.warehouse_status === 'ready')) return 'ready';
  return materials.some(line => line.warehouse_status === 'missing') ? 'missing' : 'pending';
}

export function orderComputationLines(computation, selected) {
  if (!Array.isArray(selected) || !selected.length || selected.length > 120) throw new Error('Seleccioná de 1 a 120 renglones del cómputo.');
  const used = new Set();
  return selected.map(entry => {
    const [block, index] = [entry?.block, entry?.line].map(value => Number.isSafeInteger(value) ? value : -1);
    const task = computation.body.blocks[block];
    const line = task?.lines[index];
    const key = block + ':' + index;
    const quantity = workflowNumber(entry?.quantity, 'cantidad solicitada');
    if (!line || used.has(key) || !quantity || quantity > line.quantity) throw new Error('Revisá la selección y las cantidades del cómputo.');
    used.add(key);
    return {
      type:line.type, description:line.description, quantity,
      equipment:task.equipment || computation.body.equipment || task.label,
      sap_code:line.sap_code, original_code:line.original_code, source_line:key,
    };
  });
}

export function serviceOrderWorkflow(input, previous, context = {}) {
  const updated = Object.fromEntries(Object.entries(serviceOrderLabels).flatMap(([key,label]) => {
    const value = input[key] ?? previous[key] ?? (key === 'order_budget_number' ?
      context.computation?.body.budget_number || context.budgetNumber : undefined);
    const text = key === 'order_warehouse_email' ? workEmails(value) :
      workText(value, label, ['order_fault','order_observation','order_control'].includes(key) ? 3000 : 180);
    return text ? [[key,text]] : [];
  }));
  for (const date of ['order_date','order_execution']) {
    const value = updated[date];
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0,10) !== value)) throw new Error('Revisá las fechas del pedido.');
  }
  if (updated.order_priority && !['Baja','Normal','Alta','Urgente'].includes(updated.order_priority)) throw new Error('Elegí una prioridad válida.');
  if (['order_billed','order_cash'].some(key => updated[key] && !['Sí','No'].includes(updated[key]))) throw new Error('Revisá los datos de ejecución.');
  const manual = input.order_lines ?? [];
  if (!Array.isArray(manual)) throw new Error('Revisá los renglones del pedido.');
  const lines = [...(previous.order_lines ?? []),
    ...(context.computation ? orderComputationLines(context.computation, input.order_from.lines) : [])];
  if (lines.length + manual.length > 120) throw new Error('El pedido admite hasta 120 renglones.');
  for (const line of manual) {
    if (!line || !Object.hasOwn(serviceLineTypes,line.type)) throw new Error('Elegí el tipo de renglón.');
    const description = workText(line.description,'descripción',350);
    const quantity = workflowNumber(line.quantity, 'cantidad u horas');
    if (!description || !quantity) throw new Error('Completá descripción y cantidad mayor que cero.');
    lines.push({type:line.type,description,quantity,
      sap_code:workText(line.sap_code,'código SAP',80),original_code:workText(line.original_code,'código original',80),
      equipment:workText(line.equipment,'equipo'),reason:workText(line.reason,'motivo',350),
    });
  }
  if (lines.length) updated.order_lines = lines;
  const computationId = context.computation?.id ?? previous.order_computation_id;
  if (computationId) {
    updated.order_computation_id = computationId;
    updated.order_computation_version = context.computation?.version ?? previous.order_computation_version;
  }
  return updated;
}

export function updateMaterials(workflow, input, actor, timestamp) {
  let lines = workflow.order_lines;
  if (!Array.isArray(lines) || !Array.isArray(input) || input.length > lines.length) throw new Error('Elegí los materiales del pedido.');
  lines = lines.slice();
  const touched = new Set();
  const changes = [];
  for (const entry of input) {
    const index = entry?.index;
    const line = lines[index];
    if (!Number.isSafeInteger(index) || !line || !materialLine(line) || touched.has(index)) throw new Error('Revisá los renglones de Almacén.');
    touched.add(index);
    const status = entry.status ?? line.warehouse_status ?? 'pending';
    if (!Object.hasOwn(warehouseLabels,status)) throw new Error('Elegí un estado de Almacén.');
    const by = status === 'pending' ? '' : workText(entry.warehouse_by ?? line.warehouse_by, 'confirmación de Almacén') || actor;
    const missing = status === 'missing' ? workText(entry.missing_note ?? line.missing_note, 'faltantes',350) : '';
    const updated = {...line};
    const summary = [];
    if (status !== (line.warehouse_status ?? 'pending') || by !== (line.warehouse_by ?? '') || missing !== (line.missing_note ?? '')) {
      Object.assign(updated,{warehouse_status:status,warehouse_by:by,warehouse_at:by ? timestamp : '',missing_note:missing});
      summary.push(warehouseLabels[(line.warehouse_status ?? 'pending')] + ' → ' + warehouseLabels[status] +
        [by,missing].filter(Boolean).map(value => ' · ' + value).join(''));
    }
    for (const [key,label] of [['received','Recepción del técnico'],['returned','Devolución a Almacén']]) {
      const before = line[key + '_by'] ?? '';
      const name = workText(entry[key + '_by'] ?? before, label);
      if (name === before) continue;
      updated[key + '_by'] = name;
      updated[key + '_at'] = name ? timestamp : '';
      summary.push(label + ' «' + (before || '—') + '» → «' + (name || '—') + '»');
    }
    if (summary.length) changes.push(line.description + ' · ' + summary.join(' · '));
    lines[index] = updated;
  }
  return {workflow:{...workflow,order_lines:lines},changes};
}

export function caseSearchEntries(row, budgets = []) {
  const entries = [];
  const add = (label,value,actionId) => {
    if (value !== undefined && value !== null && String(value).trim()) entries.push({label,value:String(value),action_id:actionId ?? null});
  };
  add('Caso','#' + row.id);
  add('Trabajo',row.work_reference);
  add('Cliente',row.client);
  add('Equipo',row.equipment);
  add('Referencia de equipo',row.equipment_reference);
  add('Asunto',row.subject);
  for (const action of row.actions ?? []) {
    const work = action.workflow ?? {};
    const entry = (label,value) => add(label,value,action.id);
    entry('Trabajo','#' + row.id + '-' + action.id);
    entry('Presupuesto',work.quote_reference ?? work.billing_budget ?? work.order_budget_number);
    entry('OC',work.quote_purchase_order ?? work.billing_oc);
    if (action.kind === 'Pedir servicio') entry('Pedido',work.order_number || '#' + action.id);
    entry('Factura',work.billing_invoice);
    entry('HES',work.billing_hes);
    for (const match of (action.note ?? '').matchAll(/^(P\.S\.|N\.S\.)\s+([^\r\n]{1,120})$/gm)) {
      entry(match[1] === 'P.S.' ? 'Pedido' : 'Referencia de servicio',match[2]);
    }
    if (action.kind === 'Solicitar cotización') for (const budget of budgets) {
      if (budget.quote_id === action.id) entry('Presupuesto',budget.budget_number);
    }
  }
  return entries.filter((entry,index) => entries.findIndex(item =>
    item.label === entry.label && item.value === entry.value && item.action_id === entry.action_id) === index);
}

export function findCaseMatches(entries, query) {
  const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu,'')
    .toLocaleLowerCase('es-AR').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const text = normalize(query);
  if (!text) return [];
  const ranks = entry => normalize(entry.value) === text ? 0 : entry.action_id ? 1 : 2;
  return entries.filter(entry => normalize(entry.label + ' ' + entry.value).includes(text)).sort((a,b) => ranks(a) - ranks(b));
}
