import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(process.argv[2], 'utf8');
const revision = fs.readFileSync(new URL('./demo-revision.txt', import.meta.url), 'utf8').trim();
assert.match(revision, /^[a-f0-9]{40}$/);
assert(html.includes(`<a data-demo-revision="${revision}" href="https://github.com/Admservicios/Aercom-Servicios/commit/${revision}">Revisión <code>${revision.slice(0,7)}</code></a>`));
const script = html.match(/<script>([\s\S]+)<\/script>/)[1];
const state = new Map();
const location = {hash:'#/casos/1?pedido=1#accion-1'};
const caseRegion = {querySelector:()=>null, replaceChildren() {}, addEventListener() {}};
const casePage = {classList:{add() {}}, querySelector:selector => selector === '#detail' ? caseRegion : {}};
const caseTemplate = {childNodes:[], querySelector:()=>null, querySelectorAll:()=>[]};
const document = {
  querySelector:selector => selector === '#page' ? casePage : {},
  createElement:()=>caseTemplate,
};
const context = vm.createContext({
  URL, URLSearchParams, structuredClone, atob, location, document, setInterval:()=>{},
  matchMedia:()=>({matches:false, addEventListener() {}}),
  sessionStorage:{getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)},
});
vm.runInContext(script.slice(0,script.indexOf("window.addEventListener('hashchange'")) +
 '\nObject.assign(this,{api,agendaGrid,agendaList,localDateKey,offsetDay,monday,visitHours,path,pageLocation,officeDayKey,officeOverview,visibleViews,caseStatus,caseSummary,caseActions,actionCard,nextActionPanel,submit,displayDate,matchesCase,historyEntries,actionInputs});', context);
