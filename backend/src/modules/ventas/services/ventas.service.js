const { createHash } = require("node:crypto");
const AppError = require("../../../shared/errors/app-error");
const logger = require("../../../shared/logger/logger");
const ventasRepository = require("../repositories/ventas.repository");
const { registrarEvento, importe } = require("../../auditoria/services/registro");

function referenciaVenta(venta) {
  const cliente = venta.clienteId ? `Cliente #${venta.clienteId}` : "Consumidor final";
  return `Venta #${venta.id} · ${cliente}${venta.cliente?.nombre ? ` (${venta.cliente.nombre})` : ""}`;
}

function pago(forma, monto) {
  return `${importe(monto)} (${forma.toLowerCase().replaceAll("_", " ")})`;
}

function resumenVenta(venta) {
  const unidades = venta.detalles.reduce((suma, item) => suma + item.cantidad, 0);
  return [
    referenciaVenta(venta),
    `${unidades} ${unidades === 1 ? "unidad" : "unidades"}`,
    `Total ${importe(venta.total)}`,
    venta.descuento > 0 && `Descuento ${importe(venta.descuento)}`,
    `Pagado ${importe(venta.montoPagado)}`,
  ].filter(Boolean).join(" · ");
}

const FORMAS_PAGO_VALIDAS = new Set([
  "EFECTIVO",
  "TRANSFERENCIA",
  "TARJETA",
  "CUENTA_CORRIENTE",
  "OTRO",
]);

function redondearMonto(valor) {
  return Math.round(Number(valor) * 100) / 100;
}

function normalizarFormaPago(formaPago) {
  const valor = String(formaPago || "EFECTIVO").trim().toUpperCase();

  if (!FORMAS_PAGO_VALIDAS.has(valor)) {
    throw new AppError("Forma de pago invalida");
  }

  return valor;
}

function calcularEstadoPago(total, montoPagado) {
  if (montoPagado >= total) {
    return "PAGADA";
  }

  if (montoPagado <= 0) {
    return "PENDIENTE";
  }

  if (montoPagado < total) {
    return "PARCIAL";
  }

  return "PAGADA";
}

function normalizarEntero(valor, fallback, { min = 1, max = 100 } = {}) {
  const numero = Number(valor);

  if (!Number.isInteger(numero)) return fallback;

  return Math.min(Math.max(numero, min), max);
}

function calcularPagoInicial(dto, total, formaPago) {
  const montoBase =
    dto.montoPagado == null
      ? formaPago === "CUENTA_CORRIENTE"
        ? 0
        : total
      : dto.montoPagado;

  if (!Number.isFinite(montoBase)) {
    throw new AppError("Monto pagado invalido");
  }

  const montoPagado = redondearMonto(montoBase);

  if (montoPagado < 0) {
    throw new AppError("El monto pagado no puede ser negativo");
  }

  if (formaPago === "CUENTA_CORRIENTE" && montoPagado > 0) {
    throw new AppError(
      "La forma cuenta corriente no puede registrar monto pagado",
    );
  }

  if (montoPagado > total) {
    throw new AppError("El monto pagado no puede superar el total");
  }

  if (total - montoPagado > 0 && !dto.clienteId) {
    throw new AppError(
      "Para dejar saldo pendiente tenes que seleccionar un cliente",
    );
  }

  return montoPagado;
}

function calcularPagoCorregido({ montoPagado }, total, formaPago, clienteId) {
  const montoBase = montoPagado == null ? 0 : montoPagado;

  if (!Number.isFinite(montoBase)) {
    throw new AppError("Monto pagado invalido");
  }

  const monto = redondearMonto(montoBase);

  if (monto < 0) {
    throw new AppError("El monto pagado no puede ser negativo");
  }

  if (formaPago === "CUENTA_CORRIENTE" && monto > 0) {
    throw new AppError(
      "La forma cuenta corriente no puede registrar monto pagado",
    );
  }

  if (monto > total) {
    throw new AppError("El monto pagado no puede superar el total");
  }

  if (total - monto > 0 && !clienteId) {
    throw new AppError(
      "Para dejar saldo pendiente tenes que seleccionar un cliente",
    );
  }

  return monto;
}

