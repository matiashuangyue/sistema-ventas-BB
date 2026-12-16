const express = require("express");
const { requierePermiso, soloAdmin } = require("../../../middlewares/access.middleware");

const handleControllerError = require("../../../shared/http/handle-controller-error");
const ActualizarClienteDto = require("../models/dtos/actualizar-cliente.dto");
const BuscarClientesDto = require("../models/dtos/buscar-clientes.dto");
const CrearClienteDto = require("../models/dtos/crear-cliente.dto");
const clientesService = require("../services/clientes.service");

const router = express.Router();

function vendedorId(req) {
  return req.user.rol === "vendedor" ? req.user.id : undefined;
}

router.post("/", soloAdmin, async (req, res) => {
  try {
    const dto = CrearClienteDto.from(req.body);
    const cliente = await clientesService.crearCliente(dto);
    res.json(cliente);
  } catch (error) {
    handleControllerError(
      res,
      error,
      "Error creando cliente. Tal vez el email ya existe.",
    );
  }
});

router.get("/", requierePermiso("clientes"), async (req, res) => {
  try {
    const clientes = await clientesService.listarClientes(req.query, vendedorId(req));
    res.json(clientes);
  } catch (error) {
    handleControllerError(res, error, "Error obteniendo clientes");
  }
});

router.get("/buscar", async (req, res) => {
  try {
    const dto = BuscarClientesDto.from(req.query);
    const clientes = await clientesService.buscarClientes(dto, vendedorId(req));
    res.json(clientes);
  } catch (error) {
    handleControllerError(res, error, "Error buscando clientes");
  }
});

router.get("/:id", async (req, res) => {
  try {
    res.json(await clientesService.obtenerCliente(req.params.id, vendedorId(req)));
  } catch (error) {
    handleControllerError(res, error, "Error al consultar el cliente");
  }
});

router.put("/:id", soloAdmin, async (req, res) => {
  try {
    const dto = ActualizarClienteDto.from(req.body);
    const cliente = await clientesService.actualizarCliente(req.params.id, dto);
    res.json(cliente);
  } catch (error) {
    handleControllerError(res, error, "Error actualizando cliente");
  }
});

module.exports = router;
