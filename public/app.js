const page = document.querySelector('#page');
const nav = document.querySelector('#nav');
const account = document.querySelector('#account');
let activePerson;
const path = location.pathname;
const id = /^\/casos\/(\d+)$/.exec(path)?.[1];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method,
    ...(data ? { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', 'X-Aercom-Person': String(activePerson?.id ?? '') } } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

function formData(form) {
  return Object.fromEntries(new FormData(form));
}

function bindForm(form, save) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const error = form.querySelector('.error');
    error.textContent = '';
    const buttons = [...form.querySelectorAll('button[type=submit]')];
    buttons.forEach(button => { button.disabled = true; });
    try { await save(formData(form)); }
    catch (failure) { error.textContent = failure.message; }
    finally { buttons.forEach(button => { button.disabled = false; }); }
  });
}

const submit = text => `<p class="error" role="alert"></p><div class="buttons"><button class="primary" type="submit">${text}</button></div>`;

async function choosePerson({ changing = false } = {}) {
  const people = await api('people');
  const picker = document.createElement('section');
  picker.className = 'panel picker';
  picker.innerHTML = `<h1>${changing ? 'Cambiar nombre' : 'Elegí tu nombre'}</h1>
    <p class="muted">${people.length ? 'El historial registra los cambios con el nombre que elijas.' :
      'La lista está vacía. Pedile a Sistemas que cargue los nombres del equipo.'}</p>
    <div class="person-list">${people.map(person => `<button type="button" data-person="${person.id}"
      ${person.id === activePerson?.id ? 'disabled' : ''}>${escapeHtml(person.name)}
      ${person.id === activePerson?.id ? '<small>Activo</small>' : '<span aria-hidden="true">→</span>'}</button>`).join('')}</div>
    <p class="error" role="alert"></p>
    ${changing ? '<div class="buttons picker-controls"><button type="button" data-cancel>Cancelar</button><button type="button" data-clear>Quitar selección</button></div>' : ''}`;
  function bind(button, route, data) {
    button.onclick = async () => {
      const enabled = [...picker.querySelectorAll('button:not(:disabled)')];
      enabled.forEach(control => { control.disabled = true; });
      try {
        await api(route, 'POST', data);
        location.reload();
      } catch (error) {
        picker.querySelector('.error').textContent = error.message;
        enabled.forEach(control => { control.disabled = false; });
      }
    };
  }
  for (const button of picker.querySelectorAll('[data-person]')) {
    bind(button, 'selection', { person_id: Number(button.dataset.person) });
  }
  if (changing) {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', 'Cambiar nombre');
    dialog.append(picker);
    picker.querySelector('[data-cancel]').onclick = () => dialog.close();
    bind(picker.querySelector('[data-clear]'), 'clear-selection', {});
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  } else {
    page.replaceChildren(picker);
  }
}

function heading(title, subtitle, button = '') {
  return `<div class="page-head"><div><h1>${title}</h1><p>${subtitle}</p></div>${button}</div>`;
}

const h = escapeHtml;
const formatter = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
const displayDate = date => date ? formatter.format(new Date(date)) : '—';
const selectOptions = (rows, value, label) => rows.map(row =>
  `<option value="${row.id}" ${row.id === Number(value) ? 'selected' : ''}>${h(label(row))}</option>`).join('');
const userOptions = (users, value) => selectOptions(users, value, row => row.name);
const clientOptions = (clients, value) => selectOptions(clients, value, row => `${row.name} · ${row.kind}`);

function poll(refresh, status) {
  let running = false;
  setInterval(async () => {
    if (running || document.hidden) return;
    running = true;
    try {
      await refresh();
      status.hidden = true;
    } catch (error) {
      status.textContent = error.status === 401
        ? 'La selección venció. Elegí tu nombre en otra pestaña para conservar tu edición.'
        : 'No se pudo actualizar. Reintentando…';
      status.hidden = false;
    } finally { running = false; }
  }, 2500);
}

const syncNotice = '<p id="sync-notice" class="notice" role="status" hidden></p>';

