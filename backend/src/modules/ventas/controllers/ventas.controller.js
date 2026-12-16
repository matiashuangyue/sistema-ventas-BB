const express = require("express");

const { requierePermiso, soloAdmin } = require("../../../middlewares/access.middleware");
const handleControllerError = require("../../../shared/http/handle-controller-error");
const ActualizarPagoVentaDto = require("../models/dtos/actualizar-pago-venta.dto");
const ActualizarVentaDto = require("../models/dtos/actualizar-venta.dto");
const CrearVentaDto = require("../models/dtos/crear-venta.dto");
const HistorialVentasFiltroDto = require("../models/dtos/historial-ventas-filtro.dto");
const ventasService = require("../services/ventas.service");

const router = express.Router();

function limitarAlAutor(usuario) {
  return usuario.rol === "admin" ? undefined : usuario.id;
}

router.post("/", async (req, res) => {
  try {
    const dto = CrearVentaDto.from(req.body);
    const venta = await ventasService.crearVenta(dto, req.user.id, req.user.rol);
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error creando venta", 400, {
      exposeOriginalMessage: true,
    });
  }
});

router.get("/", async (req, res) => {
  try {
    const ventas = await ventasService.listarVentas(limitarAlAutor(req.user));
    res.json(ventas);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo ventas");
  }
});

router.get("/historial", async (req, res) => {
  try {
    const dto = HistorialVentasFiltroDto.from(req.query);
    const historial = await ventasService.obtenerHistorial(dto, limitarAlAutor(req.user));
    res.json(historial);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo historial de ventas");
  }
});

router.get("/autores", soloAdmin, async (req, res) => {
  try {
    const vendedores = await ventasService.listarVendedores();
    res.json(vendedores);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo vendedores");
  }
});

router.get("/:id", async (req, res) => {
  try {
    const venta = await ventasService.obtenerVentaPorId(req.params.id, limitarAlAutor(req.user));
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo detalle de venta");
  }
});

router.patch("/:id", requierePermiso("modificarVentas"), async (req, res) => {
  try {
    const venta = await ventasService.actualizarVenta(
      req.params.id,
      ActualizarVentaDto.from(req.body),
      limitarAlAutor(req.user),
    );
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error actualizando venta", 400);
  }
});

router.patch("/:id/pago", requierePermiso("modificarVentas"), async (req, res) => {
  try {
    const dto = ActualizarPagoVentaDto.from(req.body);
    const venta = await ventasService.actualizarPagoVenta(req.params.id, dto, limitarAlAutor(req.user));
    res.json(venta);
  } catch (error) {
    handleControllerError(res, error, "Error actualizando pago de venta", 400, {
      exposeOriginalMessage: true,
    });
  }
});

router.delete("/:id", requierePermiso("eliminarVentas"), async (req, res) => {
  try {
    const resultado = await ventasService.eliminarVenta(req.params.id, limitarAlAutor(req.user));
    res.json(resultado);
  } catch (error) {
    handleControllerError(res, error, "Error eliminando venta");
  }
});

module.exports = router;
