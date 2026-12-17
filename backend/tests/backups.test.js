const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, beforeEach, mock, test } = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Prisma } = require("@prisma/client");
const tablas = require("../src/modules/backups/tablas");

process.env.JWT_SECRET = "clave-local-exclusiva-para-sesiones-de-prueba";
process.env.BACKUP_SECRET = "clave-local-exclusiva-para-copias-de-prueba";

const createdAt = new Date("2026-11-15T14:05:03.123Z");
const admin = {
  id: 1, nombre: "Ana", username: "admin", email: null, rol: "admin", permisos: null,
  password: bcrypt.hashSync("clave-de-prueba", 4), activo: true, versionSesion: 0, tuvoVentas: false, createdAt,
};
const vendedor = {
  ...admin, id: 2, nombre: "José", username: "vendedor", rol: "vendedor",
  permisos: { modificarVentas: true, eliminarVentas: true, cobranzas: true, clientes: true, productos: true },
};
const otroAdmin = { ...admin, id: 3, username: "otro-admin" };
const datos = {
  Usuario: [admin, vendedor, otroAdmin],
  Cliente: [{
    id: 45, nombre: "Comercio privado", email: null, telefono: null, direccion: null,
    localidad: "Lanús", cuit: null, observaciones: null, createdAt,
  }],
  ClienteVendedor: [{ usuarioId: vendedor.id, clienteId: 45 }],
  Producto: [], Variante: [], ListaPrecio: [], PrecioVariante: [],
  Venta: [], VentaDetalle: [], Compra: [], CompraDetalle: [], Cobro: [], AjusteCuentaCorriente: [],
};

function simularModulo(ruta, exports) {
  const id = require.resolve(ruta);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const leerDatos = mock.fn(async () => structuredClone(datos));
const reemplazarDatos = mock.fn(async () => {});
const registrar = mock.fn(async () => {});
simularModulo("../src/lib/prisma", {
  auditoria: { create: registrar },
  usuario: { findUnique: async ({ where }) => datos.Usuario.find(({ id }) => id === where.id) },
});
simularModulo("../src/modules/backups/repositories/backups.repository", { leerDatos, reemplazarDatos });
const createApp = require("../src/app");
const env = require("../src/config/env");

let servidor;
before(async () => {
  servidor = createApp().listen(0, "127.0.0.1");
  await once(servidor, "listening");
});
after(() => new Promise((resolve) => servidor.close(resolve)));
beforeEach(() => {
  leerDatos.mock.resetCalls();
  reemplazarDatos.mock.resetCalls();
  registrar.mock.resetCalls();
});

function solicitar(ruta, { usuario = admin, archivo, headers } = {}) {
  const token = usuario && jwt.sign({ id: usuario.id, rol: usuario.rol, versionSesion: 0 }, process.env.JWT_SECRET);
  return fetch(`http://127.0.0.1:${servidor.address().port}/backups${ruta}`, {
    method: archivo ? "POST" : "GET",
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(archivo && { "Content-Type": "application/octet-stream" }),
      ...headers,
    },
    body: archivo,
  });
}

async function descargar() {
  const res = await solicitar("");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(res.headers.get("content-disposition"), /attachment.*\.bbbackup/);
  return Buffer.from(await res.arrayBuffer());
}

async function verificar(archivo) {
  const res = await solicitar("/verificar", { archivo });
  assert.equal(res.status, 200);
  return res.json();
}

test("la copia incluye los datos operativos en orden de dependencias y deja la auditoría intacta", () => {
  const modelos = Prisma.dmmf.datamodel.models;
  assert.deepEqual(modelos.filter(({ name }) => !tablas.includes(name)).map(({ name }) => name), ["Auditoria"]);
  assert.deepEqual([...tablas, "Auditoria"].sort(), modelos.map(({ name }) => name).sort());
  for (const modelo of modelos) {
    for (const campo of modelo.fields.filter((f) => f.relationFromFields?.length)) {
      assert.ok(tablas.indexOf(campo.type) < tablas.indexOf(modelo.name), `${modelo.name} depende de ${campo.type}`);
    }
  }
});

