const express = require("express");
const cors = require("cors");

const authMiddleware = require("./middlewares/auth.middleware");
const { permitirVendedor, soloAdmin } = require("./middlewares/access.middleware");
const authController = require("./modules/auth/controllers/auth.controller");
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

  app.use(authMiddleware);
  app.use("/clientes", permitirVendedor({ GET: /^\/buscar\/?$/i }), clientesController);
  app.use("/cobranzas", soloAdmin, cobranzasController);
  app.use("/compras", soloAdmin, comprasController);
  app.use("/listas-precio", soloAdmin, listasPrecioController);
  app.use("/precios-variantes", soloAdmin, preciosVariantesController);
  app.use("/productos", soloAdmin, productosController);
  app.use("/reportes", soloAdmin, reportesController);
  app.use("/variantes", permitirVendedor({ GET: /^\/$/ }), variantesController);
  app.use("/ventas", permitirVendedor({
    GET: /^\/(?:historial\/?|\d+\/?)?$/i,
    POST: /^\/$/,
  }), ventasController);

  return app;
}

module.exports = createApp;