async function casesPage() {
  page.innerHTML = heading('Casos', 'Seguimiento de pedidos de Servicios', '<a class="button primary" href="/nuevo">+ Nuevo caso</a>') +
    syncNotice + '<section class="panel"><div class="toolbar"><label>Buscar casos<input type="search" id="search" placeholder="Asunto, cliente o número de caso"></label></div><div id="case-list" class="table-area"></div></section>';
  const search = page.querySelector('#search');
  const list = page.querySelector('#case-list');
  let cases = [];
  let snapshot;
  function render() {
    const query = search.value.trim().toLocaleLowerCase('es-AR');
    const rows = cases.filter(row => `#${row.id} ${row.subject} ${row.client} ${row.equipment}`.toLocaleLowerCase('es-AR').includes(query));
    list.innerHTML = rows.length ? `<table><thead><tr><th>Caso</th><th>Cliente</th><th>Tipo</th><th>Estado</th><th>Próxima acción</th><th>Desde</th></tr></thead>
      <tbody>${rows.map(row => `<tr><td><a href="/casos/${row.id}">${h(row.subject)}</a><br><small class="muted">#${row.id}</small></td>
      <td>${h(row.client)}</td><td><span class="badge">${h(row.kind)}</span></td>
      <td>${caseStatus(row)}</td><td>${row.next ? `<strong>${h(row.next.kind || 'Por definir')}</strong><br><small>${h(row.next.owner || 'Sin asignar')}</small>` : '—'}</td><td>${displayDate(row.next?.pending_since)}</td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${query ? 'No se encontraron casos.' : 'Todavía no hay casos.'}</p>`;
  }
  async function refresh() {
    const latest = await api('cases');
    const state = JSON.stringify(latest);
    if (state === snapshot) return;
    cases = latest;
    snapshot = state;
    render();
  }
  search.addEventListener('input', render);
  await refresh();
  poll(refresh, page.querySelector('#sync-notice'));
}

function caseInputs({ clients, users }, row = {}) {
  return `<label class="wide">Cliente<select name="client_id" required><option value="">Seleccionar cliente</option>${clientOptions(clients, row.client_id)}</select></label>
    <label class="wide">Asunto<input name="subject" required maxlength="180" value="${h(row.subject)}"></label>
    <label data-equipment hidden>Equipo registrado<select name="equipment_id"><option value="">Sin seleccionar</option></select></label>
    <label>Equipo (opcional)<input name="equipment" maxlength="160" value="${h(row.equipment_id ? '' : row.equipment)}"></label>
    <label>Responsable (opcional)<select name="owner_id"><option value="">Sin asignar</option>${userOptions(users, row.owner_id)}</select></label>`;
}

const equipmentLabel = row => [row.name, row.plant, row.reference].filter(Boolean).join(' · ');

function bindEquipment(form, choices, selected) {
  const client = form.elements.client_id;
  const equipment = form.elements.equipment_id;
  const manual = form.elements.equipment;
  function toggleManual() {
    manual.disabled = Boolean(equipment.value);
    manual.closest('label').hidden = manual.disabled;
  }
  function populate(value) {
    const rows = choices.equipment.filter(row => row.client_id === Number(client.value));
    equipment.innerHTML = '<option value="">Sin seleccionar</option>' + selectOptions(rows, value, equipmentLabel);
    equipment.closest('label').hidden = rows.length === 0;
    toggleManual();
  }
  client.addEventListener('change', () => populate(null));
  equipment.addEventListener('change', toggleManual);
  populate(selected);
}

async function newPage() {
  page.innerHTML = heading('Nuevo caso', 'Registrá un pedido de Servicios') +
    '<section class="panel narrow" id="new-case"></section>';
  const choices = await api('options');
  const params = new URLSearchParams(location.search);
  const client = choices.clients.find(row => row.id === Number(params.get('cliente')));
  const equipment = choices.equipment.find(row => row.client_id === client?.id && row.id === Number(params.get('equipo')));
  if (client) {
    const back = document.createElement('p');
    back.innerHTML = `<a href="/clientes/${client.id}">← Ficha de ${h(client.name)}</a>`;
    page.prepend(back);
  }
  const panel = page.querySelector('#new-case');
  panel.innerHTML = `<h2>Datos del caso</h2><form id="create-case" class="fields two">${caseInputs(choices, { client_id: client?.id })}
    <div class="wide">${submit('Crear caso')}</div></form>
    <details class="client-create"><summary>+ Dar de alta un cliente</summary>
    <form id="create-client" class="fields two"><label>Nombre del cliente<input name="name" required maxlength="160"></label>
    <label>Tipo de cliente<select name="kind"><option>Abonado</option><option>Tercero</option></select></label>
    <div class="wide">${submit('Guardar cliente')}</div></form></details>`;
  const form = panel.querySelector('#create-case');
  bindEquipment(form, choices, equipment?.id);
  bindForm(form, async data => {
    const row = await api('cases', 'POST', data);
    location.assign('/casos/' + row.id);
  });
  const clientForm = panel.querySelector('#create-client');
  bindForm(clientForm, async data => {
    const client = await api('clients', 'POST', data);
    const select = form.elements.client_id;
    select.add(new Option(client.name + ' · ' + client.kind, client.id));
    select.value = client.id;
    select.dispatchEvent(new Event('change'));
    clientForm.reset();
    clientForm.closest('details').open = false;
  });
}

function summary(row) {
  const items = [['Cliente', row.client], ['Tipo', row.kind], ['Responsable', row.owner || 'Sin asignar'],
    ['Equipo', [row.equipment, row.equipment_plant, row.equipment_reference].filter(Boolean).join(' · ') || 'Sin registrar'], ['Alta', displayDate(row.created_at)]];
  return `<dl class="summary">${items.map(([label, value]) => `<div><dt>${label}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>`;
}

const caseStatus = row => `<span class="badge ${row.closed_at ? '' : 'open'}">${row.closed_at ? 'Cerrado' : 'Abierto'}</span>`;
const plannedDate = date => date ? date.split('-').reverse().join('/') : '';

const quickActionDetails = {
  'Solicitar cotización': { owner: 'Responsable', note: 'Qué hay que cotizar', description: 'Asigná qué hay que cotizar.' },
  'Pedir servicio': { owner: 'Responsable de Coordinación', note: 'Qué servicio hay que hacer', description: 'Pasá el trabajo a Coordinación.' },
  'Agendar visita': { owner: 'Técnico', note: 'Indicaciones para el técnico (opcional)', description: 'Elegí fecha y técnico.' },
  'Solicitar facturación': { owner: 'Responsable de Administración', note: 'Qué hay que facturar', description: 'Enviá el pedido a Administración.' },
};

const serviceStyles = {
  'Control periódico': 'periodico',
  'Mantenimiento preventivo': 'preventivo',
  'Mantenimiento correctivo': 'correctivo',
  'Control de ingreso': 'ingreso',
};
const localDateKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2,'0'),
  String(date.getDate()).padStart(2,'0')].join('-');
function monday(date) {
  const copy = new Date(date);
  copy.setHours(12, 0, 0, 0);
  copy.setDate(copy.getDate() - (copy.getDay() + 6) % 7);
  return copy;
}
function offsetDay(date, offset) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + offset);
  return copy;
}
function visitFields(action = {}) {
  return `<label>Hora de inicio<input type="time" name="start_time" value="${h(action.start_time)}"></label>
    <label>Hora de fin<input type="time" name="end_time" value="${h(action.end_time)}"></label>
    <label>Servicio<select name="service"><option value="">Elegir</option>${Object.keys(serviceStyles).map(name =>
      `<option ${name === action.service ? 'selected' : ''}>${h(name)}</option>`).join('')}</select></label>
    <label>Turno<input name="shift" maxlength="12" value="${h(action.shift)}"></label>
    <label class="wide">Ubicación<input name="visit_location" maxlength="180" value="${h(action.visit_location)}"></label>`;
}

