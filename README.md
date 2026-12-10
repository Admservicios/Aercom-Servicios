# Aercom Servicios

Aplicación interna para seguir los casos del área de Servicios desde el pedido hasta la realización de las acciones. La ficha muestra qué pasó, qué queda pendiente, quién tiene la próxima acción y desde cuándo.

## Alcance y criterios de aceptación

Esta guía reúne el uso y la instalación. La [auditoría](AUDITORIA.md) conserva el diagnóstico, el alcance y la evidencia del Bloque 1.

El estado de los nueve pasos, las pruebas y las decisiones del piloto están en el [informe del circuito operativo](CIRCUITO-OPERATIVO.md).

- Casos, Nuevo caso y Detalle del caso, con listado compacto, búsqueda visible y acciones desde la ficha.
- Alta y selección de clientes Abonados o Terceros. Cliente y asunto bastan para abrir un caso. El equipo es opcional en los casos de clientes. La persona que crea el caso queda a cargo inicialmente.
- Accesos rápidos para solicitar cotización, pedir servicio, agendar visita y solicitar facturación. Cada acción tiene responsable, estado y fecha prevista opcional, salvo la visita, que requiere fecha.
- Inicio de sesión individual y cambios registrados con nombre y fecha. SQLite en el servidor conserva los datos y el historial al reiniciar.
- Listado y ficha se actualizan en segundos. Los formularios conservan la edición y el servidor detecta cambios concurrentes antes de sobrescribir.
- Dos sesiones con nombres distintos verifican el recorrido. Una crea y asigna el caso, la otra registra un resultado y la primera ve el cambio con autor.
- El piloto de enero conserva los datos de trabajo actuales. Las pruebas usan bases temporales independientes.
- Sistemas puede ponerla en marcha, respaldarla y habilitar su acceso interno desde Chrome.

La aplicación acompaña el seguimiento interno. La gestión de la factura se realiza en SAP.

## Desarrollo local

Requiere Node.js 24 LTS con npm. Usa SQLite integrado en Node y no requiere instalar paquetes. Ejecutá los comandos desde la raíz del repositorio.

```bash
npm test
npm start
```

Abrí `http://127.0.0.1:3100` desde Chrome en el mismo equipo. Para crear el primer acceso, Sistemas ejecuta en la máquina que aloja la aplicación:

```bash
umask 077
npm run admin -- usuario-sistemas "Nombre de Sistemas"
```

Usá la misma ruta `AERCOM_DB` que usa el servicio. El comando muestra una contraseña temporal. Al ingresar, el administrador debe cambiarla antes de abrir Ajustes. Desde **Ajustes → Perfiles**, habilita cuentas de **Oficina**, genera sus contraseñas temporales y elige sus pantallas. Para incorporar a alguien al plantel de la Agenda, guarda un perfil **Técnico** con su nombre y la opción **Disponible en Agenda**. Para restablecer la cuenta de Sistemas desde la máquina autorizada, usá el mismo comando con `--reset`.

La base predeterminada es `data/aercom.sqlite`. Las pruebas usan bases temporales. Al actualizar una base anterior se conservan los identificadores de perfiles, los casos y la agenda. El ingreso y las sesiones de trabajo están habilitados para Oficina. La demo estática usa datos ficticios y un selector de nombres de Oficina.

## Demo en GitHub Pages

