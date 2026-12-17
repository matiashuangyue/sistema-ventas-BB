const { esTitular } = require("../modules/auditoria/acceso");

function prohibirAcceso(res) {
  return res.status(403).json({ error: "No tenés permiso para acceder a esta sección" });
}

function soloAdmin(req, res, next) {
  if (req.user.rol === "admin") return next();
  return prohibirAcceso(res);
}

function soloCuentaAdministrador(req, res, next) {
  if (esTitular(req.user)) return next();
  return prohibirAcceso(res);
}

function adminOVendedor(req, res, next) {
  if (req.user.rol === "admin" || req.user.rol === "vendedor") return next();
  return prohibirAcceso(res);
}

function requierePermiso(permiso, consultaParaVender) {
  return (req, res, next) => {
    if (req.user.rol === "admin") return next();
    if (req.user.rol === "vendedor") {
      if (req.user.permisos?.[permiso] === true) return next();
      if ((req.method === "GET" || req.method === "HEAD") && consultaParaVender?.test(req.path)) {
        return next();
      }
    }
    return prohibirAcceso(res);
  };
}

module.exports = { adminOVendedor, requierePermiso, soloAdmin, soloCuentaAdministrador };
