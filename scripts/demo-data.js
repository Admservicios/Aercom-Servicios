const demoPeople = [
  {id:1,name:'Ana Coordinación'}, {id:2,name:'Luis Técnico'},
  {id:3,name:'Eva Técnica'}, {id:4,name:'Marta Administración'},
  {id:5,name:'Bruno Técnico'}, {id:6,name:'Vera Técnica de campo'},
].map(person => ({...person, role:[2,5,6].includes(person.id) ? 'technician' : 'office'}));
const demoKey = 'aercom-demo-unificada-v1';
const demoPersonKey = demoKey + '-person';
const demoTime = new Date().toISOString();
const seedMonday = monday(officeTodayDate());
const demoVisits = [
  [1, 2, 0, '08:00', '10:00', 'Control periódico', 'Planta Norte · Sitio de prueba'],
  [1, 5, 1, '07:00', '09:00', 'Mantenimiento preventivo', 'Planta Norte · Sitio de prueba'],
  [1, 5, 1, '10:00', '11:30', 'Control de ingreso', 'Planta Norte · Depósito de prueba'],
  [2, 6, 1, '13:00', '15:00', 'Mantenimiento correctivo', 'Taller Sur · Sitio de prueba'],
  [2, 2, 3, '09:00', '11:00', 'Control periódico', 'Taller Sur · Sitio de prueba'],
  [3, 5, 2, '08:00', '10:00', 'Control periódico', 'Base de alquiler'],
  [4, 6, 2, '09:00', '11:00', 'Control periódico', 'Galpón'],
].map(([caseId, owner_id, day, start_time, end_time, service, visit_location], index) => ({
  caseId, id:index + 1, kind:'Agendar visita', owner_id, due_date:localDateKey(offsetDay(seedMonday, day)),
  start_time, end_time, service, visit_location, status:'Pendiente', pending_since:demoTime, version:1,
}));
const demoSeed = {
  plants: [{id:1,client_id:1,name:'Planta de prueba',address:'Ubicación ficticia'}],
  equipment: [{id:1,plant_id:1,name:'Bomba de prueba BR-12',reference:'BR-12'}],
  contracts: [{id:1,client_id:1,reference:'CONTRATO-DEMO',description:'Abono ficticio',expires_on:localDateKey(offsetDay(officeTodayDate(),3))}], billing: [],
  clients: [{id:1,name:'Planta Norte (ficticia)',kind:'Abonado'}, {id:2,name:'Taller Sur (ficticio)',kind:'Tercero'}],
  cases: [
    {id:1,client_id:1,subject:'Mantenimiento de abono',equipment:'Bomba BR-12 de prueba'},
    {id:2,client_id:2,subject:'Reparación de tercero',equipment:'Equipo TS-4 de prueba'},
    {id:3,client_id:null,internal_equipment_id:1,subject:'Revisión de flota',equipment:'Grupo electrógeno de prueba'},
    {id:4,client_id:null,internal_equipment_id:2,subject:'Preparación de stock',equipment:'Compresor de prueba'},
  ].map(row => ({...row, version:1, created_at:demoTime, assigned_at:demoTime, owner_id:1, actions:[
    ...demoVisits.filter(visit => visit.caseId === row.id),
    ...[{caseId:3, id:8, kind:'Solicitar cotización', owner_id:3, due_date:localDateKey(offsetDay(officeTodayDate(), -1))},
      {caseId:4, id:9, kind:'Solicitar facturación', owner_id:4, due_date:localDateKey(offsetDay(officeTodayDate(), 2))}]
      .filter(action => action.caseId === row.id)
      .map(action => ({...action, status:'Pendiente', pending_since:demoTime, version:1})),
    ...(row.id === 4 ? [{id:10, kind:'Pedir servicio', owner_id:1, due_date:localDateKey(officeTodayDate()),
      status:'Completada', pending_since:demoTime, completed_at:demoTime, completed_by:'Ana Coordinación',
      note:'Revisión inicial del compresor de prueba.', version:1}] : []),
  ],
    history:[{author:'Ana Coordinación',timestamp:demoTime,description:'Caso ficticio disponible para probar'}]})),
};
function demoEquipment(state) {
  return state.equipment.map(item => {
    const plant = state.plants.find(row => row.id === item.plant_id);
    return {...item, client_id:plant.client_id, plant:plant.name};
  });
}
const demoId = rows => Math.max(0, ...rows.map(row => row.id)) + 1;
const demoError = (status,message) => Object.assign(new Error(message), {status});
const demoLabel = (value) => String(value ?? '').trim();

