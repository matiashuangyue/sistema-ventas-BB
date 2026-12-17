const prisma = require("../../../lib/prisma");

function createCliente(data, client = prisma) {
  return client.cliente.create({ data });
}

function findCliente(where) {
  return prisma.cliente.findFirst({ where });
}

function findClientes(where) {
  return prisma.cliente.findMany({
    where,
    orderBy: {
      nombre: "asc",
    },
  });
}

function findClientesPage({ where, skip, take }) {
  return prisma.$transaction([
    prisma.cliente.count({ where }),
    prisma.cliente.findMany({
      where,
      orderBy: {
        nombre: "asc",
      },
      skip,
      take,
    }),
  ]);
}

function searchClientes(q, asignados) {
  return prisma.cliente.findMany({
    where: {
      ...asignados,
      OR: [
        { nombre: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { telefono: { contains: q, mode: "insensitive" } },
        { localidad: { contains: q, mode: "insensitive" } },
        { cuit: { contains: q, mode: "insensitive" } },
      ],
    },
    orderBy: {
      nombre: "asc",
    },
    take: 10,
  });
}

function updateCliente(id, data, client = prisma) {
  return client.cliente.update({
    where: { id },
    data,
  });
}

module.exports = {
  createCliente,
  findCliente,
  findClientes,
  findClientesPage,
  searchClientes,
  updateCliente,
};