function agruparCantidadesPorVariante(items) {
  const cantidades = new Map();

  for (const item of items) {
    cantidades.set(
      item.varianteId,
      (cantidades.get(item.varianteId) || 0) + item.cantidad,
    );
  }

  return Array.from(cantidades.entries()).map(([varianteId, cantidad]) => ({
    varianteId,
    cantidad,
  }));
}

function conVersionEdicion(venta) {
  // Solo datos de la venta: cambios de catalogo o stock no invalidan el borrador.
  const { id, clienteId, fecha, subtotal, descuento, total, montoPagado,
    saldoPendiente, estadoPago, formaPago, observacionesPago } = venta;
  const versionEdicion = createHash("sha256").update(JSON.stringify({
    id, clienteId, fecha, subtotal, descuento, total, montoPagado,
    saldoPendiente, estadoPago, formaPago, observacionesPago,
    detalles: [...venta.detalles].sort((a, b) => a.id - b.id).map((detalle) => ({
      id: detalle.id,
      varianteId: detalle.varianteId,
      cantidad: detalle.cantidad,
      precioUnitario: detalle.precioUnitario,
      subtotal: detalle.subtotal,
      descuentoItem: detalle.descuentoItem,
    })),
    cobros: [...venta.cobros].sort((a, b) => a.id - b.id).map((cobro) => ({
      id: cobro.id,
      monto: cobro.monto,
      fecha: cobro.fecha,
      formaPago: cobro.formaPago,
      observaciones: cobro.observaciones,
    })),
  })).digest("hex");
  return { ...venta, versionEdicion };
}

function esIdValido(valor) {
  return Number.isInteger(valor) && valor > 0 && valor <= 2147483647;
}

function redondearImporte(valor) {
  return Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
}

function validarLineasVendedor(items) {
  if (items.some((i) => !esIdValido(Number(i.varianteId)) || !esIdValido(Number(i.cantidad)))) {
    throw new AppError("Revisá los productos y las cantidades de la venta.");
  }
  if (new Set(items.map((i) => Number(i.varianteId))).size !== items.length) {
    throw new AppError("Ingresá cada producto una sola vez con la cantidad total.");
  }
}

function protegerDescuento(venta) {
  if (venta.descuento > 0 || venta.detalles.some((item) => item.descuentoItem > 0)) {
    throw new AppError("Solo administración puede modificar o borrar una venta con descuento.", 403);
  }
}

async function validarEdicionVendedor(tx, venta, dto) {
  protegerDescuento(venta);
  if (dto.descuento !== venta.descuento) {
    throw new AppError("Solo administración puede cambiar el descuento.", 403);
  }
  validarLineasVendedor(dto.items);
  for (const item of dto.items) {
    const original = venta.detalles.find((d) => d.varianteId === item.varianteId);
    // Respetar el precio histórico de las líneas que no cambiaron de cantidad.
    let precio = original?.precioUnitario;
    if (!original || original.cantidad !== item.cantidad) {
      const [nivel] = await ventasRepository.findPreciosDisponibles(tx, item.varianteId, item.cantidad);
      if (!nivel) throw new AppError("No hay precio de lista para esa cantidad.");
      precio = redondearImporte(nivel.precio);
    }
    if (item.precioUnitario !== precio) {
      throw new AppError("No podés cambiar el precio. Volvé a abrir la venta para revisar la lista vigente.", 403);
    }
  }
}

function esMontoValido(valor) {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0 &&
    Number.isSafeInteger(Math.round(valor * 100));
}

