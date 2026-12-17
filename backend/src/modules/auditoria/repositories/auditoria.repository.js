const { Prisma } = require("@prisma/client");
const prisma = require("../../../lib/prisma");

function buscarEventos(where, page, limit) {
  return prisma.$transaction(async (tx) => {
    const total = await tx.auditoria.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const actual = Math.min(page, totalPages);
    const items = await tx.auditoria.findMany({
      where,
      orderBy: [{ fecha: "desc" }, { id: "desc" }],
      skip: (actual - 1) * limit,
      take: limit,
    });
    return { items, page: actual, limit, total, totalPages };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

module.exports = { buscarEventos };
