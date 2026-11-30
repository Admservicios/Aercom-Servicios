# Plan vigente de Aercom Servicios

Aercom Servicios es una herramienta interna de coordinación y seguimiento paralela a SAP. El caso reúne qué se necesita, quién tiene cada acción a cargo y si ya se hizo. SAP sigue siendo el lugar donde se gestiona la facturación.

## Base entregada

- Listado y detalle de casos, historial por nombre seleccionado y fecha, y base SQLite compartida.
- Abonados y Terceros, con plantas, equipos, contratos y referencias mensuales ya disponibles para consulta.
- Mis pendientes muestra casos y acciones a cargo de la persona seleccionada.

## Acciones del caso

Cada acceso crea una acción independiente. El cliente y el equipo se consultan en el caso. Se pueden crear y completar acciones en el orden que corresponda.

| Acceso | Datos para coordinar | Fin de la acción |
| --- | --- | --- |
| Solicitar cotización | Qué cotizar y a quién asignarlo | Listo |
| Pedir servicio | Qué servicio se necesita y quién lo coordina | Listo |
| Agendar visita | Fecha, técnico e indicaciones opcionales | Realizado por el técnico asignado, con observación opcional |
| Solicitar facturación | Qué gestionar y quién lo recibe en Administración | Listo cuando Administración lo gestiona en SAP |

Cada finalización muestra un check, nombre y fecha. Los listados por puesto muestran las acciones abiertas. Mis visitas muestra las visitas pendientes del técnico seleccionado. Las demás acciones siguen abiertas al completar una.

Los campos de llamada SAP, la referencia obligatoria de factura y el cierre administrativo están fuera del alcance vigente. Los casos cerrados y los registros históricos de versiones anteriores siguen consultables. Las referencias de facturación mensual de la ficha del abonado son datos de consulta.

## Validación

- Abono con una visita agendada directamente y un resultado registrado por su técnico.
- Tercero con solicitud de cotización, visita y solicitud de facturación, con estados independientes e historial.
- Usar datos ficticios y una base temporal. Mantener separada la base de uso y pedir autorización antes de publicar o instalar en Aercom.
