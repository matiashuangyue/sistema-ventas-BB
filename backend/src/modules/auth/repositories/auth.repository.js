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

function createUsuario(data, clienteIds) {
  return prisma.usuario.create({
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
    select: camposUsuario,
  });
}

function findVendedores() {
  return prisma.usuario.findMany({
    where: { rol: "vendedor" },
    select: camposVendedor,
    orderBy: [{ nombre: "asc" }, { username: "asc" }],
  });
}

function updatePermisosVendedor(id, permisos, clienteIds) {
  return prisma.usuario.update({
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

module.exports = {
  createUsuario,
  findByEmail,
  findByUsername,
  findSessionUser,
  findVendedores,
  updatePermisosVendedor,
};
