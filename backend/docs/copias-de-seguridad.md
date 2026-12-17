# Copias de seguridad manuales

Solo las cuentas de administración pueden abrir **Menú → Copias de seguridad**.
El servidor también comprueba el rol en la descarga, la verificación y la restauración.

## Guardar

Elegí **Descargar copia** y guardá el archivo `.bbbackup` en un lugar seguro,
preferentemente fuera del equipo de trabajo. El archivo contiene las cuentas
con sus hashes de contraseña y permisos, las asignaciones de clientes,
el catálogo con existencias y precios, los clientes, las ventas, las compras,
sus detalles, los cobros y los ajustes de cuenta corriente.

El [historial de auditoría](auditoria.md) queda fuera del archivo. Al
restaurar una copia se conserva el historial de la base de destino.

La copia es una descarga manual de hasta 50 MB. No se guarda una segunda copia
en el servidor. Los borradores de venta quedan en el navegador de cada usuario.
Podés comprobar que el archivo se lee correctamente con **Elegir archivo**
y luego **Quitar archivo**.

## Restaurar

1. Pedí que nadie use el sistema y descargá una copia del estado actual.
2. En **Elegir archivo**, seleccioná el `.bbbackup` que querés recuperar.
   Revisá la fecha y las cantidades. Esta verificación no cambia los datos.
3. Asegurate de conocer los datos de acceso de un administrador activo en esa fecha.
   Elegí **Continuar con la restauración**, escribí `RESTAURAR` y pulsá **Restaurar copia**.
4. Iniciá sesión de nuevo y verificá los datos antes de retomar las operaciones.

**La restauración reemplaza los datos operativos y descarta los cambios posteriores
a la copia.** También vuelve a aplicar las contraseñas, los permisos y el estado
de las cuentas de esa fecha. Revisá en particular las cuentas que se hubieran
desactivado desde entonces. Las sesiones anteriores dejan de ser válidas.

Si la copia quita la cuenta `administrador` o cambia su identificador,
rol, estado o contraseña, solo esa cuenta puede confirmar la restauración.

Si PostgreSQL rechaza un cambio, se revierte toda la operación. Si se corta la
conexión durante la confirmación, comprobá el estado del sistema antes de repetirla.

## Configuración del servidor

Desplegá el backend y el frontend actualizados con las migraciones al día.
Para cifrar las copias, se recomienda configurar
`BACKUP_SECRET` con una clave aleatoria estable de al menos 32 caracteres
antes de la primera descarga. Si queda vacía se deriva la clave de `JWT_SECRET`.

Conservá por separado el secreto vigente al crear la copia. Si se pierde,
la copia no se puede recuperar. Si cambiás `JWT_SECRET` y hasta entonces
lo usabas para las copias, configurá el valor anterior como `BACKUP_SECRET`
para seguir abriéndolas. Nunca incluyas estos secretos en el frontend.

Para recuperar desde otra instalación se necesita el mismo esquema PostgreSQL,
la clave de la copia y una cuenta administradora para iniciar la restauración.
La cuenta de base de datos de la API debe poder leer, bloquear, vaciar y
cargar las tablas de la aplicación y ajustar sus secuencias. El archivo no
contiene el esquema, las migraciones ni las variables de entorno.
