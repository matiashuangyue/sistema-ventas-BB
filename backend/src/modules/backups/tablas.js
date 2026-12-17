// Orden de inserción según las claves foráneas. Nunca se usan nombres del archivo en SQL.
module.exports = [
  "Usuario", "Cliente", "ClienteVendedor",
  "Producto", "Variante", "ListaPrecio", "PrecioVariante",
  "Venta", "VentaDetalle", "Compra", "CompraDetalle",
  "Cobro", "AjusteCuentaCorriente",
];
