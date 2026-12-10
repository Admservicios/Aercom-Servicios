import { workProfiles, orderedWorkViews, billingLabels, quoteStages, serviceLineTypes, serviceOrderLabels, warehouseStatus, warehouseLabels, materialLine, findCaseMatches } from './workflow-model.js';
import { budgetWorkbook, serviceOrderWorkbook, workflowFilename } from './workbook-exports.js';
import { computationFields, readComputation, bindComputationFields, serviceOrderFields, bindServiceOrderFields, orderFormPayload, warehouseEditorFields, readWarehouseEditor } from './workflow-forms.js';
import { casePdf } from './case-pdf.js';

const page = document.querySelector('#page');
const nav = document.querySelector('#nav');
const account = document.querySelector('#account');
let activePerson;
let casePageDrafts;
const pageLocation = location;
const path = pageLocation.pathname;
const id = /^\/casos\/(\d+)$/.exec(path)?.[1];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method,
    ...(data ? { body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', 'X-Aercom-Person': String(activePerson?.id ?? '') } } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { ...result, status: response.status });
  return result;
}

function formData(form) {
  return Object.fromEntries(new FormData(form));
}

function caseDrafts() {
  const initial = new Map();
  const state = form => JSON.stringify([
    [...new FormData(form)],
    [...form.elements].filter(control => control.validity?.badInput).map(control => control.name),
    [...form.querySelectorAll('input[type=file]')].map(input =>
      [...input.files].map(({name, size, type, lastModified}) => [name, size, type, lastModified])),
  ]);
  const dirty = form => initial.has(form) && initial.get(form) !== state(form);
  function beforeUnload(event) {
    if (![...initial.keys()].some(dirty)) return;
    event.preventDefault();
    event.returnValue = '';
  }
  function update() {
    const changed = [...initial.keys()].some(dirty);
    if (changed) window.addEventListener('beforeunload', beforeUnload);
    else window.removeEventListener('beforeunload', beforeUnload);
  }
  function end(form) {
    if (form && initial.delete(form)) {
      form.removeEventListener('input', update);
      form.removeEventListener('change', update);
      update();
    }
  }
  return {
    start(form) {
      if (!form || initial.has(form)) return;
      initial.set(form, state(form));
      form.addEventListener('input', update);
      form.addEventListener('change', update);
    },
    end,
    dirty,
    prune() { for (const form of initial.keys()) if (!form.isConnected) end(form); },
    allow(form) {
      const changed = form ? dirty(form) : [...initial.keys()].some(dirty);
      return !changed || window.confirm('Tenés cambios sin guardar. ¿Querés descartarlos?');
    },
    release() { for (const form of initial.keys()) end(form); },
  };
}

function bindForm(form, save) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.hasAttribute('aria-busy')) return;
    const error = form.querySelector('.error');
    error.textContent = '';
    const buttons = [...form.querySelectorAll('button[type=submit]')];
    form.setAttribute('aria-busy', 'true');
    buttons.forEach(button => { button.disabled = true; });
    try { await save(formData(form)); }
    catch (failure) { error.textContent = failure.message; }
    finally {
      form.removeAttribute('aria-busy');
      buttons.forEach(button => { button.disabled = button.dataset.unavailable === 'true'; });
    }
  });
}

const submit = (text, secondary = '') =>
  `<p class="error" role="alert"></p><div class="buttons">${secondary}<button class="primary" type="submit">${text}</button></div>`;

const isDemo = false;
const icon = name => `<svg class="icon" aria-hidden="true"><use href="/icons.svg#icon-${name}"></use></svg>`;

function renderAuthShell() {
  document.body.classList.add('auth-page');
  page.innerHTML = `<div class="auth-layout">
    <div class="auth-hero">
      <a class="auth-wordmark" href="/"><img class="brand-logo" src="/aercom-logo.png" width="138" height="52" alt="Aercom"> <span>Servicios</span></a>
      <div class="auth-hero-copy"><p>Coordinación de<br> servicios</p><span>Casos, visitas y seguimiento del equipo.</span></div>
    </div>
    <section class="auth-panel" aria-labelledby="auth-title"></section>
  </div>`;
  return page.querySelector('.auth-panel');
}

function signInPage() {
  const panel = renderAuthShell();
  panel.innerHTML = `<p class="auth-eyebrow">Acceso interno</p>
    <h1 id="auth-title">Ingresá a tu cuenta</h1>
    <p class="auth-description">Usá el usuario asignado por Sistemas.</p>
    <form class="fields auth-form">
      <label>Usuario<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40" required autofocus></label>
      <label>Contraseña<input name="password" type="password" autocomplete="current-password" maxlength="128" required></label>
      ${submit('Ingresar')}
    </form>
    <p class="auth-help">Si necesitás recuperar el acceso, contactá a Sistemas.</p>`;
  bindForm(panel.querySelector('form'), async data => {
    const profile = await api('login', 'POST', data);
    if (path === '/' && !profile.must_change) openProfileHome('/inicio');
    else location.reload();
  });
}

async function logout() {
  if (casePageDrafts && !casePageDrafts.allow()) return;
  await api(isDemo ? 'clear-selection' : 'logout', 'POST', {});
  casePageDrafts?.release();
  location.reload();
}

function passwordPage() {
  const panel = renderAuthShell();
  panel.innerHTML = `<p class="auth-eyebrow">Seguridad de la cuenta</p>
    <h1 id="auth-title">Cambiar contraseña</h1>
    <p class="auth-description">${activePerson.must_change ? 'Elegí una contraseña propia para continuar.' : 'Elegí una nueva contraseña para tu cuenta.'}</p>
    <form class="fields auth-form"><label>Contraseña actual<input name="current" type="password" autocomplete="current-password" maxlength="128" required></label>
    <label>Contraseña nueva (mínimo 15 caracteres)<input name="password" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></label>
    <label>Confirmá la contraseña nueva<input name="confirmation" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></label>
    ${submit('Guardar contraseña')}<button type="button" id="password-exit">Cerrar sesión</button></form>
    <p class="error auth-exit-error" id="password-exit-error" role="alert"></p>`;
  page.querySelector('#password-exit').onclick = () => logout().catch(error => {
    page.querySelector('#password-exit-error').textContent = error.message;
  });
  bindForm(page.querySelector('form'), async ({current,password,confirmation}) => {
    if (password !== confirmation) throw new Error('Las contraseñas nuevas deben coincidir.');
    await api('password', 'POST', {current,password});
    if (path === '/mi-cuenta' || path === '/' || path === '/inicio') openProfileHome('/inicio');
    else location.reload();
  });
}

async function choosePerson({ changing = false } = {}) {
  const people = await api('people');
  const picker = document.createElement('section');
  picker.className = 'panel picker';
  picker.innerHTML = `${changing ? '' : '<p class="auth-eyebrow">Demo</p>'}
    <h1${changing ? '' : ' id="auth-title"'}>${changing ? 'Cambiar nombre' : 'Elegí tu nombre'}</h1>
    <p class="${changing ? 'muted' : 'auth-description'}">${people.length ? 'El historial registra los cambios con el nombre que elijas.' :
      'La lista está vacía. Pedile a Sistemas que cargue los nombres del equipo.'}</p>
    <div class="person-list">${people.map(person => `<button type="button" data-person="${person.id}"
      ${person.id === activePerson?.id ? 'disabled' : ''}>${escapeHtml(person.name)}
      ${person.id === activePerson?.id ? '<small>Activo</small>' : icon('arrow-right')}</button>`).join('')}</div>
    <p class="error" role="alert"></p>
    ${changing ? '<div class="buttons picker-controls"><button type="button" data-cancel>Cancelar</button><button type="button" data-clear>Quitar selección</button></div>' : ''}`;
  function bind(button, route, data) {
    button.onclick = async () => {
      if (casePageDrafts && !casePageDrafts.allow()) return;
      const enabled = [...picker.querySelectorAll('button:not(:disabled)')];
      enabled.forEach(control => { control.disabled = true; });
      try {
        await api(route, 'POST', data);
        casePageDrafts?.release();
        if (route === 'selection' && path === '/') openProfileHome('/inicio');
        else location.reload();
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
    picker.className = 'auth-demo';
    renderAuthShell().append(picker);
  }
}

function heading(title, subtitle, button = '') {
  return `<header class="page-head"><div><h1>${title}</h1><p>${subtitle}</p></div>${button}</header>`;
}

const h = escapeHtml;
const officeTimezone = 'America/Argentina/Buenos_Aires';
const formatter = new Intl.DateTimeFormat('es-AR', {
  timeZone:officeTimezone, day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
});
const displayDate = date => date ? formatter.format(new Date(date)) : '—';
const selectOptions = (rows, value, label) => rows.map(row =>
  `<option value="${row.id}" ${row.id === Number(value) ? 'selected' : ''}>${h(label(row))}</option>`).join('');
const userOptions = (users, value, existingName) => selectOptions(
  value && existingName && !users.some(row => row.id === Number(value))
    ? [...users, {id:Number(value), name:existingName + ' (no disponible para asignar)'}] : users,
  value, row => row.name,
);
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
        ? 'La sesión venció. Volvé a ingresar antes de continuar.'
        : 'No se pudo actualizar. Reintentando…';
      status.hidden = false;
    } finally { running = false; }
  }, 2500);
}

const syncNotice = '<p id="sync-notice" class="notice" role="status" hidden></p>';

const searchText = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es-AR').trim();
const filterMatches = (query, ...values) => !query || searchText(values.join(' ')).includes(searchText(query));

const caseState = row => row.closed_at ? 'closed' : row.without_pending ? 'done' : 'open';
const hasCaseFilters = filters => Boolean(filters.query?.trim() || filters.kind || filters.owner);
const trackingOwner = row => row.next?.owner || row.owner || '';

function matchesCase(row, filters) {
  const responsible = trackingOwner(row);
  const text = !filters.query?.trim() || (row.search_entries ? findCaseMatches(row.search_entries,filters.query).length :
    filterMatches(filters.query, '#' + row.id, row.subject, row.client, row.equipment));
  return Boolean(text) &&
    (!filters.kind || row.kind === filters.kind) &&
    (filters.status === 'daily'
      ? hasCaseFilters(filters) || caseState(row) === 'open'
      : !filters.status || caseState(row) === filters.status) &&
    (!filters.owner || (filters.owner === 'unassigned' ? !responsible : responsible === filters.owner));
}

function bindFilters(form, render) {
  let previous;
  const update = () => {
    const state = JSON.stringify(formData(form));
    if (state === previous) return;
    previous = state;
    render();
  };
  form.addEventListener('submit', event => event.preventDefault());
  for (const event of ['input','change']) form.addEventListener(event, update);
  form.addEventListener('reset', () => requestAnimationFrame(update));
}

function workState(key, value) {
  try {
    const name = 'aercom-work:' + activePerson.id + ':' + key;
    if (value === undefined) return JSON.parse(sessionStorage.getItem(name));
    sessionStorage.setItem(name, JSON.stringify(value));
  } catch { return null; }
}

