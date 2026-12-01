import { HttpError, nextAction } from './cases.js';

export const technicianViews = ['/mis-visitas', '/mis-pendientes'];
export const allows = (user, view) => Boolean(user.is_admin) || view !== '/ajustes' &&
  (user.role !== 'technician' || technicianViews.includes(view)) &&
  (user.views ? user.views.includes(view) : user.role === 'office' || technicianViews.includes(view));
export const canManageCases = user => user.role !== 'technician' && allows(user, '/');

const originViews = new Map([
  ['Abonado', '/abonados'], ['Tercero', '/terceros'],
  ['Flota de alquiler', '/equipos-internos'], ['Stock para venta', '/equipos-internos'],
]);
export const canUseOrigin = (user, origin) => originViews.has(origin) && allows(user, originViews.get(origin));
export const canSeeInWorklist = (user, origin) =>
  canUseOrigin(user, origin) || ![...originViews.values()].some(view => allows(user, view));

export function requireAccess(condition) {
  if (!condition) throw new HttpError(403, 'Tu cuenta no tiene acceso a esta función.');
}

export const actionViews = {
  'Solicitar cotización': '/cotizaciones', 'Pedir servicio': '/pedidos',
  'Agendar visita': '/agenda', 'Solicitar facturación': '/facturacion',
};
export const canManageAction = (user, kind) => user.role !== 'technician' && allows(user, actionViews[kind] ?? '/');
const canReadOwnAction = (user, action) => action.owner_id === user.id &&
  (user.role !== 'technician' || action.kind === 'Agendar visita') &&
  (allows(user, '/mis-pendientes') ||
    (allows(user, '/mis-visitas') && action.kind === 'Agendar visita'));

export function caseForAccount(row, user) {
  const inScope = canSeeInWorklist(user, row.kind);
  const actions = row.actions.filter(action => inScope && (canManageAction(user, action.kind) || canReadOwnAction(user, action)))
    .map(action => ({...action, canEdit:inScope && canManageAction(user, action.kind),
      service_order_id:allows(user, '/pedidos') ? action.service_order_id : null}));
  const edit = canManageCases(user) && canUseOrigin(user, row.kind);
  requireAccess(edit || actions.length ||
    (inScope && row.owner_id === user.id && user.role !== 'technician' && allows(user, '/mis-pendientes')));
  const fullHistory = edit && Object.values(actionViews).every(view => allows(user, view)) &&
    [...originViews.keys()].every(origin => canUseOrigin(user, origin));
  return {...row, actions, next:nextAction(row, actions), canEdit:edit, canAddActions:inScope,
    history:fullHistory ? row.history : []};
}

export function authorizeAction(user, kind, existing, completion, origin) {
  const manage = canSeeInWorklist(user, origin) && canManageAction(user, kind);
  if (!completion || !existing) return requireAccess(manage);
  requireAccess(manage || (canSeeInWorklist(user, origin) && canReadOwnAction(user, existing)));
}
