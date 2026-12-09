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
- **Tarjetas.** Mantener el orden operativo de la ficha. Las acciones en curso y pendientes preceden a las realizadas y cada grupo conserva el orden de origen. Una actualización conserva el formulario abierto mientras esa acción siga admitiendo la edición o el registro de su resultado.

### Plan incremental para revisión

1. **Correcciones técnicas.** Resolver la lectura de enlaces a la ficha en la demo, diferenciar los estados existentes, alinear los controles del formulario, consolidar el estilo base de panel y mantener el orden de tarjetas durante la actualización. Verificar la ficha y los cuatro formularios en escritorio y móvil.
2. **Composición visual, sujeta a aprobación.** Ubicar el estado junto al título y agrupar en una grilla adaptable los datos del caso, con una sola etiqueta cuando Origen y Tipo repitan el mismo valor. Dar el primer plano a Próxima acción, con responsable y tiempos disponibles. Mostrar pendientes y realizadas en grupos separados y el historial como línea de tiempo. Usar Inter con las jerarquías actuales, bloques de fondo blanco, separación de 16 px entre paneles en escritorio y de 12 px en móvil. Mantener el orden interno de cada grupo.
3. **Interacción, sujeta a aprobación.** Evaluar un acceso directo a la próxima acción cuando exista un registro visible y un menú compacto para crear acciones. Probar un panel reutilizable de 560–640 px en escritorio y de pantalla completa en móvil, con encabezado de caso y acción, desplazamiento interno y botonera fija. Gestionar el foco al abrir y cerrar, la navegación por teclado, y la confirmación de cambios sin guardar.

En el panel de cotización propuesto, agrupar información general, mano de obra, repuestos y fotografías, y adicionales y documentación. Mostrar las horas totales como un resultado calculado. Evaluar selección, vista previa y retiro de archivos antes de guardar, con los mismos límites y validaciones del servidor. La revisión debe incluir los casos con acceso parcial, visitas vinculadas, superposición de horarios y acciones realizadas en solo lectura. [Auditoría técnica](AUDITORIA.md#diagnóstico-y-orden-de-trabajo).