async function actualizarVenta(id, dto, autorId) {
  const ventaId = Number(id);
  if (!esIdValido(ventaId)) throw new AppError("ID de venta invalido");
  if (!Array.isArray(dto.items) || dto.items.length === 0) {
    throw new AppError("La venta debe incluir al menos un producto");
  }
  if (typeof dto.version !== "string" || !dto.version) {
    throw new AppError("Volve a abrir la venta antes de editarla", 409);
  }
  if (!esMontoValido(dto.descuento)) throw new AppError("Descuento invalido");

  for (const item of dto.items) {
    if (!item || !esIdValido(item.varianteId) || !esIdValido(item.cantidad) ||
        (item.detalleId != null && !esIdValido(item.detalleId))) {
      throw new AppError("Cada producto debe tener una cantidad entera mayor a 0");
    }
    if (!esMontoValido(item.precioUnitario)) {
      throw new AppError("El precio unitario debe ser un numero mayor o igual a 0");
    }
  }

  try {
    const resultado = await ventasRepository.transaction(async (tx) => {
      await ventasRepository.lockVenta(tx, ventaId);
      const venta = await ventasRepository.findVentaByIdInTransaction(tx, ventaId, autorId);
      if (!venta) throw new AppError("Venta no encontrada", 404);
      if (dto.version !== conVersionEdicion(venta).versionEdicion) {
        throw new AppError("La venta cambio mientras la editabas. Volve a abrirla para ver los datos actuales", 409);
      }
      if (autorId != null) await validarEdicionVendedor(tx, venta, dto);

      const detallesOriginales = new Map(venta.detalles.map((item) => [item.id, item]));
      const idsConservados = new Set();
      const items = dto.items.map((item) => {
        if (item.detalleId != null) {
          const original = detallesOriginales.get(item.detalleId);
          if (!original || original.varianteId !== item.varianteId || idsConservados.has(item.detalleId)) {
            throw new AppError("El detalle no corresponde a la venta o esta repetido");
          }
          idsConservados.add(item.detalleId);
        }
        const subtotal = redondearMonto(item.precioUnitario * item.cantidad);
        if (!esMontoValido(subtotal)) throw new AppError("Importe de producto invalido");
        return { ...item, subtotal };
      });
      const subtotal = redondearMonto(items.reduce((suma, item) => suma + item.subtotal, 0));
      if (!esMontoValido(subtotal)) throw new AppError("Subtotal invalido");
      const descuento = redondearMonto(dto.descuento);
      if (descuento > subtotal) throw new AppError("El descuento no puede ser mayor al subtotal");
      const total = redondearMonto(subtotal - descuento);
      const saldoPendiente = redondearMonto(total - venta.montoPagado);
      if (saldoPendiente < 0) {
        throw new AppError("El nuevo total es menor que lo ya cobrado. Revisa los pagos registrados antes de reducir la venta");
      }
      if (saldoPendiente > 0 && !venta.clienteId) {
        throw new AppError("La venta no tiene cliente asociado y no puede quedar con saldo pendiente");
      }

      const cantidadesAnteriores = new Map(agruparCantidadesPorVariante(venta.detalles)
        .map(({ varianteId, cantidad }) => [varianteId, cantidad]));
      const cantidadesNuevas = new Map(agruparCantidadesPorVariante(items)
        .map(({ varianteId, cantidad }) => [varianteId, cantidad]));
      const variantes = [...new Set([...cantidadesAnteriores.keys(), ...cantidadesNuevas.keys()])]
        .sort((a, b) => a - b);

      const cambios = [referenciaVenta(venta), `Total ${importe(venta.total)} → ${importe(total)}`];
      if (descuento !== venta.descuento) {
        cambios.push(`Descuento ${importe(venta.descuento)} → ${importe(descuento)}`);
      }
      for (const varianteId of variantes) {
        const anterior = cantidadesAnteriores.get(varianteId) || 0;
        const cantidad = cantidadesNuevas.get(varianteId) || 0;
        if (cantidad > 2147483647) throw new AppError("Cantidad de producto invalida");
        const variante = await ventasRepository.findVarianteForEdit(tx, varianteId);
        if (!variante) throw new AppError("Variante no encontrada");
        if (cantidad > anterior && (!variante.activo || !variante.producto?.activo)) {
          throw new AppError(`El producto ${variante.nombre} ya no esta activo`);
        }
        const delta = anterior - cantidad;
        if (delta === 0) continue;
        cambios.push(`Variante #${varianteId} (${variante.nombre}) × ${anterior} → ${cantidad}`);
        const actualizado = await ventasRepository.adjustStockForEdit(tx, varianteId, delta);
        if (actualizado.count !== 1) {
          throw new AppError(`Stock insuficiente para ${variante.nombre}`);
        }
      }

      await ventasRepository.deleteVentaDetallesExcept(tx, ventaId, [...idsConservados]);
      for (const item of items) {
        const data = {
          varianteId: item.varianteId,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          subtotal: item.subtotal,
        };
        if (item.detalleId != null) {
          const anterior = detallesOriginales.get(item.detalleId).precioUnitario;
          if (anterior !== item.precioUnitario) {
            cambios.push(`Precio de variante #${item.varianteId} ${importe(anterior)} → ${importe(item.precioUnitario)}`);
          }
          await ventasRepository.updateVentaDetalle(tx, item.detalleId, data);
        } else {
          await ventasRepository.createVentaDetalle(tx, { ...data, ventaId });
        }
      }

      // Los cobros (incluidas sus fechas) se conservan: solo cambia la deuda.
      const actualizada = await ventasRepository.updateVenta(tx, ventaId, {
        subtotal, descuento, total, saldoPendiente,
        estadoPago: calcularEstadoPago(total, venta.montoPagado),
      });
      await registrarEvento(tx, "Ventas", "Venta modificada", cambios.join(" · "));
      return actualizada;
    }, { timeout: 30000 });

    logger.info(`Venta ${ventaId} editada correctamente`);
    return conVersionEdicion(resultado);
  } catch (error) {
    if (error.code === "P2034" || error.code === "40P01") {
      throw new AppError("La venta o el stock cambiaron durante el guardado. Volve a abrir la venta e intenta nuevamente", 409);
    }
    throw error;
  }
}

