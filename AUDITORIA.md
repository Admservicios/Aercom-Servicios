# Auditoría de Aercom Servicios

## Punto de partida

Se contrastó la rama de trabajo `43318ac` con `demo-pages` en `0fc9e73` y `main` en `22d97e8`. El checkout local estaba atrasado y avanzó por fast-forward. Las ocho pruebas originales pasaron con Node 24. La compilación local de la demo produjo el mismo archivo que la rama publicada. El verificador de la demo cubrió rutas, agenda, perfiles, 12 columnas y navegación por día. La consulta del sitio público desde esta instancia recibió 403.

La aplicación usa módulos ES, HTTP de Node y SQLite con WAL, claves foráneas y migraciones aditivas. `server.js` expone la API. `cases.js` y `client-records.js` guardan el flujo operativo. `access.js`, `identity.js` y `accounts.js` gestionan permisos, sesiones y credenciales. El frontend usa HTML, CSS y JS sin dependencias. La demo es un HTML generado con las mismas pantallas y un adaptador de datos ficticios; sirve para validar la interfaz, mientras que las pruebas de permisos usan el servidor real.

## Diagnóstico y orden de trabajo

| Prioridad | Hallazgo e impacto | Orden y esfuerzo |
| --- | --- | --- |
| Crítico | Las vistas configuradas de un perfil Técnico podían habilitar lecturas y altas de Oficina por API. Un permiso de catálogo exponía ambos en opciones y la API de casos aceptaba IDs sin aplicar el mismo alcance. Uso frecuente; riesgo de acceso indebido. | Primero. Cambios acotados en la política y las rutas, con regresiones HTTP por perfil. |
| Importante | Agenda y edición consultaban el padrón una sola vez. La asignación validaba rol pero no vigencia. Agenda también excluía visitas históricas cuando cambiaba el rol. No había detección de cruces horarios. | Primer bloque. Validación transaccional y confirmación recuperable en UI. |
| Importante | Casos usa Abierto/Cerrado aunque una ficha puede quedar sin acciones. Mis visitas sólo devolvía abiertas. Pedidos permitía iniciar agenda sin vínculo persistente entre pedido y visita. Son consultas diarias. | Segundo bloque. Definir filtros, feedback de Realizado y vínculo con datos compatibles. |
| Importante | El alta de contrato ya admite vencimiento y la pantalla de oficina muestra próximos; la fecha se queda sin edición y el resumen no destaca los contratos vencidos. Cotizaciones usa detalle libre; no tiene campos propios para horas, repuestos y adicionales. | Tercer bloque. Migraciones aditivas y comprobación en pantalla de oficina. |
| Importante | Ajustes crea, cambia y revoca cuentas, pero falta registro auditable de quién modificó qué. | Registrar eventos en la misma transacción sin almacenar credenciales. |
| Mejora | Sidebar, filtros, tarjetas de agenda con origen escrito y reglas responsive ya existen. El CSS superpone capas de layout y tokens. El historial contraído reduce densidad pero dificulta encontrar cambios; en móvil la grilla pide desplazamiento horizontal y Por día ayuda. | Refinar por superficie. Priorizar feedback y navegación operativa antes de consolidar CSS. |
| Mejora | La ficha consulta detalle y todas las opciones cada 2,5 segundos. Listados amplios filtran en cliente y el tablero vuelve a dibujar la grilla. | Medir en datos ficticios representativos antes de introducir paginación o nuevos índices. |
| Opcional | Unificar variantes de botones, densidad y mensajes una vez estabilizados los flujos diarios. | Evitar rediseños y dependencias nuevas. |

## Seguridad y datos

El servidor ya tenía hash scrypt con sal, tokens aleatorios almacenados como hash, expiración, revocación al cambiar o restablecer claves, cookies HttpOnly/SameSite, CSP, límite de cuerpo y consultas con parámetros. El contenido operativo se escapa al renderizar. La bandera Secure depende de HTTPS y configuración de despliegue. El encabezado de persona activa conserva la coherencia entre pestañas. La validación de acceso debe hacerse con el rol y los permisos efectivos en cada recurso; ocultar enlaces no alcanza. El proxy inverso y el límite de intentos por dirección quedan por validar en el servidor. El riesgo de mantenimiento más relevante es que los filtros y la redirección de la demo no ejercitan las mismas garantías que las cuentas del servidor.

Las decisiones sobre correo/OC, derivación inicial y pendientes de visitas de abono siguen abiertas. Este bloque no requiere elegirlas.

## Observación visual de la versión de partida

Se abrieron 20 combinaciones de pantalla y resolución en Chromium con la demo de partida. En escritorio se revisaron Casos, Nuevo caso, detalle, las tres bandejas, Equipos propios, ambos catálogos, ficha de abonado, Agenda y Ajustes. En tablet se revisaron Casos, Nuevo caso y Agenda. En celular se revisaron Casos, ficha, Agenda y Mis visitas. En la pantalla de oficina se usó 1920 × 1080. El documento no desbordó el ancho de esas vistas; la agenda conserva su desplazamiento dentro de la grilla. La televisión ya usa contraste alto, números grandes y secciones reconocibles de hoy/mañana. Sus textos secundarios y la separación de contratos vencidos merecen una prueba a distancia con más registros. La arquitectura visual existente es suficiente para iterar por pantalla sin cambiar toda la navegación.

