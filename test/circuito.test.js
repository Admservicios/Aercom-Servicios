import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { createApp } from '../server.js';
import { openDatabase } from '../db.js';
import { addPerson } from '../identity.js';
import { credentials, enableTestAccounts } from '../test-support/accounts.js';
import { computationTotals, findCaseMatches, normalizeComputation } from '../public/workflow-model.js';
import { budgetWorkbook, serviceOrderWorkbook } from '../public/workbook-exports.js';
import { casePdf, caseRelationships } from '../public/case-pdf.js';

test('circuito de desarrollo en SQLite con perfiles separados y referencias auditadas', async t => {
  const folder = mkdtempSync(join(tmpdir(),'aercom-circuito-'));
  const file = join(folder,'test.sqlite');
  const server = createApp(file);
  const db = openDatabase(file);
  t.after(async () => {
    db.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(folder,{force:true,recursive:true});
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const system = addPerson(db,'Sistemas ficticio');
  const quoteOffice = addPerson(db,'Responsable técnico de Oficina','office',JSON.stringify(['/cotizaciones','/mis-pendientes']));
  const coordination = addPerson(db,'Coordinación ficticia','office',JSON.stringify(['/pedidos','/agenda','/mis-pendientes']));
  const billingOffice = addPerson(db,'Administración ficticia','office',JSON.stringify(['/facturacion','/mis-pendientes']));
  const followOffice = addPerson(db,'Seguimiento ficticio','office',JSON.stringify(['/mis-pendientes']));
  const restricted = addPerson(db,'Consulta de abonados','office',JSON.stringify(['/abonados','/facturacion']));
  const technician = addPerson(db,'Recurso técnico ficticio','technician');
  await enableTestAccounts(db,[system,quoteOffice,coordination,billingOffice,followOffice,restricted,technician],system.id);

  async function session(person) {
    const login = await fetch(base + 'login',{method:'POST',body:JSON.stringify(credentials(person)),
      headers:{'Content-Type':'application/json'}});
    assert.equal(login.status,200);
    const Cookie = login.headers.get('set-cookie').split(';')[0];
    return async (route, method = 'GET', data, status = method === 'POST' ? 201 : 200) => {
      const response = await fetch(base + route,{method,body:data && JSON.stringify(data),headers:{
        Cookie, 'X-Aercom-Person':String(person.id), ...(data && {'Content-Type':'application/json'}),
      }});
      const result = await response.json();
      assert.equal(response.status,status,route + ' ' + JSON.stringify(result).slice(0,200));
      return result;
    };
  }

  const systems = await session(system);
  const technical = await session(quoteOffice);
  const coord = await session(coordination);
  const billing = await session(billingOffice);
  const follow = await session(followOffice);
  const limited = await session(restricted);
  const preference = {name:coordination.name,role:'office',username:credentials(coordination).username,
    views:['/pedidos','/agenda','/mis-pendientes'],work_profile:'coordination',office_email:'coord@example.test'};
  await systems('profiles/' + coordination.id,'PUT',{...preference,home_view:'/facturacion'},400);
  await systems('profiles/' + coordination.id,'PUT',{...preference,home_view:'/agenda'});
  assert.equal((await coord('me')).home_view,'/agenda');
  const client = async (name, kind) => systems('clients','POST',{name,kind});
  const create = (actor, route, kind, owner, note, data = {}) =>
    actor(route + '/actions','POST',{kind,owner_id:owner.id,note,status:'Pendiente',...data});
  const target = (route, action) => route + '/actions/' + action.id;
  const complete = (actor, route, action, data = {}) =>
    actor(target(route,action),'PUT',{complete:true,version:action.version,...data});

  const subscriber = await client('Abonado ficticio','Abonado');
  const direct = await systems('cases','POST',{client_id:subscriber.id,subject:'Visita periódica',work_reference:'TR-AB-019'});
  const directRoute = 'cases/' + direct.id;
  assert.deepEqual(await coord(directRoute + '/open-orders'),[]);
  const directVisit = await create(coord,directRoute,'Agendar visita',technician,'Control de prueba',{due_date:'2026-12-21'});
  await complete(coord,directRoute,directVisit);
  assert.equal((await systems(directRoute)).without_pending,true);
  assert.equal((await systems(directRoute)).actions[0].service_order_id,null);
  assert.deepEqual(await systems(directRoute + '/computations'),[]);

  const third = await client('Tercero ficticio','Tercero');
  const thirdCase = await systems('cases','POST',{client_id:third.id,subject:'Circuito completo',work_reference:'TR-TE-083',equipment:'Compresor ficticio'});
  const thirdRoute = 'cases/' + thirdCase.id;
  let quote = await create(systems,thirdRoute,'Solicitar cotización',quoteOffice,'Cotizar un trabajo ficticio',
    {quote_stage:'Preparada',quote_reference:'PRE-FIC-083',quote_purchase_order:'OC-EXCLUSIVA-083',request_key:'quote-initial'});
  const retryQuote = await create(systems,thirdRoute,'Solicitar cotización',quoteOffice,'Cotizar un trabajo ficticio',
    {quote_stage:'Preparada',quote_reference:'PRE-FIC-083',quote_purchase_order:'OC-EXCLUSIVA-083',request_key:'quote-initial'});
  assert.equal(retryQuote.id,quote.id);
  assert.equal((await technical('notices')).filter(item => item.action_id === quote.id).length,1);
  const quoteEdit = fields => technical(target(thirdRoute,quote),'PUT',{...quote,status:'En curso',...fields});
  quote = await quoteEdit({quote_stage:'Enviada',quote_followup_owner_id:followOffice.id});
  const tracking = (await technical('queue?kind=Solicitar%20cotizaci%C3%B3n')).find(item => item.action_id === quote.id);
  assert.equal(tracking.quote_stage,'Enviada');
  assert.equal(tracking.quote_reference,'PRE-FIC-083');
  assert.equal(tracking.followup_owner,followOffice.name);
  assert.equal((await follow('my-pending')).find(item => item.action_id === quote.id).waiting_for,'Respuesta del cliente');
  const followQuote = (await follow(thirdRoute)).actions.find(item => item.id === quote.id);
  assert.equal(followQuote.canEdit,false);
  assert.equal(followQuote.canComplete,false);

  const body = normalizeComputation({
    responsible:quoteOffice.name,client:third.name,service:'Correctivo',equipment:'Compresor ficticio',budget_number:'PRE-FIC-083',
    blocks:[{label:'Tarea',equipment:'Compresor ficticio',exchange_rate:1000,financial_markup:5,lines:[
      {type:'labor',description:'Desmontaje',quantity:4,sap_code:'LAB-1',cost:4,unit_price:12.1},
      {type:'part',description:'Filtro ficticio',quantity:3,sap_code:'SAP-02',original_code:'ORI-02',cost:10,unit_price:12.25},
    ]}],
  });
  assert.deepEqual(computationTotals(body),{blocks:[{subtotals:[48.4,36.75],usd:85,pesos:85000}],usd:85,pesos:85000});
  const comp = await technical(thirdRoute + '/computations','POST',{quote_id:quote.id,body});
  quote = await quoteEdit({quote_stage:'Aprobada'});
  assert.equal((await follow('my-pending')).some(item => item.action_id === quote.id),false);

  let order = await create(technical,thirdRoute,'Pedir servicio',coordination,'Pedido de cotización aprobada',{source_action_id:quote.id});
  const orderComputations = await coord(thirdRoute + '/computations?purpose=order&order_id=' + order.id);
  assert.equal(orderComputations[0].id,comp.id);
  assert.equal(Object.hasOwn(orderComputations[0].body.blocks[0].lines[0],'cost'),false);
  const selected = {id:comp.id,version:1,lines:[{block:0,line:0,quantity:4},{block:0,line:1,quantity:2}]};
  order = await coord(target(thirdRoute,order),'PUT',{...order,order_number:'PS-FIC-083',order_priority:'Alta',
    order_from:selected});
  const changedBody = structuredClone(body);
  changedBody.blocks[0].lines[1].quantity = 9;
  const nextComp = await technical(thirdRoute + '/computations/' + comp.id,'PUT',{quote_id:quote.id,version:comp.version,body:changedBody});
  assert.equal(nextComp.version,2);
  assert.equal(order.workflow.order_computation_version,1);
  assert.equal(order.workflow.order_lines[1].original_code,'ORI-02');
  assert.equal(order.workflow.order_lines[1].quantity,2);

  const materials = data => coord(target(thirdRoute,order),'PUT',{version:order.version,order_materials:[{index:1,...data}]});
  order = await materials({status:'missing',warehouse_by:'Almacén ficticio',missing_note:'Revisar disponibilidad'});
  assert.equal((await coord('queue?kind=Pedir%20servicio')).find(item => item.action_id === order.id).materials,'missing');
  assert.equal((await coord('notices')).filter(item => item.event === 'warehouse').length,0);
  order = await materials({status:'ready',warehouse_by:'Almacén ficticio'});
  const ready = order;
  order = await materials({status:'ready',warehouse_by:'Almacén ficticio',received_by:'Recurso técnico ficticio'});
  assert.equal(order.workflow.order_lines[1].warehouse_at,ready.workflow.order_lines[1].warehouse_at);
  assert.ok(Date.parse(order.workflow.order_lines[1].received_at));
  assert.equal((await coord('notices')).filter(item => item.event === 'warehouse').length,1);
  const repeated = await materials({status:'ready',warehouse_by:'Almacén ficticio',received_by:'Recurso técnico ficticio'});
  assert.equal(repeated.version,order.version);
  assert.equal((await coord('notices')).filter(item => item.event === 'warehouse').length,1);

  assert.equal((await coord(thirdRoute+'/open-orders'))[0].id,order.id);
  const visits = [];
  for (const day of ['2026-12-22','2026-12-23']) {
    visits.push(await create(coord,thirdRoute,'Agendar visita',technician,'Recorrido ficticio',{due_date:day,service_order_id:order.id}));
  }
  for (const visit of visits) await complete(coord,thirdRoute,visit);
  const toReview = (await coord('queue?kind=Pedir%20servicio')).find(item => item.action_id === order.id);
  assert.equal(toReview.awaiting_review,true);
  assert.equal(toReview.linked_visits.length,2);
  const invoice = await create(systems,thirdRoute,'Solicitar facturación',billingOffice,'Solicitud de facturación de ensayo',{
    source_action_id:order.id,billing_emails:'cliente@example.test',billing_oc:'OC-FAC-083',billing_cost_center:'CC-8',
    billing_exchange:'Billete',quote_files:[{category:'budget',name:'Presupuesto-ficticio.pdf',data:Buffer.from('Adjunto ficticio').toString('base64')}],
  });
  const doneBill = await complete(billing,thirdRoute,invoice,{billing_invoice:'SAP-FIC-FAC-083'});
  assert.equal(doneBill.workflow.billing_invoice,'SAP-FIC-FAC-083');
  assert.equal((await billing('notices')).filter(item => item.action_id === invoice.id).length,1);
  await limited(thirdRoute,'GET',undefined,403);
  const all = await systems('case-search');
  const indexed = all.find(item => item.id === thirdCase.id);
  for (const [query,id] of [['SAP FIC FAC 083',invoice.id],['PRESupuesto PRE-FIC-083',quote.id],['PS-FIC-083',order.id]]) {
    assert(findCaseMatches(indexed.search_entries,query).some(match => match.action_id === id));
  }
  const narrower = (await coord('case-search')).find(item => item.id === thirdCase.id);
  assert.equal(findCaseMatches(narrower.search_entries,'OC-EXCLUSIVA-083').length,0);
  assert.equal(findCaseMatches(narrower.search_entries,'SAP-FIC-FAC-083').length,0);
  assert.equal((await limited('case-search')).some(row => row.id === thirdCase.id),false);

  const owned = await systems('internal-equipment','POST',{name:'Equipo propio ficticio',category:'Stock para venta',reference:'ST-FIC-091'});
  const stock = await systems('cases','POST',{internal_equipment_id:owned.id,subject:'Stock con pendiente'});
  const stockRoute = 'cases/' + stock.id;
  const stockVisit = await create(coord,stockRoute,'Agendar visita',technician,'Visita ficticia',{due_date:'2026-12-24'});
  const result = {observation:'Requiere revisión',follow_up:{owner_id:coordination.id,note:'Revisar el equipo',due_date:'2026-12-28'}};
  await complete(coord,stockRoute,stockVisit,result);
  await complete(coord,stockRoute,stockVisit,result);
  const stockRecord = await systems(stockRoute);
  assert.equal(stockRecord.without_pending,false);
  assert.equal(stockRecord.actions.filter(action => action.source_action_id === stockVisit.id).length,1);
  assert.equal(stockRecord.next.kind,'Pendiente técnico');
  assert.deepEqual(caseRelationships(stockRecord).relations,[
    ['Visita técnica #' + stockVisit.id,'Pendiente técnico #' + stockRecord.next.id],
  ]);

  const report = await systems(thirdRoute);
  const relations = caseRelationships(report).relations;
  assert(relations.some(([first,second]) => first === 'Cotización #' + quote.id && second === 'Pedido de servicio #' + order.id));
  assert.equal(relations.filter(([,second]) => second.startsWith('Visita técnica #')).length,2);
  assert(relations.some(([,second]) => second === 'Almacén · Listo para retirar'));
  assert(relations.some(([,second]) => second === 'Solicitud de facturación #' + invoice.id));
  assert.equal(Buffer.from(budgetWorkbook(body)).subarray(0,2).toString(),'PK');
  assert.equal(Buffer.from(serviceOrderWorkbook(report,report.actions.find(action => action.id === order.id))).subarray(0,2).toString(),'PK');
  assert.match(Buffer.from(casePdf(report)).toString(),/^%PDF-1\.4/);
});
