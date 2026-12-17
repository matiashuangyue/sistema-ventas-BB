# Auditoría

Abrí **Menú → Auditoría** con el usuario exacto `administrador` y rol `admin`.
La API comprueba en cada consulta la identidad de la sesión vigente. Las
demás cuentas, incluso las de administración, no tienen acceso al historial.
La sección es de solo lectura.

Los eventos aparecen del más reciente al más antiguo, en hora argentina.
Podés combinar usuario, módulo y fechas con una búsqueda en la acción y el
detalle. Para revisar una venta, elegí **Ventas**, escribí su número con
`#` en **Acción o detalle** y pulsá **Filtrar**. Ambas fechas están incluidas.
**Actualizar** vuelve a la primera página con los filtros aplicados.

El registro identifica al usuario que hizo la operación, incluso si modificó
una venta de otro vendedor o si después se eliminó su cuenta. Incluye los
inicios de sesión correctos y estas operaciones realizadas desde el sistema.

- Altas, cambios y eliminaciones de ventas, correcciones de pagos, cobros y ajustes.
- Compras, cambios de productos, variantes, stock, listas y precios.
- Altas y cambios de clientes, cuentas, permisos y asignaciones de vendedores.
- Generación y restauración de copias de seguridad.

La auditoría guarda un resumen de cada operación. Excluye claves, tokens,
códigos de invitación, observaciones libres y contenido de las copias. Las
consultas ordinarias, los intentos fallidos y los cambios directos en la base
quedan fuera del registro. Cada cambio y su evento se guardan en una sola
transacción. Si falla el registro se revierte el cambio.

## Activación

Con `DATABASE_URL` configurada para el entorno de destino, ejecutá desde
`backend` antes de iniciar la nueva versión de la API.

```sh
npx prisma migrate deploy
npx prisma generate
```

La migración `20261216220000_auditoria` crea la tabla vacía. El historial
empieza cuando se activa la nueva API. Desplegá también el frontend actualizado.
Verificá que el usuario `administrador` pueda consultar su inicio de sesión
y que otra cuenta de administración reciba un 403 al consultar `GET /auditoria`.

Las copias manuales no incluyen ni reemplazan la tabla de auditoría. Para
recuperar el historial ante una pérdida de la base se necesita una copia
de PostgreSQL que incluya esa tabla.
