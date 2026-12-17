const prisma = require("../../../lib/prisma");

const camposUsuario = {
  id: true,
  nombre: true,
  username: true,
  rol: true,
  activo: true,
  permisos: true,
};

const camposVendedor = {
  ...camposUsuario,
  tuvoVentas: true,
  _count: { select: { ventas: true, ajustesCuenta: true } },
  clientesAsignados: {
    select: { cliente: { select: { id: true, nombre: true, localidad: true } } },
    orderBy: { cliente: { nombre: "asc" } },
  },
};

function findByUsername(username) {
  return prisma.usuario.findFirst({
    where: {
      username: { equals: username, mode: "insensitive" },
    },
  });
}

function findByEmail(email) {
  return prisma.usuario.findFirst({
    where: {
      email: { equals: email, mode: "insensitive" },
    },
  });
}

function createUsuario(data, clienteIds, tx) {
  return tx.usuario.create({
    data: {
      ...data,
      ...(clienteIds?.length && {
        clientesAsignados: { create: clienteIds.map((clienteId) => ({ clienteId })) },
      }),
    },
    select: { ...camposVendedor, email: true },
  });
}

function findSessionUser(id) {
  return prisma.usuario.findUnique({
    where: { id },
    select: { ...camposUsuario, versionSesion: true },
  });
}

function findVendedores() {
  return prisma.usuario.findMany({
    where: { rol: "vendedor" },
    select: camposVendedor,
    orderBy: [{ nombre: "asc" }, { username: "asc" }],
  });
}

function updatePermisosVendedor(id, permisos, clienteIds, tx) {
  return tx.usuario.update({
    where: { id, rol: "vendedor" },
    data: {
      permisos,
      ...(clienteIds !== undefined && {
        clientesAsignados: {
          deleteMany: { clienteId: { notIn: clienteIds } },
          ...(clienteIds.length && {
            createMany: { data: clienteIds.map((clienteId) => ({ clienteId })), skipDuplicates: true },
          }),
        },
      }),
    },
    select: camposVendedor,
  });
}

function updateAccesoVendedor(id, datos, tx) {
  return tx.usuario.update({
    where: { id, rol: "vendedor" },
    data: { ...datos, versionSesion: { increment: 1 } },
    select: camposVendedor,
  });
}

function transaction(operacion) {
  return prisma.$transaction(operacion);
}

async function findVendedorParaEliminar(tx, id) {
  // El bloqueo impide que se vinculen ventas o ajustes entre el control y el borrado.
  await tx.$queryRaw`SELECT "id" FROM "Usuario"
    WHERE "id" = ${id} AND "rol" = 'vendedor' FOR UPDATE`;
  return tx.usuario.findUnique({
    where: { id, rol: "vendedor" },
    select: { tuvoVentas: true, _count: camposVendedor._count },
  });
}

function deleteVendedor(tx, id) {
  return tx.usuario.delete({
    where: { id, rol: "vendedor" },
    select: { id: true, username: true },
  });
}

module.exports = {
  createUsuario,
  deleteVendedor,
  findByEmail,
  findByUsername,
  findSessionUser,
  findVendedorParaEliminar,
  findVendedores,
  transaction,
  updateAccesoVendedor,
  updatePermisosVendedor,
};
