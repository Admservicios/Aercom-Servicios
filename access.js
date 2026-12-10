import { HttpError, nextAction } from './cases.js';
import { actionViews, quickActions } from './action-types.js';

export { actionViews } from './action-types.js';

export const allows = (user, view) => user.role === 'office' &&
  (Boolean(user.is_admin) || view !== '/ajustes' && (!user.views || user.views.includes(view)));
export const canManageCases = user => allows(user, '/');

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

const isCurrentAction = kind => typeof kind === 'string' && Object.hasOwn(actionViews, kind);
export const canManageAction = (user, kind) =>
  isCurrentAction(kind) && allows(user, actionViews[kind]);
const canReadOwnAction = (user, action) => action.owner_id === user.id && allows(user, '/mis-pendientes');
const canFollowQuote = (user, action) => action.kind === 'Solicitar cotización' && action.workflow?.quote_stage === 'Enviada' &&
  action.workflow.quote_followup_owner_id === user.id && allows(user, '/mis-pendientes');

const canEditCase = (user, origin) => canManageCases(user) && canUseOrigin(user, origin);
export const canReadWorkAction = (user, action, origin) => isCurrentAction(action.kind)
  ? canSeeInWorklist(user, origin) && (canManageAction(user, action.kind) || canReadOwnAction(user, action) || canFollowQuote(user, action))
  : canEditCase(user, origin);

export function hasCaseContext(user, row) {
  return canEditCase(user, row.kind) ||
    (canSeeInWorklist(user, row.kind) &&
      (row.actions.some(action => canReadWorkAction(user, action, row.kind)) ||
        (row.owner_id === user.id && allows(user, '/mis-pendientes'))));
}

export function caseForAccount(row, user) {
  requireAccess(hasCaseContext(user, row));
  const visible = row.actions.filter(action => canReadWorkAction(user, action, row.kind));
  const visibleIds = new Set(visible.map(action => action.id));
  const actions = visible
    .map(action => ({...action, canComplete:action.kind === 'Agendar visita'
      ? canManageAction(user, action.kind) : isCurrentAction(action.kind) && (canManageAction(user, action.kind) || canReadOwnAction(user, action)),
      canEdit:action.status !== 'Completada' && canManageAction(user, action.kind),
      canReopen:!row.closed_at && action.status === 'Completada' && canManageAction(user, action.kind),
      service_order_id:allows(user, '/pedidos') ? action.service_order_id : null,
      source_action_id:visibleIds.has(action.source_action_id) ? action.source_action_id : null}));
  const edit = canEditCase(user, row.kind);
  const fullHistory = edit && Object.values(actionViews).every(view => allows(user, view)) &&
    [...originViews.keys()].every(origin => canUseOrigin(user, origin));
  return {...row, actions, next:nextAction(row, actions), canEdit:edit,
    canAddActions:quickActions.some(kind => canManageAction(user, kind)),
    history:fullHistory ? row.history : []};
}

export function authorizeNewAction(user, kind, row) {
  requireAccess(quickActions.includes(kind) && canManageAction(user, kind) && originViews.has(row.kind) && canSeeInWorklist(user, row.kind));
  // Agenda también permite iniciar una visita desde su selector de casos.
  if (kind === 'Agendar visita' && (!canManageCases(user) || canUseOrigin(user, row.kind))) return;
  requireAccess(hasCaseContext(user, row));
}

export function authorizeAction(user, existing, completion, origin) {
  const manage = canSeeInWorklist(user, origin) && canManageAction(user, existing.kind);
  const completeOwn = completion && existing.kind !== 'Agendar visita' && isCurrentAction(existing.kind) &&
    canSeeInWorklist(user, origin) && canReadOwnAction(user, existing);
  requireAccess(manage || completeOwn);
}