function actionInputs(choices, action, kind = action?.kind) {
  const quick = quickActionDetails[kind];
  const visit = kind === 'Agendar visita';
  const states = choices.actionStatuses.filter(status => !quick || status !== 'Completada');
  return `<label>${quick?.owner ?? 'Responsable'}<select name="owner_id" required><option value="">Seleccionar</option>${userOptions(choices.users, action?.owner_id)}</select></label>
    <label>${visit ? 'Fecha de visita' : 'Fecha prevista (opcional)'}<input type="date" name="due_date" ${visit ? 'required' : ''} value="${h(action?.due_date)}"></label>
    ${visit ? visitFields(action || {}) : ''}
    <label class="wide">${quick?.note ?? 'Detalle'}<textarea name="note" rows="3" maxlength="3000" ${quick && !visit ? 'required' : ''}>${h(action?.note)}</textarea></label>
    ${action ? `<label>Estado<select name="status">${states.map(status => `<option ${status === action.status ? 'selected' : ''}>${status}</option>`).join('')}</select></label>` : ''}`;
}

function actionCard(action, choices, closed) {
  const complete = action.status === 'Completada';
  const visit = action.kind === 'Agendar visita';
  const done = visit ? 'Realizado' : 'Listo';
  const canComplete = !closed && !complete && (!visit || action.owner_id === activePerson.id);
  const completion = canComplete && (visit
    ? `<details><summary>Marcar realizado</summary><form class="fields" data-complete data-action="${action.id}" data-version="${action.version}">
      <label>Observación si quedó algo pendiente<textarea name="observation" rows="3" maxlength="3000"></textarea></label>
      ${submit('Registrar como realizado')}</form></details>`
    : `<form class="complete-inline" data-complete data-action="${action.id}" data-version="${action.version}">
      ${submit('Marcar listo')}</form>`);
  return `<article class="action${location.hash === `#accion-${action.id}` ? ' action-target' : ''}" id="accion-${action.id}" data-card="${action.id}">
    <div class="action-view"><div class="section-head">
    <h3>${h(action.kind)}</h3><span class="badge ${complete || action.status === 'En curso' ? 'open' : ''}">${complete ? '✓ ' + done : h(action.status)}</span></div>
    <div class="action-meta">${h(action.owner)}${action.due_date ? ' · ' + (visit ? 'Visita ' : 'Prevista ') + plannedDate(action.due_date) : ''}
    ${visit && action.start_time ? ' · ' + h(visitRange(action)) : ''}
    ${visit && action.visit_location ? ' · ' + h(action.visit_location) : ''}
    ${complete ? '' : ' · Desde ' + displayDate(action.pending_since)}</div>
    ${complete && action.completed_at ? `<p class="done-meta">${h(action.completed_by)} · ${displayDate(action.completed_at)}</p>` : ''}
    ${action.note ? `<p data-action-note>${h(action.note)}</p>` : ''}
    ${action.observation ? `<p><strong>Observación</strong> ${h(action.observation)}</p>` : ''}</div>
    ${completion || ''}
    ${closed || complete ? '' : `<details><summary>Editar acción</summary><form class="fields two" data-action="${action.id}" data-version="${action.version}">${actionInputs(choices, action)}
      <div class="wide">${submit('Guardar acción')}</div></form></details>`}</article>`;
}

function quickActionPanel(choices, closed) {
  if (closed) return '';
  return `<div class="quick-actions">${choices.quickActions.map(kind =>
    `<button type="button" data-quick="${h(kind)}"><strong>${h(kind)}</strong><small>${quickActionDetails[kind].description}</small></button>`).join('')}</div>
    <details class="quick-editor" hidden><summary></summary><form class="fields two" id="new-action"></form></details>`;
}

function historyEntries(history) {
  return `<ol class="timeline">${history.map(entry => `<li>
    <strong>${h(entry.author)}</strong> <small>${displayDate(entry.timestamp)}</small>
    <div>${h(entry.description)}</div></li>`).join('')}</ol>`;
}

async function detailPage() {
  page.innerHTML = '<p><a href="/">← Casos</a></p>' + syncNotice + '<div id="detail"></div>';
  const region = page.querySelector('#detail');
  let choices = await api('options');
  const route = 'cases/' + id;
  let snapshot;
  let requested = 0;
  let applied = 0;

  function markup(row) {
    const next = row.closed_at ? `<p>Cerrado el ${displayDate(row.closed_at)}</p>`
      : row.next ? `<h3>${h(row.next.kind || 'Por definir')}</h3><p>${h(row.next.owner || 'Sin asignar')}<br>
      <span class="muted">Desde ${displayDate(row.next.pending_since)}</span></p>`
      : '<p>No quedan acciones pendientes.</p>';
    return `<div id="detail-heading">${heading(h(row.subject), 'Caso #' + row.id, caseStatus(row))}</div>
      <section class="panel"><div id="case-summary">${summary(row)}</div><div id="case-editor">
      ${row.closed_at ? '' : `<details class="client-create"><summary>Editar datos del caso</summary>
        <form id="edit-case" data-version="${row.version}" class="fields two">${caseInputs(choices, row)}<div class="wide">${submit('Guardar datos')}</div></form></details>`}</div></section>
      <div class="details"><section class="panel"><h2>Qué necesitás hacer</h2><div id="action-editor">
      ${quickActionPanel(choices, row.closed_at)}</div>
      <div id="actions">${row.actions.length ? row.actions.map(action => actionCard(action, choices, row.closed_at)).join('') : '<p class="muted">Todavía no hay acciones.</p>'}</div>
      </section><aside><section class="panel next-panel"><h2>Próxima acción</h2><div id="next">${next}</div></section>
      <section class="panel"><h2>Historial</h2><div id="history">${historyEntries(row.history)}</div></section></aside></div>`;
  }

  function bindEditors(container, row) {
    const editor = container.querySelector('.quick-editor');
    if (editor) {
      const form = editor.querySelector('form');
      for (const button of container.querySelectorAll('[data-quick]')) {
        button.onclick = () => {
          const kind = button.dataset.quick;
          if (editor.open && form.dataset.kind === kind) return;
          if (editor.open && [...new FormData(form).values()].some(Boolean) &&
              !window.confirm('¿Cambiar de acción y descartar lo ingresado?')) return;
          form.dataset.kind = kind;
          editor.querySelector('summary').textContent = kind;
          form.innerHTML = actionInputs(choices, null, kind) + `<div class="wide">${submit('Guardar acción')}</div>`;
          editor.hidden = false;
          editor.open = true;
          form.elements.owner_id.focus();
        };
      }
      bindForm(form, async data => {
        await api(route + '/actions', 'POST', { ...data, kind: form.dataset.kind, status: 'Pendiente' });
        editor.open = false;
        await refresh(true);
      });
    }
    for (const form of container.querySelectorAll('form:not(#new-action)')) {
      if (form.id === 'edit-case') bindEquipment(form, choices, row.equipment_id);
      const target = form.id === 'edit-case' ? route : route + '/actions/' + form.dataset.action;
      const details = form.closest('details');
      bindForm(form, async data => {
        await api(target, 'PUT', { ...data, version: Number(form.dataset.version), complete: 'complete' in form.dataset });
        if (details) details.open = false;
        await refresh(true);
      });
      details?.addEventListener('toggle', () => {
        if (!details.open && details.isConnected) refresh(true).catch(() => {});
      });
    }
  }

  function render(row) {
    const next = document.createElement('div');
    next.innerHTML = markup(row);
    bindEditors(next, row);
    if (!region.querySelector('details[open]')) {
      region.replaceChildren(...next.childNodes);
      return;
    }
    for (const selector of ['#detail-heading', '#case-summary', '#next', '#history', '#case-editor', '#action-editor']) {
      const current = region.querySelector(selector);
      if (!current.querySelector('details[open]')) current.replaceWith(next.querySelector(selector));
    }
    const actions = region.querySelector('#actions');
    const cards = next.querySelectorAll('[data-card]');
    if (cards.length) actions.querySelector(':scope > p')?.remove();
    for (const card of cards) {
      const current = actions.querySelector(`[data-card="${card.dataset.card}"]`);
      if (!current) actions.append(card);
      else if (!current.querySelector('details[open]')) current.replaceWith(card);
      else current.querySelector('.action-view').replaceWith(card.querySelector('.action-view'));
    }
  }

  async function refresh(force = false) {
    const sequence = ++requested;
    const [row, options] = await Promise.all([api(route), api('options')]);
    if (sequence < applied) return;
    applied = sequence;
    const state = JSON.stringify([row, options]);
    if (!force && state === snapshot) return;
    snapshot = state;
    choices = options;
    render(row);
  }
  await refresh();
  const serviceRequest = new URLSearchParams(location.search).get('pedido');
  if (serviceRequest && /^\d+$/.test(serviceRequest)) {
    const request = region.querySelector('#accion-' + serviceRequest);
    if (request?.querySelector('h3')?.textContent === 'Pedir servicio') {
      const schedule = region.querySelector('[data-quick="Agendar visita"]');
      schedule?.click();
      const note = region.querySelector('#new-action textarea[name="note"]');
      if (note) note.value = request.querySelector('[data-action-note]')?.textContent || '';
    }
  }
  if (!serviceRequest && /^#accion-\d+$/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  poll(refresh, page.querySelector('#sync-notice'));
}

const queues = {
  'Técnica · Cotizaciones': 'Solicitar cotización',
  'Coordinación · Pedidos de servicio': 'Pedir servicio',
  'Coordinación · Visitas': 'Agendar visita',
  'Administración · Facturación': 'Solicitar facturación',
};

const queueViews = {
  '/cotizaciones': { title: 'Solicitudes de cotización', kind: 'Solicitar cotización', description: 'Pedidos de presupuesto pendientes de preparar.' },
  '/pedidos': { title: 'Pedidos de servicio', kind: 'Pedir servicio', description: 'Trabajos pendientes de coordinar.' },
  '/facturacion': { title: 'Solicitudes de facturación', kind: 'Solicitar facturación', description: 'Pedidos pendientes de gestionar en Administración.' },
};

async function pendingPage(mode = 'personal', view) {
  const visits = mode === 'visits';
  const team = mode === 'team';
  const title = team ? (view?.title ?? 'Pendientes por puesto') : visits ? 'Mis visitas' : 'Mis pendientes';
  page.innerHTML = heading(title, team ? (view?.description ?? 'Elegí un puesto para ver sus acciones abiertas') : 'A cargo de ' + h(activePerson.name)) +
    syncNotice + `<section class="panel">
      ${team && !view ? `<div class="toolbar"><label>Puesto<select id="queue-kind">${Object.entries(queues).map(([label, kind]) =>
        `<option value="${h(kind)}">${h(label)}</option>`).join('')}</select></label></div>` : ''}
      <div class="table-area" id="pending-list"></div></section>`;
  const list = page.querySelector('#pending-list');
  const queue = page.querySelector('#queue-kind');
  let snapshot;
  let request = 0;
  async function refresh() {
    const current = ++request;
    const endpoint = team ? 'queue?kind=' + encodeURIComponent(view?.kind ?? queue.value) : visits ? 'my-visits' : 'my-pending';
    const rows = await api(endpoint);
    const state = JSON.stringify(rows);
    if (current !== request || state === snapshot) return;
    snapshot = state;
    list.innerHTML = rows.length ? `<table><thead><tr><th>Caso</th><th>Cliente</th><th>Acción</th>
      ${team ? '<th>Responsable</th>' : ''}<th>Estado</th><th>Desde</th><th>${visits ? 'Fecha de visita' : 'Fecha prevista'}</th>${view?.kind === 'Pedir servicio' ? '<th>Acción rápida</th>' : ''}</tr></thead><tbody>
      ${rows.map(row => `<tr><td><a href="/casos/${row.case_id}${row.action_id ? '#accion-' + row.action_id : ''}">${h(row.subject)}</a><br>
      <small class="muted">#${row.case_id}</small></td><td>${h(row.client)}${row.equipment ? `<br><small>${h(row.equipment)}</small>` : ''}</td>
      <td>${h(row.kind)}${row.note ? `<br><small>${h(row.note)}</small>` : ''}</td>${team ? `<td>${h(row.owner)}</td>` : ''}
      <td><span class="badge ${row.status === 'En curso' ? 'open' : ''}">${h(row.status)}</span></td>
      <td>${displayDate(row.pending_since)}</td><td>${plannedDate(row.due_date) || '—'}</td>${view?.kind === 'Pedir servicio'
        ? `<td><a href="/casos/${row.case_id}?pedido=${row.action_id}">Agendar visita</a></td>` : ''}</tr>`).join('')}</tbody></table>`
      : '<p class="muted">No hay pendientes en este listado.</p>';
  }
  const notice = page.querySelector('#sync-notice');
  queue?.addEventListener('change', () => {
    refresh().catch(error => { notice.textContent = error.message; notice.hidden = false; });
  });
  await refresh();
  poll(refresh, notice);
}

async function clientsPage(kind) {
  const title = kind === 'Abonado' ? 'Abonados' : 'Terceros';
  page.innerHTML = heading(title, 'Clientes de Servicios') +
    `<section class="panel"><div class="toolbar"><label>Buscar cliente<input type="search" placeholder="Nombre del cliente"></label></div>
    <div class="table-area" id="client-list"></div>
    <details class="client-create"><summary>+ Dar de alta un cliente</summary>
    <form class="fields"><label>Nombre del cliente<input name="name" required maxlength="160"></label>${submit('Guardar cliente')}</form>
    </details></section>`;
  const search = page.querySelector('input[type=search]');
  const list = page.querySelector('#client-list');
  const clients = (await api('clients')).filter(client => client.kind === kind);
  function render() {
    const query = search.value.trim().toLocaleLowerCase('es-AR');
    const matches = clients.filter(client => client.name.toLocaleLowerCase('es-AR').includes(query));
    list.innerHTML = matches.length
      ? `<table><thead><tr><th>Cliente</th><th>Ficha</th></tr></thead><tbody>
        ${matches.map(client => `<tr><td>${h(client.name)}</td><td><a href="/clientes/${client.id}">Ver ficha<span class="sr-only"> de ${h(client.name)}</span></a></td></tr>`).join('')}
        </tbody></table>`
      : `<p class="muted">${query ? 'No se encontraron clientes.' : 'Todavía no hay clientes en este listado.'}</p>`;
  }
  search.addEventListener('input', render);
  render();
  bindForm(page.querySelector('form'), async data => {
    const client = await api('clients', 'POST', { ...data, kind });
    location.assign('/clientes/' + client.id);
  });
}

function recordPanel(title, kind, rows, fields, extra = '') {
  return `<section class="panel" id="record-${kind}"><h2>${title}</h2>${extra}
    <div class="record-rows">${rows}</div>${fields ? `<details class="client-create"><summary>+ Agregar registro</summary>
    <form class="fields" data-record="${kind}">${fields}${submit('Guardar')}</form></details>` : ''}</section>`;
}

const recordRows = (rows, render, empty) => rows.length
  ? `<ul class="record-list">${rows.map(row => `<li>${render(row)}</li>`).join('')}</ul>`
  : `<p class="muted">${empty}</p>`;

async function clientPage(clientId) {
  let period = '';
  async function render() {
    const row = await api('clients/' + clientId);
    const subscriber = row.kind === 'Abonado';
    const create = '/nuevo?cliente=' + row.id;
    const list = subscriber ? '/abonados' : '/terceros';
    page.innerHTML = `<p><a href="${list}">← ${subscriber ? 'Abonados' : 'Terceros'}</a></p>` +
      heading(h(row.name), row.kind, `<a class="button primary" href="${create}">+ Nuevo caso</a>`);
    if (subscriber) {
      const periods = [...new Set(row.billing.map(item => item.period))];
      const periodLabel = value => value.split('-').reverse().join('/');
      const filter = `<label>Período<select id="billing-period"><option value="">Todos los períodos</option>
        ${periods.map(value => `<option value="${h(value)}" ${period === value ? 'selected' : ''}>${periodLabel(value)}</option>`).join('')}</select></label>`;
      const billingRows = () => recordRows(row.billing.filter(item => !period || item.period === period),
        item => `<strong>${periodLabel(item.period)}</strong><span class="muted">${h(item.reference)}</span>`,
        'Todavía no hay facturas para este período.');
      page.insertAdjacentHTML('beforeend', `<div class="client-grid">
        ${recordPanel('Plantas', 'plants', recordRows(row.plants, item =>
          `<strong>${h(item.name)}</strong><span class="muted">${h(item.address)}</span>`, 'Todavía no hay plantas.'),
          '<label>Nombre de la planta<input name="name" maxlength="120" required></label><label>Dirección<input name="address" maxlength="240"></label>')}
        ${recordPanel('Equipos', 'equipment', recordRows(row.equipment, item =>
          `<div><strong>${h(item.name)}</strong><span class="muted">${h([item.plant, item.reference].filter(Boolean).join(' · '))}</span></div>
          <a href="${create}&amp;equipo=${item.id}">Abrir caso</a>`, 'Todavía no hay equipos.'),
          row.plants.length ? `<label>Planta<select name="plant_id" required><option value="">Seleccionar planta</option>
          ${selectOptions(row.plants, null, item => item.name)}</select></label>
          <label>Nombre del equipo<input name="name" maxlength="160" required></label>
          <label>Referencia<input name="reference" maxlength="120"></label>` : '',
          row.plants.length ? '' : '<p class="muted">Agregá una planta para registrar equipos.</p>')}
        ${recordPanel('Contratos', 'contracts', recordRows(row.contracts, item =>
          `<strong>${h(item.reference)}</strong><span class="muted">${h(item.description)}</span>`, 'Todavía no hay contratos.'),
          '<label>Referencia de contrato<input name="reference" maxlength="120" required></label><label>Descripción<textarea name="description" maxlength="1000" rows="2"></textarea></label>')}
        ${recordPanel('Facturación mensual', 'billing', billingRows(),
          '<label>Período<input type="month" name="period" required></label><label>Referencia de factura<input name="reference" maxlength="120" required></label>', filter)}
      </div>`);
      page.querySelector('#billing-period').onchange = event => {
        period = event.target.value;
        page.querySelector('#record-billing .record-rows').innerHTML = billingRows();
      };
      for (const form of page.querySelectorAll('[data-record]')) {
        bindForm(form, async data => {
          await api('clients/' + row.id + '/' + form.dataset.record, 'POST', data);
          if (form.dataset.record === 'billing') period = data.period;
          await render();
        });
      }
    }
    page.insertAdjacentHTML('beforeend', `<section class="panel"><h2>Casos del cliente</h2>${recordRows(row.cases,
      item => `<a href="/casos/${item.id}">${h(item.subject)}</a>${caseStatus(item)}`, 'Todavía no hay casos para este cliente.')}</section>`);
  }
  await render();
}

const agendaDate = new Intl.DateTimeFormat('es-AR', {day:'numeric', month:'short'});
const agendaDay = new Intl.DateTimeFormat('es-AR', {weekday:'short'});
const workNumber = visit => '#' + visit.case_id + '-' + visit.id;
const visitHref = visit => '/casos/' + visit.case_id + '#accion-' + visit.id;
const visitRange = visit => visit.start_time ? visit.start_time + '–' + visit.end_time : 'Sin horario';
function visitHours(visit) {
  if (!visit.start_time || !visit.end_time) return '—';
  const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return ((minutes(visit.end_time) - minutes(visit.start_time)) / 60).toLocaleString('es-AR');
}

function agendaGrid(days, technicians, rows) {
  const today = localDateKey(new Date());
  return `<table class="agenda-grid" aria-label="Agenda semanal">
    <thead><tr><th class="day-col" scope="col">Día</th>${technicians.map(person =>
      `<th scope="col">${h(person.name)}</th>`).join('')}</tr></thead>
    <tbody>${days.map(day => {
      const date = localDateKey(day);
      const label = agendaDay.format(day) + ' ' + agendaDate.format(day);
      return `<tr><th scope="row" class="day-col ${today === date ? 'today' : ''}">
        <strong>${day.getDate()}</strong>${h(agendaDay.format(day))} · ${h(new Intl.DateTimeFormat('es-AR',{month:'short'}).format(day))}</th>
        ${technicians.map(person => `<td><div class="agenda-slot">
          ${rows.filter(visit => visit.due_date === date && visit.owner_id === person.id).map(visit =>
            `<a class="agenda-card ${serviceStyles[visit.service] ?? ''} ${visit.status === 'Completada' ? 'is-done' : ''}" href="${visitHref(visit)}">
              <strong>${visit.status === 'Completada' ? '✓ ' : ''}${workNumber(visit)} · ${h(visit.client)}</strong>
              <small>${h(visitRange(visit))} · ${h(visit.service || visit.subject)}</small></a>`).join('')}
          <button class="agenda-add" type="button" data-date="${date}" data-technician="${person.id}"
            aria-label="Agendar visita el ${h(label)} para ${h(person.name)}">+ Agendar</button>
          </div></td>`).join('')}</tr>`;
    }).join('')}</tbody></table>`;
}

function agendaList(rows) {
  if (!rows.length) return '<p class="muted">No hay visitas en esta semana.</p>';
  return `<table aria-label="Detalle de visitas"><thead><tr><th>Trabajo N.º</th><th>Técnico</th><th>Fecha</th><th>Turno</th>
    <th>Inicio</th><th>Fin</th><th>Hs.</th><th>Cliente</th><th>Ubicación</th><th>Equipo</th><th>Servicio</th><th>Estado</th></tr></thead>
    <tbody>${rows.map(visit => `<tr><td><a href="${visitHref(visit)}">${workNumber(visit)}</a></td>
      <td>${h(visit.owner)}</td><td>${plannedDate(visit.due_date)}</td><td>${h(visit.shift || '—')}</td>
      <td>${h(visit.start_time || '—')}</td><td>${h(visit.end_time || '—')}</td><td>${visitHours(visit)}</td>
      <td>${h(visit.client)}</td><td>${h(visit.visit_location || visit.equipment_plant || '—')}</td><td>${h(visit.equipment || '—')}</td>
      <td>${h(visit.service || visit.subject)}</td><td>${visit.status === 'Completada' ? '✓ Realizado' : h(visit.status)}</td></tr>`).join('')}</tbody></table>`;
}

async function agendaPage() {
  const [choices, cases] = await Promise.all([api('options'), api('cases')]);
  let week = monday(new Date());
  let mode = 'grid';
  let visits = [];
  let request = 0;
  let snapshot;
  page.innerHTML = heading('Agenda operativa', 'Servicios programados por día y técnico') + syncNotice +
    `<div class="agenda-legend" aria-label="Tipos de servicio">${Object.entries(serviceStyles).map(([label, key]) =>
      `<span class="badge ${key}">${h(label)}</span>`).join('')}</div>
    <section class="panel"><div class="agenda-controls">
      <div class="agenda-nav"><button type="button" data-week="-1" aria-label="Semana anterior">‹</button>
        <button type="button" data-week="0">Esta semana</button>
        <button type="button" data-week="1" aria-label="Semana siguiente">›</button><strong id="agenda-period"></strong></div>
      <div class="agenda-tabs"><button type="button" data-view="grid" aria-pressed="true">Grilla</button>
        <button type="button" data-view="list" aria-pressed="false">Listado</button></div>
      <label>Columnas<select id="agenda-person"><option value="">Todos</option>
        ${userOptions(choices.users)}</select></label>
    </div><div id="agenda-content" class="table-area agenda-board" tabindex="0" aria-label="Visitas de la semana"></div></section>
    <dialog id="agenda-dialog" aria-labelledby="agenda-dialog-title"></dialog>`;
  const content = page.querySelector('#agenda-content');

  const filter = page.querySelector('#agenda-person');
  const notice = page.querySelector('#sync-notice');
  async function refresh() {
    const sequence = ++request;
    const date = localDateKey(week);
    const rows = await api('agenda?week=' + encodeURIComponent(date));
    if (sequence !== request) return;
    const state = JSON.stringify([date, rows]);
    if (state === snapshot) return;
    snapshot = state;
    visits = rows;
    render();
  }
  function report(error) {
    notice.textContent = error.message;
    notice.hidden = false;
  }
  filter.addEventListener('change', render);

  function render() {
    const days = Array.from({length:7}, (_, index) => offsetDay(week, index));
    const lastDay = days.at(-1);
    const first = localDateKey(week);
    const last = localDateKey(lastDay);
    const rows = visits.filter(visit => visit.due_date >= first && visit.due_date <= last && (!filter.value || visit.owner_id === Number(filter.value)))
      .sort((a,b) => a.due_date.localeCompare(b.due_date) || (a.start_time || '99').localeCompare(b.start_time || '99'));
    page.querySelector('#agenda-period').textContent = agendaDate.format(week) + ' – ' + agendaDate.format(lastDay);
    const technicians = choices.users.filter(person => !filter.value || person.id === Number(filter.value));
    content.innerHTML = mode === 'grid' ? agendaGrid(days, technicians, rows) : agendaList(rows);
  }

  page.querySelectorAll('[data-week]').forEach(button => button.onclick = () => {
    const step = Number(button.dataset.week);
    week = step ? offsetDay(week, step * 7) : monday(new Date());
    refresh().catch(report);
  });
  page.querySelectorAll('[data-view]').forEach(button => button.onclick = () => {
    mode = button.dataset.view;
    page.querySelectorAll('[data-view]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    render();
  });
  content.addEventListener('click', event => {
    const button = event.target.closest('[data-technician]');
    if (!button) return;
    const dialog = page.querySelector('#agenda-dialog');
    const person = choices.users.find(user => user.id === Number(button.dataset.technician));
    const date = button.dataset.date;
    const available = cases.filter(row => !row.closed_at);
    dialog.innerHTML = `<h2 id="agenda-dialog-title">Agendar visita</h2><p>${h(person.name)} · ${plannedDate(date)}</p>
      <form class="fields two">
        <label class="wide">Caso vinculado<select name="case_id" required><option value="">Seleccionar caso</option>
          ${selectOptions(available, null, row => row.subject + ' · ' + row.client)}</select></label>
        ${visitFields()}
        <label class="wide">Indicaciones para el técnico<textarea name="note" rows="2" maxlength="3000"></textarea></label>
        <div class="wide buttons"><p class="error" role="alert"></p><button type="submit" class="primary">Guardar visita</button>
          <button type="button" data-cancel>Cancelar</button></div>
      </form>`;
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    bindForm(dialog.querySelector('form'), async data => {
      await api('cases/' + data.case_id + '/actions', 'POST', {
        ...data, owner_id:person.id, due_date:date, kind:'Agendar visita', status:'Pendiente',
      });
      dialog.close();
      await refresh().catch(report);
    });
    dialog.showModal();
  });
  await refresh();
  poll(refresh, notice);
}

async function start() {
  try { activePerson = await api('me'); }
  catch (error) {
    if (error.status === 401) return choosePerson();
    throw error;
  }
  nav.hidden = account.hidden = false;
  const menu = document.querySelector('.menu-toggle');
  menu.hidden = false;
  menu.addEventListener('click', () => {
    menu.setAttribute('aria-expanded', String(nav.toggleAttribute('data-expanded')));
  });
  document.querySelector('#identity').textContent = activePerson.name;
  nav.querySelector(`a[href="${path}"]`)?.setAttribute('aria-current', 'page');
  const change = document.querySelector('#change-person');
  change.onclick = async () => {
    change.disabled = true;
    try { await choosePerson({ changing: true }); }
    catch (error) { document.querySelector('#identity-error').textContent = error.message; }
    finally { change.disabled = false; }
  };
  if (path === '/nuevo') await newPage();
  else if (id) await detailPage();
  else if (path === '/mis-pendientes') await pendingPage();
  else if (path === '/agenda') await agendaPage();
  else if (queueViews[path]) await pendingPage('team', queueViews[path]);
  else if (path === '/puestos') await pendingPage('team');
  else if (path === '/mis-visitas') await pendingPage('visits');
  else if (path === '/abonados' || path === '/terceros') await clientsPage(path === '/abonados' ? 'Abonado' : 'Tercero');
  else if (/^\/clientes\/\d+$/.test(path)) await clientPage(path.split('/').at(-1));
  else await casesPage();
}

start().catch(error => {
  const status = document.createElement('p');
  status.className = 'error';
  status.textContent = error.message;
  page.prepend(status);
});
