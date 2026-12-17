const express = require("express");
const handleControllerError = require("../../../shared/http/handle-controller-error");
const { listarEventos } = require("../services/auditoria.service");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    res.json(await listarEventos(req.query));
  } catch (error) {
    handleControllerError(res, error, "No se pudo consultar la auditoría.");
  }
});

module.exports = router;