async function crearVenta(dto, usuarioId = null, rol) {
  logger.info(
    `Se inicia la creacion de venta para cliente ${dto.clienteId || "consumidor final"} con ${dto.items.length} items`,
  );

  if (!Array.isArray(dto.items) || dto.items.length === 0) {
    logger.warn("Creacion de venta rechazada: no se recibieron items");
    throw new AppError("La venta debe incluir items");
  }

  if (rol === "vendedor") {
    if (dto.descuento !== 0 || Number(dto.aumentoPorcentaje ?? 0) !== 0 ||
        dto.items.some((i) => i.precioEditado != null)) {
      throw new AppError("Solo administración puede aplicar descuentos o cambiar precios.", 403);
    }
    if (dto.clienteId != null && !esIdValido(dto.clienteId)) throw new AppError("Cliente inválido");
    validarLineasVendedor(dto.items);
  }

  if (!Number.isFinite(dto.descuento) || dto.descuento < 0) {
    logger.warn("Creacion de venta rechazada: descuento invalido", {
      descuento: dto.descuento,
    });
    throw new AppError("El descuento no puede ser negativo");
  }

  const porcentajeRecibido = dto.aumentoPorcentaje === undefined ? 0 : dto.aumentoPorcentaje;
  if (!["number", "string"].includes(typeof porcentajeRecibido) ||
      String(porcentajeRecibido).trim() === "" ||
      !Number.isFinite(Number(porcentajeRecibido)) || Number(porcentajeRecibido) < 0) {
    throw new AppError("El aumento debe ser un porcentaje mayor o igual a 0");
  }
  const aumentoPorcentaje = Number(porcentajeRecibido);
  const items = dto.items.map((item) => {
    if (item.precioEditado == null) return item;
    if (!["number", "string"].includes(typeof item.precioEditado) ||
        String(item.precioEditado).trim() === "" || !esMontoValido(Number(item.precioEditado))) {
      throw new AppError("El precio editado debe ser un numero mayor o igual a 0");
    }
    return { ...item, precioEditado: Number(item.precioEditado) };
  });

  const ventaFinal = await ventasRepository.transaction(
    async (tx) => {
      // Tomar primero la cuenta, igual que al eliminarla. La marca se revierte
      // si la venta falla y se conserva aunque luego se borre la venta.
      if (usuarioId != null) await ventasRepository.marcarPrimeraVenta(tx, usuarioId);
      // Los cobros generales bloquean primero al cliente y luego sus ventas.
      // El alta debe esperar ese bloqueo para no aparecer a mitad de un cobro.
      if (dto.clienteId) {
        if (rol === "vendedor") {
          const asignacion = await ventasRepository.lockAsignacion(tx, usuarioId, dto.clienteId);
          if (!asignacion.length) throw new AppError("El cliente no está asignado a tu cuenta.", 403);
        }
        await ventasRepository.lockCliente(tx, dto.clienteId);
      }
      let subtotal = 0;

      const nuevaVenta = await ventasRepository.createVenta(tx, {
        clienteId: dto.clienteId,
        usuarioId,
        subtotal: 0,
        descuento: dto.descuento,
        total: 0,
      });

      for (const item of items) {
        const varianteId = Number(item.varianteId);
        const cantidad = Number(item.cantidad);

        if (!varianteId || !cantidad) {
          logger.warn("Creacion de venta rechazada: item incompleto", {
            varianteId: item.varianteId,
            cantidad: item.cantidad,
          });
          throw new AppError("Hay items incompletos");
        }

        if (cantidad <= 0) {
          logger.warn(
            `Creacion de venta rechazada: cantidad invalida ${cantidad} para variante ${varianteId}`,
          );
          throw new AppError("La cantidad debe ser mayor a 0");
        }

        const variante = await ventasRepository.findVariante(tx, varianteId);

        if (!variante) {
          logger.warn(`Creacion de venta rechazada: variante ${varianteId} no encontrada`);
          throw new AppError("Variante no encontrada");
        }

        if (variante.stock < cantidad) {
          logger.warn(
            `Creacion de venta rechazada: stock insuficiente para variante ${varianteId}`,
            { stockDisponible: variante.stock, cantidadSolicitada: cantidad },
          );
          throw new AppError(`Stock insuficiente para ${variante.nombre}`);
        }

        const preciosDisponibles =
          await ventasRepository.findPreciosDisponibles(
            tx,
            varianteId,
            cantidad,
          );

        if (preciosDisponibles.length === 0) {
          logger.warn(
            `Creacion de venta rechazada: no hay precio configurado para variante ${varianteId}`,
          );
          throw new AppError(`No hay precio configurado para ${variante.nombre}`);
        }

        const precioEditado = item.precioEditado;
        const usarPrecioEditado = precioEditado != null;

        if (usarPrecioEditado) {
          logger.info(
            `Variante ${varianteId}: precio editado $${precioEditado} (precio de lista: $${preciosDisponibles[0].precio})`,
          );
        }

        const precioBase = usarPrecioEditado ? precioEditado : preciosDisponibles[0].precio;
        if (!esMontoValido(precioBase)) throw new AppError("Precio de producto invalido");
        // Se guarda el precio de cada unidad con aumento, sin recargo adicional al total.
        const precioUnitario = redondearImporte(precioBase * (1 + aumentoPorcentaje / 100));
        const subtotalItem = redondearImporte(precioUnitario * cantidad);
        if (!esMontoValido(precioUnitario) || !esMontoValido(subtotalItem)) {
          throw new AppError("El aumento genera un importe de producto invalido");
        }

        subtotal = redondearImporte(subtotal + subtotalItem);
        if (!esMontoValido(subtotal)) throw new AppError("Subtotal invalido");

        await ventasRepository.createVentaDetalle(tx, {
          ventaId: nuevaVenta.id,
          varianteId,
          cantidad,
          precioUnitario,
          subtotal: subtotalItem,
        });

        const stockActualizado = await ventasRepository.adjustStockForEdit(tx, varianteId, -cantidad);
        if (stockActualizado.count !== 1) {
          throw new AppError(`Stock insuficiente para ${variante.nombre}`);
        }
      }

      if (dto.descuento > subtotal) {
        logger.warn("Creacion de venta rechazada: descuento mayor al subtotal", {
          descuento: dto.descuento,
          subtotal,
        });
        throw new AppError("El descuento no puede ser mayor al subtotal");
      }

      const total = redondearImporte(subtotal - dto.descuento);
      const formaPago = normalizarFormaPago(dto.formaPago || "CUENTA_CORRIENTE");
      const montoPagado = calcularPagoInicial(dto, total, formaPago);
      const saldoPendiente = redondearMonto(total - montoPagado);
      const estadoPago = calcularEstadoPago(total, montoPagado);

      await ventasRepository.updateVenta(tx, nuevaVenta.id, {
        subtotal,
        total,
        formaPago,
        montoPagado,
        saldoPendiente,
        estadoPago,
        observacionesPago: dto.observacionesPago || null,
      });

      if (dto.clienteId && montoPagado > 0) {
        await ventasRepository.createCobro(tx, {
          clienteId: dto.clienteId,
          ventaId: nuevaVenta.id,
          monto: montoPagado,
          formaPago,
          observaciones: dto.observacionesPago || null,
        });
      }

      const venta = await ventasRepository.findVentaByIdInTransaction(tx, nuevaVenta.id);
      const detalle = [
        resumenVenta(venta),
        formaPago.toLowerCase().replaceAll("_", " "),
        aumentoPorcentaje > 0 && `Aumento del ${aumentoPorcentaje}%`,
        items.some((item) => item.precioEditado != null) && "Precio editado",
      ].filter(Boolean).join(" · ");
      await registrarEvento(tx, "Ventas", "Venta creada", detalle);
      return venta;
    },
    { timeout: 600000 },
  );

  logger.info(
    `Venta creada correctamente con id ${ventaFinal.id} y total ${ventaFinal.total}`,
  );

  return ventaFinal;
}

