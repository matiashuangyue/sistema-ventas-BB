const { AsyncLocalStorage } = require("node:async_hooks");
const prisma = require("../../../lib/prisma");
const AppError = require("../../../shared/errors/app-error");
const logger = require("../../../shared/logger/logger");

// El autor de una corrección puede ser distinto del vendedor de la venta.
// El contexto queda limitado al trabajo asíncrono de esta solicitud.
const autores = new AsyncLocalStorage();
function conAutor(usuario, operacion) {
  return autores.run(usuario, operacion);
}

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
function importe(valor) {
  return pesos.format(valor);
}

async function registrarEvento(tx, modulo, accion, detalle, autor = autores.getStore()) {
  // Las cargas iniciales y los scripts sin sesión no representan actividad de un usuario.
  if (!autor) return;

  const { id: usuarioId, nombre, username, rol } = autor;
  try {
    await (tx ?? prisma).auditoria.create({
      data: { usuarioId, nombre, username, rol, modulo, accion, detalle },
    });
  } catch (error) {
    // Evitar que un error de Prisma exponga el registro en la respuesta al operador.
    logger.error("No se pudo guardar la auditoría", { modulo, accion, codigo: error.code });
    throw new AppError("No se pudo registrar la operación. Intentá de nuevo.", 500);
  }
}

// Para escrituras individuales. Las operaciones que ya tienen una transacción
// llaman a registrarEvento directamente con su propio cliente.
function conAuditoria(modulo, accion, operacion, describir) {
  return prisma.$transaction(async (tx) => {
    const resultado = await operacion(tx);
    await registrarEvento(tx, modulo, accion, describir(resultado));
    return resultado;
  });
}

module.exports = { conAutor, registrarEvento, conAuditoria, importe };
