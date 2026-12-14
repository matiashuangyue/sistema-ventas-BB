const express = require("express");

const handleControllerError = require("../../../shared/http/handle-controller-error");
const ActualizarPagoVentaDto = require("../models/dtos/actualizar-pago-venta.dto");
const ActualizarVentaDto = require("../models/dtos/actualizar-venta.dto");
const CrearVentaDto = require("../models/dtos/crear-venta.dto");
const HistorialVentasFiltroDto = require("../models/dtos/historial-ventas-filtro.dto");
const ventasService = require("../services/ventas.service");

const router = express.Router();

function usuarioIdDelVendedor(user) {
  return user.rol === "vendedor" ? user.id : undefined;
}

router.post("/", async (req, res) => {
  try {
    const dto = CrearVentaDto.from(req.body);
    const venta = await ventasService.crearVenta(dto, req.user.id);
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error creando venta", 400, {
      exposeOriginalMessage: true,
    });
  }
});

router.get("/", async (req, res) => {
  try {
    const ventas = await ventasService.listarVentas(usuarioIdDelVendedor(req.user));
    res.json(ventas);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo ventas");
  }
});

router.get("/historial", async (req, res) => {
  try {
    const dto = HistorialVentasFiltroDto.from(req.query);
    const historial = await ventasService.obtenerHistorial(dto, usuarioIdDelVendedor(req.user));
    res.json(historial);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo historial de ventas");
  }
});

router.get("/:id", async (req, res) => {
  try {
    const venta = await ventasService.obtenerVentaPorId(req.params.id, usuarioIdDelVendedor(req.user));
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo detalle de venta");
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const venta = await ventasService.actualizarVenta(
      req.params.id,
      ActualizarVentaDto.from(req.body),
    );
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error actualizando venta", 400);
  }
});

router.patch("/:id/pago", async (req, res) => {
  try {
    const dto = ActualizarPagoVentaDto.from(req.body);
    const venta = await ventasService.actualizarPagoVenta(req.params.id, dto);
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error actualizando pago de venta", 400, {
      exposeOriginalMessage: true,
    });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const resultado = await ventasService.eliminarVenta(req.params.id);
    res.json(resultado);
  } catch (error) {
    handleControllerError(res, error, "Error eliminando venta");
  }
});

module.exports = router;