async function listarVentas(autorId) {
  logger.info("Se inicia el listado de ventas");

  const ventas = await ventasRepository.findVentas(autorId);

  logger.info(`Listado de ventas finalizado con ${ventas.length} registros`);

  return ventas;
}

function listarVendedores() {
  return ventasRepository.findVendedores();
}

function filtroAutor(autor) {
  if (autor == null || autor === "") return {};
  if (autor === "sin-autor") return { usuarioId: null };
  if (autor === "vendedor" || autor === "admin") return { usuario: { rol: autor } };

  if (typeof autor !== "string" || !/^[1-9]\d*$/.test(autor) || !esIdValido(Number(autor))) {
    throw new AppError("El filtro de autor de la venta es inválido");
  }
  return { usuarioId: Number(autor) };
}

function crearFiltroVentas(dto, usuarioId) {
  const where = usuarioId == null ? filtroAutor(dto.autor) : { usuarioId };

  if (dto.desde || dto.hasta) {
    where.fecha = {};

    if (dto.desde) {
      where.fecha.gte = new Date(`${dto.desde}T00:00:00.000-03:00`);
    }

    if (dto.hasta) {
      where.fecha.lte = new Date(`${dto.hasta}T23:59:59.999-03:00`);
    }
  }

  if (dto.cliente) {
    where.cliente = {
      ...(usuarioId != null && { vendedores: { some: { usuarioId } } }),
      nombre: {
        contains: dto.cliente,
        mode: "insensitive",
      },
    };
  }

  return where;
}

