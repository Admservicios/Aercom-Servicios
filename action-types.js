export const actionViews = Object.freeze({
  'Solicitar cotización': '/cotizaciones',
  'Pedir servicio': '/pedidos',
  'Agendar visita': '/agenda',
  'Solicitar facturación': '/facturacion',
});

export const quickActions = Object.freeze(Object.keys(actionViews));
export const actionStatuses = Object.freeze(['Pendiente', 'En curso', 'Completada']);

export function visitsReadyForReview(visits) {
  return visits.length > 0 && visits.every(visit => visit.status === 'Completada');
}
