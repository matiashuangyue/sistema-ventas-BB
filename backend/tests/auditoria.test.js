const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, beforeEach, test } = require("node:test");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "clave-local-exclusiva-para-pruebas-de-auditoria";
const titular = { id: 1, username: "administrador", nombre: "Ana", rol: "admin", activo: true };
const usuarios = [
  titular,
  { ...titular, id: 2, username: "admin", nombre: "administrador" },
  { ...titular, id: 3, rol: "vendedor", permisos: { productos: true, auditoria: true } },
  { ...titular, id: 4, activo: false },
  { ...titular, id: 5, versionSesion: 1 },
  { ...titular, id: 6, username: "Administrador" },
];
let consulta;
const prisma = {
  usuario: { findUnique: ({ where }) => usuarios.find((u) => u.id === where.id) },
  $transaction: (operacion) => operacion(prisma),
  auditoria: {
    count: () => 27,
    findMany(opciones) {
      consulta = opciones;
      return [];
    },
  },
};
const ruta = require.resolve("../src/lib/prisma");
require.cache[ruta] = { id: ruta, filename: ruta, loaded: true, exports: prisma };
const createApp = require("../src/app");
const { reemplazarDatos } = require("../src/modules/backups/repositories/backups.repository");
let servidor;

before(async () => {
  servidor = createApp().listen(0, "127.0.0.1");
  await once(servidor, "listening");
});
after(() => new Promise((resolve) => servidor.close(resolve)));
beforeEach(() => { consulta = null; });

function consultar(id, parametros = "", method = "GET") {
  // Incluso un token con nombre y rol de titular se debe contrastar con la base.
  const token = id && jwt.sign({ id, username: "administrador", rol: "admin" }, process.env.JWT_SECRET);
  return fetch(`http://127.0.0.1:${servidor.address().port}/auditoria${parametros}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

test("auditoría exige sesión vigente, rol admin y el username exacto de la base", async () => {
  for (const [id, status] of [[null, 401], [2, 403], [3, 403], [4, 401], [5, 401], [6, 403]]) {
    const respuesta = await consultar(id, "?usuario=administrador");
    assert.equal(respuesta.status, status);
    assert.equal(consulta, null);
  }
  const respuesta = await consultar(titular.id);
  assert.equal(respuesta.status, 200);
  assert.equal(respuesta.headers.get("cache-control"), "no-store");
  const datos = await respuesta.json();
  assert.equal(datos.limit, 25);
  assert.ok(datos.modulos.includes("Ventas"));
  assert.deepEqual(consulta.where, {});
});

test("ni siquiera la cuenta titular puede insertar, modificar ni borrar eventos por HTTP", async () => {
  for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal((await consultar(1, "", metodo)).status, 404);
    assert.equal((await consultar(1, "/8", metodo)).status, 404);
  }
});

test("otro administrador no puede sustituir la cuenta titular con una copia anterior", async (t) => {
  const original = { ...titular, password: "hash-vigente" };
  const tx = {
    $executeRaw(sql) { assert.doesNotMatch(sql.join("?"), /TRUNCATE/); },
    usuario: {
      findUnique({ where }) {
        return where.username === original.username ? original : usuarios[1];
      },
    },
  };
  t.mock.method(prisma, "$transaction", (fn) => fn(tx));
  for (const copia of [
    [], [{ ...original, id: 3 }], [{ ...original, password: "otro-hash" }],
    [{ ...original, activo: false }], [{ ...original, rol: "vendedor" }],
  ]) {
    await assert.rejects(reemplazarDatos({ Usuario: copia }, { id: 2, versionSesion: 0 }), { statusCode: 403 });
  }
});

test("combina filtros, incluye el día completo de Argentina y ordena y pagina de forma estable", async () => {
  const respuesta = await consultar(1,
    "?desde=2026-12-15&hasta=2026-12-15&usuario=bruno&modulo=Ventas&buscar=%2312&page=9&limit=10");
  assert.equal(respuesta.status, 200);
  const { page, total, totalPages } = await respuesta.json();
  assert.deepEqual({ page, total, totalPages }, { page: 3, total: 27, totalPages: 3 });
  const { where, orderBy, skip, take } = consulta;
  assert.deepEqual(where.fecha, {
    gte: new Date("2026-12-15T03:00:00Z"), lt: new Date("2026-12-16T03:00:00Z"),
  });
  assert.equal(where.modulo, "Ventas");
  assert.equal(where.OR[0].username.contains, "bruno");
  assert.equal(where.AND[0].OR[1].detalle.contains, "#12");
  assert.deepEqual(orderBy, [{ fecha: "desc" }, { id: "desc" }]);
  assert.equal(skip, 20);
  assert.equal(take, 10);
});

test("los filtros inválidos se rechazan antes de consultar el historial", async () => {
  for (const filtro of [
    "desde=2026-02-29", "hasta=ayer", "desde=2026-02-01&hasta=2026-01-31",
    "page=0", "limit=101", "modulo=Otro", "usuario=a&usuario=b", "buscar=" + "x".repeat(101),
  ]) {
    assert.equal((await consultar(1, "?" + filtro)).status, 400, filtro);
    assert.equal(consulta, null);
  }
});
