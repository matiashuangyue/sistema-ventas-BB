const AppError = require("../../../shared/errors/app-error");
const { buscarEventos } = require("../repositories/auditoria.repository");

const modulos = [
  "Accesos", "Clientes", "Cobranzas", "Compras", "Copias de seguridad",
  "Precios", "Productos", "Usuarios", "Ventas",
];

function texto(valor = "") {
  if (typeof valor !== "string" || valor.length > 100 || valor.includes("\0")) {
    throw new AppError("Cada filtro admite un texto de hasta 100 caracteres.");
  }
  return valor.trim();
}

function pagina(valor, maximo) {
  if (typeof valor !== "string" || !/^[1-9]\d*$/.test(valor) || Number(valor) > maximo) {
    throw new AppError("La página o la cantidad de registros es inválida.");
  }
  return Number(valor);
}

function fechaArgentina(valor) {
  if (valor === undefined || valor === "") return null;
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor) && !valor.startsWith("0000")) {
    const fecha = new Date(`${valor}T00:00:00-03:00`);
    if (Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor) return fecha;
  }
  throw new AppError("Ingresá una fecha válida en formato AAAA-MM-DD.");
}

function contiene(valor) {
  // Prisma usa ILIKE en PostgreSQL. Buscar literalmente los comodines escritos.
  return { contains: valor.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" };
}

async function listarEventos(query = {}) {
  const page = pagina(query.page ?? "1", 100000);
  const limit = pagina(query.limit ?? "25", 100);
  const usuario = texto(query.usuario);
  const buscar = texto(query.buscar);
  const modulo = texto(query.modulo);
  const desde = fechaArgentina(query.desde);
  const hasta = fechaArgentina(query.hasta);
  if (desde && hasta && desde > hasta) throw new AppError("Revisá el rango de fechas.");
  if (modulo && !modulos.includes(modulo)) throw new AppError("Módulo de auditoría inválido.");

  const where = {};
  if (modulo) where.modulo = modulo;
  if (desde || hasta) {
    where.fecha = {};
    if (desde) where.fecha.gte = desde;
    if (hasta) where.fecha.lt = new Date(hasta.getTime() + 86400000);
  }
  if (usuario) where.OR = [{ username: contiene(usuario) }, { nombre: contiene(usuario) }];
  if (buscar) where.AND = [{ OR: [{ accion: contiene(buscar) }, { detalle: contiene(buscar) }] }];

  const resultado = await buscarEventos(where, page, limit);
  return { ...resultado, modulos };
}

module.exports = { listarEventos };
