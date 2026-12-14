const jwt = require("jsonwebtoken");

const env = require("../config/env");
const authRepository = require("../modules/auth/repositories/auth.repository");

async function authMiddleware(req, res, next) {
  res.set("Cache-Control", "no-store");

  const authorization = req.headers.authorization || "";
  const token = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1];
  if (!token) return res.status(401).json({ error: "Token no proporcionado" });

  let id;
  try {
    ({ id } = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] }));
  } catch {
    return res.status(401).json({ error: "No autorizado" });
  }

  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    return res.status(401).json({ error: "No autorizado" });
  }

  const usuario = await authRepository.findSessionUser(id);
  if (!usuario?.activo) return res.status(401).json({ error: "No autorizado" });

  const { nombre, username, rol } = usuario;
  req.user = { id, nombre, username, rol };
  next();
}

module.exports = authMiddleware;
