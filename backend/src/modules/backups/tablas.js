// Orden de inserción según las claves foráneas. Nunca se usan nombres del archivo en SQL.
// Auditoria queda fuera de la descarga y del TRUNCATE de restauración.
module.exports = [
  "Usuario", "Cliente", "ClienteVendedor",
  "Producto", "Variante", "ListaPrecio", "PrecioVariante",
  "Venta", "VentaDetalle", "Compra", "CompraDetalle",
  "Cobro", "AjusteCuentaCorriente",
];
