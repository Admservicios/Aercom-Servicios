import { HttpError, nextAction } from './cases.js';

const technicianViews = ['/mis-visitas', '/mis-pendientes'];
export const allows = (user, view) => Boolean(user.is_admin) || view !== '/ajustes' &&
  (user.views ? user.views.includes(view) : user.role === 'office' || technicianViews.includes(view));
export const canManageCases = user => user.role !== 'technician' && allows(user, '/');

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
  const actions = row.actions.filter(action => canManageAction(user, action.kind) || canReadOwnAction(user, action))
    .map(action => ({...action, canEdit:canManageAction(user, action.kind)}));
  const edit = canManageCases(user);
  requireAccess(edit || actions.length ||
    (row.owner_id === user.id && user.role !== 'technician' && allows(user, '/mis-pendientes')));
  return {...row, actions, next:nextAction(row, actions), canEdit:edit,
    history:edit && Object.values(actionViews).every(view => allows(user, view)) ? row.history : []};
}

export function authorizeAction(user, kind, existing, completion) {
  if (!completion || !existing) return requireAccess(canManageAction(user, kind));
  requireAccess(canManageAction(user, kind) || canReadOwnAction(user, existing));
  if (!canManageAction(user, kind)) requireAccess(existing.owner_id === user.id);
}