La rama `entrega/seguimiento-de-casos` reúne los bloques terminados y probados. GitHub Pages toma el HTML de la raíz de esa rama. `demo-pages` contiene una copia del mismo HTML estático con datos ficticios. El encabezado permite consultar el commit del código que se está probando. [Abrir la demo](https://admservicios.github.io/Aercom-Servicios/).

Cuando un bloque incluya cambios que se puedan probar en Pages, registrá primero el commit del código probado. Desde ese commit, guardá su SHA y regenerá el HTML.

```bash
git rev-parse HEAD > scripts/demo-revision.txt
node scripts/build-demo.mjs index.html
node scripts/check-demo.mjs index.html
```

Incluí la referencia y el HTML generado en la rama de trabajo y copiá ese mismo `index.html` a la raíz de `demo-pages`. El flujo **Verificar demo de Aercom Servicios** comprueba que el HTML se pueda volver a generar desde el código fuente.

La instalación de Oficina y su base SQLite se administran en el [servidor interno](#instalación-para-sistemas).

## Uso

1. Ingresá con tu usuario y contraseña. Si recibiste una contraseña temporal, el sistema te pide cambiarla antes de empezar. Podés cerrar la sesión o cambiar tu contraseña desde el menú de tu cuenta.
2. En **Nuevo caso**, seleccioná un cliente o usá **Dar de alta un cliente** para guardarlo como Abonado o Tercero. Ingresá el asunto y guardá. Podés editar el equipo y responsable desde la ficha.
3. En **Detalle del caso**, abrí **Nueva acción** y elegí cotización, pedido de servicio, visita o facturación. En escritorio, el panel lateral se usa también para consultar y editar los datos. Las acciones son independientes y se pueden crear en cualquier orden.
4. La ficha muestra por separado al responsable del caso y al de la próxima acción. La próxima acción es la primera en curso o, si todavía no hay ninguna en curso, la primera pendiente, en orden de alta. **Requiere atención** muestra las demás acciones vencidas.
5. Usá **Marcar listo** al terminar una acción. Para una visita, usá **Registrar como realizado**. Si queda trabajo por hacer, elegí **Realizada con pendiente** e indicá qué falta, quién queda a cargo y la fecha acordada si corresponde. Si marcaste una acción por error, abrí **Realizadas → Reabrir**, elegí **Pendiente** o **En curso** y confirmá. El cambio conserva el cierre anterior en el historial y devuelve la acción a **Pendientes**.
6. El listado y la ficha activa consultan el servidor cada 2,5 segundos. Un editor abierto conserva su contenido. Si alguien guardó sobre el mismo caso o acción desde que lo abriste, el servidor rechaza tu guardado y muestra un aviso. Copiá el borrador si querés conservarlo, cerrá el editor y volvé a abrirlo sobre los datos actuales.
7. Usá **Buscar casos** para encontrar un trabajo, presupuesto, pedido, OC o factura por su referencia. Podés abrir la acción exacta y volver al listado con sus filtros. **Descargar PDF** reúne los vínculos, el historial y el índice de adjuntos visibles para tu perfil.

## Permisos y agenda

- **Oficina de Servicio** usa la aplicación. Los perfiles **Técnico** forman el plantel que Oficina puede asignar en la Agenda. Para gestionar el alta, la búsqueda y la edición general de casos se necesita **Casos** y el catálogo de origen. Un perfil con una bandeja operativa y sin catálogos puede consultar el contexto de trabajo de esa bandeja. Si tiene asignados catálogos específicos, las bandejas respetan ese alcance.
- La ficha conserva los nombres de asignaciones anteriores. El selector de visitas muestra los técnicos disponibles. Si alguien deja de estar disponible para Agenda, Coordinación conserva sus visitas y puede reasignarlas.
- Las nuevas asignaciones requieren un perfil activo. Las acciones históricas se consultan con permiso de **Casos** y del catálogo correspondiente. El resultado, autor y fecha de una acción completada se consultan en solo lectura. Para reabrirla se requiere permiso de gestión de su tipo, acceso al origen y un caso abierto.
- Agenda y ficha advierten si una visita pendiente del mismo técnico cruza el intervalo propuesto. Revisá el conflicto y corregí el horario o elegí **Guardar con superposición**. Los intervalos que se tocan en el extremo y las visitas sin horario no generan una advertencia.
- El historial narrativo completo se consulta con acceso a los orígenes y módulos asociados. Las fichas con alcance parcial siguen mostrando sus acciones autorizadas.

## Seguimiento diario

- **Seguimiento diario** muestra casos abiertos, incluso los nuevos sin acciones. Cuando se completa la última acción, el caso queda **Sin pendientes**. Podés recuperarlo buscando por texto, usando filtros o eligiendo el estado **Sin pendientes**. Agregar una acción vuelve a ponerlo en seguimiento. El cierre administrativo sigue en SAP.
- La **Agenda** conserva la grilla semanal por técnico y permite consultar la semana por día, en listado y con filtros de visitas pendientes o realizadas. El resultado registrado se consulta en la ficha.
- Desde **Pedidos de servicio**, **Agendar visita** establece el vínculo con el pedido. Desde la grilla de Agenda podés elegir un pedido abierto del caso o **Visita directa**. Una vez agendado, se puede abrir cada visita o reprogramar las pendientes con permiso de Agenda. **Agregar otra visita** crea un vínculo adicional al mismo pedido.
- Oficina registra el resultado con permiso de **Agenda**. Cuando todas las visitas vinculadas están realizadas, Coordinación ve el pedido al principio de la bandeja como **Para revisar cierre**. Puede aislar estos pedidos con **Solo para revisar cierre**, consultar los resultados y usar **Marcar listo** en el pedido si ya quedó resuelto. Si hace falta volver al cliente, puede agendar otra visita desde el mismo pedido. El pedido conserva su estado hasta que se registra su finalización.
- **Pantalla de oficina** pone primero la agenda de hoy y mañana y los vencimientos. También muestra las visitas vencidas de días anteriores y los pedidos para revisar cierre, incluso cuando el pedido no tiene fecha prevista. Los contadores respetan el alcance de catálogos del perfil y llevan a los listados habilitados.
- Si el pedido ya está listo, agendá una visita nueva directamente desde el caso o desde otro pedido abierto. Las visitas ya vinculadas siguen visibles en el historial.
- Las bandejas permiten filtrar por **Vencidos**, **Para hoy** y **Sin fecha**. Los días y las horas mostradas usan la zona de Buenos Aires.

## Clientes y pendientes

- **Abonados** y **Terceros** tienen listados separados. Desde la ficha de un abonado se agregan plantas, equipos por planta, referencias de contratos y referencias de facturas mensuales. El filtro de facturas usa el período del abono. Esta ficha registra referencias para consulta.
- **Nuevo caso** desde una ficha selecciona el cliente. **Abrir caso** desde un equipo también selecciona ese equipo. La clasificación se obtiene de la ficha al guardar. Los equipos anotados como texto en casos anteriores siguen disponibles.
- **Mi trabajo** distingue casos a tu cargo, acciones asignadas y gestiones que esperan una respuesta. La bandeja destaca los vencimientos, permite abrir la acción y reúne los avisos de asignación y de Almacén. En **Ajustes → Perfiles**, Sistemas puede elegir el orden de accesos por perfil operativo y una pantalla de inicio habilitada.

## Cómputos, pedidos y facturación

- En una solicitud de cotización, abrí **Cómputos de presupuesto** para calcular mano de obra, repuestos y adicionales por tarea o equipo. Podés descargar el Excel. La bandeja de cotizaciones permite filtrar por **Preparada**, **Enviada** y **Aprobada**. Desde una cotización aprobada podés registrar el pase a Coordinación con el vínculo al caso.
- En un pedido, **Generar desde cómputo** permite elegir qué renglones y cantidades pedir y guarda la versión que los originó. Desde el pedido podés descargar el Excel, preparar el correo a Almacén y registrar faltantes, el OK, la recepción del técnico y la devolución.
- La solicitud de facturación distingue un trabajo de un abono mensual y admite presupuesto, adjuntos, correo del cliente, centro de costo, tipo de cambio y requisitos de OC, HES o portal. Al marcarla lista, podés registrar la factura emitida en SAP.
- **Preparar correo** abre un borrador en el cliente de correo para revisar. El destinatario interno se gestiona aparte del correo del cliente al que se envía la factura.

## Contratos, cotizaciones y auditoría

- En la ficha del abonado, **Corregir fecha** permite cambiar o retirar el vencimiento de un contrato. El historial registra fecha anterior, fecha nueva, autor y momento del cambio. La pantalla de oficina separa los vencidos de los próximos a vencer en los siguientes siete días. Los contratos sin fecha siguen visibles en la ficha.
- **Solicitar cotización** admite un desglose opcional de mano de obra. Ingresá la cantidad de técnicos y las horas por técnico para calcular las horas totales. Las solicitudes anteriores conservan el total registrado.
- En **Repuestos** podés escribir la descripción y pegar una captura o seleccionar fotos PNG, JPEG o WebP. En **Adjuntar archivos** podés agregar planos, PDF u otros documentos de la solicitud. Se guardan hasta 10 archivos por cotización, con un máximo de 5 MB por archivo y 15 MB en total. Consultá y descargá los archivos desde la ficha con los mismos permisos que la cotización. El presupuesto oficial sigue en SAP.
- En **Ajustes → Auditoría de cuentas**, Sistemas consulta altas, desactivaciones, cambios de permisos y restablecimientos. Los eventos nuevos registran autor, cuenta, tipo y momento. Las operaciones del comando `admin` figuran a nombre de **Consola del servidor**. El registro no incluye credenciales.

Si se parte de una versión anterior, el arranque aplica las migraciones existentes de pedidos, visitas, cotizaciones, contratos y auditoría. Los vínculos de pedidos y visitas anteriores quedan vacíos, sin inferirse del texto histórico. El desglose de horas agrega columnas opcionales y los adjuntos se guardan en SQLite, incluidos en el respaldo. Hacé un respaldo antes de actualizar y probá el arranque sobre una copia.

## Puesta a punto para enero de 2027

### Pasos y comprobaciones

1. **Confirmar el Bloque 1 · Auditoría.** Verificar el SHA-256 del ZIP corregido antes de extraerlo y ejecutar las 14 pruebas y el verificador de la demo. La validación local está hecha. Queda pendiente el resultado de la auditoría independiente.
2. **Conservar los datos y definir las cuentas · Servicios y Sistemas.** El piloto continúa con los clientes, equipos, trabajos y demás registros actuales. El seguimiento diario se hace principalmente en Excel y la base está en SAP. Usar la planilla de revisión del [ensayo de continuidad](#ensayo-de-continuidad-de-datos) para confirmar el estado de los trabajos que deban pasar al piloto. En paralelo, elegir quién abre casos, quién toma cotizaciones y pedidos, quién agenda y registra resultados y quién gestiona facturación en SAP. Anotar los catálogos que necesita cada persona.
3. **Preparar el servidor de ensayo · Sistemas.** Usar una base ficticia y seguir la [instalación](#instalación-para-sistemas) y el [procedimiento de respaldo](#respaldo-y-restauración). Dar por terminado el paso cuando HTTPS funcione desde los puestos, el servicio arranque tras reiniciar y se pueda recuperar un caso con su historial en una instancia separada. Probar el ingreso de varias personas detrás del mismo proxy porque el límite de intentos utiliza la dirección de la conexión que recibe Node.
4. **Recorrer dos casos de punta a punta · Oficina, Coordinación y Administración.** Ensayar un Abonado con visita directa y un Tercero con cotización, pedido, visita vinculada y solicitud de facturación. Confirmar en dos sesiones de Oficina que se ve el técnico asignado y quién registró el resultado con fecha, que cada acción mantiene su estado y que cada perfil accede solo a su trabajo. Usar casos ficticios y repetir el paso afectado si se corrige algo.
5. **Autorizar e iniciar el piloto · Servicios y Sistemas.** Con la auditoría y el ensayo aprobados, identificar la versión que se va a instalar, acordar el día de inicio y habilitar las cuentas acordadas. En la primera semana, revisar con el equipo si quedan casos sin responsable o visitas vencidas que requieran intervención. Si hace falta corregir o reabrir una acción realizada, acordar el tratamiento con Servicios.

El ensayo local del 9 de diciembre de 2026 completó los dos recorridos por HTTP con cinco cuentas ficticias en una base temporal. Falta repetirlos desde los puestos de Aercom, con los permisos acordados para el piloto.

### Ensayo de continuidad de datos

1. **Revisar el Excel de trabajo.** Usar los encabezados y algunas filas ficticias o anonimizadas de cada hoja relevante. Identificar cómo registra el equipo los trabajos abiertos y realizados, sus responsables, fechas, observaciones y referencias de cliente, equipo y orden.
2. **Relacionar los datos con SAP.** Proponer Excel como origen del seguimiento y una exportación puntual de SAP para validar clientes, equipos y números de orden cuando hagan falta. Usar los códigos disponibles para vincular registros y revisar con Servicios las coincidencias ambiguas, los duplicados y las diferencias entre fuentes. La gestión oficial de facturas permanece en SAP.
3. **Probar la carga en una base de ensayo.** Acordar primero cómo se traducen los estados y cómo se conserva el historial que trae la planilla. Comparar los totales de origen con los registros cargados y las filas pendientes de resolución. Revisar en la aplicación un cliente con sus equipos, un trabajo abierto y uno realizado. Verificar sus vínculos, responsables, fechas y observaciones.
4. **Preparar el inicio.** Con la prueba aprobada, acordar la fecha de corte, conservar intactos el Excel y las exportaciones de origen y repetir los controles sobre la carga definitiva. Mantener el circuito actual disponible hasta validar el traspaso.

Para generar la planilla de revisión del formato de agenda 2026, ejecutá el siguiente comando con Python 3.11 o posterior y `openpyxl`. El servicio sigue usando Node.js.

```bash
python3 scripts/review-agenda.py "/ruta/Agenda-2026.xlsm" "/ruta/Agenda-2026-Para-Revisar.xlsx"
```

La planilla identifica cada fila de **DATOS** y sus coincidencias en **Cliente**, marca los códigos ambiguos y conserva el estado original a modo de referencia. En **Trabajos**, completá **Estado confirmado** y, cuando se conozca, **Fecha de realización confirmada** para los trabajos que Servicios haya verificado. Usá **Códigos ambiguos** para cotejar las fichas con SAP y anotar la fila elegida en **Fila Cliente confirmada**. El proceso lee los valores guardados y genera un archivo nuevo.

Para ensayar una tanda, prepará una base de prueba con una cuenta de Oficina y los perfiles de técnico disponibles en Agenda. El nombre visible de cada técnico debe coincidir con el de la planilla. Pasá una copia confirmada de la revisión, la ruta de esa base y un nombre de salida nuevo.

```bash
node scripts/load-agenda-trial.mjs revision-confirmada.xlsx base-ensayo.sqlite prueba-agenda.sqlite usuario-oficina
```

El ensayo crea un caso y una visita por cada fila marcada **Pendiente** que corresponde a un servicio de Abonado o Tercero. Mantiene el número de trabajo, la referencia de fila, los códigos, las horas, la locación y el tipo de equipo como descripción. Una referencia concreta de SAP permitirá asociar más adelante una unidad del inventario. Las filas realizadas, canceladas y sin confirmar se contabilizan y quedan en la planilla para definir su tratamiento histórico. Si aparece un error, el comando indica la fila y descarta la copia de trabajo. La salida es una base nueva para probar con `AERCOM_DB=/ruta/prueba-agenda.sqlite npm start` dentro del entorno de ensayo.

### Roles propuestos para el ensayo

| Rol operativo | Trabajo que debe poder hacer |
| --- | --- |
| Oficina | Abrir casos en los catálogos asignados, solicitar cotización, pedir servicio y solicitar facturación. |
| Coordinación | Consultar pedidos, asignar técnicos, reprogramar visitas y registrar los resultados. |
| Administración | Recibir solicitudes de facturación y marcarlas listas una vez gestionadas en SAP. |
| Sistemas | Habilitar cuentas, ajustar permisos y operar el servicio y sus respaldos. |

### Pendientes para el piloto

| Prioridad | Pendiente | Qué falta para resolverlo |
| --- | --- | --- |
| Antes de cargar datos | Probar la importación de clientes, equipos y trabajos desde Excel y SAP. | Ejecutar la carga de ensayo con una tanda confirmada de Aercom, cotejar las referencias con SAP y definir el tratamiento del historial realizado o cancelado. |
| Antes de iniciar | Aprobar el Bloque 1 y ensayar la instalación interna. | Auditoría del ZIP, permisos por rol, HTTPS, reinicio y recuperación desde un respaldo en el servidor asignado. |
| Regla operativa a acordar | Registrar cancelaciones y correcciones de trabajos realizados. | Servicios debe definir quién puede hacerlo, cuándo corresponde y cómo se conserva el resultado original en el historial. |
| Para después del ensayo | Ajustar agenda y avisos a partir del uso del equipo. | Confirmar cómo representan guardias y bloqueos de disponibilidad, y si hace falta recordar vencimientos por un canal adicional a las bandejas. |

## Instalación para Sistemas

1. Preparar un servidor interno con Node.js 24 LTS y una cuenta de servicio dedicada. Colocar el código en un directorio de aplicaciones y la base en un volumen **local persistente** con acceso de escritura para esa cuenta. Todos los usuarios acceden al mismo servicio por HTTPS.
2. Configurar el servicio para que arranque con el sistema. El siguiente ejemplo usa systemd en Linux. Adaptar las rutas y la cuenta al servidor asignado.

```ini
[Unit]
Description=Aercom Servicios
After=network.target

[Service]
User=aercom-servicios
WorkingDirectory=/opt/aercom-servicios
Environment=AERCOM_DB=/var/lib/aercom-servicios/aercom.sqlite
Environment=AERCOM_HOST=127.0.0.1
Environment=AERCOM_PORT=3100
Environment=AERCOM_SECURE_COOKIE=1
StateDirectory=aercom-servicios
StateDirectoryMode=0700
UMask=0077
ExecStart=/usr/bin/node /opt/aercom-servicios/server.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

3. Crear y habilitar la unidad correspondiente. Crear la cuenta inicial de Sistemas con el comando anterior bajo la cuenta de servicio, usando el mismo `AERCOM_DB`. Con systemd, iniciar primero la unidad para que cree el directorio de estado.
4. Configurar el proxy HTTPS interno para que reenvíe el sitio completo a `http://127.0.0.1:3100` en el mismo servidor. Sistemas debe definir el nombre DNS interno, instalar un certificado que los equipos reconozcan y limitar el acceso a la red interna o VPN autorizada. La cookie marcada como segura requiere que el equipo ingrese por HTTPS.
5. Antes de distribuir el enlace, abrirlo en Chrome desde un puesto del equipo y comprobar el inicio de sesión, el alta y la actualización entre dos cuentas en una instancia de prueba. Verificar el arranque automático, permisos del volumen y restauración del respaldo. Los comandos de servicio, DNS, certificado y conectividad quedan sujetos a validación en el servidor de Aercom.

### Respaldo y restauración

Programar la siguiente operación con la cuenta del servicio y la misma variable `AERCOM_DB`, desde el directorio de la aplicación. Usar un directorio de respaldos previamente creado, con permisos restringidos y una política de retención. El comando toma una instantánea consistente aunque haya escrituras activas y falla si el destino ya existe.

```bash
npm run backup -- "/ruta/respaldos/aercom-$(date +%F-%H%M%S).sqlite"
```

Para probar una recuperación, copiar el respaldo a una ruta SQLite distinta, iniciar una instancia aislada apuntando a esa ruta y verificar los nombres, los casos y el historial. Para restaurar producción, detener el servicio, conservar juntos la base anterior y sus archivos `-wal` y `-shm` si existen, copiar el respaldo verificado a la ruta de `AERCOM_DB` con dueño y permisos de la cuenta de servicio, y volver a iniciar. Verificar un caso y su historial antes de restablecer el acceso del equipo.
