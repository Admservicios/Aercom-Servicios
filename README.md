# Aercom Servicios

Aplicación interna para seguir los casos del área de Servicios desde el pedido hasta la realización de las acciones. La ficha muestra qué pasó, qué queda pendiente, quién tiene la próxima acción y desde cuándo.

## Alcance y criterios de aceptación

El [plan vigente](PLAN.md) describe el flujo. La [auditoría y hoja de ruta](AUDITORIA.md) documenta los hallazgos y el orden de los próximos bloques.

- Casos, Nuevo caso y Detalle del caso, con listado compacto, búsqueda visible y acciones desde la ficha.
- Alta y selección de clientes Abonados o Terceros. Cliente y asunto bastan para abrir un caso. El equipo es opcional en los casos de clientes. La persona que crea el caso queda a cargo inicialmente.
- Accesos rápidos para solicitar cotización, pedir servicio, agendar visita y solicitar facturación. Cada acción tiene responsable, estado y fecha prevista opcional, salvo la visita, que requiere fecha.
- Inicio de sesión individual y cambios registrados con nombre y fecha. SQLite en el servidor conserva los datos y el historial al reiniciar.
- Listado y ficha se actualizan en segundos. Los formularios conservan la edición y el servidor detecta cambios concurrentes antes de sobrescribir.
- Dos sesiones con nombres distintos verifican el recorrido. Una crea y asigna el caso, la otra registra un resultado y la primera ve el cambio con autor.
- La base de uso comienza vacía de clientes y casos. Las pruebas usan una base temporal independiente.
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

Usá la misma ruta `AERCOM_DB` que usa el servicio. El comando muestra una contraseña temporal. Al ingresar, el administrador debe cambiarla antes de abrir Ajustes. Desde **Ajustes → Perfiles**, asigna un usuario a cada perfil existente, genera su contraseña temporal y elige las pantallas habilitadas. Puede restablecer contraseñas y desactivar cuentas del equipo. Para restablecer la cuenta de Sistemas desde la máquina autorizada, usá el mismo comando con `--reset`.

La base predeterminada es `data/aercom.sqlite`. Las pruebas usan bases temporales. Al actualizar una base anterior se conservan los identificadores de perfiles, los casos y la agenda, y se invalidan las sesiones del selector de nombres. Los perfiles anteriores quedan disponibles en Ajustes para asignarles cuentas. La demo estática usa datos ficticios y un selector de nombres para recorrer pantallas.

## Uso

1. Ingresá con tu usuario y contraseña. Si recibiste una contraseña temporal, el sistema te pide cambiarla antes de empezar. Podés cerrar la sesión o cambiar tu contraseña desde el menú de tu cuenta.
2. En **Nuevo caso**, seleccioná un cliente o usá **Dar de alta un cliente** para guardarlo como Abonado o Tercero. Ingresá el asunto y guardá. Podés editar el equipo y responsable desde la ficha.
3. En **Detalle del caso**, elegí uno de los cuatro accesos rápidos y completá los datos de la acción. Podés agendar una visita directamente desde el caso. Las acciones son independientes y se pueden crear en cualquier orden.
4. La próxima acción es la primera en curso o, si todavía no hay ninguna en curso, la primera pendiente, en orden de alta. El tiempo se cuenta desde que se registró la acción o se asignó al responsable actual. Si todavía no hay acciones pendientes, la ficha muestra el responsable del caso y cuándo se lo asignó, si está definido.
5. Usá **Marcar listo** al terminar una acción. El técnico asignado puede abrir la visita desde **Mis visitas** y marcarla **Realizado**, con una observación opcional. El check de cada acción completada registra la cuenta y la fecha. **Puestos** reúne las acciones abiertas por tarea de Técnica, Coordinación y Administración.
6. El listado y la ficha activa consultan el servidor cada 2,5 segundos. Un editor abierto conserva su contenido. Si alguien guardó sobre el mismo caso o acción desde que lo abriste, el servidor rechaza tu guardado y muestra un aviso. Copiá el borrador si querés conservarlo, cerrá el editor y volvé a abrirlo sobre los datos actuales.

## Permisos y agenda

