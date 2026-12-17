const { Prisma } = require("@prisma/client");
const prisma = require("../../../lib/prisma");
const AppError = require("../../../shared/errors/app-error");
const { cuentaAuditoria, esTitular } = require("../../auditoria/acceso");
const { registrarEvento } = require("../../auditoria/services/registro");
const tablas = require("../tablas");

const nombresSQL = Prisma.join(tablas.map((tabla) => Prisma.raw(`"${tabla}"`)));
const timeout = 120_000;
const TAMANO_LOTE = 2000;

function leerDatos(limite) {
  return prisma.$transaction(async (tx) => {
    const datos = {};
    let bytes = 0;
    for (const tabla of tablas) {
      const modelo = tabla[0].toLowerCase() + tabla.slice(1);
      const orderBy = tabla === "ClienteVendedor" ? [{ usuarioId: "asc" }, { clienteId: "asc" }] : { id: "asc" };
      const filas = [];
      // Detener la lectura de bases grandes antes de cargarlas completas en memoria.
      while (true) {
        const lote = await tx[modelo].findMany({ orderBy, skip: filas.length, take: TAMANO_LOTE });
        bytes += Buffer.byteLength(JSON.stringify(lote)) - 1;
        if (bytes > limite) {
          throw new AppError("Los datos superan el límite de 50 MB para una copia manual.", 413);
        }
        filas.push(...lote);
        if (lote.length < TAMANO_LOTE) break;
      }
      datos[tabla] = filas;
    }
    return datos;
  }, { timeout, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function insertar(tx, tabla, filas) {
  const nombre = Prisma.raw(`"${tabla}"`);
  // PostgreSQL convierte cada lote al tipo de la tabla, incluidos timestamps y permisos JSON.
  for (let i = 0; i < filas.length; i += TAMANO_LOTE) {
    const lote = JSON.stringify(filas.slice(i, i + TAMANO_LOTE));
    await tx.$executeRaw`INSERT INTO ${nombre}
      SELECT * FROM json_populate_recordset(NULL::${nombre}, ${lote}::json)`;
  }

  if (!filas.length || tabla === "ClienteVendedor") return;
  // No reutilizar IDs más recientes que la copia. RESTART se revierte junto con los datos.
  const secuencia = Prisma.raw(`"${tabla}_id_seq"`);
  const [estado] = await tx.$queryRaw`SELECT last_value::int AS ultimo, is_called FROM ${secuencia}`;
  const maximo = filas.reduce((max, fila) => Math.max(max, fila.id), 0);
  if (Number.isInteger(maximo) && maximo >= estado.ultimo + Number(estado.is_called)) {
    await tx.$executeRaw`ALTER SEQUENCE ${secuencia} RESTART WITH ${Prisma.raw(String(maximo + 1))}`;
  }
}

async function protegerCuentaAuditoria(tx, admin, usuarios) {
  if (esTitular(admin)) return;
  // Otra cuenta no puede usar una copia antigua para cambiar las credenciales
  // del titular mientras el historial privado permanece en la base.
  const titular = await tx.usuario.findUnique({
    where: cuentaAuditoria,
    select: { id: true, password: true, activo: true },
  });
  if (!titular) return;
  const copia = usuarios.find(esTitular);
  if (copia?.id !== titular.id || copia.activo !== titular.activo || copia.password !== titular.password) {
    throw new AppError("Solo la cuenta administrador puede restaurar una copia que cambie su acceso.", 403);
  }
}

function reemplazarDatos(datos, sesion) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
    await tx.$executeRaw`LOCK TABLE ${nombresSQL} IN ACCESS EXCLUSIVE MODE`;

    // La sesión pudo vencer durante la subida o por otra restauración simultánea.
    const admin = await tx.usuario.findUnique({
      where: { id: sesion.id, activo: true, rol: "admin", versionSesion: sesion.versionSesion },
      select: { id: true, nombre: true, username: true, rol: true },
    });
    if (!admin) throw new AppError("La sesión ya no es válida. Volvé a iniciar sesión.", 401);
    await protegerCuentaAuditoria(tx, admin, datos.Usuario);

    const { _max } = await tx.usuario.aggregate({ _max: { versionSesion: true } });
    const ultimaVersion = datos.Usuario.reduce((max, u) => Math.max(max, u.versionSesion), _max.versionSesion);
    // Reservar un rango nuevo evita reactivar tokens de cuentas eliminadas que
    // cambiaron de contraseña (+1 por cambio) después de la copia.
    const versionSesion = ultimaVersion + 65536;
    const usuarios = datos.Usuario.map((usuario) => ({ ...usuario, versionSesion }));

    await tx.$executeRaw`TRUNCATE TABLE ${nombresSQL}`;
    for (const tabla of tablas) {
      await insertar(tx, tabla, tabla === "Usuario" ? usuarios : datos[tabla]);
    }
    await registrarEvento(tx, "Copias de seguridad", "Copia restaurada",
      `${usuarios.length} cuentas · ${datos.Cliente.length} clientes · ${datos.Venta.length} ventas`, admin);
  }, { timeout });
}

module.exports = { leerDatos, reemplazarDatos };