function rememberCaseLink(remember) {
  const route = path + pageLocation.search;
  window.addEventListener('pagehide', remember);
  page.addEventListener('click', event => {
    const match = /^(?:#)?\/casos\/(\d+)(?:[?#]|$)/.exec(event.target.closest('a[href]')?.getAttribute('href') ?? '');
    if (!match) return;
    remember();
    workState('return', {caseId:match[1], route, path});
  });
}

function rememberList(filters, render) {
  const route = path + pageLocation.search;
  const saved = workState(route);
  rememberCaseLink(() => {
    const fields = formData(filters);
    for (const checkbox of filters.querySelectorAll('input[type="checkbox"][name]')) fields[checkbox.name] = checkbox.checked;
    workState(route, {fields, scroll:scrollY});
  });
  if (!saved) return;
  for (const [name,value] of Object.entries(saved.fields ?? {})) {
    const control = filters.elements.namedItem(name);
    if (!control) continue;
    if (control.type === 'checkbox') control.checked = Boolean(value);
    else control.value = value;
  }
  render();
  requestAnimationFrame(() => window.scrollTo(0, saved.scroll));
}
const resultText = (count, singular, plural) => count + ' ' + (count === 1 ? singular : plural);

async function casesPage(searchMode = false) {
  const mayCreate = visibleViews(activePerson).includes('/');
  page.innerHTML = heading(searchMode ? 'Buscar casos' : 'Casos', 'Seguimiento de pedidos de Servicios',
    mayCreate ? `<a class="button primary" href="/nuevo">${icon('plus')} Nuevo caso</a>` : '') +
    `<div class="work-links" aria-label="Accesos rápidos"><a href="/mis-pendientes">Mi trabajo ${icon('arrow-right')}</a>
      <a href="/pedidos">Pedidos de servicio ${icon('arrow-right')}</a><a href="/agenda">Ver agenda ${icon('arrow-right')}</a></div>` +
    syncNotice + `<section class="panel"><form class="filters" id="case-filters">
      <label class="filter-search">Buscar casos<input type="search" name="query" placeholder="Caso, trabajo, cliente, equipo, presupuesto, pedido, OC o factura"></label>
      <label>Tipo<select name="kind"><option value="">Todos</option><option>Abonado</option><option>Tercero</option><option>Flota de alquiler</option><option>Stock para venta</option></select></label>
      <label>Estado<select name="status" aria-describedby="case-filter-scope"><option value="daily">Seguimiento diario</option><option value=""${searchMode ? ' selected' : ''}>Todos</option><option value="open">Abiertos</option><option value="done">Sin pendientes</option><option value="closed">Cerrados</option></select></label>
      <label>Responsable de seguimiento<select name="owner" id="case-owner" aria-describedby="case-filter-owner"><option value="">Todos</option><option value="unassigned">Sin asignar</option></select></label>
      <button type="reset" class="reset-filter">Limpiar filtros</button>
    </form><div class="case-filter-help">
      <small id="case-filter-scope"></small>
      <small id="case-filter-owner">Responsable de la próxima acción o, si falta, del caso.</small>
    </div><p class="result-count" id="case-count" role="status"></p><div id="case-list" class="table-area"></div></section>`;
  const filters = page.querySelector('#case-filters');
  const owner = page.querySelector('#case-owner');
  const list = page.querySelector('#case-list');
  const scope = page.querySelector('#case-filter-scope');
  let cases = [];
  let snapshot;
  const matchList = (row, query) => {
    const entries = findCaseMatches(row.search_entries ?? [], query);
    if (!entries.length) return '';
    const renderEntry = entry => {
      const label = h(entry.label + ' · ' + entry.value);
      return `<li>${entry.action_id ? `<a href="${actionHref(row.id,entry.action_id)}">${label}</a>` : label}</li>`;
    };
    return `<ul class="search-matches">${entries.slice(0,4).map(renderEntry).join('')}</ul>` + (entries.length > 4 ?
      `<details class="search-matches"><summary>Más coincidencias</summary><ul>${entries.slice(4).map(renderEntry).join('')}</ul></details>` : '');
  };
  function render() {
    const values = formData(filters);
    scope.hidden = values.status !== 'daily';
    scope.textContent = hasCaseFilters(values)
      ? 'La búsqueda y los filtros incluyen todos los estados en Seguimiento diario.'
      : 'Seguimiento diario muestra solo casos abiertos hasta que buscás o aplicás otro filtro.';
    const rows = cases.filter(row => matchesCase(row, values));
    const count = page.querySelector('#case-count');
    const label = resultText(rows.length, 'caso', 'casos');
    if (count.textContent !== label) count.textContent = label;
    list.innerHTML = rows.length ? `<table class="work-table"><thead><tr><th>Caso</th><th>Cliente o equipo propio</th><th>Estado</th><th>Próxima acción</th></tr></thead>
      <tbody>${rows.map(row => `<tr><td><a href="/casos/${row.id}">${h(row.subject)}</a><small class="row-meta">#${row.id}${row.work_reference ? ' · Trabajo ' + h(row.work_reference) : ''}</small>${matchList(row,values.query)}</td>
      <td data-label="Cliente o equipo propio">${h(row.internal_equipment_id ? row.equipment : row.client)}<small class="row-meta">${h(row.kind)}</small></td><td data-label="Estado">${caseStatus(row)}</td>
      <td data-label="Próxima acción">${row.next ? `<strong>${h(existingActionLabel(row.next.kind) || 'Por definir')}</strong>` : '—'}
      <small class="row-meta">${row.next?.kind && row.next.owner ? 'Acción' : 'Caso'} · ${h(trackingOwner(row) || 'Sin asignar')}${row.next?.pending_since ? ' · Desde ' + displayDate(row.next.pending_since) : ''}</small></td></tr>`).join('')}</tbody></table>`
      : `<p class="empty-state">${cases.length ? 'No hay casos que coincidan con los filtros.' : 'Todavía no hay casos. Podés crear el primero desde Nuevo caso.'}</p>`;
  }
  async function refresh() {
    const latest = await api('case-search' + (searchMode ? '' : '?scope=cases'));
    const state = JSON.stringify(latest);
    if (state === snapshot) return;
    cases = latest;
    snapshot = state;
    const selected = owner.value;
    const names = [...new Set(cases.map(trackingOwner).filter(Boolean))];
    if (selected && selected !== 'unassigned' && !names.includes(selected)) names.push(selected);
    names.sort((a,b) => a.localeCompare(b, 'es-AR'));
    owner.innerHTML = '<option value="">Todos</option><option value="unassigned">Sin asignar</option>' +
      names.map(name => `<option value="${h(name)}">${h(name)}</option>`).join('');
    owner.value = selected;
    render();
  }
  bindFilters(filters, render);
  await refresh();
  rememberList(filters, render);
  poll(refresh, page.querySelector('#sync-notice'));
}

function caseInputs({ clients, users }, row = {}) {
  const responsible = row.id
    ? `<label>Responsable<select name="owner_id" required><option value="" disabled ${row.owner_id ? '' : 'selected'}>Elegir responsable</option>${userOptions(users, row.owner_id, row.owner)}</select></label>`
    : `<p class="muted wide owner-context">Responsable inicial: <strong>${h(activePerson.name)}</strong></p>`;
  const reference = `<label>Número de trabajo (opcional)<input name="work_reference" maxlength="120" value="${h(row.work_reference)}"></label>`;
  if (row.internal_equipment_id) return `<div class="wide unit-context"><strong>${h(row.equipment)}</strong><small>${h(row.kind)}</small></div>
    <input type="hidden" name="internal_equipment_id" value="${row.internal_equipment_id}">
    <label class="wide">Asunto<input name="subject" required maxlength="180" value="${h(row.subject)}"></label>
    ${reference}${responsible}`;
  return `<label class="wide">Cliente<select name="client_id" required><option value="">Seleccionar cliente</option>${clientOptions(clients, row.client_id)}</select></label>
    <label class="wide">Asunto<input name="subject" required maxlength="180" value="${h(row.subject)}"></label>
    <label data-equipment hidden>Equipo registrado<select name="equipment_id"><option value="">Sin seleccionar</option></select></label>
    <label>Equipo (opcional)<input name="equipment" maxlength="160" value="${h(row.equipment_id ? '' : row.equipment)}"></label>
    ${reference}${responsible}`;
}

const equipmentLabel = row => [row.name, row.plant, row.reference].filter(Boolean).join(' · ');

function bindEquipment(form, choices, selected) {
  const client = form.elements.client_id;
  if (!client) return;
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
  const params = new URLSearchParams(pageLocation.search);
  const ownEquipment = params.get('equipo-propio');
  const unit = ownEquipment && (await api('internal-equipment')).find(item => item.id === Number(ownEquipment));
  if (ownEquipment && !unit) throw new Error('No se encontró el equipo propio.');
  const client = choices.clients.find(row => row.id === Number(params.get('cliente')));
  const equipment = choices.equipment.find(row => row.client_id === client?.id && row.id === Number(params.get('equipo')));
  if (client || unit) {
    const back = document.createElement('p');
    back.innerHTML = unit ? '<a href="/equipos-internos">← Equipos propios</a>' :
      `<a href="/clientes/${client.id}">← Ficha de ${h(client.name)}</a>`;
    page.prepend(back);
  }
  const catalogKinds = allowedCatalogKinds();
  const panel = page.querySelector('#new-case');
  const selected = unit ? {internal_equipment_id:unit.id, equipment:unit.name, kind:unit.category} : {client_id:client?.id};
  panel.innerHTML = `<div class="section-head"><h2>${unit ? 'Trabajo interno' : 'Datos del caso'}</h2>
    ${unit || !catalogKinds.length ? '' : '<button type="button" id="new-case-client">+ Nuevo cliente</button>'}</div>
    <form id="create-case" class="fields two">${caseInputs(choices, selected)}<div class="wide">${submit('Crear caso')}</div></form>`;
  if (!unit && !catalogKinds.length) {
    panel.innerHTML = '<p class="empty-state">Tu cuenta necesita acceso a un catálogo para cargar un caso de cliente.</p>';
    return;
  }
  const form = panel.querySelector('#create-case');
  bindEquipment(form, choices, equipment?.id);
  bindForm(form, async data => {
    const row = await api('cases', 'POST', data);
    location.assign('/casos/' + row.id);
  });
  const createClient = panel.querySelector('#new-case-client');
  if (createClient) createClient.onclick = () => openClientDialog(client?.kind ?? catalogKinds[0], created => {
    const select = form.elements.client_id;
    select.add(new Option(created.name + ' · ' + created.kind, created.id));
    select.value = created.id;
    select.dispatchEvent(new Event('change'));
  });
}

function caseSummary(row) {
  const internal = Boolean(row.internal_equipment_id);
  const sameOrigin = internal && row.client === row.kind;
  const origin = originBadge(row.kind) || h(row.kind);
  const equipmentLocation = [row.equipment_plant, row.equipment_reference].filter(Boolean).join(' · ');
  const equipment = h(row.equipment || 'Sin registrar') + (equipmentLocation
    ? `<small class="muted">${h(equipmentLocation)}</small>` : '');
  const items = [
    ['box', 'Equipo', equipment],
    [internal ? 'layers' : 'building-2', internal ? 'Origen' : 'Cliente', sameOrigin ? origin : h(row.client)],
    ['user-round', 'Responsable del caso', h(row.owner || 'Sin asignar')],
    ...(!sameOrigin ? [['layers', 'Tipo', origin]] : []),
  ];
  return `<dl class="case-summary">${items.map(([glyph, label, value]) =>
    `<div><dt>${icon(glyph)}${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

const statusTone = new Map([
  ['Abierto', 'open'], ['Pendiente', 'pending'], ['En curso', 'in-progress'],
  ['Realizado', 'done'], ['Listo', 'done'], ['Agendado', 'open'], ['Para revisar cierre', 'done'],
]);
const statusBadge = (label, done = false) =>
  `<span class="badge status-${statusTone.get(label) ?? 'neutral'}">${done ? '✓ ' : ''}${h(label)}</span>`;
const caseStatus = row => statusBadge(row.closed_at ? 'Cerrado' : row.without_pending ? 'Sin pendientes' : 'Abierto');
const plannedDate = date => date ? date.split('-').reverse().join('/') : '';

const quickActionDetails = {
  'Solicitar cotización': { owner: 'Responsable', note: 'Qué hay que cotizar', icon: 'file-text', label: 'Solicitud de cotización' },
  'Pedir servicio': { owner: 'Responsable de Coordinación', note: 'Qué servicio hay que hacer', icon: 'clipboard-list', label: 'Pedido de servicio' },
  'Agendar visita': { owner: 'Técnico', note: 'Indicaciones para el técnico (opcional)', icon: 'calendar-days', label: 'Visita técnica' },
  'Solicitar facturación': { owner: 'Responsable de Administración', note: 'Qué hay que facturar', icon: 'receipt-text', label: 'Solicitud de facturación' },
  'Pendiente técnico': { owner: 'Responsable de Oficina', note: 'Qué queda pendiente', icon: 'wrench', label: 'Pendiente técnico' },
};

const actionIcon = kind => icon(quickActionDetails[kind]?.icon ?? 'clipboard-list');
const existingActionLabel = kind => quickActionDetails[kind]?.label ?? kind;
const actionSchedule = action => [
  plannedDate(action.due_date),
  action.kind === 'Agendar visita' && action.start_time && visitRange(action),
].filter(Boolean).join(' · ');

const serviceTypes = ['Control periódico', 'Mantenimiento preventivo', 'Mantenimiento correctivo', 'Control de ingreso'];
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
    <label>Servicio<select name="service"><option value="">Elegir</option>${serviceTypes.map(name =>
      `<option ${name === action.service ? 'selected' : ''}>${h(name)}</option>`).join('')}</select></label>
    <label>Turno<input name="shift" maxlength="12" value="${h(action.shift)}"></label>
    <label class="wide">Ubicación<input name="visit_location" maxlength="180" value="${h(action.visit_location)}"></label>`;
}

function quoteInputs(action = {}, grouped = false) {
  const legacy = action.quote_technicians == null ? quoteNumber(action.quote_hours) : '';
  const hint = (grouped ? 'drawer-' : '') + 'quote-photos-hint-' + (action.id ?? 'new');
  const hours = `<fieldset class="wide quote-hours${grouped ? ' drawer-group' : ''}"><legend>Mano de obra (opcional)</legend>
      <label>Cantidad de técnicos<input type="number" min="1" step="1" name="quote_technicians" value="${h(action.quote_technicians)}"></label>
      <label>Horas por técnico<input type="number" min="0" step="any" name="quote_hours_per_technician" value="${h(action.quote_hours_per_technician)}"></label>
      <label>Horas totales<input data-quote-total data-legacy="${h(legacy)}" readonly value="${quoteNumber(action.quote_hours)}"></label>
      ${legacy ? '<small>Total de una cotización anterior sin desglose.</small>' : ''}
    </fieldset>`;
  const parts = `<label class="wide">Repuestos (opcional)<textarea name="quote_parts" rows="2" maxlength="3000" aria-describedby="${hint}">${h(action.quote_parts)}</textarea>
      <small id="${hint}">Podés pegar una captura directamente acá.</small></label>
    <div class="wide"><label class="quote-picker">Fotos de repuestos (opcional)
      <input type="file" data-quote-files="parts" multiple accept="image/png,image/jpeg,image/webp"></label>
      <ul class="file-list" data-selected-files="parts" hidden></ul></div>`;
  const attachments = `<label class="wide">Adicionales (opcional)<textarea name="quote_extras" rows="2" maxlength="3000" placeholder="Por ejemplo, traslados o banco de pruebas">${h(action.quote_extras)}</textarea></label>
    <div class="wide"><label class="quote-picker">Adjuntar archivos (opcional)<input type="file" data-quote-files="attachment" multiple>
      <small>Hasta 5 MB por archivo y 15 MB en total.</small></label>
      <ul class="file-list" data-selected-files="attachment" hidden></ul></div>`;
  const content = grouped
    ? `<fieldset class="fields drawer-group"><legend>Repuestos y fotografías</legend>${parts}</fieldset>
       <fieldset class="fields drawer-group"><legend>Adicionales y documentación</legend>${attachments}</fieldset>`
    : parts + attachments;
  return hours + content + '<p class="wide quote-selection-error" role="alert" hidden></p>';
}

function workflowGroup(title, fields, grouped) {
  return grouped ? `<fieldset class="fields two drawer-group"><legend>${title}</legend>${fields}</fieldset>` :
    `<fieldset class="fields two wide drawer-group"><legend>${title}</legend>${fields}</fieldset>`;
}

function uploadField(category, label) {
  return `<div class="wide"><label class="quote-picker">${label}<input type="file" data-quote-files="${category}" multiple>
    <small>Hasta 5 MB por archivo y 15 MB en total.</small></label><ul class="file-list" data-selected-files="${category}" hidden></ul></div>`;
}

function billingInputs(action, context, grouped) {
  const details = action?.workflow ?? {billing_budget:context.source?.workflow?.order_budget_number};
  const text = (name, classes = '') => `<label class="${classes}">${billingLabels[name]}<input name="${name}" maxlength="180" value="${h(details[name])}"></label>`;
  return workflowGroup('Datos de facturación', `
    <label>Tipo de solicitud<select name="billing_type"><option value="work">Facturar un trabajo</option>
      ${context.kind === 'Abonado' ? `<option value="monthly"${details.billing_type === 'monthly' ? ' selected' : ''}>Facturación mensual de abono</option>` : ''}</select></label>
    <label data-monthly hidden>Período del abono<input type="month" name="billing_period" value="${h(details.billing_period)}"></label>
    ${text('billing_budget')}${text('billing_cost_center')}
    <label class="wide">Correo del cliente para la factura<input name="billing_emails" maxlength="500" autocomplete="off" value="${h(details.billing_emails)}">
      <small>Separá varias direcciones con punto y coma.</small></label>
    <label>Tipo de cambio<select name="billing_exchange"><option value="">Sin indicar</option>
      ${['Divisa','Billete','Pesos'].map(value => `<option${value === details.billing_exchange ? ' selected' : ''}>${value}</option>`).join('')}</select></label>`, grouped) +
    workflowGroup('Requisitos y documentación', `${text('billing_oc')}${text('billing_hes')}${text('billing_portal','wide')}
      ${uploadField('budget','Archivo del presupuesto')}${uploadField('attachment','Adjuntos de facturación')}
      <label class="wide">Observaciones de facturación<textarea name="billing_observations" rows="2" maxlength="3000">${h(details.billing_observations)}</textarea></label>
      <p class="wide quote-selection-error" role="alert" hidden></p>`, grouped);
}

function bindBillingInputs(form) {
  const type = form.elements.billing_type;
  if (!type) return;
  const period = form.elements.billing_period;
  const update = () => {
    const monthly = type.value === 'monthly';
    form.querySelector('[data-monthly]').hidden = !monthly;
    period.required = monthly;
  };
  type.addEventListener('change', update);
  update();
}

const invoiceReferenceInput = action => `<label class="wide">Referencia de factura emitida en SAP (opcional)
  <input name="billing_invoice" maxlength="180" value="${h(action.workflow?.billing_invoice)}"></label>`;

const quoteNumber = value => value == null ? '' : value.toLocaleString('es-AR', {maximumFractionDigits:15});
const photoTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);

function fileIcon(name) {
  if (/\.(xlsx?|xlsm|csv|ods)$/i.test(name)) return 'clipboard-list';
  if (/\.(zip|7z|rar)$/i.test(name)) return 'box';
  if (/\.pdf$/i.test(name)) return 'receipt-text';
  return 'file-text';
}

const fileSize = bytes => bytes >= 1024 * 1024
  ? quoteNumber(Math.round(bytes / 1024 / 1024 * 10) / 10) + ' MB'
  : Math.max(1, Math.round(bytes / 1024)) + ' KB';

function validateQuoteSelection(files, existing, limits) {
  if (files.length + existing.length > limits.count) return 'Podés guardar hasta 10 archivos por solicitud.';
  const total = [...files.map(({file}) => file), ...existing].reduce((sum, file) => sum + file.size, 0);
  if (total > limits.totalBytes || files.some(({file}) => !file.size || file.size > limits.fileBytes)) {
    return 'Podés adjuntar hasta 5 MB por archivo y 15 MB en total.';
  }
  if (files.some(({file, category}) => category === 'parts' && !photoTypes.has(file.type) &&
      !(file.type === '' && /\.(png|jpe?g|webp)$/i.test(file.name)))) return 'Las fotos de repuestos deben ser PNG, JPEG o WebP.';
  return '';
}

function showPhoto(source, name) {
  const preview = document.createElement('dialog');
  preview.className = 'quote-preview';
  preview.setAttribute('aria-label', name);
  preview.innerHTML = `<header><h2>${h(name)}</h2><button type="button">Cerrar</button></header><img alt="${h(name)}">`;
  preview.querySelector('img').src = source;
  preview.querySelector('button').onclick = () => preview.close();
  preview.addEventListener('close', () => preview.remove(), {once:true});
  document.body.append(preview);
  preview.showModal();
}

function previewQuotePhoto(event) {
  const photo = event.target.closest('[data-preview-photo]');
  if (photo) showPhoto(photo.querySelector('img').src, photo.dataset.previewPhoto);
}

function bindQuoteInputs(form, existing = []) {
  const total = form.querySelector('[data-quote-total]');
  const {quote_technicians: technicians, quote_hours_per_technician: hours, quote_parts: parts} = form.elements;
  const inputs = [...form.querySelectorAll('[data-quote-files]')];
  if (!inputs.length) return;
  const selected = new Map(inputs.map(input => [input.dataset.quoteFiles, []]));
  const warning = form.querySelector('.quote-selection-error');
  form.quoteAttachments = existing;
  function calculate() {
    technicians.required = hours.value !== '';
    hours.required = technicians.value !== '';
    total.value = technicians.value && hours.value && technicians.validity.valid && hours.validity.valid
      ? quoteNumber(technicians.valueAsNumber * hours.valueAsNumber)
      : !technicians.value && !hours.value ? total.dataset.legacy : '';
  }
  if (total) {
    technicians.addEventListener('input', calculate);
    hours.addEventListener('input', calculate);
    calculate();
  }

  function display(category) {
    const input = inputs.find(input => input.dataset.quoteFiles === category);
    const files = selected.get(category);
    const transfer = new DataTransfer();
    for (const file of files) transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('input', {bubbles:true}));
    const list = form.querySelector(`[data-selected-files="${category}"]`);
    list.innerHTML = files.map((file, index) => `<li class="quote-file">
      <span class="case-symbol">${icon(fileIcon(file.name))}</span>
      <span class="file-meta"><strong title="${h(file.name)}">${h(file.name)}</strong><small>${fileSize(file.size)}</small></span>
      <button type="button" data-remove-file="${index}" aria-label="Retirar ${h(file.name)}">Retirar</button></li>`).join('');
    list.hidden = !files.length;
    for (const [index, file] of files.entries()) {
      if (category !== 'parts') continue;
      const reader = new FileReader();
      const tile = list.children[index];
      reader.onload = () => {
        if (!tile.isConnected) return;
        const holder = tile.querySelector('.case-symbol');
        const button = document.createElement('button');
        button.className = 'file-thumb';
        button.type = 'button';
        button.setAttribute('aria-label', 'Ver foto ' + file.name);
        const image = new Image();
        image.src = reader.result;
        image.alt = '';
        button.append(image);
        button.onclick = () => showPhoto(reader.result, file.name);
        holder.replaceWith(button);
      };
      reader.readAsDataURL(file);
    }
    list.onclick = event => {
      const remove = event.target.closest('[data-remove-file]');
      if (!remove || form.hasAttribute('aria-busy')) return;
      files.splice(Number(remove.dataset.removeFile), 1);
      warning.hidden = true;
      display(category);
      input.focus();
    };
  }

  function add(category, files) {
    const next = [...selected.get(category), ...files];
    const combined = [...selected].flatMap(([group, current]) =>
      (group === category ? next : current).map(file => ({file, category:group})));
    const error = validateQuoteSelection(combined, form.quoteAttachments, form.quoteFileLimits);
    warning.textContent = error;
    warning.hidden = !error;
    if (!error) selected.set(category, next);
    display(category);
  }
  for (const input of inputs) input.addEventListener('change', () => {
    if (input.files.length) add(input.dataset.quoteFiles, [...input.files]);
  });
  form.onreset = () => {
    for (const group of selected.keys()) {
      selected.set(group, []);
      display(group);
    }
    warning.hidden = true;
  };
  parts?.addEventListener('paste', event => {
    const photos = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
    if (!photos.length) return;
    event.preventDefault();
    add('parts', photos);
  });
}

async function selectedQuoteFiles(form) {
  const files = [...form.querySelectorAll('[data-quote-files]')].flatMap(input =>
    [...input.files].map(file => ({file, category:input.dataset.quoteFiles})));
  if (!files.length) return [];
  const error = validateQuoteSelection(files, form.quoteAttachments, form.quoteFileLimits);
  if (error) throw new Error(error);
  const encoded = [];
  for (const {file, category} of files) {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = () => reject(new Error('No se pudo leer el archivo ' + file.name + '.'));
      reader.readAsDataURL(file);
    });
    encoded.push({name:file.name, category, data});
  }
  return encoded;
}

function attachmentGroup(action, label, category) {
  const items = (action.attachments ?? []).filter(file => file.category === category);
  const photo = category === 'parts';
  const url = file => h(isDemo ? `data:${file.mime};base64,${file.data}` :
    `/api/cases/${action.case_id}/actions/${action.id}/attachments/${file.id}`);
  return items.length ? `<section class="quote-files"><h4>${label}</h4>
    <ul class="file-list">${items.map(file => `<li class="quote-file">
      ${photo ? `<button type="button" class="file-thumb" data-preview-photo="${h(file.name)}" aria-label="Ver foto ${h(file.name)}">
        <img src="${url(file)}" alt="" loading="lazy"></button>` : `<span class="case-symbol">${icon(fileIcon(file.name))}</span>`}
      <span class="file-meta"><strong title="${h(file.name)}">${h(file.name)}</strong><small>${fileSize(file.size)}</small></span>
      <a class="button" href="${url(file)}${isDemo || !photo ? '' : '?download'}" download="${h(file.name)}" aria-label="Descargar ${h(file.name)}">Descargar</a>
      </li>`).join('')}</ul></section>` : '';
}

function quoteDetails(action) {
  const work = action.workflow ?? {};
  const fields = [['Cantidad de técnicos', quoteNumber(action.quote_technicians)],
    ['Horas por técnico', quoteNumber(action.quote_hours_per_technician)], ['Horas totales', quoteNumber(action.quote_hours)],
    ['Etapa',work.quote_stage],['Presupuesto en SAP',work.quote_reference], ['OC',work.quote_purchase_order],
    ['Seguimiento',action.followup_owner], ['Repuestos', action.quote_parts], ['Adicionales', action.quote_extras]].filter(([,value]) => value);
  return (fields.length ? `<dl class="quote-details">${fields.map(([label,value]) =>
    `<div class="${['Repuestos', 'Adicionales'].includes(label) ? 'wide' : ''}"><dt>${label}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>` : '') +
    attachmentGroup(action, 'Fotos de repuestos', 'parts') + attachmentGroup(action, 'Adjuntos', 'attachment');
}

function quoteTrackingFields(choices, action, grouped) {
  const details = action?.workflow ?? {};
  return workflowGroup('Seguimiento de la cotización', `
    <label>Etapa<select name="quote_stage"><option value="">Por preparar</option>
      ${quoteStages.map(stage => `<option${stage === details.quote_stage ? ' selected' : ''}>${stage}</option>`).join('')}</select></label>
    <label>Responsable de seguimiento<select name="quote_followup_owner_id"><option value="">Responsable de la solicitud</option>
      ${userOptions(choices.users.filter(user => user.role === 'office'), details.quote_followup_owner_id, action?.followup_owner)}</select></label>
    <label>Presupuesto en SAP<input name="quote_reference" maxlength="180" value="${h(details.quote_reference)}"></label>
    <label>OC (si corresponde)<input name="quote_purchase_order" maxlength="180" value="${h(details.quote_purchase_order)}"></label>`, grouped);
}

function billingDetails(action) {
  const details = action.workflow ?? {};
  const fields = [['Tipo', details.billing_type === 'monthly' ? 'Facturación mensual de abono' : 'Facturar un trabajo'],
    ...Object.entries(billingLabels).map(([key,label]) => [label, details[key]])].filter(([,value]) => value);
  return `<dl class="quote-details">${fields.map(([label,value]) => `<div><dt>${label}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>` +
    attachmentGroup(action, 'Archivos del presupuesto', 'budget') + attachmentGroup(action, 'Adjuntos de facturación', 'attachment');
}

function preparedMail(row, action, warehouse = false) {
  const order = action.workflow ?? {};
  const recipients = (warehouse ? order.order_warehouse_email : action.owner_email) ?? '';
  const link = (isDemo ? location.origin + location.pathname : location.origin) + actionHref(row.id, action.id);
  const subject = warehouse ? 'Pedido de servicio Nº ' + (order.order_number || action.id) :
    existingActionLabel(action.kind) + ' · Caso #' + row.id;
  const parts = warehouse ? order.order_lines.filter(materialLine).slice(0,12).map(line =>
    line.quantity + ' × ' + line.description + (line.sap_code ? ' · SAP ' + line.sap_code : '')) : [];
  const body = [subject, row.client + ' · ' + row.subject, action.note?.slice(0,700), ...parts, link].filter(Boolean).join('\r\n');
  const destination = recipients.split('; ').map(address => encodeURIComponent(address)).join(',');
  return `<a class="button" href="mailto:${destination}?subject=${h(encodeURIComponent(subject))}&amp;body=${h(encodeURIComponent(body))}">
    ${warehouse ? 'Preparar correo a Almacén' : 'Preparar correo'}</a>`;
}

function serviceOrderDetails(action) {
  const order = action.workflow ?? {};
  const lines = order.order_lines ?? [];
  const status = warehouseStatus(lines);
  const values = Object.entries(serviceOrderLabels).filter(([key]) => key !== 'order_warehouse_email')
    .map(([key,label]) => [label, order[key]]).filter(([,value]) => value);
  return (values.length ? `<dl class="quote-details">${values.map(([label,value]) =>
    `<div><dt>${label}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>` : '') +
    (order.order_computation_id ? `<p>Cómputo #${order.order_computation_id} · versión ${order.order_computation_version}</p>` : '') +
    `<p><strong>Almacén</strong> · ${status ? warehouseLabels[status] : 'Circuito directo'}</p>` +
    (lines.length ? `<ul class="record-list order-lines">${lines.map(line => `<li><div><strong>${h(line.description)}</strong>
      <span>${h(serviceLineTypes[line.type])} · ${quoteNumber(line.quantity)}${line.equipment ? ' · ' + h(line.equipment) : ''}</span>
      <span>${h([line.sap_code && 'SAP ' + line.sap_code,line.original_code && 'Original ' + line.original_code].filter(Boolean).join(' · '))}</span>
      ${materialLine(line) ? `<small>${warehouseLabels[line.warehouse_status ?? 'pending']}${line.warehouse_by ? ' · ' + h(line.warehouse_by) + ' · ' + displayDate(line.warehouse_at) : ''}
        ${line.missing_note ? ' · ' + h(line.missing_note) : ''}</small>` : ''}
      ${line.received_by ? `<small>Recibió ${h(line.received_by)} · ${displayDate(line.received_at)}</small>` : ''}
      ${line.returned_by ? `<small>Devolución ${h(line.returned_by)} · ${displayDate(line.returned_at)}</small>` : ''}
      </div></li>`).join('')}</ul>` : '');
}

function actionTools(row, action) {
  const quote = action.kind === 'Solicitar cotización';
  const order = action.kind === 'Pedir servicio';
  const bill = action.kind === 'Solicitar facturación';
  const materials = order && warehouseStatus(action.workflow?.order_lines);
  return `<div class="buttons action-tools">
    ${quote || order || bill ? preparedMail(row,action) : ''}
    ${quote ? `<button type="button" data-open-computations="${action.id}">Cómputos de presupuesto</button>` : ''}
    ${quote && !row.closed_at && action.workflow?.quote_stage === 'Aprobada' && visibleViews(activePerson).includes('/cotizaciones')
      ? `<button type="button" class="primary" data-quote-handoff="${action.id}">Pasar a Coordinación</button>` : ''}
    ${order ? `<button type="button" data-download-order="${action.id}">Descargar pedido de servicio</button>` : ''}
    ${materials ? preparedMail(row,action,true) : ''}
    ${materials && !row.closed_at && action.status !== 'Completada' && action.canEdit !== false
      ? `<button type="button" data-order-materials="${action.id}">Almacén y recepción</button>` : ''}
    ${order && !row.closed_at && visibleViews(activePerson).includes('/facturacion')
      ? `<button type="button" data-order-invoice="${action.id}">Solicitar facturación del pedido</button>` : ''}
  </div>`;
}

function downloadWorkflowFile(bytes, type, filename) {
  const url = URL.createObjectURL(new Blob([bytes], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function actionInputs(choices, action, kind = action?.kind, grouped = false, context = {}) {
  const quick = quickActionDetails[kind];
  const visit = kind === 'Agendar visita';
  const owners = visit ? techniciansOnly(choices.users) : context.handoff ? choices.users.filter(user => user.can_coordinate) : choices.users;
  const states = choices.actionStatuses.filter(status => !quick || status !== 'Completada');
  const scheduling = `<label>${quick?.owner ?? 'Responsable'}<select name="owner_id" required><option value="">Seleccionar</option>${userOptions(owners, action?.owner_id, action?.owner)}</select></label>
    <label>${visit ? 'Fecha de visita' : 'Fecha prevista (opcional)'}<input type="date" name="due_date" ${visit ? 'required' : ''} value="${h(action?.due_date)}"></label>
    ${visit && !owners.length ? '<p class="wide muted">Agregá un perfil Técnico desde <a href="/ajustes">Ajustes</a>.</p>' : ''}
    ${visit ? visitFields(action || {}) : ''}`;
  const note = `<label class="wide">${quick?.note ?? 'Detalle'}<textarea name="note" rows="3" maxlength="3000" ${quick && !visit ? 'required' : ''}>${h(action?.note)}</textarea></label>`;
  const status = action ? `<label>Estado<select name="status">${states.map(value =>
    `<option ${value === action.status ? 'selected' : ''}>${value}</option>`).join('')}</select></label>` : '';
  const waiting = visit ? '' : `<label class="wide">En espera de (opcional)<input name="waiting_for" maxlength="180" value="${h(action?.waiting_for)}"></label>`;
  const quote = kind === 'Solicitar cotización' ? quoteInputs(action ?? undefined, grouped) + quoteTrackingFields(choices, action, grouped) :
    kind === 'Solicitar facturación' ? billingInputs(action, context, grouped) : kind === 'Pedir servicio' ?
      serviceOrderFields(action?.workflow, {...context,
        generate:!action?.workflow?.order_lines?.length && !action?.workflow?.order_computation_id && visibleViews(activePerson).includes('/pedidos'),
        orderDate:!action ? officeDayKey() : ''}) : '';
  if (!grouped) return scheduling + note + waiting + quote + status;
  if (!visit) {
    return `<fieldset class="fields two drawer-group"><legend>${kind === 'Pedir servicio' ? 'Información del pedido' : 'Información de la solicitud'}</legend>
      ${scheduling}${note}${waiting}${status}</fieldset>${quote}`;
  }
  return `<fieldset class="fields two drawer-group"><legend>Programación</legend>${scheduling}</fieldset>
    <fieldset class="fields two drawer-group"><legend>${action ? 'Indicaciones y estado' : 'Indicaciones'}</legend>${note}${status}</fieldset>`;
}

function actionPriorityBadge(action, closed) {
  if (closed || !action.due_date || action.status === 'Completada') return '';
  const priority = duePriority(action.due_date, officeDayKey());
  return priority ? `<span class="badge date-${priority}">${priority === 'late' ? 'Vencido' : priorities[priority]}</span>` : '';
}

function visitResultInputs(choices) {
  return `<label>Resultado<select name="visit_result"><option value="done">Realizada</option>
    <option value="follow-up">Realizada con pendiente</option></select></label>
    <label>Observación de la visita (opcional)<textarea name="observation" rows="2" maxlength="3000"></textarea></label>
    <fieldset class="fields two drawer-group" data-visit-followup hidden disabled><legend>Pendiente técnico</legend>
      <label class="wide">Qué queda pendiente<textarea name="followup_note" rows="2" maxlength="3000" required></textarea></label>
      <label>Responsable<select name="followup_owner" required><option value="">Seleccionar</option>
        ${userOptions(choices.users.filter(user => user.role === 'office'))}</select></label>
      <label>Fecha acordada (opcional)<input name="followup_due" type="date"></label>
    </fieldset>`;
}

function bindVisitResult(form) {
  const result = form.elements.visit_result;
  if (!result) return;
  const pending = form.querySelector('[data-visit-followup]');
  const update = () => { pending.disabled = pending.hidden = result.value !== 'follow-up'; };
  result.addEventListener('change', update);
  form.addEventListener('reset', () => queueMicrotask(update));
  update();
}

function actionCard(action, choices, closed, context = {}) {
  const complete = action.status === 'Completada';
  const visit = action.kind === 'Agendar visita';
  const done = visit ? 'Realizado' : 'Listo';
  const label = h(existingActionLabel(action.kind));
  const canComplete = !closed && !complete && action.canComplete !== false;
  const completion = canComplete ? (visit
    ? `<form class="fields" data-complete data-action="${action.id}" data-version="${action.version}">
      ${visitResultInputs(choices)}
      ${submit('Registrar como realizado')}</form>`
    : `<form class="complete-inline" data-complete data-action="${action.id}" data-version="${action.version}">
      ${action.kind === 'Solicitar facturación' ? invoiceReferenceInput(action) : ''}
      ${submit('Marcar listo')}</form>`) : '';
  const canEdit = !closed && !complete && action.canEdit !== false;
  const edit = canEdit ? `<div class="action-edit" id="accion-${action.id}-edit" data-action-panel="edit" hidden>
    <form class="fields two" data-action="${action.id}" data-version="${action.version}">${actionInputs(choices, action, action.kind, false, context)}
      <div class="wide">${submit('Guardar acción', '<button type="button" data-cancel-edit>Cancelar</button>')}</div></form></div>` : '';
  const schedule = actionSchedule(action);
  const dateLabel = !visit && action.due_date ? 'Prevista ' : '';
  const timing = [
    schedule && `<span>${icon('calendar-days')}${dateLabel}${h(schedule)}</span>`,
    actionPriorityBadge(action, closed),
    visit && action.visit_location && `<span>${icon('map-pin')}${h(action.visit_location)}</span>`,
  ].filter(Boolean).join('');
  return `<article class="action${pageLocation.hash === `#accion-${action.id}` ? ' action-target' : ''}" id="accion-${action.id}" data-card="${action.id}" data-kind="${h(action.kind)}">
    <div class="action-view">
    <header class="action-heading">
      <span class="case-symbol">${actionIcon(action.kind)}</span>
      <div class="action-title"><h4>${label}</h4>
        <div class="action-meta">${icon('user-round')}${h(action.owner || 'Sin asignar')}</div>
      </div>
      ${statusBadge(complete ? done : action.status, complete)}
    </header>
    ${timing ? `<div class="action-meta action-timing">${timing}</div>` : ''}</div>
    <div class="action-controls">
      ${canEdit ? `<button type="button" data-action-toggle="edit" aria-controls="accion-${action.id}-edit" aria-expanded="false" aria-label="Editar: ${label}">${icon('pencil')}Editar</button>` : ''}
      ${!closed && complete && action.canReopen === true ? `<button type="button" data-action-toggle="reopen" aria-haspopup="dialog" aria-label="Reabrir: ${label}">Reabrir</button>` : ''}
      <button type="button" class="primary" data-action-toggle="detail" aria-controls="accion-${action.id}-detail" aria-expanded="false" aria-label="Ver acción: ${label}">Ver acción</button>
    </div>
    ${edit}
    <div class="action-detail" id="accion-${action.id}-detail" data-action-panel="detail" hidden>
    <div class="action-facts">
    ${complete ? (action.completed_at ? `<p class="action-meta">Registró ${h(action.completed_by)} · ${displayDate(action.completed_at)}</p>` : '')
      : `<p class="action-meta">Desde ${displayDate(action.pending_since)}</p>`}
    ${visit && action.service ? `<p><strong>Servicio</strong> ${h(action.service)}</p>` : ''}
    ${visit && action.shift ? `<p><strong>Turno</strong> ${h(action.shift)}</p>` : ''}
    ${action.service_order_id ? `<p class="action-meta">Pedido #${action.service_order_id}</p>` : ''}
    ${action.source_action_id ? `<p class="action-meta">Vinculada a la acción #${action.source_action_id}</p>` : ''}
    ${action.note ? `<p data-action-note>${h(action.note)}</p>` : ''}
    ${action.kind === 'Solicitar cotización' ? quoteDetails(action) : ''}
    ${action.kind === 'Solicitar facturación' ? billingDetails(action) : ''}
    ${action.kind === 'Pedir servicio' ? serviceOrderDetails(action) : ''}
    ${context.id ? actionTools(context, action) : ''}
    ${action.observation ? `<p><strong>Observación</strong> ${h(action.observation)}</p>` : ''}</div>
    ${completion}</div></article>`;
}

const caseActionSections = [
  { key:'pending', label:'Pendientes', matches:action => action.status !== 'Completada' },
  { key:'completed', label:'Realizadas', matches:action => action.status === 'Completada' },
];

function caseActions(row, choices) {
  const sections = caseActionSections.map(section => ({...section, actions:row.actions.filter(section.matches)}));
  const target = sections.find(section => section.actions.some(action => pageLocation.hash === '#accion-' + action.id));
  const active = target ?? sections.find(section => section.actions.length) ?? sections[0];
  return `<div class="case-action-tabs" role="tablist" aria-label="Estado de las acciones">${sections.map(({key,label,actions}) =>
    `<button type="button" role="tab" id="case-${key}-title" aria-controls="case-${key}-panel"
      aria-selected="${key === active.key}" tabindex="${key === active.key ? 0 : -1}">${label} <span class="action-count">(${actions.length})</span></button>`).join('')}</div>
    ${sections.map(({key,label,actions}) => `<section class="case-action-group" id="case-${key}-panel" role="tabpanel" tabindex="0"
      aria-labelledby="case-${key}-title" ${key === active.key ? '' : 'hidden'}>
      <div class="case-action-list" id="case-${key}-actions">${actions.map(action => actionCard(action, choices, row.closed_at, row)).join('')}</div>
      <p class="case-action-empty">No hay acciones ${label.toLowerCase()}.</p>
    </section>`).join('')}`;
}

function quickActionPanel(choices, closed) {
  const title = '<h2 id="case-actions-title">Acciones del caso</h2>';
  if (closed || !choices.quickActions.length) return title;
  return title + `<details class="action-menu">
    <summary class="button primary">${icon('plus')}Nueva acción${icon('chevron-right')}</summary>
    <div class="quick-actions">${choices.quickActions.map(kind =>
    `<button type="button" data-quick="${h(kind)}">${actionIcon(kind)}<span>${h(kind)}</span></button>`).join('')}</div></details>
    <details class="quick-editor" hidden><summary></summary><form class="fields two" id="new-action"></form></details>`;
}

function historyEntries(history) {
  const limit = 5;
  return `<ol class="timeline" id="case-timeline">${history.map((entry, index) => {
    const divider = entry.description.indexOf(' · ');
    const title = divider < 0 && entry.description.length <= 100 ? entry.description :
      divider >= 0 ? entry.description.slice(0, divider) : '';
    const description = title ? divider >= 0 ? entry.description.slice(divider + 3) : '' : entry.description;
    const expandable = description.length > 105 || description.includes('\n');
    return `<li${index >= limit ? ' data-history-older hidden' : ''}>
      ${title ? `<h3>${h(title)}</h3>` : ''}
      ${expandable ? `<details class="timeline-record"><summary><span class="timeline-preview">${h(description)}</span>
        <span class="timeline-expand">Ver registro</span><span class="timeline-collapse">Plegar registro</span></summary>
        <p class="timeline-description">${h(description)}</p></details>`
        : description ? `<p class="timeline-description">${h(description)}</p>` : ''}
      <div class="timeline-meta"><span>${h(entry.author)}</span><time datetime="${h(entry.timestamp)}">${displayDate(entry.timestamp)}</time></div>
      </li>`;
  }).join('')}</ol>
  ${history.length > limit ? `<button type="button" class="timeline-more" aria-controls="case-timeline" aria-expanded="false" data-history-more="${history.length}">Ver historial completo (${history.length})</button>` : ''}`;
}

function toggleHistory(container, open) {
  const button = container.querySelector('[data-history-more]');
  if (!button) return;
  for (const entry of container.querySelectorAll('[data-history-older]')) entry.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  button.textContent = open ? 'Ver últimos 5 eventos' : 'Ver historial completo (' + button.dataset.historyMore + ')';
}

function nextActionPanel(row) {
  const next = row.next;
  const visibleAction = next?.id && row.actions.some(action => action.id === next.id);
  const schedule = next && actionSchedule(next);
  const main = row.closed_at ? `<p>Cerrado el ${displayDate(row.closed_at)}</p>` :
    next ? `<h3>${h(existingActionLabel(next.kind) || 'Por definir')}</h3><div class="next-meta">
      <span>${icon('user-round')}${next.kind ? 'A cargo de la acción' : 'A cargo del caso'} · ${h(next.owner || 'Sin asignar')}</span>
      <span>${icon(schedule ? 'calendar-days' : 'clock')}${schedule ? h(schedule) : 'Desde ' + displayDate(next.pending_since)}</span>
    </div>` : '<p>No quedan acciones pendientes.</p>';
  return `<section class="panel next-panel" id="next" aria-labelledby="next-title">
    <span class="case-symbol">${next && !row.closed_at ? actionIcon(next.kind) : icon('list-checks')}</span>
    <div class="next-content"><div class="next-heading"><h2 id="next-title">Próxima acción</h2>${next ? actionPriorityBadge(next, row.closed_at) : ''}</div>${main}</div>
    ${!row.closed_at && visibleAction ? `<button type="button" class="primary" data-open-next="${next.id}">Abrir acción${icon('arrow-right')}</button>` : ''}
  </section>`;
}

function caseAttention(row) {
  const today = officeDayKey();
  const overdue = row.closed_at ? [] : row.actions.filter(action => action.id !== row.next?.id &&
    action.status !== 'Completada' && action.due_date && action.due_date < today);
  return `<section class="panel case-attention" id="case-attention"${overdue.length ? '' : ' hidden'}>
    <h2>Requiere atención</h2><ul>${overdue.map(action =>
      `<li><a href="${actionHref(row.id, action.id)}" data-open-next="${action.id}">${h(existingActionLabel(action.kind))}</a>
        <span>${h(action.owner || 'Sin asignar')} · Vencida el ${plannedDate(action.due_date)}</span></li>`).join('')}</ul></section>`;
}

async function submitAction(form, target, method, data) {
  data = {...data, ...orderFormPayload(form)};
  if (method === 'POST') {
    form.dataset.requestKey ??= Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8,'0')).join('');
    data = {...data, request_key:form.dataset.requestKey};
  }
  if (data.complete && data.visit_result === 'follow-up') {
    data = {...data, follow_up:{note:data.followup_note, owner_id:data.followup_owner, due_date:data.followup_due}};
  }
  const warning = form.querySelector('.overlap-warning');
  const signature = JSON.stringify(data);
  const button = form.querySelector('[type=submit]');
  function clearWarning() {
    if (warning) warning.hidden = true;
    if (form.dataset.overlapLabel) button.textContent = form.dataset.overlapLabel;
    delete form.dataset.overlapSignature;
    delete form.dataset.overlapConfirmation;
  }
  if (form.dataset.overlapSignature !== signature) clearWarning();
  try {
    const files = await selectedQuoteFiles(form);
    await api(target, method, {
      ...data,
      ...(files.length && {quote_files:files}),
      ...(form.dataset.overlapSignature === signature && {overlap_confirmation:form.dataset.overlapConfirmation}),
    });
    return true;
  } catch (error) {
    if (error.code !== 'visit-overlap') throw error;
    const message = warning ?? document.createElement('div');
    message.className = 'notice overlap-warning wide';
    message.setAttribute('role', 'alert');
    message.innerHTML = `<strong>${h(error.technician)} tiene otro trabajo en ese horario</strong>
      <ul>${error.conflicts.map(conflict => `<li>${h(conflict.subject)} · ${plannedDate(conflict.due_date)} · ${h(visitRange(conflict))}</li>`).join('')}</ul>
      <p>${data.reopen ? 'Podés cancelar la reapertura o confirmar la superposición.' : 'Podés ajustar el horario o confirmar la superposición.'}</p>`;
    if (!warning) {
      const errorSlot = form.querySelector('.error');
      (errorSlot.closest('.buttons') ?? errorSlot).before(message);
      form.oninput = () => {
        if (message.hidden) return;
        message.hidden = true;
        button.textContent = form.dataset.overlapLabel;
        delete form.dataset.overlapSignature;
        delete form.dataset.overlapConfirmation;
      };
    }
    message.hidden = false;
    form.dataset.overlapLabel ??= button.textContent;
    form.dataset.overlapSignature = signature;
    form.dataset.overlapConfirmation = error.confirmation;
    button.textContent = data.reopen ? 'Reabrir con superposición' : 'Guardar con superposición';
    message.scrollIntoView({block:'nearest'});
    return false;
  }
}

function setActionPanel(card, name, open) {
  const panel = card.querySelector(`[data-action-panel="${name}"]`);
  card.querySelector(`[data-action-toggle="${name}"]`).setAttribute('aria-expanded', String(open));
  panel.hidden = !open;
  return panel;
}

function actionConsultation(action) {
  const visit = action.kind === 'Agendar visita';
  const status = action.status === 'Completada' ? (visit ? 'Realizado' : 'Listo') : action.status;
  const fields = [
    [visit ? 'Técnico' : 'Responsable', action.owner], [visit ? 'Fecha y horario' : 'Fecha prevista', actionSchedule(action)],
    ...(visit ? [['Ubicación', action.visit_location], ['Servicio', action.service], ['Turno', action.shift],
      ['Pedido vinculado', action.service_order_id && '#' + action.service_order_id]] : []),
  ].filter(([,value]) => value);
  return `<section class="drawer-group" data-action-consultation><div class="drawer-summary"><h3>${visit ? 'Datos de la visita' : 'Datos de la acción'}</h3>${statusBadge(status)}</div>
    <dl>${fields.map(([label,value]) => `<div><dt>${label}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>
    ${action.completed_at ? `<p class="muted">Registró ${h(action.completed_by)} · ${displayDate(action.completed_at)}</p>` : ''}
    ${action.source_action_id ? `<p class="muted">Vinculada a la acción #${action.source_action_id}</p>` : ''}
    ${action.note ? `<h4>${visit ? 'Indicaciones' : h(quickActionDetails[action.kind].note)}</h4><p class="drawer-text">${h(action.note)}</p>` : ''}
    ${action.waiting_for && action.status !== 'Completada' ? `<p class="notice">En espera de ${h(action.waiting_for)}</p>` : ''}
    ${action.kind === 'Solicitar cotización' ? quoteDetails(action) : ''}
    ${action.kind === 'Solicitar facturación' ? billingDetails(action) : ''}
    ${action.kind === 'Pedir servicio' ? serviceOrderDetails(action) : ''}
    ${action.observation ? `<h4>Observación</h4><p class="drawer-text">${h(action.observation)}</p>` : ''}
    </section>`;
}

function updateActionCards(container, incoming, drafts) {
  const cards = new Map([...container.children].map(card => [card.dataset.card, card]));
  const focused = document.activeElement;
  const focusedButton = container.contains(focused) ? focused?.closest('[data-action-toggle]') : null;
  const focusedCard = focusedButton?.closest('[data-card]');
  let cursor = container.firstElementChild;
  for (const next of [...incoming.children]) {
    let card = next;
    const current = cards.get(next.dataset.card);
    const pendingForm = current && [...current.querySelectorAll('form')].find(form =>
      drafts.dirty(form) || form.hasAttribute('aria-busy'));
    if (current?.isEqualNode(next)) card = current;
    else if (current?.querySelector('[data-action-panel]:not([hidden])') && (pendingForm || ['.action-edit', '[data-complete]'].every(selector =>
      Boolean(current.querySelector(selector)) === Boolean(next.querySelector(selector))))) {
      current.className = next.className;
      current.querySelector('.action-view').replaceWith(next.querySelector('.action-view'));
      current.querySelector('.action-facts').replaceWith(next.querySelector('.action-facts'));
      card = current;
    } else if (current?.querySelector('.action-detail:not([hidden])')) {
      setActionPanel(next, 'detail', true);
    }
    if (card !== cursor) container.insertBefore(card, cursor);
    cursor = card.nextElementSibling;
  }
  while (cursor) {
    const obsolete = cursor;
    cursor = cursor.nextElementSibling;
    obsolete.remove();
  }
  if (container.contains(focused) && document.activeElement !== focused) focused.focus({preventScroll:true});
  else if (focusedCard && document.activeElement === document.body) {
    container.querySelector(`#${focusedCard.id} [data-action-toggle="${focusedButton.dataset.actionToggle}"]`)?.focus({preventScroll:true});
  }
}

async function detailPage() {
  const views = visibleViews(activePerson);
  const remembered = workState('return');
  const fromList = remembered?.caseId === id && (views.includes(remembered.path) || remembered.path === '/buscar');
  const listing = fromList ? remembered.path : ['/', '/mis-pendientes', '/agenda'].find(view => views.includes(view)) ?? views[0];
  const backPath = fromList && typeof remembered.route === 'string' && remembered.route.split('?')[0] === listing ? h(remembered.route) : listing;
  const back = backPath ? `<a href="${backPath}">${h(listing === '/buscar' ? 'Buscar casos' : profileScreens[listing])}</a>${icon('chevron-right')}` : '';
  page.classList.add('case-page');
  page.innerHTML = `<nav class="case-breadcrumb" aria-label="Ubicación">${back}<span aria-current="page">Caso #${id}</span>
    <button type="button" data-case-pdf>${icon('file-text')} Descargar PDF</button></nav>` + syncNotice +
    '<p id="case-feedback" class="notice success-note" role="status" hidden></p><div id="detail" class="case-file"></div>';
  const region = page.querySelector('#detail');
  const compact = matchMedia('(max-width: 700px)');
  const desktopDrawer = matchMedia('(min-width: 761px)');
  const drafts = casePageDrafts = caseDrafts();
  let choices = await api('options');
  const caseRoute = 'cases/' + id;
  let currentRow;
  let drawer;
  let snapshot;
  let historySnapshot;
  let requested = 0;
  let applied = 0;
  page.querySelector('[data-case-pdf]').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const report = await api(caseRoute);
      downloadWorkflowFile(casePdf(report),'application/pdf',workflowFilename('Aercom-Caso',report.id,report.id,'pdf'));
    } catch (error) { showDetailError(error); }
    finally { button.disabled = false; }
  };

  function markup(row) {
    return `<div class="case-header">
      <header id="detail-heading"><div class="case-title"><h1>${h(row.subject)}</h1>${caseStatus(row)}</div>
        <p>Alta · <time datetime="${h(row.created_at)}">${displayDate(row.created_at)}</time>${row.work_reference ? ' · Trabajo ' + h(row.work_reference) : ''}</p>
      </header>
      <div id="case-editor" class="case-editor">${row.closed_at || row.canEdit === false ? '' :
        `<details><summary class="button">${icon('pencil')}Editar datos del caso</summary>
        <form id="edit-case" data-version="${row.version}" class="panel fields two">${caseInputs(choices, row)}
          <div class="wide">${submit('Guardar datos')}</div></form></details>`}</div>
      </div>
      <details class="panel case-info" id="case-overview" open>
        <summary>${icon('file-text')}Datos del caso${icon('chevron-right')}</summary>
        <div id="case-summary">${caseSummary(row)}</div>
      </details>
      ${nextActionPanel(row)}
      ${caseAttention(row)}
      <div class="case-layout">
        <section class="panel case-actions" aria-labelledby="case-actions-title">
          <div id="action-editor" class="case-actions-head">${quickActionPanel(choices, row.closed_at || row.canAddActions === false)}</div>
          <div id="actions">${caseActions(row, choices)}</div>
        </section>
        <details class="panel case-history">
          <summary>${icon('history')}Historial${icon('chevron-right')}</summary>
          <div id="history">${row.history.length ? historyEntries(row.history) : '<p class="muted">Sin entradas para mostrar.</p>'}</div>
        </details>
      </div>`;
  }

  function arrangeCaseDetails() {
    const overview = region.querySelector('#case-overview');
    if (!overview) return;
    const editor = region.querySelector('#case-editor');
    const next = region.querySelector('#next');
    const focused = document.activeElement;
    if (compact.matches) {
      next.after(overview);
      overview.append(editor);
    } else {
      next.before(overview);
      region.querySelector('.case-header').append(editor);
    }
    overview.open = !compact.matches || Boolean(editor.querySelector('details[open]'));
    if (editor.contains(focused) && document.activeElement !== focused) focused.focus({preventScroll:true});
  }

  function showDetailError(error) {
    const notice = page.querySelector('#sync-notice');
    notice.textContent = error.message;
    notice.hidden = false;
  }

  function inlineSaveAllowed(form) {
    if (currentRow.closed_at) return false;
    if (form.id === 'edit-case') return currentRow.canEdit !== false;
    if (form.id === 'new-action') return currentRow.canAddActions !== false && choices.quickActions.includes(form.dataset.kind);
    const action = currentRow.actions.find(item => item.id === Number(form.dataset.action));
    return action && action.status !== 'Completada' && ('complete' in form.dataset ? action.canComplete : action.canEdit) !== false;
  }

  function selectActionTab(tab, focus = false) {
    for (const option of region.querySelectorAll('[role="tab"]')) {
      const selected = tab === option;
      option.setAttribute('aria-selected', String(selected));
      option.tabIndex = selected ? 0 : -1;
      region.querySelector('#' + option.getAttribute('aria-controls')).hidden = !selected;
    }
    if (focus) tab.focus();
  }

  function dismissDrawer(saved = false) {
    if (!drawer) return true;
    const {dialog, form, trigger, restore, scrollTop} = drawer;
    if (!saved && (drawer.saving || (form && !drafts.allow(form)))) return false;
    drafts.end(form);
    drawer = undefined;
    dialog.close();
    dialog.remove();
    document.documentElement.classList.remove('drawer-open');
    window.scrollTo({top:scrollTop, behavior:'instant'});
    const target = (trigger?.isConnected && trigger) || restore?.() || region.querySelector('[role="tab"][aria-selected="true"]');
    target?.focus({preventScroll:true});
    return true;
  }

  function presentDrawer({title, kind, body, saveLabel, secondary, trigger, restore, save, afterSave, validate, prefill, attachments, setup, fromDrawer = false}) {
    const previous = drawer;
    if (!dismissDrawer()) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'action-drawer';
    dialog.setAttribute('aria-labelledby', 'action-drawer-title');
    dialog.setAttribute('aria-describedby', 'action-drawer-context');
    const content = `<div class="drawer-body">${body}${save ? '<p class="drawer-record-notice notice" role="status" hidden></p><p class="error" role="alert"></p>' : ''}</div>
      <footer class="drawer-footer"><span class="drawer-saving muted" role="status"></span>
        <div class="buttons"><button type="button" data-close-drawer>${save ? 'Cancelar' : 'Cerrar'}</button>
        ${secondary ? `<button type="button" data-drawer-secondary>${h(secondary.label)}</button>` : ''}
        ${save ? `<button type="submit" class="primary">${saveLabel}</button>` : ''}</div></footer>`;
    dialog.innerHTML = `<header class="drawer-header"><span class="case-symbol">${actionIcon(kind)}</span>
      <div><h2 id="action-drawer-title" tabindex="-1">${h(title)}</h2>
      <p id="action-drawer-context">Caso #${id} · ${h(currentRow.subject)}</p></div>
      <button type="button" class="drawer-close" data-close-drawer aria-label="Cerrar panel"><span aria-hidden="true">×</span></button></header>
      ${save ? `<form class="drawer-content">${content}</form>` : `<div class="drawer-content">${content}</div>`}`;
    const form = dialog.querySelector('form');
    if (prefill && form?.elements.note) form.elements.note.value = prefill;
    const opened = {dialog, form, trigger:fromDrawer ? previous?.trigger : trigger,
      restore:fromDrawer ? previous?.restore : restore, scrollTop:window.scrollY, validate, saving:false};
    drawer = opened;
    for (const button of dialog.querySelectorAll('[data-close-drawer]')) button.onclick = () => dismissDrawer();
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      dismissDrawer();
    });
    dialog.addEventListener('click', previewQuotePhoto);
    dialog.addEventListener('click', handleActionTools);
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const controls = [...dialog.querySelectorAll('button,input,select,textarea,a[href]')].filter(control =>
        !control.disabled && control.tabIndex >= 0 && control.getClientRects().length);
      const focused = document.activeElement;
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (focused !== edge && !(event.shiftKey && focused.id === 'action-drawer-title')) return;
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
    });
    const alternative = dialog.querySelector('[data-drawer-secondary]');
    if (alternative) alternative.onclick = secondary.run;
    setup?.(dialog);
    if (form) {
      form.quoteFileLimits = choices.quoteFileLimits;
      bindQuoteInputs(form, attachments);
      bindBillingInputs(form);
      bindVisitResult(form);
      drafts.start(form);
      const saving = form.querySelector('.drawer-saving');
      bindForm(form, async data => {
        if (opened.saving || validate?.(currentRow)?.blocked) return;
        opened.saving = true;
        for (const button of dialog.querySelectorAll('[data-close-drawer],[data-drawer-secondary]')) button.disabled = true;
        saving.textContent = 'Guardando…';
        try {
          if (!await save(form, data)) return;
          dismissDrawer(true);
          await refresh(true).catch(showDetailError);
          afterSave?.();
        } finally {
          opened.saving = false;
          saving.textContent = '';
          for (const button of dialog.querySelectorAll('[data-close-drawer],[data-drawer-secondary]')) button.disabled = false;
          if (drawer === opened) updateDrawerAvailability();
        }
      });
    }
    document.body.append(dialog);
    document.documentElement.classList.add('drawer-open');
    dialog.showModal();
    dialog.querySelector('#action-drawer-title').focus({preventScroll:true});
    updateDrawerAvailability();
  }

  function updateDrawerAvailability() {
    if (!drawer?.validate) return;
    const {dialog, form, saving, validate} = drawer;
    const {message, blocked, secondaryAllowed, visible = true} = validate(currentRow);
    if (!visible && !saving && !drafts.dirty(form)) {
      dismissDrawer(true);
      return;
    }
    const notice = dialog.querySelector('.drawer-record-notice');
    if (notice) {
      notice.hidden = !message;
      notice.textContent = message ?? '';
    }
    const summary = dialog.querySelector('[data-action-consultation]');
    if (summary) summary.hidden = !visible;
    if (form) {
      const submit = form.querySelector('[type=submit]');
      submit.dataset.unavailable = String(Boolean(blocked));
      submit.disabled = saving || Boolean(blocked);
    }
    const secondary = dialog.querySelector('[data-drawer-secondary]');
    if (secondary) secondary.disabled = saving || !secondaryAllowed;
  }

  async function openComputationEditor(action, {selectedId, blank, trigger, fromDrawer} = {}) {
    const endpoint = caseRoute + '/computations';
    const startingDrawer = drawer;
    const all = (await api(endpoint)).filter(item => item.quote_id === action.id);
    if (fromDrawer && drawer !== startingDrawer) return;
    const editable = action.canEdit !== false && !currentRow.closed_at;
    const current = blank ? null : all.find(item => item.id === selectedId) ?? all[0];
    const budgetNumber = action.workflow?.quote_reference ?? '';
    const body = current?.body ?? {
      responsible:action.owner,client:currentRow.client,service:currentRow.subject,equipment:currentRow.equipment,
      budget_number:budgetNumber,blocks:[{label:currentRow.equipment || 'Trabajo',equipment:currentRow.equipment,lines:[]}],
    };
    const picker = `<div class="buttons workflow-tools">${all.length ? `<label>Cómputo<select data-budget-choice>
      ${!current ? '<option value="">Nuevo cómputo</option>' : ''}
      ${all.map(item => `<option value="${item.id}"${current?.id === item.id ? ' selected' : ''}>Cómputo #${item.id} · v${item.version}</option>`).join('')}</select></label>` : ''}
      ${current && editable ? '<button type="button" data-new-budget>Nuevo cómputo</button>' : ''}
      ${current ? '<button type="button" data-download-budget>Descargar Excel</button>' : ''}</div>`;
    let saved;
    presentDrawer({
      title:'Cómputo de presupuesto',kind:action.kind,body:picker + computationFields(body),saveLabel:'Guardar cómputo',
      trigger,fromDrawer,restore:() => region.querySelector(`#accion-${action.id} [data-action-toggle="detail"]`),
      validate:row => {
        const latest = row.actions.find(item => item.id === action.id);
        return {visible:Boolean(latest),blocked:row.closed_at || latest?.canEdit === false,
          message:row.closed_at || latest?.canEdit === false ? 'La cotización solo admite consultas.' : ''};
      },
      setup:dialog => {
        bindComputationFields(dialog.querySelector('.drawer-body'), editable);
        const reopen = options => openComputationEditor(action, {...options,fromDrawer:true}).catch(showDetailError);
        dialog.querySelector('[data-budget-choice]')?.addEventListener('change', event => {
          reopen({selectedId:Number(event.target.value)});
          event.target.value = current?.id ?? '';
        });
        dialog.querySelector('[data-new-budget]')?.addEventListener('click', () => reopen({blank:true}));
        dialog.querySelector('[data-download-budget]')?.addEventListener('click', () => {
          const reference = budgetNumber || body.budget_number;
          downloadWorkflowFile(budgetWorkbook(body, {reference,date:plannedDate(current.saved_at.slice(0,10))}),
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            workflowFilename('Computo', reference, currentRow.id, 'xlsx'));
        });
      },
      save:editable ? async form => {
        saved = await api(endpoint + (current ? '/' + current.id : ''), current ? 'PUT' : 'POST',
          {quote_id:action.id,version:current?.version,body:readComputation(form)});
        const feedback = page.querySelector('#case-feedback');
        feedback.textContent = 'Cómputo guardado · Versión ' + saved.version + '.';
        feedback.hidden = false;
        return true;
      } : undefined,
      afterSave:editable ? () => openComputationEditor(action, {selectedId:saved.id,trigger}).catch(showDetailError) : undefined,
    });
  }

  function installOrderForm(form, source, action) {
    if (!form) return;
    bindServiceOrderFields(form, async () => {
      const list = await api(caseRoute + '/computations?purpose=order' + (action ? '&order_id=' + action.id : ''));
      return list.filter(item => (!source || source.id === item.quote_id) && item.body.blocks.some(block => block.lines.length));
    });
  }

  function openWarehouseEditor(action, trigger) {
    if (action.canEdit === false || action.status === 'Completada' || currentRow.closed_at) return;
    const lines = action.workflow?.order_lines ?? [];
    presentDrawer({
      title:'Almacén y recepción',kind:action.kind,trigger,fromDrawer:Boolean(drawer),saveLabel:'Guardar registros',
      body:`<p class="drawer-context-data">Pedido Nº ${h(action.workflow.order_number || action.id)}</p>${warehouseEditorFields(lines)}`,
      restore:() => region.querySelector(`#accion-${action.id} [data-action-toggle="detail"]`),
      validate:row => {
        const latest = row.actions.find(item => item.id === action.id);
        const blocked = !latest || row.closed_at || latest.status === 'Completada' || latest.canEdit === false;
        return {visible:Boolean(latest),blocked,message:blocked ? 'El pedido solo admite consultas.' :
          latest.version !== action.version ? 'El pedido cambió después de abrirlo. Revisá la versión actual.' : ''};
      },
      save:async form => {
        await api(caseRoute + '/actions/' + action.id, 'PUT', {version:action.version,order_materials:readWarehouseEditor(form)});
        const feedback = page.querySelector('#case-feedback');
        feedback.textContent = 'Almacén y recepción actualizados.';
        feedback.hidden = false;
        return true;
      },
    });
  }

  function handleActionTools(event) {
    const button = event.target.closest('[data-open-computations],[data-quote-handoff],[data-download-order],[data-order-materials],[data-order-invoice]');
    if (!button) return;
    const {openComputations, quoteHandoff, downloadOrder, orderMaterials, orderInvoice} = button.dataset;
    const action = currentRow.actions.find(item => item.id === Number(openComputations ?? quoteHandoff ?? downloadOrder ?? orderMaterials ?? orderInvoice));
    if (!action) return;
    if (openComputations) openComputationEditor(action, {trigger:button,fromDrawer:Boolean(drawer)}).catch(showDetailError);
    if (quoteHandoff && action.workflow?.quote_stage === 'Aprobada') {
      openActionDrawer('create', {kind:'Pedir servicio',source:action,fromDrawer:Boolean(drawer),trigger:button,
        prefill:action.note || currentRow.subject});
    }
    if (downloadOrder) downloadWorkflowFile(serviceOrderWorkbook(currentRow, action),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      workflowFilename('Pedido-de-servicio', action.workflow?.order_number || action.id, currentRow.id, 'xlsx'));
    if (orderMaterials) openWarehouseEditor(action, button);
    if (orderInvoice) openActionDrawer('create', {kind:'Solicitar facturación',source:action,fromDrawer:Boolean(drawer),trigger:button,
      prefill:action.note || currentRow.subject});
  }

  function openActionDrawer(mode, {action, kind = action?.kind, trigger, restore, orderId, prefill, source, fromDrawer} = {}) {
    const read = mode === 'detail';
    const edit = mode === 'edit';
    const reopen = mode === 'reopen';
    const visit = kind === 'Agendar visita';
    const available = record => record && record.status !== 'Completada';
    const canChange = (record, operation) => operation === 'reopen'
      ? record?.canReopen === true : available(record) && (operation === 'detail' ? record.canComplete : record.canEdit) !== false;
    const complete = read && !currentRow.closed_at && canChange(action, mode);
    const alternative = read && (action.canReopen === true ? 'reopen' : canChange(action, 'edit') ? 'edit' : '');
    const name = existingActionLabel(kind);
    const title = read ? name : reopen ? 'Reabrir acción' : edit ? 'Editar ' + name.toLocaleLowerCase('es-AR') : kind;
    const validate = row => {
      const latest = action && row.actions.find(item => item.id === action.id);
      const secondaryAllowed = !row.closed_at && alternative && canChange(latest, alternative);
      const handoff = source && kind === 'Pedir servicio' && row.actions.some(item => item.id === source.id && item.workflow?.quote_stage === 'Aprobada') &&
        visibleViews(activePerson).includes('/cotizaciones');
      const allowed = action ? canChange(latest, mode) : handoff || row.canAddActions !== false && choices.quickActions.includes(kind);
      const visible = !action || Boolean(latest);
      if (row.closed_at || !allowed) return {visible, secondaryAllowed, blocked:true, message:'La acción ya no admite cambios. Podés copiar lo ingresado antes de cerrar.'};
      if (latest && latest.version !== action.version) return {visible, secondaryAllowed, message:'La acción cambió mientras la tenías abierta. El guardado verifica la versión original.'};
      return {visible, secondaryAllowed};
    };
    const save = !read || complete ? async (form, data) => {
      const target = caseRoute + '/actions' + (action ? '/' + action.id : '');
      const payload = action ? {...data, version:action.version, complete, ...(reopen && {reopen:true})} :
        {...data, kind, status:'Pendiente', ...(orderId && {service_order_id:Number(orderId)}), ...(source && {source_action_id:source.id})};
      if (!await submitAction(form, target, action ? 'PUT' : 'POST', payload)) return false;
      const feedback = page.querySelector('#case-feedback');
      feedback.textContent = reopen ? 'Acción reabierta. Podés continuar desde Pendientes.' :
        complete ? (visit ? 'Visita guardada como realizada.' : 'Acción guardada como lista.') :
        edit ? (visit ? 'Cambios de la visita guardados.' : 'Cambios guardados.') : visit ? 'Visita agendada.' : 'Acción registrada.';
      feedback.hidden = false;
      return true;
    } : undefined;
    const body = reopen ? `<fieldset class="fields drawer-group"><legend>Nuevo estado</legend>
        <p>La acción vuelve a Pendientes. El cierre anterior queda registrado en el historial.</p>
        <label>Estado<select name="status"><option>Pendiente</option><option>En curso</option></select></label></fieldset>${actionConsultation(action)}`
      : read ? actionConsultation(action) + actionTools(currentRow, action) + (visit && complete
      ? `<fieldset class="fields drawer-group"><legend>Registrar resultado</legend>${visitResultInputs(choices)}</fieldset>`
      : complete && kind === 'Solicitar facturación' ? workflowGroup('Factura emitida', invoiceReferenceInput(action), true) : '') :
        (orderId ? `<p class="notice">Visita vinculada al pedido #${h(orderId)}.</p>` : '') +
        (kind === 'Solicitar facturación' ? `<p class="drawer-context-data"><strong>${h(currentRow.client)}</strong> · ${h(currentRow.subject)}</p>` : '') +
        (source ? `<p class="notice">${source.kind === 'Pedir servicio' ? 'Pedido vinculado' : 'Cotización aprobada'} #${source.id}
          ${source.workflow?.quote_reference ? ' · ' + h(source.workflow.quote_reference) : ''}</p>` : '') +
        actionInputs(choices, action, kind, true, {...currentRow,source,handoff:Boolean(source && kind === 'Pedir servicio')});
    const saveLabel = reopen ? 'Reabrir acción' : complete ? (visit ? 'Registrar como realizado' : 'Marcar listo') : 'Guardar cambios';
    const secondary = alternative ? {label:alternative === 'reopen' ? 'Reabrir' : 'Editar', run:() => {
      const latest = currentRow.actions.find(item => item.id === action.id);
      if (!currentRow.closed_at && canChange(latest, alternative)) openActionDrawer(alternative, {action:latest, fromDrawer:true});
    }} : null;
    const afterSave = complete || reopen ? () =>
      selectActionTab(region.querySelector(reopen ? '#case-pending-title' : '#case-completed-title'), true) : undefined;
    presentDrawer({title, kind, body, saveLabel, secondary, trigger, restore, save, afterSave,
      validate, prefill, attachments:action?.attachments, fromDrawer,setup:dialog => installOrderForm(dialog.querySelector('form'),source,action)});
  }

  function openCaseAction(card, name = 'detail', trigger) {
    if (!card) return;
    const panel = card.closest('[role="tabpanel"]');
    selectActionTab(region.querySelector('#' + panel.getAttribute('aria-labelledby')));
    const button = card.querySelector(`[data-action-toggle="${name}"]`);
    if (button && (name === 'reopen' || desktopDrawer.matches && Object.hasOwn(quickActionDetails, card.dataset.kind))) {
      const action = currentRow.actions.find(item => item.id === Number(card.dataset.card));
      if (!action || name === 'reopen' && action.canReopen !== true) return;
      openActionDrawer(name, {action, trigger:trigger ?? button,
        restore:() => region.querySelector(`#${card.id} [data-action-toggle="${name}"]`)});
      return;
    }
    if (button?.getAttribute('aria-expanded') === 'false') button.click();
    card.scrollIntoView({block:'nearest'});
    if (name === 'detail') button?.focus({preventScroll:true});
  }

  function bindEditors(container, row) {
    const editor = container.querySelector('.quick-editor');
    if (editor) {
      const form = editor.querySelector('form');
      const menu = container.querySelector('.action-menu');
      editor.querySelector('summary').onclick = event => {
        if (editor.open && (form.hasAttribute('aria-busy') || !drafts.allow(form))) event.preventDefault();
      };
      editor.addEventListener('toggle', () => {
        if (editor.open) return;
        drafts.end(form);
        delete form.dataset.orderId;
        delete form.dataset.prefill;
      });
      for (const button of container.querySelectorAll('[data-quick]')) {
        button.onclick = async () => {
          const kind = button.dataset.quick;
          if (editor.open && form.dataset.kind === kind) return;
          if (form.hasAttribute('aria-busy') || !drafts.allow(form)) return;
          drafts.end(form);
          menu.open = false;
          if (desktopDrawer.matches) {
            const {orderId, prefill} = form.dataset;
            editor.open = false;
            delete form.dataset.orderId;
            delete form.dataset.prefill;
            openActionDrawer('create', {kind, orderId, prefill, trigger:menu.querySelector('summary'),
              restore:() => region.querySelector('.action-menu summary')});
            return;
          }
          form.dataset.kind = kind;
          if (kind !== 'Agendar visita') delete form.dataset.orderId;
          delete form.dataset.overlapSignature;
          delete form.dataset.overlapLabel;
          delete form.dataset.requestKey;
          form.oninput = null;
          form.onreset = null;
          editor.querySelector('summary').textContent = kind;
          editor.hidden = false;
          editor.open = true;
          if (kind === 'Agendar visita') {
            form.innerHTML = '<p class="wide muted" role="status">Cargando técnicos…</p>';
          }
          let latest;
          try { latest = kind === 'Agendar visita' ? await api('options') : choices; }
          catch (error) {
            if (form.dataset.kind === kind) editor.open = false;
            showDetailError(error);
            return;
          }
          if (!editor.open || form.dataset.kind !== kind) return;
          const linkNotice = form.dataset.orderId && kind === 'Agendar visita'
            ? `<p class="muted wide">Visita vinculada al pedido #${h(form.dataset.orderId)}.</p>` : '';
          const cancel = '<button type="button" data-cancel-action>Cancelar</button>';
          form.innerHTML = linkNotice + actionInputs(latest, null, kind, false, currentRow) +
            `<div class="wide">${submit('Guardar acción', cancel)}</div>`;
          form.quoteFileLimits = latest.quoteFileLimits;
          bindQuoteInputs(form);
          bindBillingInputs(form);
          installOrderForm(form);
          form.querySelector('[data-cancel-action]').onclick = () => {
            if (form.hasAttribute('aria-busy') || !drafts.allow(form)) return;
            drafts.end(form);
            delete form.dataset.orderId;
            delete form.dataset.prefill;
            editor.open = false;
            region.querySelector('.action-menu summary')?.focus();
          };
          if (kind === 'Agendar visita' && form.dataset.prefill) {
            form.elements.note.value = form.dataset.prefill;
            delete form.dataset.prefill;
          }
          drafts.start(form);
          form.elements.owner_id.focus();
        };
      }
      bindForm(form, async data => {
        if (!inlineSaveAllowed(form)) throw new Error('La acción ya no admite cambios.');
        if (!await submitAction(form, caseRoute + '/actions', 'POST',
          {...data, kind:form.dataset.kind, status:'Pendiente',
            ...(form.dataset.orderId && {service_order_id:Number(form.dataset.orderId)})})) return;
        drafts.end(form);
        delete form.dataset.orderId;
        editor.open = false;
        await refresh(true);
        region.querySelector('.action-menu summary')?.focus();
      });
    }
    for (const form of container.querySelectorAll('form:not(#new-action)')) {
      if (form.id === 'edit-case') bindEquipment(form, choices, row.equipment_id);
      form.quoteFileLimits = choices.quoteFileLimits;
      bindQuoteInputs(form, row.actions.find(action => action.id === Number(form.dataset.action))?.attachments);
      bindBillingInputs(form);
      installOrderForm(form, null, row.actions.find(action => action.id === Number(form.dataset.action)));
      bindVisitResult(form);
      const target = form.id === 'edit-case' ? caseRoute : caseRoute + '/actions/' + form.dataset.action;
      const details = form.closest('details');
      const card = form.closest('[data-card]');
      const actionPanel = form.closest('[data-action-panel]');
      bindForm(form, async data => {
        if (!inlineSaveAllowed(form)) throw new Error('El registro ya no admite cambios.');
        if (!await submitAction(form, target, 'PUT',
          {...data, version:Number(form.dataset.version), complete:'complete' in form.dataset})) return;
        drafts.end(form);
        if (details) details.open = false;
        if (actionPanel) setActionPanel(card, actionPanel.dataset.actionPanel, false);
        if ('complete' in form.dataset) {
          const completed = row.actions.find(action => action.id === Number(form.dataset.action));
          const feedback = page.querySelector('#case-feedback');
          feedback.textContent = completed?.kind === 'Agendar visita' ? 'Visita guardada como realizada.' : 'Acción guardada como lista.';
          feedback.hidden = false;
        }
        await refresh(true);
        if ('complete' in form.dataset) selectActionTab(region.querySelector('#case-completed-title'), true);
      });
      const summary = details?.querySelector('summary');
      if (summary) summary.onclick = event => {
        if (details.open && (form.hasAttribute('aria-busy') || !drafts.allow(form))) event.preventDefault();
      };
      details?.addEventListener('toggle', () => {
        if (!details.isConnected) return;
        if (details.open) drafts.start(form);
        else {
          drafts.end(form);
          refresh(true).catch(showDetailError);
        }
      });
      const cancel = form.querySelector('[data-cancel-edit]');
      if (cancel) cancel.onclick = () => {
        if (form.hasAttribute('aria-busy') || !drafts.allow(form)) return;
        drafts.end(form);
        form.reset();
        (form.elements.quote_technicians ?? form.elements.owner_id).dispatchEvent(new Event('input', {bubbles:true}));
        form.querySelector('.error').textContent = '';
        setActionPanel(card, 'edit', false);
        card.querySelector('[data-action-toggle="edit"]').focus();
        refresh(true).catch(showDetailError);
      };
    }
    for (const button of container.querySelectorAll('[data-action-toggle]')) {
      button.onclick = async () => {
        const card = button.closest('[data-card]');
        const name = button.dataset.actionToggle;
        if (name === 'reopen' || desktopDrawer.matches && Object.hasOwn(quickActionDetails, card.dataset.kind)) {
          openCaseAction(card, name, button);
          return;
        }
        const open = button.getAttribute('aria-expanded') === 'false';
        const form = card.querySelector(`[data-action-panel="${name}"] form`);
        if (!open && form && (form.hasAttribute('aria-busy') || !drafts.allow(form))) return;
        const panel = setActionPanel(card, name, open);
        if (form) {
          if (open) drafts.start(form);
          else {
            drafts.end(form);
            form.reset();
            form.elements.quote_technicians?.dispatchEvent(new Event('input', {bubbles:true}));
            refresh(true).catch(showDetailError);
          }
        }
        if (!open || name !== 'edit') return;
        const owner = panel.querySelector('select[name=owner_id]');
        owner.focus();
        const visit = row.actions.find(action => action.id === Number(card.dataset.card));
        if (visit?.kind !== 'Agendar visita') return;
        try {
          const latest = await api('options');
          if (!panel.isConnected || panel.hidden) return;
          const selected = owner.value;
          owner.innerHTML = '<option value="">Seleccionar técnico</option>' +
            userOptions(techniciansOnly(latest.users), selected, Number(selected) === visit.owner_id ? visit.owner : '');
        } catch (error) { showDetailError(error); }
      };
    }
  }

  function render(row) {
    const next = document.createElement('div');
    next.innerHTML = markup(row);
    const latestHistory = JSON.stringify(row.history);
    bindEditors(next, row);
    if (!region.firstElementChild) {
      historySnapshot = latestHistory;
      region.replaceChildren(...next.childNodes);
      arrangeCaseDetails();
      return;
    }
    const retained = [...region.querySelectorAll('form')].filter(form =>
      (drafts.dirty(form) || form.hasAttribute('aria-busy')) && !inlineSaveAllowed(form));
    for (const form of retained) {
      form.querySelector('.error').textContent = 'El registro ya no admite cambios. Podés copiar lo ingresado antes de cerrar.';
    }
    const history = region.querySelector('#history');
    const incomingHistory = next.querySelector('#history');
    if (historySnapshot !== latestHistory) {
      const expanded = new Set([...history.querySelectorAll('.timeline-record[open]')].map(entry => entry.parentElement.textContent));
      for (const entry of incomingHistory.querySelectorAll('.timeline-record')) {
        if (expanded.has(entry.parentElement.textContent)) entry.open = true;
      }
      const more = history.querySelector('[data-history-more]');
      const wasFocused = more === document.activeElement;
      toggleHistory(incomingHistory, more?.getAttribute('aria-expanded') === 'true');
      history.replaceChildren(...incomingHistory.childNodes);
      historySnapshot = latestHistory;
      if (wasFocused) history.querySelector('[data-history-more]')?.focus({preventScroll:true});
    }
    for (const selector of ['#detail-heading', '#case-summary', '#next', '#case-attention', '#case-editor', '#action-editor']) {
      const current = region.querySelector(selector);
      const replacement = next.querySelector(selector);
      if (retained.some(form => current.contains(form))) continue;
      const canKeepOpen = selector === '#action-editor'
        ? drafts.dirty(current.querySelector('form')) ||
          current.querySelector('.quick-actions')?.isEqualNode(replacement.querySelector('.quick-actions'))
        : replacement.querySelector('details');
      if (current.querySelector('details[open]') && canKeepOpen) continue;
      if (!current.isEqualNode(replacement)) current.replaceWith(replacement);
    }
    for (const {key} of retained.some(form => form.closest('[data-card]')) ? [] : caseActionSections) {
      const count = `#case-${key}-title .action-count`;
      const list = `#case-${key}-actions`;
      region.querySelector(count).textContent = next.querySelector(count).textContent;
      updateActionCards(region.querySelector(list), next.querySelector(list), drafts);
    }
    drafts.prune();
  }

  async function refresh(force = false) {
    const sequence = ++requested;
    const [row, options] = await Promise.all([api(caseRoute), api('options')]);
    if (sequence < applied) return;
    applied = sequence;
    const state = JSON.stringify([officeDayKey(), row, options]);
    if (!force && state === snapshot) return;
    snapshot = state;
    choices = options;
    currentRow = row;
    render(row);
    updateDrawerAvailability();
  }
  await refresh();
  region.addEventListener('click', event => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) selectActionTab(tab);
    const next = event.target.closest('[data-open-next]');
    if (next) {
      event.preventDefault();
      openCaseAction(region.querySelector('#accion-' + next.dataset.openNext), 'detail', next);
    }
    const history = event.target.closest('[data-history-more]');
    if (history) toggleHistory(region.querySelector('#history'), history.getAttribute('aria-expanded') === 'false');
    previewQuotePhoto(event);
    handleActionTools(event);
    const menu = region.querySelector('.action-menu[open]');
    if (menu && !menu.contains(event.target)) menu.open = false;
  });
  region.addEventListener('keydown', event => {
    const menu = event.target.closest('.action-menu[open]');
    if (menu && event.key === 'Escape') {
      menu.open = false;
      menu.querySelector('summary').focus();
      return;
    }
    const tab = event.target.closest('[role="tab"]');
    if (!tab) return;
    const tabs = [...region.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(tab);
    const destinations = {Home:tabs[0], End:tabs.at(-1),
      ArrowRight:tabs[index + 1] ?? tabs[0], ArrowLeft:tabs[index - 1] ?? tabs.at(-1)};
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    selectActionTab(destinations[event.key], true);
  });
  compact.addEventListener('change', arrangeCaseDetails);
  const params = new URLSearchParams(pageLocation.search);
  const serviceRequest = params.get('pedido');
  if (serviceRequest && /^\d+$/.test(serviceRequest)) {
    const request = region.querySelector('#accion-' + serviceRequest);
    if (request?.dataset.kind === 'Pedir servicio') {
      const schedule = region.querySelector('[data-quick="Agendar visita"]');
      const openOrder = request.querySelector('form[data-complete]');
      if (schedule && openOrder) {
        const editor = region.querySelector('#new-action');
        editor.dataset.prefill = request.querySelector('[data-action-note]')?.textContent || '';
        editor.dataset.orderId = serviceRequest;
        schedule.click();
      }
      if (!openOrder) openCaseAction(request);
    }
  }
  if (!serviceRequest && /^#accion-\d+$/.test(pageLocation.hash)) {
    const action = document.getElementById(pageLocation.hash.slice(1));
    const reprogram = params.get('reprogramar');
    if (reprogram && action?.id === 'accion-' + reprogram && action.dataset.kind === 'Agendar visita') {
      openCaseAction(action, action.querySelector('[data-action-toggle="edit"]') ? 'edit' : 'detail');
    } else openCaseAction(action);
  }
  poll(refresh, page.querySelector('#sync-notice'));
}

const queues = {
  'Técnica · Cotizaciones': 'Solicitar cotización',
  'Coordinación · Pedidos de servicio': 'Pedir servicio',
  'Coordinación · Visitas': 'Agendar visita',
  'Administración · Facturación': 'Solicitar facturación',
};

const queueViews = {
  '/cotizaciones': { title: 'Solicitudes de cotización', kind: 'Solicitar cotización', description: 'Preparación, envío y aprobación de presupuestos.' },
  '/pedidos': { title: 'Pedidos de servicio', kind: 'Pedir servicio', description: 'Coordiná las visitas y revisá los pedidos que quedan por cerrar.' },
  '/facturacion': { title: 'Solicitudes de facturación', kind: 'Solicitar facturación', description: 'Pedidos pendientes de gestionar en Administración.' },
};

const priorities = {late:'Vencidos', today:'Para hoy', undated:'Sin fecha'};

function duePriority(date, today) {
  if (!date) return 'undated';
  if (date < today) return 'late';
  return date === today ? 'today' : '';
}

function priorityFilters() {
  return `<fieldset class="segments priority-filters"><legend>Prioridad por fecha</legend>
    ${[['','Todas'], ...Object.entries(priorities)].map(([value, label]) =>
      `<label><input type="radio" name="priority" value="${value}" ${value ? '' : 'checked'}><span>${label}</span></label>`).join('')}
    </fieldset>`;
}

function actionHref(caseId, actionId) {
  return '/casos/' + caseId + (actionId ? '#accion-' + actionId : '');
}

function orderVisitLinks(row) {
  const visits = row.linked_visits ?? [];
  const scheduled = visits.length > 0 || row.has_schedule;
  const canSeeAgenda = visibleViews(activePerson).includes('/agenda');
  const label = canSeeAgenda && row.awaiting_review ? 'Para revisar cierre' : scheduled ? 'Agendado' : 'Sin agendar';
  const status = statusBadge(label);
  const materials = row.materials ? `<small class="row-meta">Almacén · ${warehouseLabels[row.materials]}</small>` : '';
  if (!canSeeAgenda) return status + materials;
  return status + materials + `<ul class="order-visits">${visits.map(visit =>
    `<li><a href="${actionHref(row.case_id, visit.id)}">Abrir visita · ${plannedDate(visit.due_date)} ${h(visitRange(visit))}</a>
      ${visit.status === 'Completada' ? '<small>✓ Realizada</small>' :
        `<a href="/casos/${row.case_id}?reprogramar=${visit.id}#accion-${visit.id}">Reprogramar</a>`}</li>`).join('')}</ul>
    ${row.awaiting_review ? `<a class="button row-button" href="${actionHref(row.case_id, row.action_id)}">Revisar pedido</a>` : ''}
    <a class="button row-button" href="/casos/${row.case_id}?pedido=${row.action_id}">${scheduled ? 'Agregar otra visita' : 'Agendar visita'}</a>`;
}

function noticeList(rows) {
  return rows.length ? `<ul class="notice-items">${rows.map(row => `<li>
    <div><a href="${actionHref(row.case_id, row.action_id)}">${h(row.subject)}</a>
      <small>${row.event === 'warehouse' ? 'Almacén dio el OK' : h(existingActionLabel(row.kind)) + ' asignado'} · ${displayDate(row.created_at)}</small></div>
    ${row.read_at ? '<span class="muted">Leído</span>' : `<button type="button" data-read-notice="${row.id}">Marcar leído</button>`}</li>`).join('')}</ul>` :
    '<p class="muted">Sin avisos por el momento.</p>';
}

async function pendingPage(mode = 'personal', view) {
  const team = mode === 'team';
  const orders = view?.kind === 'Pedir servicio';
  const quotes = view?.kind === 'Solicitar cotización';
  const trackOrderReview = orders && visibleViews(activePerson).includes('/agenda');
  const search = new URLSearchParams(pageLocation.search);
  const reviewOnly = trackOrderReview && search.get('revision') === '1';
  const overdueVisitsOnly = view?.kind === 'Agendar visita' && search.get('visitas') === 'vencidas';
  const queueTitle = quotes && workProfileKey(activePerson) === 'commercial' ? 'Seguimiento de cotizaciones' : view?.title;
  const title = team ? (queueTitle ?? 'Pendientes por puesto') : 'Mi trabajo';
  page.innerHTML = heading(title, team ? (view?.description ?? 'Elegí un puesto para ver sus acciones abiertas') : 'A cargo de ' + h(activePerson.name)) +
    syncNotice + (!team ? '<details class="panel" id="work-notices"><summary>Avisos internos</summary><div data-notice-list></div></details>' : '') + `<section class="panel">
      ${team && !view ? `<div class="toolbar"><label>Puesto<select id="queue-kind">${Object.entries(queues).filter(([,kind]) => isDemo || visibleViews(activePerson).includes(Object.keys(queueViews).find(route => queueViews[route].kind === kind) ?? '/agenda')).map(([label, kind]) =>
        `<option value="${h(kind)}">${h(label)}</option>`).join('')}</select></label></div>` : ''}
      <form class="filters" id="pending-filters">
        <label class="filter-search">Buscar<input name="query" type="search" placeholder="Cliente, caso o tarea"></label>
        <label>Estado<select name="status"><option value="">Todos</option><option>Pendiente</option><option>En curso</option>
        ${team ? '' : '<option>Abierto</option>'}</select></label>
        ${quotes ? `<label>Etapa<select name="quoteStage"><option value="">Todas</option><option>Por preparar</option>
          ${quoteStages.map(stage => `<option>${stage}</option>`).join('')}</select></label>` : ''}
        ${team ? '' : '<label>Asignación<select name="assignment"><option value="">Todas</option><option value="case">Casos a mi cargo</option><option value="action">Acciones asignadas</option><option value="waiting">En espera de respuesta</option></select></label>'}
        ${trackOrderReview ? '<label class="checkbox-label"><input type="checkbox" name="review">Solo para revisar cierre</label>' : ''}
        <button type="reset" class="reset-filter">Limpiar filtros</button>
        ${priorityFilters()}
      </form><p class="result-count" id="pending-count" role="status"></p>
      <div class="table-area" id="pending-list"></div></section>`;
  const list = page.querySelector('#pending-list');
  const queue = page.querySelector('#queue-kind');
  const filters = page.querySelector('#pending-filters');
  if (reviewOnly) filters.elements.review.checked = true;
  if (overdueVisitsOnly) filters.elements.priority.value = 'late';
  let items = [];
  let snapshot;
  let request = 0;
  let noticeSnapshot;
  const notices = page.querySelector('#work-notices');
  if (notices) notices.addEventListener('click', async event => {
    const button = event.target.closest('[data-read-notice]');
    if (!button) return;
    button.disabled = true;
    try { await api('notices/' + button.dataset.readNotice, 'PUT', {}); await refresh(); }
    catch (error) {
      const message = page.querySelector('#sync-notice');
      message.textContent = error.message;
      message.hidden = false;
      button.disabled = false;
    }
  });
  function render() {
    const {query, status, priority, review, assignment, quoteStage} = formData(filters);
    const today = officeDayKey();
    const rows = items.filter(row => (!status || status === row.status) &&
      (!priority || duePriority(row.due_date, today) === priority) &&
      (!review || row.awaiting_review) &&
      (!quoteStage || quoteStage === (row.quote_stage || 'Por preparar')) &&
      (!assignment || (assignment === 'case' ? row.action_id == null : row.action_id != null && (assignment === 'waiting' ? row.waiting_for : !row.waiting_for))) &&
      filterMatches(query, '#' + row.case_id, row.subject, row.client, row.kind, row.equipment, row.note, row.owner,
        row.quote_reference, row.followup_owner));
    if (trackOrderReview) rows.sort((a, b) => Number(Boolean(b.awaiting_review)) - Number(Boolean(a.awaiting_review)));
    if (!team) {
      const rank = row => row.action_id == null ? 3 : row.due_date && row.due_date < today ? 0 : row.due_date === today ? 1 : 2;
      rows.sort((a, b) => rank(a) - rank(b));
    }
    const count = page.querySelector('#pending-count');
    const label = resultText(rows.length, 'pendiente', 'pendientes');
    if (count.textContent !== label) count.textContent = label;
    list.innerHTML = rows.length ? `<table class="work-table"><thead><tr><th>Caso</th><th>${team ? 'Acción' : 'Asignación'}</th>
      ${team ? '<th>Responsable</th>' : ''}<th>Estado</th><th>Fechas</th>${orders ? '<th>Agenda</th>' : ''}</tr></thead><tbody>
      ${rows.map(row => {
        const urgency = duePriority(row.due_date, today);
        const caseAssignment = !team && row.action_id == null;
        const priorityLabel = caseAssignment ? '' : urgency === 'late' ? 'Vencido' : priorities[urgency];
        const assignment = team ? h(existingActionLabel(row.kind)) :
          caseAssignment ? '<strong>Caso a cargo</strong>' :
          `<strong>${h(existingActionLabel(row.kind))}</strong><small class="row-meta">${row.waiting_for ? 'En espera de ' + h(row.waiting_for) : 'Acción asignada'}</small>`;
        return `<tr><td><a href="${actionHref(row.case_id, row.action_id)}">${h(row.subject)}</a>
          <small class="row-meta">${h(row.client)} · #${row.case_id}${row.order_number ? ' · Pedido ' + h(row.order_number) : ''}</small></td>
          <td data-label="${team ? 'Acción' : 'Asignación'}">${assignment}${row.note ? `<small class="row-meta clamp-note">${h(row.note)}</small>` : ''}</td>
          ${team ? `<td data-label="Responsable">${h(row.owner)}</td>` : ''}
          <td data-label="Estado">${statusBadge(row.status)}${quotes ? `<small class="row-meta">${h(row.quote_stage || 'Por preparar')}
            ${row.quote_reference ? ' · ' + h(row.quote_reference) : ''}</small>
            ${row.quote_stage === 'Enviada' ? `<small class="row-meta">Seguimiento · ${h(row.followup_owner || row.owner)}</small>` : ''}` : ''}</td>
          <td data-label="Fechas">${row.due_date ? `<time datetime="${h(row.due_date)}">${plannedDate(row.due_date)}</time>` : ''}
            ${priorityLabel ? `<span class="badge date-${urgency}">${priorityLabel}</span>` : ''}
            <small class="row-meta">Desde ${displayDate(row.pending_since)}</small></td>
          ${orders ? `<td data-label="Agenda">${orderVisitLinks(row)}</td>` : ''}</tr>`;
      }).join('')}</tbody></table>`
      : `<p class="empty-state">${items.length ? 'No hay pendientes que coincidan con los filtros.' : 'No hay pendientes en este listado.'}</p>`;
  }
  async function refresh() {
    const current = ++request;
    const endpoint = team ? 'queue?kind=' + encodeURIComponent(view?.kind ?? queue.value) : 'my-pending';
    const [latest, inbox] = await Promise.all([api(endpoint), notices ? api('notices') : []]);
    if (current !== request) return;
    if (notices) {
      const inboxState = JSON.stringify(inbox);
      if (inboxState !== noticeSnapshot) {
        const unread = inbox.filter(item => !item.read_at).length;
        notices.querySelector('summary').textContent = unread ? 'Avisos internos · ' + unread + ' sin leer' : 'Avisos internos';
        notices.querySelector('[data-notice-list]').innerHTML = noticeList(inbox);
        if (unread && noticeSnapshot === undefined) notices.open = true;
        noticeSnapshot = inboxState;
      }
    }
    const state = JSON.stringify([officeDayKey(), latest]);
    if (current !== request || state === snapshot) return;
    snapshot = state;
    items = latest;
    render();
  }
  bindFilters(filters, render);
  const notice = page.querySelector('#sync-notice');
  queue?.addEventListener('change', () => {
    refresh().catch(error => { notice.textContent = error.message; notice.hidden = false; });
  });
  await refresh();
  rememberList(filters, render);
  poll(refresh, notice);
}

async function clientsPage(kind) {
  const title = kind === 'Abonado' ? 'Abonados' : 'Terceros';
  page.innerHTML = heading(title, 'Clientes de Servicios', '<button type="button" id="new-client" class="primary">+ Nuevo cliente</button>') +
    `<section class="panel"><div class="toolbar"><label>Buscar cliente<input type="search" placeholder="Nombre del cliente"></label></div>
    <div class="table-area" id="client-list"></div></section>`;
  const search = page.querySelector('input[type=search]');
  const list = page.querySelector('#client-list');
  const clients = (await api('clients')).filter(client => client.kind === kind);
  function render() {
    const query = search.value.trim();
    const matches = clients.filter(client => filterMatches(query, client.name));
    list.innerHTML = matches.length
      ? `<table class="work-table"><thead><tr><th>Cliente</th><th>Ficha</th></tr></thead><tbody>
        ${matches.map(client => `<tr><td>${h(client.name)}</td><td><a href="/clientes/${client.id}">Ver ficha<span class="sr-only"> de ${h(client.name)}</span></a></td></tr>`).join('')}
        </tbody></table>`
      : `<p class="muted">${query ? 'No se encontraron clientes.' : 'Todavía no hay clientes en este listado.'}</p>`;
  }
  search.addEventListener('input', render);
  render();
  page.querySelector('#new-client').onclick = () => openClientDialog(kind, client => {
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

const contractDate = date => date ? plannedDate(date) : 'Sin vencimiento';

function contractRow(item) {
  const changes = item.expiry_history ?? [];
  return `<div><strong>${h(item.reference)}</strong><span class="muted">${h(item.description)}</span>
    <p class="contract-date">${item.expires_on ? 'Vence el ' : ''}${contractDate(item.expires_on)}</p>
    ${changes.length ? `<details><summary>Historial de vencimiento</summary>
      <ul class="contract-history">${changes.map(change => `<li><strong>${h(change.actor_name)}</strong>
        <small>${displayDate(change.changed_at)}</small><span>${contractDate(change.previous_date)} → ${contractDate(change.expires_on)}</span></li>`).join('')}</ul></details>` : ''}</div>
    <button class="row-button" type="button" data-edit-expiry="${item.id}" aria-label="Corregir vencimiento de ${h(item.reference)}">Corregir fecha</button>`;
}

async function clientPage(clientId) {
  let period = '';
  let contractFeedback = '';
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
        ${recordPanel('Contratos', 'contracts', recordRows(row.contracts, contractRow, 'Todavía no hay contratos.'),
          '<label>Referencia de contrato<input name="reference" maxlength="120" required></label><label>Vencimiento (opcional)<input type="date" name="expires_on"></label><label>Descripción<textarea name="description" maxlength="1000" rows="2"></textarea></label>',
          `<p class="notice success-note" role="status" ${contractFeedback ? '' : 'hidden'}>${h(contractFeedback)}</p>`)}
        ${recordPanel('Facturación mensual', 'billing', billingRows(),
          '<label>Período<input type="month" name="period" required></label><label>Referencia de factura<input name="reference" maxlength="120" required></label>', filter)}
      </div>`);
      for (const button of page.querySelectorAll('[data-edit-expiry]')) {
        button.onclick = () => {
          const contract = row.contracts.find(item => item.id === Number(button.dataset.editExpiry));
          openRecordDialog('Corregir vencimiento', `<p>${h(contract.reference)}</p>
            <label>Fecha de vencimiento<input name="expires_on" type="date" value="${h(contract.expires_on)}"></label>
            <p class="muted">Dejá la fecha vacía si el contrato no tiene vencimiento.</p>`, 'Guardar vencimiento', async data => {
            await api('clients/' + row.id + '/contracts/' + contract.id, 'PUT', {...data,version:contract.version});
            contractFeedback = 'Vencimiento guardado.';
            await render();
            requestAnimationFrame(() => page.querySelector(`[data-edit-expiry="${contract.id}"]`)?.focus());
          });
        };
      }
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

const agendaOrigins = {
  Abonado: 'abonado',
  Tercero: 'tercero',
  'Flota de alquiler': 'flota',
  'Stock para venta': 'stock',
};
const originBadge = origin => agendaOrigins[origin]
  ? `<small class="agenda-origin ${agendaOrigins[origin]}">${h(origin)}</small>` : '';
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
  const today = officeDayKey();
  return `<table class="agenda-grid" aria-label="Agenda semanal"><colgroup><col class="agenda-date-track">
    ${technicians.map(() => '<col class="agenda-tech-track">').join('')}</colgroup>
    <thead><tr><th class="day-col" scope="col">Día</th>${technicians.map(person =>
      `<th scope="col">${h(person.name)}</th>`).join('')}</tr></thead>
    <tbody>${days.map(day => {
      const date = localDateKey(day);
      const label = agendaDay.format(day) + ' ' + agendaDate.format(day);
      return `<tr><th scope="row" class="day-col ${today === date ? 'today' : ''}">
        <strong>${day.getDate()}</strong>${h(agendaDay.format(day))} · ${h(new Intl.DateTimeFormat('es-AR',{month:'short'}).format(day))}</th>
        ${technicians.map(person => `<td><div class="agenda-slot">
          ${rows.filter(visit => visit.due_date === date && visit.owner_id === person.id).map(visit =>
            `<a class="agenda-card ${agendaOrigins[visit.origin] ?? ''} ${visit.status === 'Completada' ? 'is-done' : ''}" href="${visitHref(visit)}">
              <strong>${visit.status === 'Completada' ? '✓ ' : ''}${h(visit.internal_equipment_id ? visit.equipment : visit.client)}</strong>
              <small>${h(visitRange(visit))} · ${h(visit.service || visit.subject)}</small>
              <small class="agenda-card-meta">${h(visit.origin || '')} <span>${workNumber(visit)}</span></small></a>`).join('')}
          ${person.canSchedule === false ? '' : `<button class="agenda-add" type="button" data-date="${date}" data-technician="${person.id}"
            aria-label="Agendar visita el ${h(label)} para ${h(person.name)}">${icon('plus')}</button>`}
          </div></td>`).join('')}</tr>`;
    }).join('')}</tbody></table>`;
}

function agendaList(rows) {
  if (!rows.length) return '<p class="empty-state">No hay visitas para mostrar con esta selección.</p>';
  return `<table class="work-table" aria-label="Detalle de visitas"><thead><tr><th>Trabajo y cliente</th><th>Técnico</th><th>Fecha y horario</th><th>Servicio</th><th>Estado</th></tr></thead>
    <tbody>${rows.map(visit => `<tr><td><a href="${visitHref(visit)}">${h(visit.internal_equipment_id ? visit.equipment : visit.client)}</a><small class="row-meta">Trabajo ${workNumber(visit)}</small>${originBadge(visit.origin)}</td>
      <td data-label="Técnico">${h(visit.owner)}</td><td data-label="Horario">${plannedDate(visit.due_date)}<small class="row-meta">${h(visitRange(visit))}</small></td>
      <td data-label="Servicio">${h(visit.service || visit.subject)}
      <details class="visit-extra"><summary>Ver detalles</summary>
        <dl><dt>Ubicación</dt><dd>${h(visit.visit_location || visit.equipment_plant || 'Sin registrar')}</dd>
          <dt>Equipo</dt><dd>${h(visit.equipment || 'Sin registrar')}</dd><dt>Turno y horas</dt><dd>${h(visit.shift || '—')} · ${visitHours(visit)} h</dd></dl></details></td>
      <td data-label="Estado">${visit.status === 'Completada' ? statusBadge('Realizado', true) : statusBadge(visit.status)}</td></tr>`).join('')}</tbody></table>`;
}

async function agendaPage() {
  const choices = await api('options');
  let roster = techniciansOnly(choices.users);
  document.body.classList.add('agenda-page');
  let week = monday(officeTodayDate());
  let selectedDay = officeDayKey();
  let selectedPerson = '';
  let mode = 'grid';
  let visits = [];
  let request = 0;
  let snapshot;
  page.innerHTML = heading('Agenda operativa', 'Servicios programados por día y técnico',
    `<button type="button" class="primary" id="agenda-new">${icon('plus')} Agendar visita</button>`) + syncNotice +
    '<p class="notice success-note" id="agenda-feedback" role="status" hidden></p>' +
    `<section class="panel"><div class="agenda-controls">
      <div class="agenda-nav" aria-label="Navegar por semana">
        <button type="button" data-week="-1" aria-label="Semana anterior">${icon('chevron-left')}</button>
        <strong id="agenda-period"></strong>
        <button type="button" data-week="1" aria-label="Semana siguiente">${icon('chevron-right')}</button>
        <button class="week-current" type="button" data-week="0">Esta semana</button></div>
      <div class="agenda-tabs" aria-label="Vista de la agenda">
        <button type="button" data-view="grid" aria-pressed="true">Grilla</button>
        <button type="button" data-view="day" aria-pressed="false">Por día</button>
        <button type="button" data-view="list" aria-pressed="false">Listado</button></div>
    </div><div class="agenda-days" id="agenda-days" aria-label="Días de la semana" hidden></div><div class="agenda-filters">
      <label>Técnico<select id="agenda-person"><option value="">Todos</option>
        ${userOptions(roster)}</select></label>
      <label>Estado<select id="agenda-status"><option value="">Todos</option><option value="pending">Pendientes</option><option value="done">Realizadas</option></select></label>
      <label>Servicio<select id="agenda-service"><option value="">Todos</option>${serviceTypes.map(name => `<option>${h(name)}</option>`).join('')}</select></label>
      <button type="button" id="agenda-reset" class="reset-filter">Limpiar filtros</button>
    </div><div class="agenda-summary">
      <p class="result-count" id="agenda-count" role="status"></p>
      <details class="agenda-key"><summary>Colores por origen</summary>
        <div class="agenda-legend">${Object.entries(agendaOrigins).map(([label, key]) =>
          `<span class="badge ${key}">${h(label)}</span>`).join('')}</div></details>
    </div><div id="agenda-content" class="table-area agenda-board" tabindex="0" aria-label="Visitas de la semana"></div></section>
    <dialog id="agenda-dialog" aria-labelledby="agenda-dialog-title"></dialog>`;
  const content = page.querySelector('#agenda-content');

  const dayPicker = page.querySelector('#agenda-days');
  dayPicker.addEventListener('click', event => {
    const button = event.target.closest('[data-agenda-day]');
    if (!button) return;
    selectedDay = button.dataset.agendaDay;
    for (const day of dayPicker.querySelectorAll('button')) day.setAttribute('aria-pressed', String(day === button));
    renderVisits();
  });
  const filter = page.querySelector('#agenda-person');
  const status = page.querySelector('#agenda-status');
  const service = page.querySelector('#agenda-service');
  const notice = page.querySelector('#sync-notice');
  const savedView = workState('agenda-view');
  if (savedView && ['grid','day','list'].includes(savedView.mode) && /^\d{4}-\d\d-\d\d$/.test(savedView.day)) {
    const date = new Date(savedView.day + 'T12:00:00');
    if (Number.isFinite(date.valueOf())) {
      selectedDay = savedView.day;
      week = monday(date);
    }
    mode = savedView.mode;
    selectedPerson = savedView.person ?? '';
    status.value = savedView.status ?? '';
    service.value = savedView.service ?? '';
    for (const view of page.querySelectorAll('[data-view]')) view.setAttribute('aria-pressed', String(view.dataset.view === mode));
  }
  rememberCaseLink(() => workState('agenda-view', {day:selectedDay,mode,person:selectedPerson,status:status.value,
    service:service.value,scroll:scrollY,boardTop:content.scrollTop,boardLeft:content.scrollLeft}));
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
  filter.addEventListener('change', () => {
    selectedPerson = filter.value;
    renderVisits();
  });
  for (const field of [status,service]) field.addEventListener('change', () => renderVisits());
  page.querySelector('#agenda-reset').onclick = () => {
    selectedPerson = '';
    status.value = '';
    service.value = '';
    render();
  };

  function renderVisits(days = Array.from({length:7}, (_, index) => offsetDay(week, index))) {
    const lastDay = days.at(-1);
    const first = localDateKey(week);
    const last = localDateKey(lastDay);
    const people = new Map(roster.map(person => [person.id, person]));
    for (const visit of visits) if (!people.has(visit.owner_id)) {
      people.set(visit.owner_id, {id:visit.owner_id, name:visit.owner + ' (inactivo)', canSchedule:false});
    }
    const current = [...people.values()];
    filter.innerHTML = '<option value="">Todos</option>' + userOptions(current, selectedPerson);
    selectedPerson = filter.value;
    const rows = visits.filter(visit => visit.due_date >= first && visit.due_date <= last &&
      (mode !== 'day' || selectedDay === visit.due_date) && (!selectedPerson || visit.owner_id === Number(selectedPerson)) &&
      (!status.value || (visit.status === 'Completada' ? 'done' : 'pending') === status.value) &&
      (!service.value || visit.service === service.value))
      .sort((a,b) => a.due_date.localeCompare(b.due_date) || (a.start_time || '99').localeCompare(b.start_time || '99'));
    page.querySelector('#agenda-period').textContent = agendaDate.format(week) + ' – ' + agendaDate.format(lastDay);
    const count = page.querySelector('#agenda-count');
    const label = resultText(rows.length, 'visita', 'visitas');
    if (count.textContent !== label) count.textContent = label;
    const technicians = current.filter(person => !selectedPerson || person.id === Number(selectedPerson));
    content.innerHTML = !current.length
      ? '<p class="empty-state">No hay técnicos activos ni visitas en esta semana.</p>'
      : mode === 'grid' ? agendaGrid(days, technicians, rows) : agendaList(rows);
  }

  function render() {
    const days = Array.from({length:7}, (_, index) => offsetDay(week, index));
    dayPicker.hidden = mode !== 'day';
    if (!dayPicker.hidden) {
      dayPicker.innerHTML = days.map(day => {
        const date = localDateKey(day);
        return `<button type="button" data-agenda-day="${date}" aria-pressed="${date === selectedDay}">
          ${h(agendaDay.format(day))} ${day.getDate()}</button>`;
      }).join('');
    }
    renderVisits(days);
  }

  page.querySelectorAll('[data-week]').forEach(button => button.onclick = () => {
    const step = Number(button.dataset.week);
    const day = step ? offsetDay(new Date(selectedDay + 'T12:00:00'), step * 7) : officeTodayDate();
    week = monday(day);
    selectedDay = localDateKey(day);
    render();
    refresh().catch(report);
  });
  page.querySelectorAll('[data-view]').forEach(button => button.onclick = () => {
    mode = button.dataset.view;
    page.querySelectorAll('[data-view]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    render();
  });
  let openingSchedule = false;
  async function openSchedule(personId, date) {
    if (openingSchedule) return;
    openingSchedule = true;
    let cases;
    try {
      const [latest, currentCases] = await Promise.all([api('options'), api('cases')]);
      roster = techniciansOnly(latest.users);
      cases = currentCases;
      renderVisits();
    } catch (error) {
      report(error);
      return;
    } finally {
      openingSchedule = false;
    }
    const dialog = page.querySelector('#agenda-dialog');
    const available = cases.filter(row => !row.closed_at);
    if (!roster.length) {
      dialog.innerHTML = '<h2 id="agenda-dialog-title">Agendar visita</h2><p>No hay técnicos activos para asignar.</p><button type="button" data-cancel>Volver</button>';
      dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
      dialog.showModal();
      return;
    }
    dialog.innerHTML = `<h2 id="agenda-dialog-title">Agendar visita</h2>
      ${available.length ? `<form class="fields two">
        <label class="wide">Caso vinculado<select name="case_id" required><option value="">Seleccionar caso</option>
          ${selectOptions(available, null, row => row.subject + ' · ' + row.client)}</select></label>
        <label class="wide">Pedido vinculado<select name="service_order_id"><option value="">Visita directa</option></select></label>
        <label>Técnico<select name="owner_id" required><option value="">Seleccionar técnico</option>${userOptions(roster, personId)}</select></label>
        <label>Fecha<input type="date" name="due_date" required value="${h(date)}"></label>
        ${visitFields()}
        <label class="wide">Indicaciones para el técnico<textarea name="note" rows="2" maxlength="3000"></textarea></label>
        <div class="wide buttons"><p class="error" role="alert"></p><button type="submit" class="primary">Guardar visita</button>
          <button type="button" data-cancel>Cancelar</button></div>
      </form>` : `<p>No hay casos disponibles para vincular a una visita.</p><div class="buttons">
      ${visibleViews(activePerson).includes('/') ? '<a href="/nuevo" class="button primary">+ Nuevo caso</a>' : ''}
      <button type="button" data-cancel>Volver</button></div>`}`;
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    const form = dialog.querySelector('form');
    if (form) {
      let sequence = 0;
      const order = form.elements.service_order_id;
      const save = form.querySelector('[type=submit]');
      form.elements.case_id.addEventListener('change', async () => {
        const caseId = form.elements.case_id.value;
        const current = ++sequence;
        order.innerHTML = '<option value="">Visita directa</option>';
        save.disabled = order.disabled = Boolean(caseId);
        const error = form.querySelector('.error');
        error.textContent = '';
        try {
          const orders = caseId ? await api('cases/' + caseId + '/open-orders') : [];
          if (current === sequence) order.insertAdjacentHTML('beforeend',
            selectOptions(orders, null, item => 'Pedido #' + item.id + ' · ' + item.note.slice(0, 95)));
        } catch (failure) { if (current === sequence) error.textContent = failure.message; }
        finally { if (current === sequence) save.disabled = order.disabled = false; }
      });
      bindForm(form, async data => {
        if (order.disabled) throw new Error('Esperá a que se carguen los pedidos del caso.');
        if (!await submitAction(form, 'cases/' + data.case_id + '/actions', 'POST',
          {...data, kind:'Agendar visita', status:'Pendiente'})) return;
        dialog.close();
        selectedDay = data.due_date;
        week = monday(new Date(selectedDay + 'T12:00:00'));
        if (filter.value && filter.value !== data.owner_id) filter.value = '';
        if (status.value === 'done') status.value = '';
        if (service.value && service.value !== data.service) service.value = '';
        snapshot = undefined;
        const feedback = page.querySelector('#agenda-feedback');
        feedback.textContent = 'Visita agendada para el ' + plannedDate(data.due_date) + '.';
        feedback.hidden = false;
        await refresh().catch(report);
      });
    }
    dialog.showModal();
  }

  const schedule = page.querySelector('#agenda-new');
  if (schedule) schedule.onclick = () => {
    const today = officeTodayDate();
    const date = localDateKey(monday(today)) === localDateKey(week) ? today : week;
    openSchedule(filter.value, mode === 'day' ? selectedDay : localDateKey(date));
  };
  content.addEventListener('click', event => {
    const button = event.target.closest('[data-technician]');
    if (button) openSchedule(button.dataset.technician, button.dataset.date);
  });
  await refresh();
  if (savedView) requestAnimationFrame(() => {
    window.scrollTo(0,savedView.scroll ?? 0);
    content.scrollTo(savedView.boardLeft ?? 0,savedView.boardTop ?? 0);
  });
  poll(refresh, notice);
}

const profileRoles = {office: 'Oficina', technician: 'Técnico'};
const techniciansOnly = users => users.filter(user => user.role === 'technician');

const profileScreens = {
  '/': 'Casos', '/mis-pendientes': 'Mi trabajo', '/cotizaciones': 'Solicitudes de cotización',
  '/pedidos': 'Pedidos de servicio', '/agenda': 'Agenda', '/facturacion': 'Solicitudes de facturación',
  '/pantalla-oficina': 'Pantalla de oficina', '/abonados': 'Abonados', '/terceros': 'Terceros',
  '/equipos-internos': 'Equipos propios',
};
const defaultViews = role => role === 'office' ? Object.keys(profileScreens) : [];
const visibleViews = profile => {
  const defaults = defaultViews(profile.role);
  if (profile.is_admin) return defaults;
  return (profile.views ?? defaults).filter(view => defaults.includes(view));
};
const allowedCatalogKinds = () => {
  const views = visibleViews(activePerson);
  return [['Abonado','/abonados'], ['Tercero','/terceros']].filter(([,view]) => views.includes(view)).map(([kind]) => kind);
};
const linkPath = link => link.getAttribute('href').replace(/^#/, '');
const openProfileHome = destination => location.replace(destination);
const workProfileKey = profile => profile.work_profile || (profile.is_admin ? 'systems' : 'office');
function preferredHome(profile) {
  const views = visibleViews(profile).concat(profile.is_admin ? ['/ajustes'] : []);
  return views.includes(profile.home_view) ? profile.home_view : orderedWorkViews(views, workProfileKey(profile))[0] ?? '/';
}

function applyProfileMenu() {
  const views = visibleViews(activePerson);
  const available = views.concat(activePerson.is_admin || isDemo ? ['/ajustes'] : []);
  const order = orderedWorkViews(available, workProfileKey(activePerson));
  const mayCreate = views.includes('/') && ['/abonados','/terceros','/equipos-internos'].some(route => views.includes(route));
  if (mayCreate) order.splice(order.indexOf('/') + 1, 0, '/nuevo');
  if (views.length) order.splice(order.includes('/') ? order.indexOf('/') + 1 : order.length === 1 ? 1 : 2, 0, '/buscar');
  for (const link of nav.querySelectorAll('a')) {
    const route = linkPath(link);
    link.hidden = !order.includes(route);
    if (route === '/cotizaciones') link.lastChild.textContent = workProfileKey(activePerson) === 'commercial' ? 'Seguimiento de cotizaciones' : profileScreens[route];
  }
  const links = new Map([...nav.querySelectorAll('a')].map(link => [linkPath(link), link]));
  for (const route of order) if (links.has(route)) nav.append(links.get(route));
  for (const link of page.querySelectorAll('.work-links a')) link.hidden = !views.includes(linkPath(link));
}

function profileChoices(profile) {
  const views = visibleViews(profile);
  return Object.entries(profileScreens).filter(([route]) => defaultViews(profile.role).includes(route)).map(([route,label]) =>
    `<label><input type="checkbox" value="${route}" ${views.includes(route) ? 'checked' : ''}>${label}</label>`).join('');
}

function profileFields(profile = {role:'office'}) {
  return `<label>Nombre<input name="name" required maxlength="120" value="${h(profile.name)}"></label>
    <label>Perfil<select name="role">${Object.entries(profileRoles).map(([key, label]) =>
      `<option value="${key}" ${profile.role === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    ${isDemo ? '' : `<label data-office-field>Usuario<input name="username" maxlength="40" autocomplete="off" required value="${h(profile.username)}"></label>
      <label class="checkbox-label"><input type="checkbox" name="enabled" ${!profile.id || profile.enabled ? 'checked' : ''}><span data-enabled-label></span></label>
      <label class="checkbox-label" data-office-field><input type="checkbox" name="reset" ${!profile.username || profile.role === 'technician' ? 'checked' : ''}>Generar contraseña temporal</label>`}
    <fieldset class="profile-screens" data-office-field><legend>Pantallas visibles</legend>
      <div data-screen-options>${profileChoices(profile)}</div>
      <button type="button" data-default-screens>Usar pantallas del tipo de perfil</button></fieldset>
    <label data-office-field>Perfil operativo<select name="work_profile">
      ${Object.entries(workProfiles).map(([key, group]) => `<option value="${key}"${key === workProfileKey(profile) ? ' selected' : ''}>${group.label}</option>`).join('')}
    </select></label>
    <label data-office-field>Correo interno para avisos (opcional)<input type="email" name="office_email" maxlength="180" value="${h(profile.office_email)}"></label>
    <label data-office-field>Pantalla de inicio<select name="home_view"></select></label>`;
}

function showTemporaryPassword(account) {
  const dialog = document.createElement('dialog');
  dialog.className = 'profile-dialog';
  dialog.innerHTML = '<h2>Contraseña temporal</h2><p>Entregala a la persona por el canal interno acordado. Va a tener que cambiarla al ingresar.</p><p><code></code></p><button type="button">Cerrar</button>';
  dialog.setAttribute('aria-label', 'Contraseña temporal');
  dialog.querySelector('code').textContent = account.temporary;
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  document.body.append(dialog);
  dialog.showModal();
}

const accountAuditLabels = {
  created:'Cuenta creada', disabled:'Cuenta desactivada',
  permissions:'Permisos modificados', password_reset:'Contraseña restablecida',
};

function bindAccountAudit(container) {
  const list = container.querySelector('tbody');
  const status = container.querySelector('[role=status]');
  const more = container.querySelector('[data-audit-more]');
  let next;
  let loaded = false;
  let sequence = 0;
  async function load(cursor) {
    const request = ++sequence;
    more.disabled = true;
    try {
      const result = await api('account-audit' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
      if (request !== sequence) return;
      const html = result.entries.map(entry => `<tr><td>${displayDate(entry.timestamp)}</td>
        <td>${h(accountAuditLabels[entry.event])}</td><td>${h(entry.actor_name)}</td><td>${h(entry.account_name)}</td></tr>`).join('');
      if (cursor) list.insertAdjacentHTML('beforeend', html);
      else list.innerHTML = html;
      next = result.next;
      loaded = true;
      status.textContent = list.rows.length ? '' : 'Todavía no hay eventos registrados.';
      more.hidden = !next;
      more.textContent = 'Ver anteriores';
    } catch (error) {
      if (request !== sequence) return;
      status.textContent = error.message;
      more.hidden = false;
      more.textContent = 'Reintentar';
    } finally { if (request === sequence) more.disabled = false; }
  }
  container.addEventListener('toggle', () => { if (container.open && !loaded) load(); });
  more.onclick = () => load(loaded ? next : null);
  return () => { loaded = false; if (container.open) load(); };
}

async function settingsPage() {
  page.innerHTML = heading('Ajustes', 'Administrá los perfiles del equipo.', '<button id="new-profile" class="primary" type="button">+ Nuevo perfil</button>') +
    `<section class="panel"><h2>Perfiles</h2><p class="muted">Configurá el acceso de Oficina y los técnicos disponibles para la Agenda.</p>
      <ul id="settings-profiles" class="record-list"></ul></section>
      ${isDemo ? '' : `<details class="panel" id="account-audit"><summary>Auditoría de cuentas</summary>
        <p class="muted" role="status">Cargando eventos…</p><div class="table-area"><table aria-label="Auditoría de cuentas">
          <thead><tr><th>Fecha y hora</th><th>Evento</th><th>Realizado por</th><th>Cuenta afectada</th></tr></thead><tbody></tbody>
        </table></div><button type="button" data-audit-more hidden>Ver anteriores</button></details>`}
      <p id="settings-feedback" class="notice" role="status" hidden></p>
      <dialog id="profile-dialog" class="profile-dialog" aria-labelledby="profile-title"></dialog>`;
  const dialog = page.querySelector('#profile-dialog');
  const list = page.querySelector('#settings-profiles');
  const feedback = page.querySelector('#settings-feedback');
  let profiles = await api('profiles');
  const audit = page.querySelector('#account-audit');
  const refreshAudit = audit ? bindAccountAudit(audit) : null;
  if (activePerson.is_admin) page.querySelector('.page-head').insertAdjacentHTML('afterend',
    '<div class="work-links"><a href="#settings-profiles">Perfiles y permisos</a><button type="button" data-open-audit>Auditoría</button></div>');
  page.querySelector('[data-open-audit]')?.addEventListener('click', () => {
    if (audit) { audit.open = true; audit.scrollIntoView(); audit.querySelector('summary').focus(); }
  });

  function render() {
    list.innerHTML = profiles.map(profile => `<li><div><strong>${h(profile.name)}</strong>
      <span class="muted">${profile.role === 'technician'
        ? 'Técnico · ' + (profile.enabled === 0 ? 'No disponible en Agenda' : 'Disponible en Agenda')
        : `${profile.is_admin ? 'Administrador de Sistemas' : 'Oficina'} · ${resultText(visibleViews(profile).length, 'pantalla', 'pantallas')}
          ${isDemo ? '' : ' · ' + (profile.username ? h(profile.username) + (profile.enabled ? '' : ' (desactivado)') : 'Sin cuenta')}`}</span></div>
      ${profile.is_admin && !isDemo ? '' : `<button type="button" data-profile="${profile.id}" aria-label="Editar perfil de ${h(profile.name)}">Editar</button>`}</li>`).join('');
  }

  function edit(profile) {
    dialog.innerHTML = `<h2 id="profile-title">${profile ? 'Editar perfil' : 'Nuevo perfil'}</h2>
      <form class="fields">${profileFields(profile)}
        <p class="error" role="alert"></p><div class="buttons">
        <button class="primary" type="submit">Guardar perfil</button><button type="button" data-cancel>Cancelar</button></div>
      </form>`;
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    const form = dialog.querySelector('form');
    const options = form.querySelector('[data-screen-options]');
    const home = form.elements.home_view;
    function updateHome(selected = home.value) {
      const views = [...options.querySelectorAll('input:checked')].map(input => input.value);
      home.innerHTML = '<option value="">Primera pantalla habilitada del perfil</option>' +
        orderedWorkViews(views, form.elements.work_profile.value).map(route => `<option value="${route}">${profileScreens[route]}</option>`).join('');
      home.value = views.includes(selected) ? selected : '';
    }
    const reset = () => { options.innerHTML = profileChoices({role:form.elements.role.value}); updateHome(); };
    function showRoleFields() {
      const agendaOnly = form.elements.role.value === 'technician';
      for (const field of form.querySelectorAll('[data-office-field]')) {
        field.hidden = agendaOnly;
        for (const control of field.querySelectorAll('input, button, select')) control.disabled = agendaOnly;
      }
      const label = form.querySelector('[data-enabled-label]');
      if (label) label.textContent = agendaOnly ? 'Disponible en Agenda' : 'Cuenta habilitada';
    }
    form.querySelector('[data-default-screens]').onclick = reset;
    options.addEventListener('change', () => updateHome());
    form.elements.work_profile.addEventListener('change', () => updateHome());
    form.elements.role.addEventListener('change', () => { reset(); showRoleFields(); });
    showRoleFields();
    updateHome(profile?.home_view ?? '');
    bindForm(form, async data => {
      const views = data.role === 'technician' ? null : [...options.querySelectorAll('input:checked')].map(input => input.value);
      if (views && !views.length) throw new Error('Elegí al menos una pantalla.');
      const saved = await api(profile ? 'profiles/' + profile.id : 'profiles', profile ? 'PUT' : 'POST', {...data, views,
        ...(isDemo ? {} : {enabled:form.elements.enabled.checked, reset:form.elements.reset.checked})});
      if (saved.id === activePerson.id) {
        activePerson = saved;
        applyProfileMenu();
        document.querySelector('#identity').textContent = saved.name;
      }
      const {temporary, ...savedProfile} = saved;
      profiles = [...profiles.filter(item => item.id !== saved.id), savedProfile]
        .sort((first, second) => first.name.localeCompare(second.name, 'es-AR'));
      render();
      dialog.close();
      if (temporary) showTemporaryPassword(saved);
      refreshAudit?.();
      feedback.textContent = 'Perfil guardado.';
      feedback.hidden = false;
      (list.querySelector(`[data-profile="${saved.id}"]`) ?? page.querySelector('#new-profile')).focus();
    });
    dialog.showModal();
  }

  page.querySelector('#new-profile').onclick = () => edit();
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-profile]');
    if (button) edit(profiles.find(profile => profile.id === Number(button.dataset.profile)));
  });
  render();
}

const internalCategories = ['Flota de alquiler', 'Stock para venta'];

function openRecordDialog(title, fields, saveText, save) {
  const dialog = document.createElement('dialog');
  dialog.className = 'profile-dialog';
  dialog.setAttribute('aria-labelledby', 'record-dialog-title');
  dialog.innerHTML = `<h2 id="record-dialog-title">${title}</h2><form class="fields">${fields}
    <p class="error" role="alert"></p><div class="buttons">
    <button type="submit" class="primary">${saveText}</button><button type="button" data-cancel>Cancelar</button></div></form>`;
  document.body.append(dialog);
  dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  bindForm(dialog.querySelector('form'), async data => {
    await save(data);
    dialog.close();
  });
  dialog.showModal();
}

function openClientDialog(kind, afterSave) {
  openRecordDialog('Nuevo cliente', `
    <label>Tipo de cliente<select name="kind">${allowedCatalogKinds().map(type =>
      `<option ${type === kind ? 'selected' : ''}>${type}</option>`).join('')}</select></label>
    <label>Razón social o nombre<input name="name" required maxlength="160" autocomplete="organization"></label>
  `, 'Guardar cliente', async data => afterSave(await api('clients', 'POST', data)));
}

async function internalEquipmentPage() {
  const params = new URLSearchParams(pageLocation.search);
  const category = internalCategories.find(item => item === params.get('categoria')) ?? internalCategories[0];
  page.innerHTML = heading('Equipos propios', 'Flota de alquiler y equipos en stock.', '<button class="primary" type="button" id="new-unit">+ Nuevo equipo</button>') +
    `<section class="panel"><div class="equipment-switch" role="group" aria-label="Categoría">
      ${internalCategories.map(item => `<button type="button" data-category="${h(item)}" aria-pressed="${item === category}">${h(item)}</button>`).join('')}
      </div><div class="toolbar"><label>Buscar equipo<input type="search" id="unit-query" placeholder="Nombre, código o ubicación"></label></div>
      <div id="unit-list" class="table-area"></div></section>`;
  const list = page.querySelector('#unit-list');
  const search = page.querySelector('#unit-query');
  let selected = category;
  let units = await api('internal-equipment');
  function render() {
    const rows = units.filter(unit => unit.category === selected && filterMatches(search.value, unit.name, unit.reference, unit.location));
    list.innerHTML = rows.length ? `<table class="work-table"><thead><tr><th>Equipo</th><th>Ubicación</th><th>Acción</th></tr></thead>
      <tbody>${rows.map(unit => `<tr><td><strong>${h(unit.name)}</strong><small class="row-meta">${h(unit.reference)}</small></td>
      <td data-label="Ubicación">${h(unit.location || 'Sin registrar')}</td><td><a class="button row-button" href="/nuevo?equipo-propio=${unit.id}">Abrir trabajo</a></td></tr>`).join('')}</tbody></table>`
      : `<p class="empty-state">${search.value ? 'No se encontraron equipos.' : 'Todavía no hay equipos en esta categoría.'}</p>`;
  }
  const buttons = page.querySelectorAll('[data-category]');
  function choose(category) {
    selected = category;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.category === category));
    render();
  }
  for (const button of buttons) button.onclick = () => choose(button.dataset.category);
  search.addEventListener('input', render);
  page.querySelector('#new-unit').onclick = () => {
    openRecordDialog('Nuevo equipo propio', `
      <label>Categoría<select name="category">${internalCategories.map(item =>
        `<option ${item === selected ? 'selected' : ''}>${h(item)}</option>`).join('')}</select></label>
      <label>Nombre del equipo<input name="name" required maxlength="160"></label>
      <label>Código interno o número de serie<input name="reference" required maxlength="120"></label>
      <label>Ubicación (opcional)<input name="location" maxlength="180" placeholder="Por ejemplo, Galpón"></label>
    `, 'Guardar equipo', async data => {
      const unit = await api('internal-equipment', 'POST', data);
      units = await api('internal-equipment');
      search.value = '';
      choose(unit.category);
    });
  };
  render();
}

const officeClock = new Intl.DateTimeFormat('es-AR', {timeZone:officeTimezone, hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
const officeDay = new Intl.DateTimeFormat('es-AR', {weekday:'long', day:'numeric', month:'long'});
const tvQueueKinds = [
  ['Solicitar cotización','Cotizaciones'],
  ['Pedir servicio','Pedidos de servicio'],
  ['Solicitar facturación','Solicitudes de facturación'],
];

const officeCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone:officeTimezone, year:'numeric', month:'2-digit', day:'2-digit',
});
const officeTodayDate = () => new Date(officeDayKey() + 'T12:00:00');

function officeDayKey(now = new Date()) {
  const parts = officeCalendar.formatToParts(now);
  const part = type => parts.find(item => item.type === type).value;
  return part('year') + '-' + part('month') + '-' + part('day');
}

function officeOverview(today, tomorrow, until, visits, queues, contracts) {
  const ordered = [...visits].sort((a,b) => (a.start_time || '99').localeCompare(b.start_time || '99'));
  const days = [today,tomorrow].map(date => ordered.filter(visit => visit.due_date === date));
  const tasks = queues.flat().filter(task => task.due_date && task.due_date <= until)
    .map(task => ({...task, label:task.kind}));
  const byDate = (a,b) => a.due_date.localeCompare(b.due_date);
  const expiredContracts = contracts.filter(contract => contract.due_date && contract.due_date < today).sort(byDate);
  const upcomingContracts = contracts.filter(contract => contract.due_date >= today && contract.due_date <= until).sort(byDate);
  return {days, deadlines:tasks.sort(byDate), expiredContracts, upcomingContracts, late:tasks.filter(task => task.due_date < today).length,
    completed:days[0].filter(visit => visit.status === 'Completada').length};
}

async function officeScreen() {
  document.body.classList.add('office-screen');
  page.innerHTML = `<header class="tv-heading"><div><p>Aercom Servicios</p><h1>Pantalla de oficina</h1></div>
    <div class="tv-clock"><time id="tv-clock"></time><div id="tv-date"></div></div>
    <div class="tv-controls"><button type="button" id="tv-fullscreen">Pantalla completa</button><a href="/" class="button">Volver</a></div>
    </header><p id="tv-notice" class="notice" role="status" hidden></p><div id="tv-content"></div>
    <footer id="tv-updated" class="tv-updated">Cargando información…</footer>`;
  const clock = page.querySelector('#tv-clock');
  const date = page.querySelector('#tv-date');
  const content = page.querySelector('#tv-content');
  const notice = page.querySelector('#tv-notice');
  const fullscreen = page.querySelector('#tv-fullscreen');
  let data;
  let slide = 0;
  let loading = false;
  const size = 4;
  const tick = () => {
    const now = new Date();
    clock.textContent = officeClock.format(now);
    date.textContent = officeDay.format(new Date(officeDayKey(now) + 'T12:00:00'));
  };

  function render() {
    if (!data) return;
    const {today, overview, queues, overdueVisits, ordersAwaitingReview} = data;
    const {days, deadlines, expiredContracts, upcomingContracts, late, completed} = overview;
    const views = visibleViews(activePerson);
    const canOpenAgenda = views.includes('/agenda');
    const stats = [[completed + ' / ' + days[0].length,'Visitas realizadas hoy'],
      ...tvQueueKinds.map(([,label],index) => [queues[index].length,label + ' pendientes']),
      [late,'Tareas vencidas']].map(([value, label]) => [value, `<span>${label}</span>`]);
    stats.push(
      [overdueVisits, canOpenAgenda
        ? '<a href="/puestos?visitas=vencidas">Visitas vencidas</a>'
        : '<span>Visitas vencidas</span>'],
      [ordersAwaitingReview, canOpenAgenda && views.includes('/pedidos')
        ? '<a href="/pedidos?revision=1">Pedidos para revisar cierre</a>'
        : '<span>Pedidos para revisar cierre</span>'],
    );
    function section(title, rows, draw, empty) {
      const pages = Math.max(1, Math.ceil(rows.length / size));
      const index = slide % pages;
      return `<section class="tv-panel"><header><h2>${title}</h2><span>${rows.length}${pages > 1 ? ' · ' + (index + 1) + '/' + pages : ''}</span></header>
        ${rows.length ? '<ul>' + rows.slice(index * size, (index + 1) * size).map(draw).join('') + '</ul>' : `<p>${empty}</p>`}</section>`;
    }
    const visitRow = visit => `<li><time>${h(visitRange(visit))}</time><div><strong>${h(visit.internal_equipment_id ? visit.equipment : visit.client)}</strong>
      <small>${h(visit.owner)} · ${h(visit.service || 'Visita')}${visit.status === 'Completada' ? ' · ✓ Realizada' : ''}</small></div>${originBadge(visit.origin)}</li>`;
    const deadlineRow = task => `<li><time class="${task.due_date < today ? 'tv-late' : ''}">${plannedDate(task.due_date).slice(0,5)}</time>
      <div><strong>${h(task.client)}</strong><small>${h(task.label)}${task.due_date < today ? ' · Vencida' : ''}</small></div></li>`;
    const contractLine = expired => contract => `<li><time class="${expired ? 'tv-late' : ''}">${plannedDate(contract.due_date)}</time>
      <strong>${h(contract.client)}</strong></li>`;
    content.innerHTML = `<div class="tv-columns">${section('Agenda de hoy', days[0], visitRow, 'Hoy no hay visitas programadas.')}
        ${section('Agenda de mañana', days[1], visitRow, 'Mañana no hay visitas programadas.')}
        <div class="tv-expirations">${section('Contratos vencidos', expiredContracts, contractLine(true), 'Sin contratos vencidos.')}
          ${section('Próximos vencimientos', upcomingContracts, contractLine(false), 'Sin contratos por vencer en los próximos 7 días.')}
          ${section('Tareas por fecha', deadlines, deadlineRow, 'Sin vencimientos de tareas.')}</div></div>
      <div class="tv-stats">${stats.map(([value,label]) => `<div><strong>${value}</strong>${label}</div>`).join('')}</div>`;
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    const today = officeDayKey();
    const base = new Date(today + 'T12:00:00');
    const tomorrow = localDateKey(offsetDay(base, 1));
    const until = localDateKey(offsetDay(base, 7));
    try {
      const {visits, contracts, queues, overdue_visits, orders_awaiting_review} = await api('office-summary?date=' + today);
      const overview = officeOverview(today, tomorrow, until, visits, queues, contracts);
      data = {today, overview, queues, overdueVisits:overdue_visits, ordersAwaitingReview:orders_awaiting_review};
      notice.hidden = true;
      render();
      page.querySelector('#tv-updated').textContent = 'Actualizado a las ' + officeClock.format(new Date()) + ' · Vencimientos de los próximos 7 días y tareas atrasadas';
    } catch {
      notice.textContent = 'No se pudo actualizar la pantalla. Se volverá a intentar en breve.';
      notice.hidden = false;
    } finally { loading = false; }
  }

  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notice.textContent = 'Usá F11 para activar la pantalla completa en Chrome.';
      notice.hidden = false;
    }
  };
  document.addEventListener('fullscreenchange', () => {
    fullscreen.textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa';
  });
  tick();
  setInterval(tick, 1000);
  setInterval(() => { slide++; render(); }, 12000);
  setInterval(refresh, 30000);
  await refresh();
}

