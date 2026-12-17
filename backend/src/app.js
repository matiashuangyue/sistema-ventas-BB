const express = require("express");
const cors = require("cors");

const authMiddleware = require("./middlewares/auth.middleware");
const { adminOVendedor, requierePermiso, soloAdmin, soloCuentaAdministrador } = require("./middlewares/access.middleware");
const auditoriaController = require("./modules/auditoria/controllers/auditoria.controller");
const authController = require("./modules/auth/controllers/auth.controller");
const backupsController = require("./modules/backups/controllers/backups.controller");
const clientesController = require("./modules/clientes/controllers/clientes.controller");
const cobranzasController = require("./modules/cobranzas/controllers/cobranzas.controller");
const comprasController = require("./modules/compras/controllers/compras.controller");
const listasPrecioController = require("./modules/listas-precio/controllers/listas-precio.controller");
const preciosVariantesController = require("./modules/precios-variantes/controllers/precios-variantes.controller");
const productosController = require("./modules/productos/controllers/productos.controller");
const reportesController = require("./modules/reportes/controllers/reportes.controller");
const variantesController = require("./modules/variantes/controllers/variantes.controller");
const ventasController = require("./modules/ventas/controllers/ventas.controller");

function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.get("/", (req, res) => {
    res.send("API funcionando");
  });

  app.use("/auth", authController);

  app.use(authMiddleware, adminOVendedor);
  app.use("/auditoria", soloCuentaAdministrador, auditoriaController);
  app.use("/backups", soloAdmin, backupsController);
  app.use("/clientes", clientesController);
  app.use("/cobranzas", requierePermiso("cobranzas"), cobranzasController);
  app.use("/compras", requierePermiso("productos"), comprasController);
  app.use("/listas-precio", requierePermiso("productos"), (req, res, next) =>
    ["GET", "HEAD"].includes(req.method) ? next() : soloAdmin(req, res, next), listasPrecioController);
  app.use("/precios-variantes", soloAdmin, preciosVariantesController);
  app.use("/productos", requierePermiso("productos"), productosController);
  app.use("/reportes", soloAdmin, reportesController);
  app.use("/variantes", requierePermiso("productos", /^\/$/), variantesController);
  app.use("/ventas", ventasController);

  return app;
}

module.exports = createApp;
