const createApp = require("./app");
const env = require("./config/env");
const listasPrecioService = require("./modules/listas-precio/services/listas-precio.service");

if (!env.jwtSecret || env.jwtSecret.length < 32) {
  throw new Error("Configurá JWT_SECRET con al menos 32 caracteres para iniciar la API.");
}

const app = createApp();

app.listen(env.port, "0.0.0.0", async () => {
  console.log(`API lista en http://localhost:${env.port}`);
  await listasPrecioService.inicializarListasPrecio();
});
