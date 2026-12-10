import { computationTotals, computationLineTypes, serviceLineTypes, serviceOrderLabels, materialLine, warehouseLabels } from './workflow-model.js';

const formEscape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
const fieldText = (name, label, value, limit = 180) =>
  `<label>${label}<input name="${name}" maxlength="${limit}" value="${formEscape(value)}"></label>`;
const fieldNumber = (name, label, value) =>
  `<label>${label}<input name="${name}" type="number" step="any" min="0" max="1000000000" value="${formEscape(value)}"></label>`;
const numberFormat = new Intl.NumberFormat('es-AR', {maximumFractionDigits:2});

function budgetLine(line = {type:'part'}) {
  return `<fieldset class="fields two budget-line" data-budget-line><legend>Renglón</legend>
    <label>Tipo<select name="line_type">${Object.entries(computationLineTypes).map(([value,label]) =>
      `<option value="${value}"${line.type === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
    ${fieldNumber('line_quantity','Cantidad u horas',line.quantity)}
    <label class="wide">Descripción<input name="line_description" maxlength="350" value="${formEscape(line.description)}"></label>
    ${fieldText('line_sap','Código SAP',line.sap_code,80)}
    ${fieldText('line_original','Código original',line.original_code,80)}
    ${fieldNumber('line_cost','Costo USD',line.cost)}
    ${fieldNumber('line_unit_price','Precio unitario USD',line.unit_price)}
    <div class="section-head wide"><span>Subtotal USD <output data-subtotal></output></span>
      <button type="button" data-remove-line>Quitar renglón</button></div>
  </fieldset>`;
}

function budgetBlock(block = {}) {
  return `<fieldset class="fields two drawer-group" data-budget-block><legend>Tarea o equipo</legend>
    ${fieldText('block_label','Identificación del bloque',block.label)}
    ${fieldText('block_equipment','Equipo',block.equipment)}
    ${fieldNumber('block_exchange','Cotización del dólar',block.exchange_rate)}
    ${fieldNumber('block_markup','Recargo financiero',block.financial_markup)}
    <div class="wide" data-budget-lines>${(block.lines ?? []).map(budgetLine).join('')}</div>
    <div class="section-head wide"><output data-block-total></output>
      <div class="buttons"><button type="button" data-add-line>Agregar renglón</button>
      <button type="button" data-remove-block>Quitar bloque</button></div></div>
  </fieldset>`;
}

export function computationFields(body) {
  return `<fieldset class="fields two drawer-group"><legend>Datos del cómputo</legend>
    ${fieldText('budget_responsible','Responsable',body.responsible)}
    ${fieldText('budget_client','Cliente',body.client)}
    ${fieldText('budget_service','Servicio',body.service)}
    ${fieldText('budget_equipment','Equipos asociados',body.equipment)}
    ${fieldText('budget_number','Número de presupuesto',body.budget_number)}</fieldset>
    <div data-budget-blocks>${body.blocks.map(budgetBlock).join('')}</div>
    <div class="section-head"><button type="button" data-add-block>Agregar bloque</button>
      <strong><output data-budget-total></output></strong></div>`;
}

const inputValue = (node, name) => node.querySelector(`[name="${name}"]`).value;
const numericValue = (node, name) => {
  const value = inputValue(node, name);
  return value === '' ? null : Number(value);
};

export function readComputation(container) {
  return {
    responsible:inputValue(container, 'budget_responsible'), client:inputValue(container, 'budget_client'),
    service:inputValue(container, 'budget_service'), equipment:inputValue(container, 'budget_equipment'),
    budget_number:inputValue(container, 'budget_number'),
    blocks:[...container.querySelectorAll('[data-budget-block]')].map(block => ({
      label:inputValue(block,'block_label'), equipment:inputValue(block,'block_equipment'),
      exchange_rate:numericValue(block,'block_exchange'), financial_markup:numericValue(block,'block_markup'),
      lines:[...block.querySelectorAll('[data-budget-line]')].map(line => ({
        type:inputValue(line,'line_type'), description:inputValue(line,'line_description'),
        quantity:numericValue(line,'line_quantity'), sap_code:inputValue(line,'line_sap'), original_code:inputValue(line,'line_original'),
        cost:numericValue(line,'line_cost'), unit_price:numericValue(line,'line_unit_price'),
      })),
    })),
  };
}

export function bindComputationFields(container, editable) {
  const blocks = container.querySelector('[data-budget-blocks]');
  const updateTotals = () => {
    const calculated = computationTotals(readComputation(container));
    for (const [index,node] of [...blocks.children].entries()) {
      const block = calculated.blocks[index];
      node.querySelector('[data-block-total]').textContent = 'USD ' + numberFormat.format(block.usd) +
        (block.pesos == null ? '' : ' · $ ' + numberFormat.format(block.pesos) + ' sin IVA');
      node.querySelectorAll('[data-subtotal]').forEach((cell,line) => { cell.textContent = numberFormat.format(block.subtotals[line]); });
    }
    container.querySelector('[data-budget-total]').textContent = 'Total USD ' + numberFormat.format(calculated.usd) +
      (calculated.pesos == null ? '' : ' · $ ' + numberFormat.format(calculated.pesos) + ' sin IVA');
  };
  updateTotals();
  if (!editable) {
    container.querySelectorAll('fieldset, [data-add-block]').forEach(control => { control.disabled = true; });
    return;
  }
  container.addEventListener('input', updateTotals);
  container.addEventListener('click', event => {
    const button = event.target.closest('[data-add-block],[data-remove-block],[data-add-line],[data-remove-line]');
    if (!button) return;
    if (button.hasAttribute('data-add-block')) {
      if (blocks.children.length >= 24) return;
      blocks.insertAdjacentHTML('beforeend', budgetBlock());
      blocks.lastElementChild.querySelector('input').focus();
    } else if (button.hasAttribute('data-remove-block')) {
      if (blocks.children.length <= 1) return;
      button.closest('[data-budget-block]').remove();
      container.querySelector('[data-add-block]').focus();
    } else {
      const owner = button.closest('[data-budget-block]');
      const lines = owner.querySelector('[data-budget-lines]');
      if (button.hasAttribute('data-add-line')) {
        if (lines.children.length >= 60) return;
        lines.insertAdjacentHTML('beforeend', budgetLine());
        lines.lastElementChild.querySelector('[name=line_description]').focus();
      } else {
        button.closest('[data-budget-line]').remove();
        owner.querySelector('[data-add-line]').focus();
      }
    }
    container.dispatchEvent(new Event('input',{bubbles:true}));
  });
}

const orderOptions = (value, options) => options.map(([key,label]) =>
  `<option value="${formEscape(key)}"${key === value ? ' selected' : ''}>${label}</option>`).join('');
const orderSelect = (name,label,value,options) => `<label>${label}<select name="${name}">${orderOptions(value,options)}</select></label>`;
const orderArea = (name,label,value) => `<label class="wide">${label}<textarea name="${name}" maxlength="3000" rows="2">${formEscape(value)}</textarea></label>`;

function manualOrderLine(equipment) {
  return `<fieldset class="fields two budget-line" data-order-line><legend>Renglón manual</legend>
    ${orderSelect('order_line_type','Tipo','part',Object.entries(serviceLineTypes))}
    ${fieldNumber('order_line_quantity','Cantidad u horas')}
    <label class="wide">Descripción<input name="order_line_description" maxlength="350" required></label>
    ${fieldText('order_line_equipment','Equipo',equipment)}
    ${fieldText('order_line_sap','Código SAP','',80)}
    ${fieldText('order_line_original','Código original','',80)}
    ${fieldText('order_line_reason','Motivo','',350)}
    <button type="button" data-remove-order-line>Quitar renglón</button></fieldset>`;
}

export function serviceOrderFields(order = {}, context = {}) {
  const {kind, client, equipment, orderDate, source, generate = false} = context;
  const text = name => fieldText(name,serviceOrderLabels[name],order[name]);
  const date = (name,value) => `<label>${serviceOrderLabels[name]}<input name="${name}" type="date" value="${formEscape(value)}"></label>`;
  const yesNo = [['','Sin indicar'],['Sí','Sí'],['No','No']];
  return `<div class="wide" data-order-form data-equipment="${formEscape(equipment)}">
    <fieldset class="fields two drawer-group"><legend>Datos del pedido</legend>
      ${kind ? `<p class="wide drawer-context-data">${formEscape([client,equipment].filter(Boolean).join(' · '))}</p>` : ''}
      ${text('order_number')}${date('order_date',order.order_date ?? orderDate)}
      ${text('order_service')}${date('order_execution',order.order_execution)}
      ${fieldText('order_budget_number','Presupuesto en SAP',order.order_budget_number ?? source?.workflow?.quote_reference)}
      ${orderSelect('order_priority','Nivel de prioridad',order.order_priority,[['','Sin indicar'],...['Baja','Normal','Alta','Urgente'].map(label => [label,label])])}
      ${text('order_contact')}${text('order_address')}${text('order_access')}
      ${orderSelect('order_billed','Facturado',order.order_billed,yesNo)}
      ${orderSelect('order_cash','Cobra técnico',order.order_cash,yesNo)}
      ${orderArea('order_fault','Falla',order.order_fault)}
      ${orderArea('order_observation','Observaciones del pedido',order.order_observation)}
      ${text('order_reviewed')}${orderArea('order_control','Control final',order.order_control)}
    </fieldset>
    <fieldset class="fields drawer-group"><legend>Renglones del pedido</legend>
      ${order.order_computation_id ? `<p>Cómputo #${order.order_computation_id} · versión ${order.order_computation_version}</p>` : ''}
      ${order.order_lines?.length ? `<p>${order.order_lines.length} renglones guardados.</p>` : ''}
      ${generate ? `<div class="buttons"><button type="button" data-load-order-budgets>Generar desde cómputo</button></div>
        <div data-order-budget-picker hidden></div>` : ''}
      <div data-manual-order-lines></div>
      <div class="buttons"><button type="button" data-add-order-line>Agregar renglón manual</button></div>
      ${text('order_warehouse_email')}
    </fieldset></div>`;
}

export function bindServiceOrderFields(form, loadComputations) {
  const section = form.querySelector('[data-order-form]');
  if (!section) return;
  const container = section.querySelector('[data-manual-order-lines]');
  const addLine = section.querySelector('[data-add-order-line]');
  const load = section.querySelector('[data-load-order-budgets]');
  addLine.onclick = () => {
    if (container.children.length >= 120) return;
    container.insertAdjacentHTML('beforeend', manualOrderLine(section.dataset.equipment));
    container.lastElementChild.querySelector('[name=order_line_description]').focus();
    form.dispatchEvent(new Event('input',{bubbles:true}));
  };
  container.addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-order-line]');
    if (!remove) return;
    remove.closest('[data-order-line]').remove();
    addLine.focus();
    form.dispatchEvent(new Event('input',{bubbles:true}));
  });
  if (!load) return;
  load.onclick = async () => {
    load.disabled = true;
    const picker = section.querySelector('[data-order-budget-picker]');
    try {
      const choices = await loadComputations();
      if (!form.isConnected) return;
      picker.hidden = false;
      picker.innerHTML = `<label>Cómputo<select name="order_computation_pick"><option value="">Elegí un cómputo</option>
        ${choices.map(item => `<option value="${item.id}">Cómputo #${item.id} · v${item.version}${item.body.budget_number ? ' · ' + formEscape(item.body.budget_number) : ''}</option>`).join('')}</select></label>
        <div data-derived-order-lines>${choices.length ? '' : '<p class="muted">Todavía no hay cómputos con renglones para este caso.</p>'}</div>`;
      const select = form.elements.order_computation_pick;
      select.focus();
      select.onchange = () => {
        const picked = choices.find(item => item.id === Number(select.value));
        const lines = picker.querySelector('[data-derived-order-lines]');
        lines.dataset.version = picked?.version ?? '';
        lines.innerHTML = picked ? picked.body.blocks.flatMap((block, blockIndex) => block.lines.map((line, index) =>
          `<div class="derived-order-line" data-source-block="${blockIndex}" data-source-line="${index}">
            <label class="checkbox-label"><input type="checkbox" name="order_include_line" value="${blockIndex}:${index}" checked>
              <span>${formEscape(line.description)}<small>${formEscape([block.equipment || block.label, serviceLineTypes[line.type], line.sap_code, line.original_code].filter(Boolean).join(' · '))}</small></span></label>
            <label>Cantidad<input name="order_source_quantity" type="number" step="any" min="0.000001" max="${line.quantity}" value="${line.quantity}" required></label>
          </div>`)).join('') : '';
        const budget = form.elements.order_budget_number;
        if (!budget.value && picked?.body.budget_number) budget.value = picked.body.budget_number;
      };
      picker.onchange = event => {
        const row = event.target.closest('[data-source-line]');
        if (row && event.target.name === 'order_include_line') row.querySelector('[name=order_source_quantity]').disabled = !event.target.checked;
      };
      load.hidden = true;
    } catch (error) { form.querySelector('.error').textContent = error.message; }
    finally { load.disabled = false; }
  };
}

export function orderFormPayload(form) {
  const section = form.querySelector('[data-order-form]');
  if (!section) return {};
  const order_lines = [...section.querySelectorAll('[data-order-line]')].map(line => ({
    type:inputValue(line,'order_line_type'), description:inputValue(line,'order_line_description'),
    quantity:numericValue(line,'order_line_quantity'), equipment:inputValue(line,'order_line_equipment'),
    sap_code:inputValue(line,'order_line_sap'), original_code:inputValue(line,'order_line_original'), reason:inputValue(line,'order_line_reason'),
  }));
  const computation = Number(form.elements.order_computation_pick?.value);
  if (!computation) return {order_lines};
  const derived = section.querySelector('[data-derived-order-lines]');
  const lines = [...derived.querySelectorAll('[data-source-line]')].filter(line => line.querySelector('[type=checkbox]').checked)
    .map(line => ({block:Number(line.dataset.sourceBlock),line:Number(line.dataset.sourceLine),
      quantity:numericValue(line,'order_source_quantity')}));
  return {order_lines, order_from:{id:computation,version:Number(derived.dataset.version),lines}};
}

export function warehouseEditorFields(lines) {
  return lines.map((line,index) => materialLine(line) ? `<fieldset class="drawer-group fields two" data-material-index="${index}">
    <legend>${formEscape(line.description)}</legend>
    <p class="wide muted">${formEscape(serviceLineTypes[line.type])} · ${numberFormat.format(line.quantity)}${line.equipment ? ' · ' + formEscape(line.equipment) : ''}</p>
    ${orderSelect('material_status','Estado de Almacén',line.warehouse_status ?? 'pending',Object.entries(warehouseLabels))}
    ${fieldText('material_warehouse_by','Quién confirmó desde Almacén',line.warehouse_by)}
    ${fieldText('material_missing','Detalle de faltantes',line.missing_note,350)}
    ${fieldText('material_received','Recibió (técnico)',line.received_by)}
    ${fieldText('material_returned','Devolución recibida por',line.returned_by)}
  </fieldset>` : '').join('');
}

export function readWarehouseEditor(form) {
  return [...form.querySelectorAll('[data-material-index]')].map(line => ({
    index:Number(line.dataset.materialIndex), status:inputValue(line,'material_status'),
    warehouse_by:inputValue(line,'material_warehouse_by'),missing_note:inputValue(line,'material_missing'),
    received_by:inputValue(line,'material_received'),returned_by:inputValue(line,'material_returned'),
  }));
}
