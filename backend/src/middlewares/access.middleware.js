function prohibirAcceso(res) {
  return res.status(403).json({ error: "No tenés permiso para acceder a esta sección" });
}

function soloAdmin(req, res, next) {
  if (req.user.rol === "admin") return next();
  return prohibirAcceso(res);
}

function permitirVendedor(rutas) {
  return (req, res, next) => {
    if (req.user.rol === "admin") return next();

    const metodo = req.method === "HEAD" ? "GET" : req.method;
    if (req.user.rol === "vendedor" && rutas[metodo]?.test(req.path)) return next();
    return prohibirAcceso(res);
  };
}

module.exports = { permitirVendedor, soloAdmin };
