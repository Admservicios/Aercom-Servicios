# Sistema de diseño de Aercom Servicios

Identidad aplicada al ingreso, al menú y a las superficies de trabajo. Esta definición sirve de referencia para los próximos bloques de usabilidad.

## Dirección visual

Aercom Servicios conserva el concepto **Industrial Premium** con una estética empresarial, industrial y tecnológica. El azul corporativo es el color principal de la interfaz. La superficie de trabajo es clara, compacta y legible, con densidad suficiente para consultar la agenda, los pendientes y la ficha de un caso durante la jornada.

## Paleta

| Uso | Color | Aplicación |
| --- | --- | --- |
| Azul corporativo | `#0E71B2` | Acentos de marca y foco sobre superficies claras. |
| Azul profundo | `#071C38` | Fondo del menú lateral, con texto e iconos claros. |
| Azul de acción | `#075A98` | Botones principales con texto blanco y enlaces en superficies claras. |
| Azul claro de selección | `#E6F1FA` | Opción activa, fila seleccionada y filtros aplicados. |
| Fondo general | `#F2F5F9` | Superficie de trabajo detrás de los paneles. |
| Paneles | `#FFFFFF` | Fichas, formularios, tablas y diálogos. |
| Texto principal | `#142539` | Títulos, etiquetas, datos y texto sobre fondos claros. |
| Texto secundario | `#64748B` | Metadatos y notas breves sobre paneles blancos. |
| Bordes | `#DCE4ED` | Divisiones entre secciones y contornos decorativos. |

El logo de la agenda operativa contiene un degradado azul. El azul de la interfaz sigue la paleta aprobada para la aplicación. Queda pendiente cotejar los valores con el manual de marca.

### Contraste y estados

- El blanco sobre azul profundo alcanza **17,04:1**, sobre azul de acción **7,18:1** y sobre azul corporativo **5,22:1**. Las tres combinaciones superan el mínimo AA de **4,5:1** para texto normal.
- El texto secundario alcanza **4,76:1** sobre blanco, **4,35:1** sobre el fondo general y **4,15:1** sobre el azul de selección. Usar texto principal para las notas y etiquetas sobre esos dos fondos.
- El borde claro sobre blanco alcanza **1,28:1**. Cuando el contorno sea necesario para reconocer un control, usar un borde con al menos **3:1** frente a la superficie adyacente. Usar un foco visible en azul corporativo sobre superficies claras y en azul claro sobre el menú lateral.
- Acompañar el fondo de selección con una señal visible, como una barra lateral o una marca, y exponer la selección a las tecnologías de asistencia.
- Reservar los colores semánticos para estados, urgencias y resultados. Acompañarlos con la etiqueta correspondiente para que el significado también sea legible sin distinguir colores.

## Tipografía, iconos y superficies de trabajo

- **Inter** en archivos WOFF2 locales, con `system-ui` como respaldo. Dar mayor peso a títulos y etiquetas y mantener legibles las fechas, los horarios y los números de trabajo.
- **Lucide** con iconos SVG locales. Acompañar las acciones principales con texto visible. Dar un nombre accesible a cada control que muestre solo un icono.
- **Menú lateral** de azul profundo con la sección activa identificada por su etiqueta y un indicador visible. Conservar la navegación y la disponibilidad de vistas por perfil.
- **Casos, bandejas y formularios** con paneles blancos, controles compactos y una jerarquía clara entre la acción principal y las secundarias. Mantener visibles los estados, el responsable y las fechas que guían el seguimiento.
- **Agenda** con las vistas y la asignación de técnicos vigentes. Conservar los distintivos de **Abonado**, **Tercero**, **Flota de alquiler** y **Stock para venta**, con su nombre visible en cada tarjeta. La distinción visual por origen debe poder leerse junto al estado de la visita y el indicador de selección.

## Recursos gráficos corporativos

### Logo Aercom

Usar el logo original provisto o autorizado por Aercom. Priorizar el SVG oficial o, si Aercom entrega un archivo ráster, un PNG transparente de alta resolución. Mantener las proporciones, colores y área de protección del original. En el ingreso y el menú lateral, usar la variante oficial adecuada al fondo. Cuando haga falta identificar el producto, mostrar «Servicios» como texto de la interfaz, fuera del archivo del logo.

El ingreso y el menú usan el PNG transparente sin sello de aniversario incluido en **Registro Planificación Operativa - 2026 Nueva - ver2.xlsm**. Se incorporó el archivo de 138 × 52 px conservando sus bytes y proporciones. Una versión oficial de mayor resolución permitirá usar la marca en formatos más grandes. [Logo incluido](public/aercom-logo.png).

### Fotografía