## Qué queda del primer bloque

- El servidor filtra clientes y equipos por catálogo y valida el origen al crear, editar, listar y abrir casos. El perfil Técnico tiene un límite explícito de permisos aun si su configuración previa marcaba pantallas de Oficina. Se conserva el acceso operativo a las bandejas autorizadas para perfiles sin catálogo. Un alcance parcial usa la ficha y las acciones autorizadas; el historial narrativo se restringe porque puede mencionar orígenes anteriores.
- Altas y reprogramaciones vuelven a validar el padrón en el servidor. Los registros existentes conservan persona, horarios y resultado. La confirmación de superposición se calcula en la transacción de SQLite; si cambia el conjunto de conflictos, se pide confirmar de nuevo. Una advertencia muestra fecha y horario y protege el asunto si pertenece a un catálogo restringido.
- El bloque no modifica el esquema ni exige una migración. Las pruebas y la inspección usaron bases temporales. No se verificó el proxy, el certificado ni el televisor real de Aercom.

## Validación del bloque en el servidor local

Las ocho pruebas de Node pasan con las regresiones HTTP incorporadas. Se probaron altas y edición con IDs de catálogos restringidos, acceso directo de Técnicos con vistas heredadas de Oficina, permisos de Sistemas y Coordinación, cruces, intervalos contiguos, confirmación obsoleta y visitas conservadas al desactivar una cuenta. También pasaron la compilación y los controles de la demo local.

En Chromium se usaron sesiones independientes de Sistemas, Oficina, Coordinación y Técnico, con la misma base temporal. Se verificaron la carga de opciones al abrir, la advertencia en alta y reprogramación, el cambio de padrón desde otra sesión y la realización desde una vista móvil. Los cuatro ejemplos ficticios de abono, tercero con cotización, flota y stock mostraron el resultado, autor y fecha en la ficha de la segunda sesión.

## Bloque 1 de la auditoría independiente

| Hallazgo | Corrección y comportamiento conservado |
| --- | --- |
| SEC-01 · Autorización de acciones | El servidor permite altas de cotización, pedido de servicio, visita y facturación con el permiso de la pantalla correspondiente y un caso dentro del alcance del perfil. La ficha debe ser accesible, salvo el alta de visitas desde el selector habilitado de Agenda. Las bandejas conservan el acceso operativo según el alcance de catálogos. Las acciones históricas se consultan con permiso de Casos y del catálogo del caso, en modo de solo lectura. |
| DB-01 · Responsables inactivos | Las nuevas asignaciones requieren una cuenta activa. Quien abre el caso sigue siendo su responsable inicial. Una asignación anterior se conserva si el responsable no cambia y puede reasignarse a una cuenta activa. Las altas, reasignaciones y reprogramaciones de visitas conservan los controles de técnico activo y superposición. |
| SEC-03 · Acciones realizadas | La edición ordinaria y la reapertura de una acción completada se rechazan. Solo el técnico asignado puede realizar su visita. Un reintento autorizado con la misma observación, o sin observación, devuelve el registro existente sin actualizarlo. Un reintento con una observación distinta se rechaza. La fecha, el autor, la observación, la versión y el historial se conservan. Las demás acciones del caso siguen su flujo habitual. |

### Evidencia

- En Node.js 24.22.3 pasaron las 14 pruebas de `npm test`. Las tres regresiones HTTP de `test/operational-integrity.test.js` comprueban el acceso por origen y bandeja, el rechazo de altas históricas sin cambios en los datos, las asignaciones de los cuatro tipos vigentes y la inmutabilidad de la realización.
- Pasaron la generación y el verificador de la demo, además de `node --check` para los módulos modificados.
- En Chromium, Oficina consultó un registro histórico en modo de solo lectura. Coordinación agendó una visita desde el selector sin acceso a catálogos. El técnico asignado la marcó como realizada y Coordinación consultó el resultado sin controles de edición.

### Compatibilidad y decisiones pendientes

El esquema de SQLite permanece igual y el bloque conserva los registros históricos existentes. Las comprobaciones usaron exclusivamente bases temporales y cuentas ficticias. No se accedió a producción ni se realizó un despliegue. La reapertura, la cancelación y la corrección excepcional requieren definir el procedimiento con Servicios. Este bloque queda pendiente de revisión independiente.

### Reapertura operativa incorporada después del Bloque 1

En un caso abierto, Oficina puede reabrir una acción completada con permiso de gestión de ese tipo y acceso al origen. La transición explícita comprueba la versión, conserva los datos y adjuntos de la acción y registra en el historial el autor, la fecha y la observación del cierre anterior cuando existen. La edición directa de un registro completado sigue protegida. Las visitas que vuelven a la agenda conservan su vínculo y se someten a la comprobación de superposición.