async function start() {
  try { activePerson = await api('me'); }
  catch (error) {
    if (error.status === 401) return isDemo ? choosePerson() : signInPage();
    throw error;
  }
  if (!isDemo && (activePerson.must_change || path === '/mi-cuenta')) return passwordPage();
  const views = visibleViews(activePerson);
  if (path === '/inicio') return openProfileHome(preferredHome(activePerson));
  if (path === '/mis-visitas') return openProfileHome(views.includes('/agenda') ? '/agenda' : views[0] ?? '/');
  if (!views.length && path !== '/') return openProfileHome('/');
  if (!isDemo && path === '/ajustes' && !activePerson.is_admin) return openProfileHome(views[0]);
  if (!isDemo && Object.hasOwn(profileScreens, path) && path !== '/' && !views.includes(path)) return openProfileHome(views[0]);
  if (!isDemo && path === '/puestos' && !['/cotizaciones','/pedidos','/agenda','/facturacion'].some(view => views.includes(view))) return openProfileHome(views[0]);
  if (!isDemo && path === '/nuevo' && !views.includes('/')) return openProfileHome(views[0]);
  if (path === '/' && views.length && !views.includes('/')) return openProfileHome(views[0]);
  if (path === '/pantalla-oficina') return officeScreen();
  applyProfileMenu();
  nav.hidden = account.hidden = false;
  const menu = document.querySelector('.menu-toggle');
  menu.hidden = false;
  menu.addEventListener('click', () => {
    menu.setAttribute('aria-expanded', String(nav.toggleAttribute('data-expanded')));
  });
  document.querySelector('#identity').textContent = activePerson.name;
  nav.querySelector(`a[href="${id || path === '/nuevo' ? '/' : path}"]`)?.setAttribute('aria-current', 'page');
  const change = document.querySelector('#change-person');
  if (!isDemo) {
    change.textContent = 'Cerrar sesión';
    document.querySelector('#password-link').hidden = false;
  }
  change.onclick = async () => {
    change.disabled = true;
    try {
      if (isDemo) await choosePerson({ changing: true });
      else await logout();
    }
    catch (error) { document.querySelector('#identity-error').textContent = error.message; }
    finally { change.disabled = false; }
  };
  if (!views.length) page.innerHTML = heading('Sin pantallas habilitadas', 'Pedile a Sistemas que revise los permisos de tu perfil.');
  else if (path === '/nuevo') await newPage();
  else if (id) await detailPage();
  else if (path === '/buscar') await casesPage(true);
  else if (path === '/mis-pendientes') await pendingPage();
  else if (path === '/equipos-internos') await internalEquipmentPage();
  else if (path === '/ajustes') await settingsPage();
  else if (path === '/agenda') await agendaPage();
  else if (queueViews[path]) await pendingPage('team', queueViews[path]);
  else if (path === '/puestos') {
    const overdueVisits = views.includes('/agenda') && new URLSearchParams(pageLocation.search).get('visitas') === 'vencidas';
    await pendingPage('team', overdueVisits
      ? {title:'Visitas pendientes', kind:'Agendar visita', description:'Visitas que todavía necesitan un resultado.'}
      : undefined);
  }
  else if (path === '/abonados' || path === '/terceros') await clientsPage(path === '/abonados' ? 'Abonado' : 'Tercero');
  else if (/^\/clientes\/\d+$/.test(path)) await clientPage(path.split('/').at(-1));
  else await casesPage();
  applyProfileMenu();
}

start().catch(error => {
  const status = document.createElement('p');
  status.className = 'error';
  status.textContent = error.message;
  page.prepend(status);
});
