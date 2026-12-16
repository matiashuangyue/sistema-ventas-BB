const logger = require("../../../shared/logger/logger");
const { crearFiltroVentas } = require("../../ventas/services/ventas.service");
const reportesRepository = require("../repositories/reportes.repository");

function resumenVentas(cantidad, total) {
  return { cantidad, total, promedio: cantidad > 0 ? total / cantidad : 0 };
}

async function obtenerDashboard(dto) {
  const where = crearFiltroVentas(dto);
  const datos = await reportesRepository.obtenerDatosReporte(where);
  const usuarios = new Map(datos.usuarios.map((usuario) => [usuario.id, usuario]));
  const clientes = new Map(datos.clientes.map((cliente) => [cliente.id, cliente.nombre]));
  const variantes = new Map(datos.variantes.map((variante) => [variante.id, variante]));

  let cantidad = 0;
  let totalCentavos = 0;
  const porAutor = datos.porAutor.map((grupo) => {
    const centavos = Math.round(grupo._sum.total * 100);
    cantidad += grupo._count.id;
    totalCentavos += centavos;
    return {
      usuario: usuarios.get(grupo.usuarioId) ?? null,
      ...resumenVentas(grupo._count.id, centavos / 100),
    };
  });

  const rankingClientes = datos.porCliente.map((grupo) => ({
    nombre: clientes.get(grupo.clienteId) || "Consumidor Final",
    total: grupo._sum.total,
  }));

  const topProductos = datos.porVariante.map((grupo) => {
    const variante = variantes.get(grupo.varianteId);
    return {
      nombre: `${variante.producto.nombre} ${variante.nombre}`,
      cantidad: grupo._sum.cantidad,
      total: grupo._sum.subtotal,
    };
  });

  const resumen = resumenVentas(cantidad, totalCentavos / 100);
  logger.info("Dashboard de reportes generado correctamente", {
    ventas: cantidad,
    total: resumen.total,
    clientesEnRanking: rankingClientes.length,
    productosEnRanking: topProductos.length,
  });

  return { resumen, porAutor, rankingClientes, topProductos };
}

module.exports = { obtenerDashboard };
