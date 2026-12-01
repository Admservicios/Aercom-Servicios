import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(process.argv[2], 'utf8');
const script = html.match(/<script>([\s\S]+)<\/script>/)[1];
const state = new Map();
const location = {hash:'#/casos/1?pedido=1#accion-1'};
const context = vm.createContext({
  URL, structuredClone, location, document:{querySelector:()=>({})},
  sessionStorage:{getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v),removeItem:k=>state.delete(k)},
});
vm.runInContext(script.slice(0,script.indexOf("window.addEventListener('hashchange'")) +
 '\nObject.assign(this,{api,agendaGrid,agendaList,localDateKey,offsetDay,monday,visitHours,path,route,officeDayKey,officeOverview,visibleViews});', context);
const {api,agendaGrid,agendaList,localDateKey,offsetDay,monday,visitHours,path,route}=context;
assert.equal(path,'/casos/1');
assert.equal(route.searchParams.get('pedido'),'1');
assert.equal(route.hash,'#accion-1');
for (const nav of ['agenda','cotizaciones','pedidos','facturacion','abonados','terceros','mis-visitas']) assert(html.includes('href="#/'+nav+'"'));
assert(!html.includes('href="/'));
assert(!script.includes("fetch('/api"));
await api('selection','POST',{person_id:1});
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
await api(r,'POST',{kind:'Pedir servicio',owner_id:1,note:'Coordinar revisión'});
assert.equal((await api('queue?kind=Pedir%20servicio'))[0].case_id,c.id);
const v=await api(r,'POST',{kind:'Agendar visita',owner_id:2,due_date:date,start_time:'13:00',end_time:'15:30'});
assert.equal(visitHours(v),'2,5');
assert.match(agendaGrid(days,people,await agenda()),new RegExp('#/casos/'+c.id+'#accion-'+v.id));
await api('selection','POST',{person_id:2});
assert((await api('my-visits')).some(row=>row.case_id===c.id));
await api(r+'/'+v.id,'PUT',{version:v.version,complete:true,observation:'Realizado en prueba'});
assert.match(agendaList(await agenda()),/✓ Realizado/);
assert.equal((await api('cases/'+c.id)).actions.filter(action=>action.status==='Pendiente').length,1);
console.log('Demo unificada verificada: rutas, ficha de abonado, pedido, agenda, duración y check independiente.');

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

assert.deepEqual([...context.visibleViews({role:'technician'})], ['/mis-visitas','/mis-pendientes']);
const editedProfile = await api('profiles/2','PUT',{name:'Luis Técnico',role:'technician',views:['/mis-visitas','/agenda']});
assert.deepEqual([...context.visibleViews(editedProfile)], ['/mis-visitas']);
assert.deepEqual([...(await api('me')).views], ['/mis-visitas','/agenda']);
await assert.rejects(api('profiles/2','PUT',{name:'Luis Técnico',role:'technician',views:['/inventado']}),/pantalla válida/);
assert.match(script,/location\.replace\('#' \+ destination\)/);
console.log('Preferencias de menú por perfil verificadas.');