- El perfil Técnico sólo accede a sus visitas y pendientes habilitados. Para gestionar el alta, la búsqueda y la edición general de casos se necesita **Casos** y el catálogo de origen. Un perfil con una bandeja operativa y sin catálogos puede consultar el contexto de trabajo de esa bandeja. Si tiene asignados catálogos específicos, las bandejas respetan ese alcance.
- La ficha conserva los nombres de asignaciones anteriores aunque las cuentas estén desactivadas. El selector de visitas muestra técnicos activos. Si un técnico se desactiva, Coordinación conserva sus visitas y puede reasignarlas a un técnico activo.
- Agenda y ficha advierten si una visita pendiente del mismo técnico cruza el intervalo propuesto. Revisá el conflicto y corregí el horario o elegí **Guardar con superposición**. Los intervalos que se tocan en el extremo y las visitas sin horario no generan una advertencia.
- El historial narrativo completo se consulta con acceso a los orígenes y módulos asociados. Las fichas con alcance parcial siguen mostrando sus acciones autorizadas.

## Seguimiento diario

- **Seguimiento diario** muestra casos abiertos, incluso los nuevos sin acciones. Cuando se completa la última acción, el caso queda **Sin pendientes**. Podés recuperarlo buscando por texto, usando filtros o eligiendo el estado **Sin pendientes**. Agregar una acción vuelve a ponerlo en seguimiento. El cierre administrativo sigue en SAP.
- **Mis visitas** distingue **Hoy**, **Próximas** y **Realizadas**. Hoy incluye las visitas anteriores que siguen pendientes y las destaca como vencidas. Realizadas muestra la fecha y hora de realización y la observación registrada. La confirmación aparece en la ficha después del guardado.
- Desde **Pedidos de servicio**, **Agendar visita** establece el vínculo con el pedido. Una vez agendado, se puede abrir cada visita o reprogramar las pendientes con permiso de Agenda. **Agregar otra visita** crea un vínculo adicional al mismo pedido. Completar una visita mantiene el estado propio del pedido.
- Las bandejas permiten filtrar por **Vencidos**, **Para hoy** y **Sin fecha**. Los días y las horas mostradas usan la zona de Buenos Aires.

La actualización agrega `actions.service_order_id` nullable y un índice para los vínculos. Los pedidos y visitas anteriores conservan sus estados, horarios, resultados e historial. La migración deja sus vínculos vacíos y puede ejecutarse más de una vez. Para volver a la versión anterior del esquema, restaurar un respaldo tomado antes de actualizar.

## Clientes y pendientes

- **Abonados** y **Terceros** tienen listados separados. Desde la ficha de un abonado se agregan plantas, equipos por planta, referencias de contratos y referencias de facturas mensuales. El filtro de facturas usa el período del abono. Esta ficha registra referencias para consulta.
- **Nuevo caso** desde una ficha selecciona el cliente. **Abrir caso** desde un equipo también selecciona ese equipo. La clasificación se obtiene de la ficha al guardar. Los equipos anotados como texto en casos anteriores siguen disponibles.
- **Mis pendientes** lista por separado los casos abiertos a tu cargo y cada acción pendiente o en curso que te asignaron. Muestra desde cuándo, la fecha prevista si existe y un enlace al caso. El listado se actualiza con las asignaciones y los cambios de estado.

## Contratos, cotizaciones y auditoría

- En la ficha del abonado, **Corregir fecha** permite cambiar o retirar el vencimiento de un contrato. El historial registra fecha anterior, fecha nueva, autor y momento del cambio. La pantalla de oficina separa los vencidos de los próximos a vencer en los siguientes siete días. Los contratos sin fecha siguen visibles en la ficha.
- **Solicitar cotización** conserva la descripción y admite horas de mano de obra, repuestos y adicionales opcionales. Los campos se consultan al abrir la acción desde la bandeja. El presupuesto oficial sigue en SAP.
- En **Ajustes → Auditoría de cuentas**, Sistemas consulta altas, desactivaciones, cambios de permisos y restablecimientos. Los eventos nuevos registran autor, cuenta, tipo y momento. Las operaciones del comando `admin` figuran a nombre de **Consola del servidor**. El registro no incluye credenciales.

La actualización agrega los campos opcionales de cotización, una revisión para contratos y tablas de historial. Las solicitudes, los pedidos, las visitas y los contratos previos conservan sus datos. Sacar un respaldo antes de aplicar la actualización permite restaurar la base anterior si hace falta volver atrás.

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
