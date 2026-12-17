const express = require("express");
const logger = require("../../../shared/logger/logger");
const AppError = require("../../../shared/errors/app-error");
const backups = require("../services/backups.service");

const router = express.Router();
const recibirArchivo = express.raw({
  type: "application/octet-stream",
  limit: backups.LIMITE,
  inflate: false,
});

function sesion(req) {
  return { id: req.user.id, versionSesion: req.versionSesion };
}

router.get("/", async (req, res) => {
  const copia = await backups.descargar();
  const fecha = new Date().toISOString().replace(/[:.]/g, "-");
  res.attachment(`sistema-ventas-${fecha}.bbbackup`);
  res.type("application/octet-stream").send(copia);
});

router.post("/verificar", recibirArchivo, (req, res) => {
  res.json(backups.verificar(req.body, sesion(req)));
});

router.post("/restaurar", recibirArchivo, async (req, res) => {
  await backups.restaurar(req.body, sesion(req), req.get("X-Confirmacion"), req.get("X-Huella"));
  logger.info("Copia de seguridad restaurada", { administradorId: req.user.id });
  res.json({ ok: true });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "El archivo supera el límite de 50 MB." });
  }
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: "No se pudo leer el archivo de la copia." });
  }
  // Los mensajes de errores de inserción pueden contener datos de la copia.
  logger.error("Error de copia de seguridad", { operacion: req.path, codigo: error.code });
  res.status(500).json({ error: "No se pudo completar la operación de copia de seguridad." });
});

module.exports = router;
