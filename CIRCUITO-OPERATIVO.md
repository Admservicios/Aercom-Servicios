# Circuito operativo de Aercom Servicios

Entrega de desarrollo del 10 de diciembre de 2026, sobre la revisión de partida `56ef7ed` de `entrega/seguimiento-de-casos`. Los recorridos se probaron con casos, personas y documentos ficticios. SAP Business One sigue siendo el sistema de emisión oficial y cierre administrativo.

## Estado de los nueve pasos

| Paso | Estado en desarrollo | Resultado |
| --- | --- | --- |
| 1. Base | Verificado | La partida tenía 16 pruebas aprobadas, una demo reproducible, fichas, paneles de acciones, Agenda, permisos, protección de realizados y reapertura auditada. |
| 2. Mi trabajo | Completado | Bandeja por tipo de asignación, vencimientos y enlace directo. Inicio dentro de las pantallas habilitadas de cada perfil. La ficha distingue responsable del caso, próxima acción y otros vencimientos. Pantalla de oficina prioriza hoy y mañana. Los listados recuperan filtros y posición al volver. |
| 3. Pedidos y Agenda | Completado | La grilla permite vincular un pedido abierto o agendar una visita directa. Un pedido admite varias visitas. Oficina puede registrar una visita realizada con un pendiente vinculado. Coordinación encuentra los pedidos que requieren revisión. |
| 4. Facturación y avisos | Completado | Solicitudes por trabajo o por abono mensual, con adjuntos y referencias de SAP, OC o HES. Avisos internos por asignación y OK de Almacén. El correo preparado abre un borrador para revisión. |
| 5. Cómputos y cotizaciones | Completado | Cómputos versionados por tarea o equipo, códigos SAP y original separados y Excel con fórmulas. Seguimiento de cotización por etapa, responsable, presupuesto y OC. Pase vinculado a Coordinación desde la aprobación. |
| 6. Pedido desde cómputo | Completado | Selección de renglones y cantidades parciales desde una revisión específica. Excel de pedido, preparación del correo a Almacén, faltantes por renglón, aviso de OK y registro de recepción y devolución. |
| 7. Búsqueda | Completado | Búsqueda por caso, trabajo, cliente, equipo, asunto, presupuesto, pedido, OC o factura. Incluye casos sin pendientes y lleva a la acción correspondiente según el alcance del perfil. |
| 8. PDF | Completado | Reporte con mapa basado en los vínculos registrados, detalle, historial permitido e índice de adjuntos. Se verificó un reporte de una página y otro de 14. |
| 9. Validación | Completado | Pruebas automatizadas, recorridos en Chromium, comparación de los Excel con los formatos aportados y actualización de una base creada con la revisión anterior. |

## Pruebas ejecutadas

- `npm test` aprobó las 17 pruebas en Node.js 24. La prueba del circuito usa seis cuentas de Oficina en sesiones separadas y un recurso técnico en Agenda.
- **Abonado.** Visita directa, registro de la realización y caso sin pendientes. **Tercero.** Cotización aprobada, pedido parcial con la primera versión del cómputo, faltante, OK, dos visitas, revisión y facturación con referencia SAP. **Stock.** Equipo propio, visita realizada y un solo pendiente técnico ante un reintento.
- **Excel.** Se abrieron los dos archivos descargados y se compararon los encabezados, las celdas de referencia y las agrupaciones de las planillas. Se verificaron las fórmulas y los valores cacheados del cómputo, junto con los códigos, cantidades, recepción y devolución del pedido. Los formatos originales se usaron para cotejar la estructura.
- **PDF y búsqueda.** Se comprobó la paginación, el mapa con dos visitas del mismo pedido, el historial y el índice de adjuntos. La búsqueda abrió las acciones por sus referencias y respetó el alcance de perfiles limitados.
- **Interfaz.** Chromium verificó en escritorio y en una pantalla de 390 × 844 la navegación, el foco por teclado, la apertura y cierre de paneles, el pedido desde cómputo y el regreso a bandejas con filtros y desplazamiento. Se ejercitaron tanto la demo como el servidor conectado a SQLite temporal.
- **Continuidad de datos.** Se creó una base ficticia en `56ef7ed`. El arranque nuevo se ejecutó dos veces sobre esa base y se compararon los identificadores, referencias, permisos, vínculos, registros históricos y bytes de un adjunto. SQLite validó las claves foráneas. Falta el ensayo de la futura carga de Aercom con una copia acordada de sus datos.
- **Demo.** `node scripts/build-demo.mjs index.html` regenera la página a partir del código. `node scripts/check-demo.mjs index.html` verificó la demo local.

## Decisiones del piloto

- **Acceso de campo.** Oficina carga los resultados y los técnicos figuran como recursos de Agenda. El eventual acceso de campo a **Mis visitas** queda para decidir con Servicios.
- **Recargo financiero.** El Excel conserva el dato editable. El total en pesos usa la cotización del dólar sobre el total USD redondeado por bloque. Falta acordar la fórmula del recargo.
- **Referencias y destinatarios.** La carga de números de SAP y OC es manual. El Excel de pedido usa el número registrado o el identificador interno mientras se asigna. Falta confirmar la numeración que usará Aercom y los destinatarios internos de Oficina y Almacén.
- **Entrega.** Los dos Excel se generan en `.xlsx`, incluida la salida del pedido basada en la planilla `.xls`. La publicación, el despliegue interno y el correo corporativo automático requieren autorizaciones separadas.
