export const actionViews = Object.freeze({
  'Solicitar cotización': '/cotizaciones',
  'Pedir servicio': '/pedidos',
  'Agendar visita': '/agenda',
  'Solicitar facturación': '/facturacion',
  'Pendiente técnico': '/agenda',
});

export const quickActions = Object.freeze(Object.keys(actionViews).filter(kind => kind !== 'Pendiente técnico'));
export const actionStatuses = Object.freeze(['Pendiente', 'En curso', 'Completada']);
export const reopenStatuses = Object.freeze(actionStatuses.slice(0, -1));

export function reopenActionChange(action, status, timestamp) {
  return {
    changes: {status, pending_since:timestamp, completed_at:'', completed_by:'', observation:'', version:action.version + 1},
    description: ['Acción reabierta', action.kind, 'Estado «Completada» → «' + status + '»',
      action.completed_by && 'Cierre anterior registrado por ' + action.completed_by,
      action.completed_at && 'Fecha del cierre anterior: ' + action.completed_at,
      action.observation && 'Observación del cierre anterior: ' + action.observation,
    ].filter(Boolean).join(' · '),
  };
}

export function visitsReadyForReview(visits) {
  return visits.length > 0 && visits.every(visit => visit.status === 'Completada');
}