function usaPaginacionHistorial(dto = {}) {
  return dto.page != null || dto.limit != null;
}

function mapHistorialVenta(venta) {
  const sinAsignacion = venta.cliente?.vendedores?.length === 0;
  return {
    id: venta.id,
    fecha: venta.fecha,
    usuario: venta.usuario,
    cliente: sinAsignacion ? "Cliente sin asignación" : venta.cliente?.nombre ?? "Consumidor Final",
    ...(sinAsignacion && { sinDetalle: true }),
    subtotal: venta.subtotal,
    descuento: venta.descuento,
    total: venta.total,
    formaPago: venta.formaPago,
    montoPagado: venta.montoPagado,
    saldoPendiente: venta.saldoPendiente,
    estadoPago: venta.estadoPago,
    cantidadItems: venta.detalles.length,
    unidadesTotales: venta.detalles.reduce(
      (acc, item) => acc + item.cantidad,
      0,
    ),
  };
}

async function obtenerHistorial(dto, autorId) {
  logger.info("Se inicia la consulta de historial de ventas", {
    desde: dto.desde || null,
    hasta: dto.hasta || null,
    cliente: dto.cliente || null,
  });

  const where = crearFiltroVentas(dto, autorId);

  if (usaPaginacionHistorial(dto)) {
    const page = normalizarEntero(dto.page, 1, { min: 1, max: 100000 });
    const limit = normalizarEntero(dto.limit, 10, { min: 1, max: 100 });
    const { ventas, page: paginaActual, total, totalPages, totalVendido } =
      await ventasRepository.findVentasHistorialPage({ where, page, limit, autorId });
    const historial = ventas.map(mapHistorialVenta);

    logger.info(
      `Historial de ventas finalizado con ${historial.length} de ${total} registros`,
    );

    return {
      items: historial,
      page: paginaActual,
      limit,
      total,
      totalPages,
      totalVendido: redondearMonto(totalVendido),
    };
  }

  const ventas = await ventasRepository.findVentasHistorial(where, autorId);

  const historial = ventas.map(mapHistorialVenta);

  logger.info(`Historial de ventas finalizado con ${historial.length} registros`);

  return historial;
}

