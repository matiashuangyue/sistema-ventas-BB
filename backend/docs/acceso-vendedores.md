# Acceso de vendedores

Desde una cuenta administradora, abrí **Menú → Vendedores → Crear vendedor**.
Completá el nombre, el usuario, el correo y la contraseña para darle al vendedor
su propio acceso.

La cuenta de vendedor abre **Mis ventas**, donde puede consultar el historial
y el total de sus ventas. El total abarca todas las páginas y se recalcula al
aplicar los filtros. Desde **Nueva venta** puede buscar productos con sus
precios, seleccionar un cliente existente y registrar la operación.

Administración conserva el acceso a toda la facturación, los reportes y las
cobranzas, incluidas las ventas cargadas antes de que el sistema registrara su
autor. La edición y la eliminación de ventas quedan a cargo de administración.

## Activación en el servidor

Configurá `JWT_SECRET` con una clave aleatoria de al menos 32 caracteres.
Si cambia la clave de un entorno existente, los usuarios deberán iniciar sesión
de nuevo. `INVITATION_CODE` es opcional y solo habilita el registro por
invitación de administradores. Las cuentas de vendedor se crean desde el menú.

Desde `backend`, con `DATABASE_URL` apuntando a la base del entorno a desplegar,
aplicá las migraciones y generá Prisma Client antes de arrancar el backend nuevo.

```sh
npx prisma migrate deploy
npx prisma generate
```

Desplegá también el frontend actualizado para que las pantallas existentes
envíen la sesión en sus consultas al servidor.