test("las tres operaciones requieren una sesión con rol actual de administrador", async () => {
  for (const ruta of ["", "/verificar", "/restaurar"]) {
    const archivo = ruta ? Buffer.from("invalido") : undefined;
    for (const usuario of [null, vendedor, { ...vendedor, rol: "admin" }]) {
      const res = await solicitar(ruta, { usuario, archivo });
      assert.equal(res.status, usuario ? 403 : 401, ruta);
    }
  }
  assert.equal(leerDatos.mock.callCount(), 0);
  assert.equal(reemplazarDatos.mock.callCount(), 0);
});

test("la copia protege los datos y la verificación solo muestra fecha, cantidades y huella", async () => {
  const archivo = await descargar();
  assert.equal(registrar.mock.callCount(), 1);
  const [evento] = registrar.mock.calls[0].arguments;
  assert.equal(evento.data.usuarioId, admin.id);
  assert.equal(evento.data.accion, "Copia generada");
  assert.equal(archivo.includes(admin.password), false);
  assert.equal(archivo.includes(datos.Cliente[0].nombre), false);
  const resumen = await verificar(archivo);
  assert.deepEqual(Object.keys(resumen).sort(), ["cantidades", "creadoEn", "huella"]);
  assert.equal(new Date(resumen.creadoEn).toISOString(), resumen.creadoEn);
  assert.match(resumen.huella, /^[a-f0-9]{64}$/);
  assert.deepEqual(resumen.cantidades, {
    usuarios: 3, clientes: 1, productos: 0, variantes: 0, ventas: 0, compras: 0, cobros: 0, ajustes: 0,
  });
  assert.equal(reemplazarDatos.mock.callCount(), 0);
});

test("no se generan copias incompletas o sin un administrador activo", async () => {
  leerDatos.mock.mockImplementationOnce(async () => ({ ...datos, Venta: undefined }));
  assert.equal((await solicitar("")).status, 400);
  leerDatos.mock.mockImplementationOnce(async () => ({ ...datos, Usuario: [vendedor, { ...admin, activo: false }] }));
  assert.equal((await solicitar("")).status, 400);
});

test("la restauración requiere conservar la clave usada al descargar", async () => {
  const { backupSecret, jwtSecret } = env;
  try {
    env.backupSecret = "";
    const archivo = await descargar();
    env.backupSecret = backupSecret;
    assert.equal((await solicitar("/verificar", { archivo })).status, 400);
    env.backupSecret = jwtSecret;
    assert.ok((await verificar(archivo)).huella);
  } finally {
    env.backupSecret = backupSecret;
  }
});

test("la API rechaza archivos ajenos, incompletos o alterados sin modificar datos", async () => {
  const original = await descargar();
  const { huella } = await verificar(original);
  const alterado = Buffer.from(original);
  alterado[Math.floor(alterado.length / 2)] ^= 1;
  const headers = { "X-Confirmacion": "RESTAURAR", "X-Huella": huella };
  for (const archivo of [Buffer.from(JSON.stringify(datos)), original.subarray(0, -1), alterado]) {
    for (const ruta of ["/verificar", "/restaurar"]) {
      const res = await solicitar(ruta, { archivo, headers });
      assert.equal(res.status, 400);
      assert.ok((await res.json()).error);
    }
  }
  assert.equal(reemplazarDatos.mock.callCount(), 0);
});

test("solo el administrador que verificó la copia puede confirmar la restauración de ese archivo", async () => {
  const archivo = await descargar();
  const { huella } = await verificar(archivo);
  const otraCopia = await descargar();
  const headers = { "X-Confirmacion": "RESTAURAR", "X-Huella": huella };
  for (const opciones of [
    { archivo, headers: { "X-Huella": huella } },
    { archivo, headers: { "X-Confirmacion": "RESTAURAR" } },
    { archivo, headers, usuario: otroAdmin },
    { archivo: otraCopia, headers },
  ]) {
    const res = await solicitar("/restaurar", opciones);
    assert.equal(res.status, 400);
  }
  assert.equal(reemplazarDatos.mock.callCount(), 0);

  const res = await solicitar("/restaurar", { archivo, headers });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(reemplazarDatos.mock.callCount(), 1);
  const [restaurado, sesion] = reemplazarDatos.mock.calls[0].arguments;
  assert.deepEqual(restaurado, JSON.parse(JSON.stringify(datos)));
  assert.deepEqual(sesion, { id: admin.id, versionSesion: admin.versionSesion });
});
