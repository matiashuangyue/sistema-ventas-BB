const { Prisma } = require("@prisma/client");
const prisma = require("../../../lib/prisma");

function obtenerDatosReporte(where) {
  // Una misma lectura para el desglose y los rankings, incluso si se registra otra venta.
  return prisma.$transaction(async (tx) => {
    const porAutor = await tx.venta.groupBy({
      by: ["usuarioId"],
      where,
      _sum: { total: true },
      _count: { id: true },
      orderBy: [{ _sum: { total: "desc" } }, { usuarioId: "asc" }],
    });
    const porCliente = await tx.venta.groupBy({
      by: ["clienteId"],
      where,
      _sum: { total: true },
      orderBy: { _sum: { total: "desc" } },
      take: 5,
    });
    const porVariante = await tx.ventaDetalle.groupBy({
      by: ["varianteId"],
      where: { venta: where },
      _sum: { cantidad: true, subtotal: true },
      orderBy: { _sum: { cantidad: "desc" } },
      take: 5,
    });

    const usuarioIds = porAutor.map((grupo) => grupo.usuarioId).filter((id) => id != null);
    const clienteIds = porCliente.map((grupo) => grupo.clienteId).filter((id) => id != null);
    const varianteIds = porVariante.map((grupo) => grupo.varianteId);
    const usuarios = await tx.usuario.findMany({
      where: { id: { in: usuarioIds } },
      select: { id: true, nombre: true, username: true, rol: true },
    });
    const clientes = await tx.cliente.findMany({
      where: { id: { in: clienteIds } },
      select: { id: true, nombre: true },
    });
    const variantes = await tx.variante.findMany({
      where: { id: { in: varianteIds } },
      select: { id: true, nombre: true, producto: { select: { nombre: true } } },
    });

    return { porAutor, porCliente, porVariante, usuarios, clientes, variantes };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

module.exports = { obtenerDatosReporte };
