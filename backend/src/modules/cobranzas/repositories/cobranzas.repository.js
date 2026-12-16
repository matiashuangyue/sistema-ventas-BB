const prisma = require("../../../lib/prisma");

const ventaConCuentaInclude = {
  cobros: {
    orderBy: {
      fecha: "asc",
    },
  },
  detalles: {
    orderBy: {
      id: "asc",
    },
    include: {
      variante: {
        include: {
          producto: true,
        },
      },
    },
  },
};

function transaction(callback) {
  return prisma.$transaction(callback, { timeout: 30000 });
}

function filtroCliente(vendedorId) {
  return vendedorId == null ? {} : { vendedores: { some: { usuarioId: vendedorId } } };
}

function lockCliente(client, clienteId, vendedorId) {
  if (vendedorId != null) {
    // La asignación debe seguir vigente hasta que se confirme el cobro.
    return client.$queryRaw`
      SELECT c."id" FROM "Cliente" c
      JOIN "ClienteVendedor" cv ON cv."clienteId" = c."id"
      WHERE c."id" = ${clienteId} AND cv."usuarioId" = ${vendedorId}
      FOR NO KEY UPDATE OF c FOR SHARE OF cv
    `;
  }
  // Serializa movimientos de cuenta sin bloquear las referencias FK al cliente
  // que crean las ventas y sus correcciones mientras tienen su propia fila bloqueada.
  return client.$queryRaw`SELECT "id" FROM "Cliente" WHERE "id" = ${clienteId} FOR NO KEY UPDATE`;
}

function lockVentasCliente(client, clienteId) {
  return client.$queryRaw`SELECT "id" FROM "Venta" WHERE "clienteId" = ${clienteId} ORDER BY "id" FOR UPDATE`;
}

function createCobro(client, data) {
  return client.cobro.create({ data });
}

function createAjuste(client, data) {
  return client.ajusteCuentaCorriente.create({ data });
}

function findCobrosEntreFechas(desde, hasta, vendedorId) {
  return prisma.cobro.findMany({
    where: {
      fecha: { gte: desde, lt: hasta },
      ...(vendedorId != null && {
        cliente: filtroCliente(vendedorId),
        venta: { usuarioId: vendedorId, cliente: filtroCliente(vendedorId) },
      }),
    },
    orderBy: [{ fecha: "asc" }, { id: "asc" }],
    select: {
      id: true,
      fecha: true,
      clienteId: true,
      cliente: { select: { id: true, nombre: true } },
      ventaId: true,
      monto: true,
      formaPago: true,
      observaciones: true,
    },
  });
}

function findSaldosParaCobro(client, clienteId) {
  // Solo los importes necesarios para validar el saldo neto y distribuir el cobro.
  return client.cliente.findUnique({
    where: { id: clienteId },
    select: {
      id: true,
      ventas: {
        select: {
          id: true, clienteId: true, usuarioId: true, fecha: true,
          total: true, montoPagado: true, saldoPendiente: true,
        },
      },
      ajustesCuenta: { select: { monto: true } },
      cobros: { where: { ventaId: null }, select: { monto: true } },
    },
  });
}

function findClienteConCuenta(clienteId, client = prisma, vendedorId) {
  return client.cliente.findUnique({
    where: { id: clienteId, ...filtroCliente(vendedorId) },
    include: {
      ajustesCuenta: vendedorId == null && {
        orderBy: [{ fecha: "asc" }, { id: "asc" }],
        include: { usuario: { select: { id: true, nombre: true } } },
      },
      cobros: vendedorId == null && {
        where: { ventaId: null },
        orderBy: [{ fecha: "asc" }, { id: "asc" }],
      },
      ventas: {
        ...(vendedorId != null && { where: { usuarioId: vendedorId } }),
        orderBy: [{ fecha: "asc" }, { id: "asc" }],
        include: ventaConCuentaInclude,
      },
    },
  });
}

function findClientesConCuenta(busqueda, vendedorId) {
  const texto = busqueda?.trim();

  return prisma.cliente.findMany({
    where: {
      ...filtroCliente(vendedorId),
      ...(texto && {
        OR: [
          { nombre: { contains: texto } },
          { email: { contains: texto } },
          { telefono: { contains: texto } },
          { localidad: { contains: texto } },
          { cuit: { contains: texto } },
        ],
      }),
    },
    orderBy: {
      nombre: "asc",
    },
    include: {
      ajustesCuenta: vendedorId == null && { select: { monto: true } },
      cobros: vendedorId == null && { where: { ventaId: null }, select: { monto: true } },
      ventas: {
        ...(vendedorId != null && { where: { usuarioId: vendedorId } }),
        orderBy: [{ fecha: "desc" }, { id: "desc" }],
      },
    },
  });
}

function findVentaParaCobro(client, ventaId, vendedorId) {
  return client.venta.findUnique({
    where: {
      id: ventaId,
      ...(vendedorId != null && { usuarioId: vendedorId, cliente: filtroCliente(vendedorId) }),
    },
    select: { clienteId: true },
  });
}

function updateVentaPago(client, ventaId, data) {
  return client.venta.update({
    where: { id: ventaId },
    data,
  });
}

module.exports = {
  lockCliente,
  lockVentasCliente,
  createCobro,
  createAjuste,
  findCobrosEntreFechas,
  findClienteConCuenta,
  findClientesConCuenta,
  findSaldosParaCobro,
  findVentaParaCobro,
  transaction,
  updateVentaPago,
};