async function obtenerVentaPorId(id, autorId) {
  logger.info(`Se inicia la busqueda de venta ${id}`);

  const ventaId = Number(id);
  if (!esIdValido(ventaId)) throw new AppError("ID de venta invalido");

  const venta = await ventasRepository.findVentaById(ventaId, autorId);

  if (!venta) {
    logger.warn(`Busqueda de venta sin resultados para id ${id}`);
    throw new AppError("Venta no encontrada", 404);
  }

  logger.info(`Venta ${id} encontrada correctamente`);

  return conVersionEdicion(venta);
}

async function actualizarPagoVenta(id, dto, autorId) {
  const ventaId = Number(id);

  logger.info(`Se inicia la actualizacion de pago de venta ${id}`);

  if (Number.isNaN(ventaId)) {
    logger.warn(`Actualizacion de pago rechazada: id invalido ${id}`);
    throw new AppError("ID de venta invalido");
  }

  const ventaActualizada = await ventasRepository.transaction(async (tx) => {
    await ventasRepository.lockVenta(tx, ventaId);
    const venta = await ventasRepository.findVentaByIdInTransaction(tx, ventaId, autorId);

    if (!venta) {
      throw new AppError("Venta no encontrada", 404);
    }

    const formaPago = normalizarFormaPago(dto.formaPago || venta.formaPago);
    const montoPagado = calcularPagoCorregido(
      {
        montoPagado:
          dto.montoPagado == null ? venta.montoPagado : dto.montoPagado,
      },
      venta.total,
      formaPago,
      venta.clienteId,
    );
    const saldoPendiente = redondearMonto(venta.total - montoPagado);
    const estadoPago = calcularEstadoPago(venta.total, montoPagado);
    const observacionesPago = dto.observacionesPago || null;

    await ventasRepository.deleteCobrosByVentaId(tx, venta.id);

    if (venta.clienteId && montoPagado > 0) {
      await ventasRepository.createCobro(tx, {
        clienteId: venta.clienteId,
        ventaId: venta.id,
        monto: montoPagado,
        formaPago,
        observaciones: observacionesPago || "Pago ajustado desde historial",
      });
    }

    const detalle = `${referenciaVenta(venta)} · ${pago(venta.formaPago, venta.montoPagado)} → ${pago(formaPago, montoPagado)}`;
    const actualizada = await ventasRepository.updateVenta(tx, venta.id, {
      formaPago,
      montoPagado,
      saldoPendiente,
      estadoPago,
      observacionesPago,
    });
    await registrarEvento(tx, "Ventas", "Pago corregido", detalle);
    return actualizada;
  }, { timeout: 30000 });

  logger.info(`Pago de venta ${ventaId} actualizado correctamente`);

  return conVersionEdicion(ventaActualizada);
}

async function eliminarVenta(id, autorId) {
  const ventaId = Number(id);

  logger.info(`Se inicia la eliminacion de venta ${id}`);

  if (Number.isNaN(ventaId)) {
    logger.warn(`Eliminacion de venta rechazada: id invalido ${id}`);
    throw new AppError("ID de venta invalido");
  }

  const resultado = await ventasRepository.transaction(async (tx) => {
    await ventasRepository.lockVenta(tx, ventaId);
    const venta = await ventasRepository.findVentaWithDetalles(tx, ventaId, autorId);

    if (!venta) {
      return null;
    }
    if (autorId != null) protegerDescuento(venta);

    await ventasRepository.updateStockVariantesByDeltas(
      tx,
      agruparCantidadesPorVariante(venta.detalles),
    );

    await ventasRepository.deleteCobrosByVentaId(tx, venta.id);
    await ventasRepository.deleteVentaDetalles(tx, venta.id);
    await ventasRepository.deleteVenta(tx, venta.id);

    await registrarEvento(tx, "Ventas", "Venta eliminada", resumenVenta(venta));
    return venta.id;
  }, { timeout: 30000 });

  if (resultado === null) {
    logger.warn(`Eliminacion de venta rechazada: venta ${ventaId} no encontrada`);
    throw new AppError("Venta no encontrada", 404);
  }

  logger.info(`Venta ${ventaId} eliminada correctamente`);

  return { ok: true };
}

module.exports = {
  actualizarVenta,
  actualizarPagoVenta,
  crearFiltroVentas,
  crearVenta,
  eliminarVenta,
  listarVendedores,
  listarVentas,
  obtenerHistorial,
  obtenerVentaPorId,
};
