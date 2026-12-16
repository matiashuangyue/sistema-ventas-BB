const express = require("express");

const authMiddleware = require("../../../middlewares/auth.middleware");
const { soloAdmin } = require("../../../middlewares/access.middleware");
const handleControllerError = require("../../../shared/http/handle-controller-error");
const LoginDto = require("../models/dtos/login.dto");
const RegistrarUsuarioDto = require("../models/dtos/registrar-usuario.dto");
const authService = require("../services/auth.service");

const router = express.Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.post("/register", async (req, res) => {
  try {
    const dto = RegistrarUsuarioDto.from(req.body);
    const usuario = await authService.registrarUsuario(dto);
    res.json(usuario);
  } catch (error) {
    handleControllerError(res, error, "Error interno al registrar usuario");
  }
});

router.post("/login", async (req, res) => {
  try {
    const dto = LoginDto.from(req.body);
    const resultado = await authService.login(dto);
    res.json(resultado);
  } catch (error) {
    handleControllerError(res, error, "Error en login");
  }
});

router.use("/vendedores", authMiddleware, soloAdmin);

router.get("/vendedores", async (req, res) => {
  try {
    const vendedores = await authService.listarVendedores();
    res.json(vendedores);
  } catch (error) {
    handleControllerError(res, error, "Error al consultar los vendedores");
  }
});

router.post("/vendedores", async (req, res) => {
  try {
    const dto = RegistrarUsuarioDto.from(req.body);
    const vendedor = await authService.registrarVendedor(dto);
    res.status(201).json(vendedor);
  } catch (error) {
    handleControllerError(res, error, "Error interno al registrar vendedor");
  }
});

router.patch("/vendedores/:id/permisos", async (req, res) => {
  try {
    const vendedor = await authService.actualizarPermisosVendedor(
      req.params.id, req.body?.permisos, req.body?.clienteIds,
    );
    res.json(vendedor);
  } catch (error) {
    handleControllerError(res, error, "Error al actualizar los permisos del vendedor");
  }
});

router.patch("/vendedores/:id/estado", async (req, res) => {
  try {
    res.json(await authService.cambiarEstadoVendedor(req.params.id, req.body?.activo));
  } catch (error) {
    handleControllerError(res, error, "No se pudo cambiar el estado de la cuenta.");
  }
});

router.patch("/vendedores/:id/password", async (req, res) => {
  try {
    res.json(await authService.cambiarClaveVendedor(req.params.id, req.body?.password));
  } catch (error) {
    handleControllerError(res, error, "No se pudo cambiar la contraseña.");
  }
});

router.delete("/vendedores/:id", async (req, res) => {
  try {
    res.json(await authService.eliminarVendedor(req.params.id));
  } catch (error) {
    handleControllerError(res, error, "No se pudo eliminar la cuenta.");
  }
});

router.get("/me", authMiddleware, (req, res) => {
  res.json({
    mensaje: "Usuario autenticado",
    user: req.user,
  });
});

module.exports = router;