Usar fotos corporativas autorizadas en el ingreso o en superficies de presentación. Aplicar un tratamiento azul sobrio, con luz y contraste suficientes para reconocer el equipo y el contexto industrial. Conservar los colores del logo y la señalización visible en la imagen. Mantener las tablas, formularios y tarjetas operativas sobre fondos lisos.

| Área | Referencia de Aercom |
| --- | --- |
| Servicio técnico | [Camioneta de servicio](https://aercom.com.ar/wp-content/uploads/2021/04/camioneta-e1749214709345.jpg) |
| Ingeniería | [Equipo VRU en depósito](https://aercom.com.ar/wp-content/uploads/2021/04/Aercom-VRU-en-deposito.jpg) |
| Rental | [Equipos de Rental](https://aercom.com.ar/wp-content/uploads/2021/04/RENTAL-1.jpg) |

La aplicación carga el logo y los recursos visuales desde archivos locales. La demo incluye esos recursos en el HTML. El ingreso conserva la foto industrial local con tratamiento azul mientras queda pendiente verificar e incorporar las fotografías del sitio de Aercom. Para nuevas fotos, usar WebP en tamaños acordes al espacio que ocupen y conservar sus proporciones.

Se incorporaron Inter Variable 5.3.1, en WOFF2 latino, y una selección de Lucide Static 0.468.0. [Licencia de Inter](public/fonts/OFL.txt) · [Licencia de Lucide](public/LUCIDE-LICENSE.txt).

Referencias institucionales de identidad y servicios. [Aercom](https://aercom.com.ar/) · [Servicios](https://aercom.com.ar/servicios/) · [Servicio técnico](https://aercom.com.ar/servicios/servicio-tecnico/).

## Orden de aplicación

1. Mantener primero las correcciones de seguridad e integridad operativa del Bloque 1 (SEC-01, DB-01 y SEC-03), cuya aprobación independiente sigue pendiente. [Auditoría técnica](AUDITORIA.md#bloque-1-de-la-auditoría-independiente).
2. Respetar el orden de los siguientes trabajos operativos de la auditoría. La agenda y sus validaciones forman parte del primer bloque. Le siguen el seguimiento de casos, pedidos y visitas, los contratos y cotizaciones, y la trazabilidad de cambios de cuentas. [Diagnóstico y orden de trabajo](AUDITORIA.md#diagnóstico-y-orden-de-trabajo).
3. Aplicar esta identidad en los bloques visuales previstos, por pantalla. En las mejoras de usabilidad, priorizar la navegación y la respuesta de las acciones operativas antes de consolidar los estilos. [Diagnóstico y orden de trabajo](AUDITORIA.md#diagnóstico-y-orden-de-trabajo).

La implementación visual debe conservar las funcionalidades, los permisos y las reglas de negocio. Al revisar cada pantalla, comprobar las acciones disponibles por perfil, la identificación de estados y orígenes, y la legibilidad en escritorio y móvil con datos ficticios.

## Ficha de caso y formularios

### Convenciones vigentes

- **Estado operativo.** Azul para Abierto, ámbar para Pendiente, violeta para En curso, verde para Realizado y Listo, y gris para Sin pendientes y Cerrado. Mostrar siempre la etiqueta. El rojo identifica errores y vencimientos. La prioridad por fecha y el origen del servicio tienen sus propios indicadores.
- **Fechas y horarios.** Mostrar las fechas completas como **DD/MM/AAAA** y las horas como **HH:mm** en 24 horas. Convertir las marcas de tiempo a la zona horaria de Buenos Aires. Los campos de fecha y hora usan los controles nativos del navegador.
- **Formularios.** Mostrar la validación junto al formulario. Ubicar Guardar y Cancelar en una misma fila, con espacio para que se acomoden en anchos reducidos. Usar el azul de acción para Guardar.
- **Tarjetas.** Pendientes y Realizadas conservan el orden de origen en pestañas con contador. Nueva acción ofrece los tipos habilitados para el perfil. La tarjeta muestra título, responsable, fecha, horario, ubicación y estado cuando corresponden. Ver acción despliega los datos guardados, los adjuntos y el registro de resultado si está habilitado. Editar abre el formulario existente cuando el perfil puede editar. Una actualización conserva el formulario abierto mientras esa acción siga admitiendo la edición o el registro de su resultado.

### Pulido de escritorio

- Usar radios de **12 px** en paneles, **8 px** en superficies secundarias y menús, **6 px** en controles y redondeo completo en etiquetas. Mantener bordes de **1 px** y una sombra discreta en paneles principales. Las acciones de la ficha comparten una superficie con separadores entre registros.
- La escala de espacio usa **4, 8, 12, 16, 24 y 32 px**. Los controles de la ficha usan **38 px** de altura mínima y los botones compactos de acción usan **32 px**. El texto base es de **14 px** y los metadatos de **12–13 px**. Los campos de longitud variable pueden crecer según su contenido.
- Mantener Editar y Ver acción en una fila independiente. Los formularios en línea conservan Cancelar y Guardar en la misma fila. Cancelar pide confirmación cuando hay cambios sin guardar.
- Próxima acción muestra **Vencido** o **Para hoy** cuando corresponde. Abrir acción dirige a la tarjeta visible en su pestaña y abre sus datos. La selección operativa conserva el orden de estados vigente.
- Revisar **1366 × 768**, **1440 × 900** y **1920 × 1080** al **100 %** y **125 %**. Conservar la adaptación móvil existente.

### Etapas de la ficha

1. **Composición visual y tarjetas implementadas.** El estado acompaña al título. En escritorio, la grilla de datos precede a Próxima acción y el historial se despliega junto a las tarjetas. En móvil, el título y Próxima acción aparecen primero. Datos del caso abre la grilla y la edición existente. El historial se ubica debajo de las acciones. En ambas vistas, el menú de creación se abre desde el encabezado de Acciones del caso. Los registros llevan nombres descriptivos y los comandos de creación mantienen sus verbos. La separación entre paneles es de 16 px en escritorio y 12 px en móvil.
2. **Panel lateral de acciones.** En escritorio, las visitas, las cotizaciones, los pedidos de servicio y las solicitudes de facturación usan el mismo diálogo lateral de 640 px para crear, consultar y editar. El encabezado identifica el caso y la operación. Los campos se agrupan por tarea. El cuerpo se desplaza entre la cabecera y la botonera fijas. El foco entra por el título y vuelve al control de origen. Escape y los botones de cierre usan la misma confirmación de borrador.

### Revisión de interacción

- **Borradores.** Comparar campos y archivos seleccionados con el estado inicial, incluidos los valores precargados. Usar la confirmación del navegador al cambiar de pantalla, recargar o cerrar la pestaña. Las actualizaciones conservan el formulario y su versión original. Si el registro deja de admitir cambios, mostrar el motivo y conservar lo escrito hasta que la persona cierre el formulario.
- **Historial.** Mostrar inicialmente los cinco últimos eventos en el orden recibido. Separar visualmente el título, el detalle, el autor y la fecha. Limitar los detalles largos a dos líneas y dar acceso al texto completo por evento. El botón de historial completo muestra el resto de los eventos.
- **Cotización.** Presentar los dos campos de mano de obra y el total de solo lectura en una fila. Usar miniaturas con vista ampliada para fotos de repuestos y filas con iconos de documento para los adjuntos. El nombre completo está disponible en el título y el control de descarga. Validar los límites de archivo y solicitud al seleccionar, incluidos los adjuntos que ya están guardados. Permitir retirar cada selección antes de enviar.
- **Reapertura.** En Realizadas, mostrar Reabrir a quienes pueden gestionar la acción. El panel permite elegir Pendiente o En curso. Al confirmar, la acción vuelve a la pestaña Pendientes y el historial registra el cierre anterior y quién cambió el estado. Aplicar el mismo control de superposición al reabrir una visita que al agendarla.
- **Navegación y marca.** Evaluar después de validar el panel las preferencias de plegado del menú y el acceso a la cuenta en ventanas bajas. Mantener los controles nativos de fecha y hora sujetos a la configuración regional del navegador y usar el logo institucional existente hasta disponer de un original autorizado de mayor resolución.

### Revisión de criterios operativos

- **Próxima acción y Requiere atención.** La selección actual prioriza En curso y después Pendiente, con el orden existente dentro de cada estado. Una acción en curso sin urgencia puede aparecer primero aunque otra esté vencida. Probar un aviso separado para acciones visibles pendientes o en curso que estén vencidas o previstas para hoy, con enlace a sus tarjetas. Definir con Servicios si una fecha posterior a hoy también debe generar aviso.
- **Casos.** Responsable de seguimiento indica el responsable de la próxima acción o el del caso si falta. Seguimiento diario muestra abiertos sin filtros adicionales. Al buscar o filtrar por tipo o responsable, incluye coincidencias de todos los estados. Si se necesitan consultas independientes de responsables, validar antes si corresponden dos selectores o un selector con alcance.
- **Mis pendientes.** El listado identifica Caso a cargo y Acción asignada en el orden existente. Las fechas y los indicadores de prioridad se muestran para acciones concretas. El filtro Sin fecha sigue incluyendo los casos a cargo porque carecen de fecha prevista propia.

La revisión debe incluir los casos con acceso parcial, visitas vinculadas, superposición de horarios, consulta de acciones realizadas y reapertura autorizada. [Auditoría técnica](AUDITORIA.md#diagnóstico-y-orden-de-trabajo).