const {api,agendaGrid,agendaList,localDateKey,offsetDay,monday,visitHours,path,pageLocation}=context;
assert.equal(path,'/casos/1');
assert.equal(pageLocation.searchParams.get('pedido'),'1');
assert.equal(pageLocation.hash,'#accion-1');
for (const nav of ['agenda','cotizaciones','pedidos','facturacion','abonados','terceros']) assert(html.includes('href="#/'+nav+'"'));
assert(!html.includes('href="#/mis-visitas"'));
assert(!html.includes('href="/'));
assert(!script.includes("fetch('/api"));
assert.match(html, /data:font\/woff2;base64,/);
assert.match(html, /data:image\/png;base64,/);
assert.match(html, /data:image\/webp;base64,/);
for (const [, icon] of html.matchAll(/<use href="#(icon-[\w-]+)"/g)) {
  assert(html.includes(`<symbol id="${icon}"`), `Falta el icono ${icon}`);
}
await api('selection','POST',{person_id:1});
await vm.runInContext('(async () => { activePerson = await api("me"); await detailPage(); })()', context);
assert.match(casePage.innerHTML, /id="detail"/);
assert.match(caseTemplate.innerHTML, /class="case-title"><h1>Mantenimiento de abono<\/h1><span class="badge status-open">Abierto/);
assert.match(caseTemplate.innerHTML, /Próxima acción<\/h2>[\s\S]*<h3>Visita técnica/);
assert.match(caseTemplate.innerHTML, /id="case-pending-actions"[\s\S]*id="accion-1"[\s\S]*id="case-completed-actions"/);
assert.match(caseTemplate.innerHTML, /id="action-editor"[\s\S]*Nueva acción[\s\S]*data-quick="Agendar visita"[\s\S]*role="tablist"/);
assert.match(caseTemplate.innerHTML, /id="case-pending-title" aria-controls="case-pending-panel"\s+aria-selected="true"/);
const stockSummary = context.caseSummary(await api('cases/4'));
assert.match(stockSummary, /ST-DEMO-01/);
assert.equal(stockSummary.match(/Stock para venta/g)?.length, 1);
const stockCase = await api('cases/4');
const lateVisit = {...stockCase.next, due_date:'2000-01-01'};
const latePanel = context.nextActionPanel({...stockCase, next:lateVisit});
assert.match(latePanel, /Próxima acción<\/h2><span class="badge date-late">Vencido/);
assert.match(latePanel, /data-open-next="7">Abrir acción/);
assert(!context.nextActionPanel({...stockCase, next:lateVisit, actions:[]}).includes('data-open-next'));
assert(!context.nextActionPanel({...stockCase, next:lateVisit, closed_at:'2026-12-09'}).includes('date-late'));
const doneCase = {...stockCase, without_pending:true, next:null};
assert(context.matchesCase(stockCase, {status:'daily', owner:stockCase.next.owner}));
assert(!context.matchesCase(stockCase, {status:'daily', owner:stockCase.owner}));
assert(!context.matchesCase(doneCase, {status:'daily'}));
assert(context.matchesCase(doneCase, {status:'daily', query:'stock', owner:doneCase.owner}));
assert(!context.matchesCase(doneCase, {status:'open', query:'stock'}));
assert.match(context.caseStatus({}), /status-open">Abierto/);
assert.match(context.caseStatus({without_pending:true}), /status-neutral">Sin pendientes/);
assert.match(context.caseStatus({closed_at:'2026-12-09'}), /status-neutral">Cerrado/);
const caseAction = {id:1, kind:'Agendar visita', pending_since:'2026-12-09T18:24:00Z'};
assert.match(context.actionCard({...caseAction,status:'Pendiente'}, {}, true), /action-target[\s\S]*status-pending">Pendiente/);
assert.match(context.actionCard({...caseAction,status:'En curso'}, {}, true), /status-in-progress">En curso/);
assert.match(context.actionCard({...caseAction,status:'Completada'}, {}, false), /status-done">✓ Realizado/);
const readOnlyCard = context.actionCard({...caseAction,status:'Completada'}, {}, false);
assert.match(readOnlyCard, /Ver acción/);
assert(!readOnlyCard.includes('class="action-edit"'));
assert(!readOnlyCard.includes('data-complete'));
const restrictedCard = context.actionCard({...caseAction,status:'Pendiente',canEdit:false,canComplete:false}, {}, false);
assert.match(restrictedCard, /Ver acción/);
assert(!restrictedCard.includes('class="action-edit"'));
assert(!restrictedCard.includes('data-complete'));
const editorCard = context.actionCard(stockCase.next, await api('options'), false);
assert.match(editorCard, /class="action-controls"[\s\S]*data-action-toggle="edit"[\s\S]*data-action-toggle="detail"[\s\S]*<\/div>\s*<div class="action-edit"/);
assert.match(editorCard, /data-cancel-edit>Cancelar<\/button>/);
const visitDrawerFields = context.actionInputs(await api('options'), null, 'Agendar visita', true);
assert.match(visitDrawerFields, /<legend>Programación<\/legend>[\s\S]*name="owner_id"[\s\S]*name="due_date"[\s\S]*<legend>Indicaciones<\/legend>/);
assert(!visitDrawerFields.includes('name="status"'));
const quoteDrawerFields = context.actionInputs(await api('options'), null, 'Solicitar cotización', true);
assert.match(quoteDrawerFields, /Información de la solicitud[\s\S]*Mano de obra[\s\S]*Repuestos y fotografías[\s\S]*Adicionales y documentación/);
assert.match(quoteDrawerFields, /data-quote-total[^>]*readonly/);
const completedStockAction = stockCase.actions.find(action => action.status === 'Completada');
assert(completedStockAction.canReopen);
assert.match(context.actionCard(completedStockAction, {}, false), /data-action-toggle="reopen"/);
assert(!context.actionCard(completedStockAction, {}, true).includes('data-action-toggle="reopen"'));
const historySample = Array.from({length:7}, (_, index) => ({author:'Oficina de prueba', timestamp:'2026-12-09T18:24:00Z',
  description:'Acción actualizada · ' + index + ' «' + '<texto> '.repeat(16) + '»'}));
const historyMarkup = context.historyEntries(historySample);
assert.equal(historyMarkup.match(/data-history-older hidden/g).length, 2);
assert.match(historyMarkup, /<h3>Acción actualizada<\/h3>[\s\S]*&lt;texto&gt;[\s\S]*Oficina de prueba[\s\S]*Ver historial completo \(7\)/);
const groupMarkup = context.caseActions({closed_at:'2026-12-09', actions:[
  {...caseAction, id:2, status:'Completada'}, {...caseAction, id:3, status:'Pendiente'},
  {...caseAction, id:4, status:'En curso'},
]}, {});
assert.match(groupMarkup, /id="case-pending-actions"[\s\S]*data-card="3"[\s\S]*data-card="4"[\s\S]*id="case-completed-actions"[\s\S]*data-card="2"/);
assert.match(context.submit('Guardar acción', '<button type="button">Cancelar</button>'),
  /class="buttons"><button[^>]*>Cancelar<\/button><button[^>]*>Guardar acción<\/button><\/div>/);
assert.equal(context.displayDate('2026-12-09T18:24:00Z'), '09/12/2026, 15:24');
assert.match(html, /\n\.panel\{background:var\(--surface\)[^}]*\}[\s\S]*\n\.next-panel\{background:var\(--selection\)/);
console.log('Ficha: ruta, estados, controles y formato de fecha verificados.');
const stockRoute = 'cases/4/actions/' + completedStockAction.id;
await assert.rejects(api(stockRoute, 'PUT', {reopen:true, version:completedStockAction.version - 1}), /Reabrí el editor/);
const reopenedStockAction = await api(stockRoute, 'PUT', {reopen:true, version:completedStockAction.version, status:'En curso'});
assert.equal(reopenedStockAction.status, 'En curso');
assert.equal(reopenedStockAction.note, completedStockAction.note);
assert.equal(reopenedStockAction.version, completedStockAction.version + 1);
assert.match((await api('cases/4')).history[0].description, /^Acción reabierta/);
if (completedStockAction.kind === 'Agendar visita') {
  await api(stockRoute, 'PUT', {complete:true, version:reopenedStockAction.version, observation:completedStockAction.observation});
}
console.log('Ficha: paneles agrupados y reapertura con versión e historial verificados.');
const week=monday(new Date(context.officeDayKey() + 'T12:00:00'));
const date=localDateKey(week);
const days=Array.from({length:7},(_,index)=>offsetDay(week,index));
const people=(await api('options')).users;
const agenda = () => api('agenda?week='+date);
const initialVisits = await agenda();
assert.equal(initialVisits.length,7);
const initialGrid = agendaGrid(days,people,initialVisits);
for (const [origin, color] of [['Abonado','abonado'],['Tercero','tercero'],['Flota de alquiler','flota'],['Stock para venta','stock']]) {
  assert(initialVisits.some(visit => visit.origin === origin));
  assert(initialGrid.includes('agenda-card '+color));
  assert(agendaList(initialVisits).includes('agenda-origin '+color));
}
assert.equal((await api('agenda?week='+localDateKey(offsetDay(week,7)))).length,0);
assert.equal((await api('clients')).length,2);
assert.equal((await api('clients/1')).equipment[0].reference,'BR-12');
const c=await api('cases','POST',{client_id:1,equipment_id:1,owner_id:2,subject:'Caso ficticio agregado'});
assert.equal((await api('cases/'+c.id)).equipment,'Bomba de prueba BR-12');
const caseRoute='cases/'+c.id;
const created=await api(caseRoute);
assert.equal(created.owner_id,1);
const reassigned=await api(caseRoute,'PUT',{...created,owner_id:2});
assert.equal(reassigned.owner_id,2);
assert.match((await api(caseRoute)).history[0].description,/Responsable/);
const r=caseRoute+'/actions';
const order = await api(r,'POST',{kind:'Pedir servicio',owner_id:1,note:'Coordinar revisión'});
const orders = () => api('queue?kind=Pedir%20servicio');
const openOrder = async () => (await orders()).find(row => row.case_id === c.id);
const summary = () => api('office-summary?date=' + localDateKey(offsetDay(week,7)));
const initialSummary = await summary();
assert.equal((await openOrder()).awaiting_review,false);
const visit = {kind:'Agendar visita',owner_id:2,due_date:date,service_order_id:order.id};
const v=await api(r,'POST',{...visit,start_time:'13:00',end_time:'15:30'});
const followUp=await api(r,'POST',{...visit,due_date:localDateKey(offsetDay(week,1))});
assert.equal((await openOrder()).awaiting_review,false);
assert.equal((await summary()).overdue_visits,initialSummary.overdue_visits + 2);
assert.equal(visitHours(v),'2,5');
assert.match(agendaGrid(days,people,await agenda()),new RegExp('#/casos/'+c.id+'#accion-'+v.id));
assert.equal((await api('people')).some(person=>person.id===2),false);
await assert.rejects(api('selection','POST',{person_id:2}),/Oficina/);
await api('selection','POST',{person_id:4});
await api(r+'/'+v.id,'PUT',{version:v.version,complete:true,observation:'Realizado en prueba'});
const result = (await api(caseRoute)).actions.find(action=>action.id===v.id);
assert.equal(result.owner_id,2);
assert.equal(result.completed_by,'Marta Administración');
assert.match(agendaList(await agenda()),/✓ Realizado/);
assert.equal((await openOrder()).awaiting_review,false);
assert.equal((await summary()).overdue_visits,initialSummary.overdue_visits + 1);
await api(r+'/'+followUp.id,'PUT',{version:followUp.version,complete:true});
assert.equal((await openOrder()).awaiting_review,true);
assert.equal((await summary()).orders_awaiting_review,initialSummary.orders_awaiting_review + 1);
assert.equal((await summary()).overdue_visits,initialSummary.overdue_visits);
assert.equal((await api('cases/'+c.id)).actions.filter(action=>action.status==='Pendiente').length,1);
await api('selection','POST',{person_id:1});
await api(r+'/'+order.id,'PUT',{version:order.version,complete:true});
assert.equal(await openOrder(),undefined);
assert.equal((await summary()).orders_awaiting_review,initialSummary.orders_awaiting_review);
await assert.rejects(api(r,'POST',visit), /pedido ya está listo/);
console.log('Demo unificada verificada: rutas, ficha de abonado, agenda y revisión de pedidos con todas las visitas realizadas.');

const {officeDayKey, officeOverview}=context;
assert.equal(officeDayKey(new Date('2026-12-01T02:00:00Z')), '2026-11-30');
const tv = officeOverview('2026-11-30','2026-12-01','2026-12-07',[
  {due_date:'2026-11-30',status:'Completada'},
  {due_date:'2026-12-01',status:'Pendiente'},
  {due_date:'2026-12-02',status:'Pendiente'},
], [[{due_date:'2026-11-29',kind:'Pedir servicio'},{due_date:'',kind:'Pedir servicio'}]],
[{due_date:'2026-11-20',client:'Anterior'},{due_date:'2026-12-03',client:'Planta'},{due_date:'2026-12-20',client:'Otra' }]);
assert.deepEqual([...tv.days].map(day=>day.length),[1,1]);
assert.equal(tv.completed,1);
assert.equal(tv.late,1);
assert.equal(tv.deadlines.length,1);
assert.equal(tv.expiredContracts[0].client,'Anterior');
assert.equal(tv.upcomingContracts.length,1);
assert.equal(tv.upcomingContracts[0].client,'Planta');
assert.equal((await api('contract-deadlines')).length,1);
assert.match(html,/href="#\/pantalla-oficina"/);
const expandedRoster = Array.from({length:12}, (_, index) => ({id:index + 1, name:'Técnico ' + (index + 1)}));
const wideGrid = agendaGrid(days, expandedRoster, initialVisits);
assert.equal((wideGrid.match(/class="agenda-tech-track"/g) ?? []).length, 12);
assert.equal((wideGrid.match(/data-technician=/g) ?? []).length, 84);
assert.match(html,/\.agenda-tech-track\{width:216px\}/);
assert.match(html,/data-view="day"/);
console.log('Agenda: verificadas las 12 columnas, los 84 accesos para agendar y el control Por día.');

assert.deepEqual([...context.visibleViews({role:'technician'})], []);
const editedProfile = await api('profiles/1','PUT',{name:'Ana Coordinación',role:'office',views:['/agenda']});
assert.deepEqual([...context.visibleViews(editedProfile)], ['/agenda']);
assert.deepEqual([...(await api('me')).views], ['/agenda']);
assert.deepEqual([...(await api('options')).quickActions], ['Agendar visita']);
assert.deepEqual([...(await api('cases/4')).actions].map(action => action.kind), ['Agendar visita']);
await assert.rejects(api('profiles/1','PUT',{name:'Ana Coordinación',role:'office',views:['/inventado']}),/pantalla válida/);
assert.match(script,/location\.replace\('#' \+ destination\)/);
console.log('Preferencias de menú por perfil verificadas.');

await assert.rejects(api(r,'POST',{kind:'Solicitar cotización'}), /perfil no permite/);
await api('selection','POST',{person_id:4});
const quote = await api(r,'POST',{
  kind:'Solicitar cotización',owner_id:1,note:'Detalle ficticio',
  quote_technicians:3,quote_hours_per_technician:'2,5',
  quote_files:[{name:'Repuestos.png',category:'parts',data:'iVBORw0KGgo='}],
});
assert.equal(quote.quote_hours,7.5);
assert.equal((await api(caseRoute)).actions.find(action=>action.id===quote.id).attachments[0].mime,'image/png');
console.log('Cotizaciones: cálculo y guardado de fotos verificados en la demo.');