async function demoApi(path, method = 'GET', data = {}) {
  const url = new URL('/' + path, 'https://demo.invalid');
  const route = url.pathname.slice(1);
  const state = JSON.parse(sessionStorage.getItem(demoKey)) || structuredClone(demoSeed);
  state.internalUnits ??= [
    {id:1,category:'Flota de alquiler',name:'Grupo electrógeno de prueba',reference:'FL-DEMO-01',location:'Base de alquiler'},
    {id:2,category:'Stock para venta',name:'Compresor de prueba',reference:'ST-DEMO-01',location:'Galpón'},
  ];
  state.profiles ??= demoPeople.map(person => {
    const assigned = state.cases.some(row => row.actions.some(action =>
      action.kind === 'Agendar visita' && action.owner_id === person.id));
    return {...person, role:assigned ? 'technician' : person.role};
  });
  const demoPerson = id => state.profiles.find(row => row.id === Number(id));
  const user = demoPerson(sessionStorage.getItem(demoPersonKey));
  const views = user ? visibleViews(user) : [];
  const canManage = kind => views.includes(demoActionViews[kind]);
  const canReadOwn = action => action.owner_id === user?.id && views.includes('/mis-pendientes');
  const canRegister = action => canManage(action.kind) || (action.kind !== 'Agendar visita' && canReadOwn(action));
  const now = new Date().toISOString();
  const save = result => {
    try { sessionStorage.setItem(demoKey, JSON.stringify(state)); }
    catch (error) {
      if (error.name !== 'QuotaExceededError') throw error;
      throw demoError(413,'La demo alcanzó el espacio disponible en esta pestaña. Probá con archivos más chicos.');
    }
    return result;
  };
  const view = row => {
    const client = state.clients.find(client => client.id === row.client_id);
    const actions = row.actions.filter(action => canManage(action.kind) || canReadOwn(action))
      .map(action => ({...action,owner:demoPerson(action.owner_id)?.name,
        canComplete:canRegister(action), canEdit:action.status !== 'Completada' && canManage(action.kind),
        canReopen:!row.closed_at && action.status === 'Completada' && canManage(action.kind)}));
    const next = actions.find(action => action.status === 'En curso') || actions.find(action => action.status === 'Pendiente') ||
      (!actions.length ? {kind:'',owner:demoPerson(row.owner_id)?.name,pending_since:row.assigned_at} : null);
    const equipment = demoEquipment(state).find(item => item.id === row.equipment_id);
    const internal = state.internalUnits.find(item => item.id === row.internal_equipment_id);
    const catalog = internal ? '/equipos-internos' : client?.kind === 'Abonado' ? '/abonados' : '/terceros';
    return {...row,equipment_reference:equipment?.reference ?? internal?.reference,equipment_plant:equipment?.plant ?? internal?.location,client:client?.name ?? internal?.category,kind:client?.kind ?? internal?.category,owner:demoPerson(row.owner_id)?.name,actions,next,
      canEdit:views.includes('/') && views.includes(catalog), canAddActions:demoQuickActions.some(canManage),
      without_pending:!row.closed_at && row.actions.length > 0 && row.actions.every(action => action.status === 'Completada')};
  };
  const log = (row, description) => row.history.unshift({author:user.name,timestamp:now,description});
  if (route === 'people') return state.profiles.filter(person => person.role === 'office');
  if (route === 'selection') {
    const chosen = demoPerson(data.person_id);
    if (chosen?.role !== 'office') throw demoError(400,'Elegí un nombre de Oficina de la lista.');
    sessionStorage.setItem(demoPersonKey, String(chosen.id));
    return chosen;
  }
  if (user?.role !== 'office') throw demoError(401,'Elegí tu nombre para continuar.');
  if (route === 'me') return user;
  if (route === 'clear-selection') { sessionStorage.removeItem(demoPersonKey); return {}; }
  if (route === 'profiles' && method === 'GET') return state.profiles;
  const profileId = /^profiles\/(\d+)$/.exec(route)?.[1];
  if ((route === 'profiles' && method === 'POST') || (profileId && method === 'PUT')) {
    const name = demoLabel(data.name).normalize('NFC');
    const role = data.role;
    if (!name || name.length > 120 || /[\p{Cc}]/u.test(name)) throw demoError(400,'Ingresá un nombre de hasta 120 caracteres.');
    if (!['office','technician'].includes(role)) throw demoError(400,'Elegí Oficina o Técnico.');
    const previous = profileId ? demoPerson(profileId) : null;
    if (profileId && !previous) throw demoError(404,'Perfil no encontrado.');
    if (state.profiles.some(item => item.id !== previous?.id && item.name.toLowerCase() === name.toLowerCase())) {
      throw demoError(400,'Ese nombre ya figura en la lista. Usá un nombre distintivo.');
    }
    const pending = previous && state.cases.some(row => row.actions.some(action =>
      action.kind === 'Agendar visita' && action.owner_id === previous.id && action.status !== 'Completada'));
    if (role !== 'technician' && pending) throw demoError(400,'Reasigná las visitas pendientes antes de cambiar el perfil a Oficina.');
    const allowed = Object.keys(profileScreens);
    if (data.views != null && (!Array.isArray(data.views) || !data.views.length || data.views.length > allowed.length ||
        data.views.some(view => !allowed.includes(view)))) throw demoError(400,'Elegí al menos una pantalla válida.');
    const views = data.views == null ? null : [...new Set(data.views)];
    const profile = { id:previous?.id ?? demoId(state.profiles), name, role,
      views:Object.hasOwn(data, 'views') ? views : previous?.views ?? null };
    if (previous) Object.assign(previous, profile);
    else state.profiles.push(profile);
    return save(profile);
  }
  if (route === 'internal-equipment') {
    if (method === 'GET') return state.internalUnits;
    const {category} = data;
    const [name, reference, location] = [data.name, data.reference, data.location].map(demoLabel);
    if (!internalCategories.includes(category) || !name || !reference) throw demoError(400,'Completá el equipo y su código o serie.');
    if (state.internalUnits.some(unit => unit.reference.toLowerCase() === reference.toLowerCase())) throw demoError(409,'Ya hay un equipo con ese código o serie.');
    const unit = {id:demoId(state.internalUnits), category, name, reference, location};
    state.internalUnits.push(unit);
    return save(unit);
  }
  if (route === 'options') return {clients:state.clients,users:state.profiles,equipment:demoEquipment(state),quickActions:demoQuickActions.filter(canManage),
    actionStatuses:demoActionStatuses,quoteFileLimits};
  if (route === 'clients' && method === 'GET') return state.clients;
  const expiryRoute = /^clients\/(\d+)\/contracts\/(\d+)$/.exec(route);
  if (expiryRoute && method === 'PUT') {
    const contract = state.contracts.find(item => item.client_id === Number(expiryRoute[1]) && item.id === Number(expiryRoute[2]));
    if (!contract) throw demoError(404,'Contrato no encontrado.');
    const version = contract.version ?? 1;
    if (version !== data.version) throw demoError(409,'El contrato cambió. Volvé a cargar la ficha.');
    if (contract.expires_on !== data.expires_on) {
      contract.expiry_history ??= [];
      contract.expiry_history.unshift({actor_name:user.name,changed_at:now,
        previous_date:contract.expires_on,expires_on:data.expires_on});
      Object.assign(contract,{expires_on:data.expires_on,version:version + 1});
    }
    return save(contract);
  }
  const clientRoute = /^clients\/(\d+)(?:\/(plants|equipment|contracts|billing))?$/.exec(route);
  if (clientRoute) {
    const client = state.clients.find(item => item.id === Number(clientRoute[1]));
    if (!client) throw demoError(404,'Cliente no encontrado.');
    const kind = clientRoute[2];
    const plants = state.plants.filter(item => item.client_id === client.id);
    if (!kind && method === 'GET') return {...client, plants,
      equipment:demoEquipment(state).filter(item => item.client_id === client.id),
      contracts:state.contracts.filter(item => item.client_id === client.id).map(item => ({version:1,...item})),
      billing:state.billing.filter(item => item.client_id === client.id),
      cases:state.cases.filter(item => item.client_id === client.id).map(view),
    };
    if (method !== 'POST' || !kind || client.kind !== 'Abonado') throw demoError(400,'Revisá la ficha del abonado.');
    const values = Object.fromEntries(Object.entries(data).map(([key,value]) => [key,demoLabel(value)]));
    if (kind === 'equipment') {
      values.plant_id = Number(values.plant_id);
      if (!plants.some(item => item.id === values.plant_id)) throw demoError(400,'Seleccioná una planta del abonado.');
    }
    const row = {...values,id:demoId(state[kind]),client_id:client.id};
    state[kind].push(row);
    return save(row);
  }
  if (route === 'clients') {
    const name = demoLabel(data.name);
    if (!name || !['Abonado','Tercero'].includes(data.kind)) throw demoError(400,'Ingresá el nombre y tipo del cliente.');
    if (state.clients.some(client => client.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw demoError(409,'Ese cliente ya existe.');
    const client = {id:demoId(state.clients),name,kind:data.kind};
    state.clients.push(client);
    return save(client);
  }
  if (route === 'office-summary') {
    const date = url.searchParams.get('date');
    const [visits, contracts, openVisits, ...queues] = await Promise.all([
      demoApi('agenda?week=' + date), demoApi('contract-deadlines'),
      demoApi('queue?kind=Agendar%20visita'),
      ...tvQueueKinds.map(([kind]) => demoApi('queue?kind=' + encodeURIComponent(kind))),
    ]);
    return {visits, contracts, queues,
      overdue_visits:openVisits.filter(row => row.due_date && row.due_date < date).length,
      orders_awaiting_review:queues[1].filter(row => row.awaiting_review).length};
  }
  if (route === 'contract-deadlines') return state.contracts.filter(row => row.expires_on)
    .map(row => ({due_date:row.expires_on,client:state.clients.find(client => client.id === row.client_id).name}));
  if (route === 'agenda') return state.cases.flatMap(view).flatMap(row => row.actions
    .filter(action => action.kind === 'Agendar visita' && demoPerson(action.owner_id)?.role === 'technician' && action.due_date >= url.searchParams.get('week') &&
      action.due_date < localDateKey(offsetDay(new Date(url.searchParams.get('week') + 'T12:00:00'), 7)))
    .map(action => ({...action, case_id: row.id, subject: row.subject, client: row.client, origin:row.kind, equipment: row.equipment, internal_equipment_id: row.internal_equipment_id, equipment_plant: row.equipment_plant})));
  if (route === 'my-pending' || route === 'queue') {
    const kind = url.searchParams.get('kind');
    return state.cases.flatMap(view).flatMap(row => {
      const info = {case_id:row.id,subject:row.subject,client:row.client,equipment:row.equipment,origin:row.kind};
      const open = row.actions.filter(action => action.status !== 'Completada' &&
        (!kind || action.kind === kind) && (route === 'queue' || action.owner_id === user.id))
        .map(action => {
          const result = {...action,...info,action_id:action.id};
          if (action.kind !== 'Pedir servicio') return result;
          const visits = row.actions.filter(visit => visit.service_order_id === action.id);
          return {...result, linked_visits:visits, awaiting_review:visitsReadyForReview(visits)};
        });
      if (route === 'my-pending' && !row.without_pending && row.owner_id === user.id) open.unshift({...info,kind:'Responsable del caso',
        status:'Abierto',pending_since:row.assigned_at,due_date:''});
      return open;
    }).sort((a,b) => a.pending_since.localeCompare(b.pending_since));
  }
  if (route === 'cases' && method === 'GET') return state.cases.map(view).reverse();
  const [,caseId,section,actionId] = route.split('/');
  const row = state.cases.find(row => row.id === Number(caseId));
  if (route === 'cases' || (row && !section && method === 'PUT')) {
    const internalId = Number(data.internal_equipment_id ?? row?.internal_equipment_id);
    const internal = state.internalUnits.find(item => item.id === internalId);
    const client_id = Number(data.client_id) || null;
    const subject = demoLabel(data.subject);
    const owner_id = row ? data.owner_id === undefined ? row.owner_id : demoPerson(data.owner_id)?.id ?? null : user.id;
    if (row && data.owner_id && !owner_id) throw demoError(400,'Seleccioná un responsable válido.');
    if (!subject || (internalId && !internal) || (internal && (client_id || data.equipment_id)) ||
        (!internal && !state.clients.some(client => client.id === client_id))) throw demoError(400,'Revisá el origen y el asunto.');
    const equipment = demoEquipment(state).find(item => item.id === Number(data.equipment_id) && item.client_id === client_id);
    const values = {client_id,subject,owner_id,internal_equipment_id:internal?.id ?? null,
      equipment_id:equipment?.id ?? null,equipment:internal?.name ?? equipment?.name ?? demoLabel(data.equipment)};
    if (row) {
      if (row.version !== data.version) throw demoError(409,'Reabrí el editor para aplicar el cambio.');
      const changedOwner = row.owner_id !== owner_id;
      const previousOwner = demoPerson(row.owner_id)?.name || 'Sin asignar';
      if (changedOwner) row.assigned_at = now;
      Object.assign(row,values,{version:row.version + 1});
      log(row, changedOwner ? 'Responsable: ' + previousOwner + ' → ' + (demoPerson(owner_id)?.name || 'Sin asignar') : 'Datos del caso actualizados');
      return save(row);
    }
    const created = {...values,id:demoId(state.cases),version:1,created_at:now,assigned_at:now,actions:[],history:[]};
    log(created,'Caso abierto · ' + subject);
    state.cases.push(created);
    return save(created);
  }
  if (!row) throw demoError(404,'Caso no encontrado.');
  if (method === 'GET' && !section) return view(row);
  if (section !== 'actions') throw demoError(404,'Acción no encontrada.');
  if (row.closed_at) throw demoError(409,'El caso está cerrado.');
  const action = row.actions.find(item => item.id === Number(actionId));
  if (actionId && !action) throw demoError(404,'Acción no encontrada.');
  const kind = action?.kind ?? data.kind;
  if (!demoQuickActions.includes(kind)) throw demoError(400,'Elegí una acción válida.');
  const completing = action && data.complete === true;
  const reopening = data.reopen === true;
  if (reopening && (completing || !action)) throw demoError(400,'Reabrí una acción existente y completada.');
  if (!(completing ? canRegister(action) : canManage(kind))) throw demoError(403,'Tu perfil no permite gestionar esta acción.');
  const visit = kind === 'Agendar visita';
  function checkOverlap(ownerId, due_date, start_time, end_time) {
    if (!visit || !start_time) return;
    const conflicts = state.cases.filter(item => !item.closed_at).flatMap(item => item.actions
      .filter(other => other !== action && other.kind === 'Agendar visita' && other.status !== 'Completada' &&
        other.owner_id === ownerId && other.due_date === due_date &&
        other.start_time && other.end_time && other.start_time < end_time && other.end_time > start_time)
      .map(other => ({id:other.id, version:other.version, subject:item.subject, due_date,
        start_time:other.start_time, end_time:other.end_time})));
    const confirmation = JSON.stringify([action?.id, ownerId, due_date, start_time, end_time, conflicts]);
    if (conflicts.length && data.overlap_confirmation !== confirmation) {
      throw Object.assign(demoError(409, 'El horario se superpone con otra visita.'),
        {code:'visit-overlap', confirmation, technician:demoPerson(ownerId)?.name, conflicts});
    }
  }
  if (reopening) {
    if (action.status !== 'Completada') throw demoError(409,'Solo se puede reabrir una acción completada.');
    if (data.version !== action.version) throw demoError(409,'Reabrí el editor para aplicar el cambio.');
    const status = data.status ?? 'Pendiente';
    if (!demoReopenStatuses.includes(status)) throw demoError(400,'Elegí Pendiente o En curso.');
    checkOverlap(action.owner_id, action.due_date, action.start_time, action.end_time);
    const {changes, description} = reopenActionChange(action, status, now);
    Object.assign(action, changes);
    log(row, description);
    return save(action);
  }
  if (action?.status === 'Completada') {
    if (completing && (data.observation === undefined || demoLabel(data.observation) === demoLabel(action.observation))) return action;
    throw demoError(409,'La acción ya está completada.');
  }
  if (action && data.version !== action.version) throw demoError(409,'Reabrí el editor para aplicar el cambio.');
  if (completing) {
    Object.assign(action,{status:'Completada',completed_at:now,completed_by:user.name,
      observation:demoLabel(data.observation),version:action.version + 1});
    log(row,[kind,visit ? 'Realizado' : 'Listo',action.observation].filter(Boolean).join(' · '));
    return save(action);
  }
  const owner = demoPerson(data.owner_id);
  const note = demoLabel(data.note);
  const due_date = demoLabel(data.due_date);
  if (!owner || (visit && !due_date) || (!visit && !note)) throw demoError(400,'Completá los datos obligatorios de la acción.');
  if (visit && owner.role !== 'technician') throw demoError(400,'Seleccioná un técnico para la visita.');
  const start_time = demoLabel(data.start_time ?? action?.start_time);
  const end_time = demoLabel(data.end_time ?? action?.end_time);
  if (visit && ((start_time || end_time) && (!start_time || !end_time || end_time <= start_time))) {
    throw demoError(400,'Ingresá ambos horarios. La hora de fin tiene que ser posterior al inicio.');
  }
  const rescheduling = !action || owner.id !== action.owner_id || due_date !== action.due_date ||
    start_time !== action.start_time || end_time !== action.end_time;
  if (rescheduling) checkOverlap(owner.id, due_date, start_time, end_time);
  const orderId = data.service_order_id ? Number(data.service_order_id) : null;
  const order = orderId && row.actions.find(item => item.id === orderId && item.kind === 'Pedir servicio');
  if (orderId && (!visit || !order || (action && action.service_order_id !== orderId))) {
    throw demoError(400,'Seleccioná un pedido de servicio del mismo caso.');
  }
  if (!action && order?.status === 'Completada') {
    throw demoError(409, 'El pedido ya está listo. Si necesitás otra visita, agendala desde un pedido abierto o directamente desde el caso.');
  }
  const visitDetails = visit ? {
    service_order_id:action?.service_order_id ?? orderId,
    start_time, end_time, service: demoLabel(data.service ?? action?.service),
    visit_location: demoLabel(data.visit_location ?? action?.visit_location),
    shift: demoLabel(data.shift ?? action?.shift),
  } : {};
  let quoteDetails = {};
  if (kind === 'Solicitar cotización') {
    try {
      const [total, technicians, hours] = quoteHours(data, action);
      const saved = action?.attachments ?? [];
      const added = quoteFiles(data.quote_files ?? [], saved,
        encoded => Uint8Array.from(atob(encoded), char => char.charCodeAt(0)));
      quoteDetails = {
        quote_hours:total, quote_technicians:technicians, quote_hours_per_technician:hours,
        quote_parts:demoLabel(data.quote_parts ?? action?.quote_parts),
        quote_extras:demoLabel(data.quote_extras ?? action?.quote_extras),
        attachments:saved.concat(added.map(({name,category,mime,size}, index) =>
          ({id:demoId(saved) + index, name, category, mime, size, data:data.quote_files[index].data}))),
      };
    } catch (error) {
      throw demoError(400,error.message);
    }
  }
  const updated = {...visitDetails,...quoteDetails,id:action?.id ?? demoId(row.actions),kind,owner_id:owner.id,note,due_date,
    status:data.status === 'En curso' ? 'En curso' : 'Pendiente',
    version:(action?.version ?? 0) + 1,pending_since:action?.owner_id === owner.id ? action.pending_since : now};
  if (action) Object.assign(action,updated);
  else row.actions.push(updated);
  log(row,[action ? 'Acción actualizada' : 'Acción registrada',kind,owner.name,note].filter(Boolean).join(' · '));
  return save(updated);
}

