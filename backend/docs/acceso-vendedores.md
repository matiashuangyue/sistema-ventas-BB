# Acceso de vendedores

Administración carga y modifica los clientes desde **Clientes**. En
**Vendedores y permisos → Editar permisos → Asignar clientes**, elegí los
clientes que podrá atender cada vendedor y guardá los cambios. Una cuenta
sin asignaciones no verá ningún cliente. Puede registrar una venta a
consumidor final si se paga por completo.

El vendedor solo ve sus ventas y su total personal. Si se le quita un cliente,
la venta sigue contando para su total, pero se ocultan el nombre y el detalle.
Los reportes y la gestión de cuentas quedan reservados a administración.

Para hacer un descuento, administración abre **Historial de ventas**, elige la
venta, toca **Modificar venta** e ingresa el importe en **Descuento**. La
venta conserva su autor. El vendedor no puede cambiar descuentos ni precios.
Las escalas de precios por cantidad se siguen aplicando automáticamente.

**Solo venta** permite registrar y consultar ventas propias. **Marcar todos**
habilita además los cinco permisos siguientes sin cambiar las asignaciones.

| Permiso | Qué habilita |
| --- | --- |
| Modificar ventas | Corregir pagos y editar productos y cantidades de ventas propias sin descuento. |
| Eliminar ventas | Borrar ventas propias sin descuento y devolver el stock correspondiente. |
| Cobranzas | Consultar saldos y cobrar únicamente ventas propias de clientes asignados. |
| Clientes | Consultar la lista de clientes asignados. La búsqueda en una venta siempre está disponible para esos clientes. |
| Productos | Gestionar catálogo, stock y compras. Solo administración puede modificar precios. |

El servidor comprueba los permisos en cada solicitud. El menú se actualiza
al volver a la ventana de la aplicación o al recargar la página.

## Gestión de cuentas

Solo administración puede abrir **Vendedores y permisos → Gestionar cuenta**.
Antes de confirmar una acción, revisá el nombre y el usuario del vendedor.

- **Cambiar contraseña** pide la clave nueva dos veces. Debe tener al menos
  8 caracteres y ocupar hasta 72 bytes en UTF-8. Si la cuenta estaba inactiva,
  seguirá inactiva después del cambio.
- **Desactivar cuenta** bloquea el acceso y conserva ventas, asignaciones y
  permisos. **Reactivar cuenta** permite iniciar sesión de nuevo.
- **Eliminar cuenta** borra permanentemente el usuario y sus asignaciones.
  Los clientes se conservan. Solo está disponible para cuentas sin historial
  de ventas ni ajustes de cuenta corriente.

Después de cambiar la clave o desactivar la cuenta, el servidor rechaza las
sesiones anteriores en su próxima solicitud. Reactivar la cuenta no vuelve a
habilitar las sesiones anteriores.

## Activación en el servidor

Configurá `JWT_SECRET` con una clave aleatoria de al menos 32 caracteres.
Si cambia la clave de un entorno existente, los usuarios deberán iniciar sesión
de nuevo. `INVITATION_CODE` es opcional y solo habilita el registro por
invitación de administradores. Las cuentas de vendedor se crean desde el menú.

Desde `backend`, con `DATABASE_URL` apuntando a la base del entorno a desplegar,
aplicá las migraciones y generá Prisma Client antes de arrancar el backend nuevo.
La migración `20261214130000_add_permisos_vendedor` agrega el campo
`Usuario.permisos`. Los valores ausentes se interpretan como acceso básico.
La migración `20261216120000_clientes_asignados` crea las asignaciones
vacías. Administración debe seleccionar los clientes de cada vendedor.
La migración `20261216180000_gestion_cuentas_vendedores` registra las cuentas
con ventas existentes. A partir de esta versión se conserva ese antecedente
aunque se borre la última venta. Las ventas borradas antes de la migración
no se pueden reconstruir si ya no quedan registros.

```sh
npx prisma migrate deploy
npx prisma generate
```

Desplegá también el frontend actualizado para que las pantallas existentes
envíen la sesión en sus consultas al servidor.
