const jwt = require("jsonwebtoken");

const env = require("../config/env");
const { conAutor } = require("../modules/auditoria/services/registro");
const authService = require("../modules/auth/services/auth.service");

async function authMiddleware(req, res, next) {
  res.set("Cache-Control", "no-store");

  const authorization = req.headers.authorization || "";
  const token = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1];
  if (!token) return res.status(401).json({ error: "Token no proporcionado" });

  let id;
  let versionSesion;
  try {
    ({ id, versionSesion } = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] }));
  } catch {
    return res.status(401).json({ error: "No autorizado" });
  }

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    return res.status(401).json({ error: "No autorizado" });
  }

  const usuario = await authService.obtenerUsuarioDeSesion(id, versionSesion);
  if (!usuario) return res.status(401).json({ error: "No autorizado" });

  req.user = usuario;
  req.versionSesion = versionSesion ?? 0;
  conAutor(usuario, next);
}

module.exports = authMiddleware;
