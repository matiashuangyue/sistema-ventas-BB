const prisma = require("../../../lib/prisma");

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

function createUsuario(data) {
  return prisma.usuario.create({ data });
}

function findSessionUser(id) {
  return prisma.usuario.findUnique({
    where: { id },
    select: { id: true, nombre: true, username: true, rol: true, activo: true },
  });
}

module.exports = {
  createUsuario,
  findByEmail,
  findByUsername,
  findSessionUser,
};
