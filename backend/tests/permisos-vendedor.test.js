const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, beforeEach, test } = require("node:test");
const jwt = require("jsonwebtoken");

const clavePruebas = "clave-local-de-prueba-para-permisos-de-vendedores";
process.env.JWT_SECRET = clavePruebas;
process.env.INVITATION_CODE = "invitacion-privada-para-pruebas";

const administrador = { id: 1, username: "admin", rol: "admin", activo: true };
const vendedor = { id: 2, username: "vendedor", rol: "vendedor", activo: true };
const otroVendedor = { id: 3, username: "otro", rol: "vendedor", activo: true };
const cliente = { id: 4, nombre: "Comercio de prueba" };
const variante = { id: 10, nombre: "Producto de prueba", stock: 20 };
let usuarios;
let ventas;
let server;

function crearVentaInicial(id, usuarioId, total) {
  return {
    id,
    usuarioId,
    clienteId: cliente.id,
    cliente,
    fecha: new Date(Date.UTC(2026, 10, id)),
    subtotal: total,
    descuento: 0,
    total,
    formaPago: "CUENTA_CORRIENTE",
    montoPagado: 0,
    saldoPendiente: total,
    estadoPago: "PENDIENTE",
    detalles: [],
    cobros: [],
  };
}

function buscarVentas(where = {}) {
  return ventas.filter((venta) => {
    const { id, usuarioId, fecha, cliente: filtroCliente } = where;
    return (
      (id === undefined || venta.id === id) &&
      (usuarioId === undefined || venta.usuarioId === usuarioId) &&
      (!fecha?.gte || venta.fecha >= fecha.gte) &&
      (!fecha?.lte || venta.fecha <= fecha.lte) &&
      (!filtroCliente || venta.cliente?.nombre.toLowerCase().includes(filtroCliente.nombre.contains.toLowerCase()))
    );
  });
}

function buscarVenta({ where }) {
  return buscarVentas(where)[0] ?? null;
}

const prismaDoble = {
  $transaction(operacion) {
    return Array.isArray(operacion) ? Promise.all(operacion) : operacion(prismaDoble);
  },
  async $queryRaw() {
    return [];
  },
  usuario: {
    async findUnique({ where }) {
      return usuarios.find(({ id }) => id === where.id) ?? null;
    },
    async findFirst({ where }) {
      const [campo, filtro] = Object.entries(where)[0];
      return usuarios.find((usuario) => usuario[campo] === filtro.equals) ?? null;
    },
    async create({ data }) {
      const usuario = { id: usuarios.length + 1, activo: true, ...data };
      usuarios.push(usuario);
      return usuario;
    },
  },
  cliente: {
    async findMany() {
      return [cliente];
    },
  },
  venta: {
    async findMany({ where, skip = 0, take, orderBy }) {
      const orden = Array.isArray(orderBy) || orderBy?.fecha ? "fecha" : "id";
      const filtradas = buscarVentas(where).sort((a, b) => b[orden] - a[orden]);
      return filtradas.slice(skip, take === undefined ? undefined : skip + take);
    },
    findUnique: buscarVenta,
    findFirst: buscarVenta,
    async count({ where }) {
      return buscarVentas(where).length;
    },
    async aggregate({ where }) {
      const filtradas = buscarVentas(where);
      return {
        _sum: { total: filtradas.reduce((suma, venta) => suma + venta.total, 0) },
        _count: { id: filtradas.length },
      };
    },
    async groupBy() {
      return [];
    },
    async create({ data }) {
      const registro = {
        id: ventas.length + 1,
        fecha: new Date("2026-11-10T12:00:00Z"),
        detalles: [],
        cobros: [],
        ...data,
      };
      ventas.push(registro);
      return registro;
    },
    async update({ where, data }) {
      return Object.assign(buscarVenta({ where }), data);
    },
  },
  variante: {
    async count() {
      return 1;
    },
    async findMany() {
      return [variante];
    },
    async findUnique() {
      return variante;
    },
    async updateMany() {
      return { count: 1 };
    },
  },
  precioVariante: {
    async findMany() {
      return [{ precio: 100 }];
    },
  },
  ventaDetalle: {
    async create({ data }) {
      buscarVenta({ where: { id: data.ventaId } }).detalles.push(data);
      return data;
    },
    async groupBy() {
      return [];
    },
  },
};

const prismaPath = require.resolve("../src/lib/prisma");
require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: prismaDoble };
const createApp = require("../src/app");

before(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  usuarios = structuredClone([administrador, vendedor, otroVendedor]);
  ventas = [
    crearVentaInicial(1, null, 800),
    crearVentaInicial(2, vendedor.id, 125),
    crearVentaInicial(3, otroVendedor.id, 500),
    crearVentaInicial(4, vendedor.id, 75),
  ];
});

function firmar({ id, username, rol }) {
  return jwt.sign({ id, username, rol }, clavePruebas, { expiresIn: "1h" });
}

async function request(ruta, { token, method = "GET", body } = {}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${ruta}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

test("los datos de ventas y facturación requieren una sesión válida", async () => {
  const rutas = ["/ventas", "/ventas/historial", "/ventas/2", "/reportes/dashboard",
    "/cobranzas/resumen", "/cobranzas/clientes/4/cuenta-corriente", "/compras"];

  for (const ruta of rutas) {
    const { status } = await request(ruta);
    assert.equal(status, 401, ruta);
  }

  const { status } = await request("/ventas", { token: "sesion-invalida" });
  assert.equal(status, 401);

  const token = firmar(vendedor);
  usuarios.find(({ id }) => id === vendedor.id).activo = false;
  const desactivado = await request("/ventas", { token });
  assert.equal(desactivado.status, 401);
});

test("el vendedor solo puede consultar sus ventas, incluido el total de todas sus páginas", async () => {
  const opciones = { token: firmar(vendedor) };
  const listado = await request("/ventas?usuarioId=3", opciones);
  assert.equal(listado.status, 200);
  assert.deepEqual(listado.data.map(({ id }) => id), [4, 2]);

  const detalle = await request("/ventas/2", opciones);
  assert.equal(detalle.status, 200);
  assert.equal(detalle.data.total, 125);
  for (const id of [1, 3]) {
    const ajena = await request(`/ventas/${id}`, opciones);
    assert.equal(ajena.status, 404);
  }

  const historial = await request("/ventas/historial?usuarioId=3", opciones);
  assert.equal(historial.status, 200);
  assert.deepEqual(historial.data.map(({ id }) => id), [4, 2]);

  const paginado = await request("/ventas/historial?page=1&limit=1", opciones);
  assert.equal(paginado.status, 200);
  assert.deepEqual(paginado.data.items.map(({ id }) => id), [4]);
  assert.equal(paginado.data.total, 2);
  assert.equal(paginado.data.totalPages, 2);
  assert.equal(paginado.data.totalVendido, 200);

  const ultimaPagina = await request("/ventas/historial?page=99&limit=1", opciones);
  assert.equal(ultimaPagina.data.page, 2);
  assert.deepEqual(ultimaPagina.data.items.map(({ id }) => id), [2]);
  assert.equal(ultimaPagina.data.totalVendido, 200);

  const filtrado = await request("/ventas/historial?desde=2026-11-03&page=1&limit=1", opciones);
  assert.equal(filtrado.status, 200);
  assert.deepEqual(filtrado.data.items.map(({ id }) => id), [4]);
  assert.equal(filtrado.data.totalVendido, 75);

  ventas.find(({ id }) => id === 4).fecha = new Date("2026-11-05T02:59:59.999Z");
  const fechaLocal = await request("/ventas/historial?desde=2026-11-04&hasta=2026-11-04&page=1", opciones);
  assert.equal(fechaLocal.status, 200);
  assert.deepEqual(fechaLocal.data.items.map(({ id }) => id), [4]);
  assert.equal(fechaLocal.data.totalVendido, 75);
});

test("las secciones y operaciones administrativas rechazan la cuenta del vendedor", async () => {
  const token = firmar(vendedor);
  const rutas = [
    ["GET", "/reportes/dashboard"],
    ["GET", "/cobranzas/resumen"],
    ["GET", "/cobranzas/cobros?fecha=2026-11-04"],
    ["GET", "/cobranzas/clientes/4/cuenta-corriente"],
    ["POST", "/cobranzas/cobros"],
    ["POST", "/cobranzas/clientes/4/cobros"],
    ["POST", "/cobranzas/clientes/4/ajustes"],
    ["GET", "/compras"],
    ["POST", "/compras"],
    ["GET", "/clientes"],
    ["POST", "/clientes"],
    ["PUT", "/clientes/4"],
    ["POST", "/productos"],
    ["PUT", "/variantes/10/stock"],
    ["POST", "/listas-precio"],
    ["POST", "/precios-variantes"],
    ["PATCH", "/ventas/2"],
    ["PATCH", "/ventas/2/pago"],
    ["DELETE", "/ventas/2"],
  ];

  for (const [method, ruta] of rutas) {
    const { status } = await request(ruta, { token, method });
    assert.equal(status, 403, `${method} ${ruta}`);
  }

  const tokenConRolAnterior = firmar({ ...vendedor, rol: "admin" });
  const respuesta = await request("/reportes/dashboard", { token: tokenConRolAnterior });
  assert.equal(respuesta.status, 403);
});

test("el vendedor puede buscar clientes y consultar el catálogo durante una venta", async () => {
  const opciones = { token: firmar(vendedor) };
  const clientes = await request("/clientes/buscar?q=Comercio", opciones);
  assert.equal(clientes.status, 200);
  assert.equal(clientes.data[0].id, cliente.id);

  const variantes = await request("/variantes", opciones);
  assert.equal(variantes.status, 200);
  assert.equal(variantes.data.items[0].id, variante.id);
});

test("el administrador conserva las ventas registradas antes de identificar al vendedor", async () => {
  const opciones = { token: firmar(administrador) };
  const listado = await request("/ventas", opciones);
  assert.equal(listado.status, 200);
  assert.deepEqual(listado.data.map(({ id }) => id), [4, 3, 2, 1]);

  const anterior = await request("/ventas/1", opciones);
  assert.equal(anterior.status, 200);
  assert.equal(anterior.data.total, 800);

  const reporte = await request("/reportes/dashboard", opciones);
  assert.equal(reporte.status, 200);
  assert.equal(reporte.data.resumen.total, 1500);
  assert.equal(reporte.data.resumen.cantidad, 4);
});

test("un vendedor registra la venta a su nombre aunque el formulario indique otro usuario", async () => {
  const token = firmar(vendedor);
  const alta = await request("/ventas", {
    token,
    method: "POST",
    body: {
      formaPago: "EFECTIVO",
      usuarioId: otroVendedor.id,
      items: [{ varianteId: 10, cantidad: 2 }],
    },
  });
  assert.ok([200, 201].includes(alta.status), JSON.stringify(alta.data));
  assert.equal(alta.data.total, 200);
  assert.equal(ventas.find(({ id }) => id === alta.data.id).usuarioId, vendedor.id);

  const ajena = await request(`/ventas/${alta.data.id}`, { token: firmar(otroVendedor) });
  assert.equal(ajena.status, 404);
});

test("solo el administrador puede dar de alta un vendedor y el formulario no puede elevar el rol", async () => {
  const ruta = "/auth/vendedores";
  const credenciales = { username: "nuevo.vendedor", password: "clave-de-prueba-vendedor" };
  const alta = {
    method: "POST",
    body: {
      ...credenciales,
      nombre: "Nuevo vendedor",
      email: "vendedor@example.test",
      rol: "admin",
    },
  };
  const sinSesion = await request(ruta, alta);
  assert.equal(sinSesion.status, 401);

  const sinPermiso = await request(ruta, { ...alta, token: firmar(vendedor) });
  assert.equal(sinPermiso.status, 403);

  const creado = await request(ruta, { ...alta, token: firmar(administrador) });
  assert.equal(creado.status, 201, JSON.stringify(creado.data));
  assert.equal(creado.data.rol, "vendedor");
  assert.equal(creado.data.password, undefined);

  const sesion = await request("/auth/login", { method: "POST", body: credenciales });
  assert.equal(sesion.status, 200);
  assert.equal(sesion.data.usuario.rol, "vendedor");
  const reporte = await request("/reportes/dashboard", { token: sesion.data.token });
  assert.equal(reporte.status, 403);
});

test("el registro por invitación exige la clave configurada y fija el rol de administrador", async () => {
  const body = {
    nombre: "Administración de prueba",
    username: "alta-admin",
    email: "alta-admin@example.test",
    password: "clave-de-prueba-admin",
    rol: "vendedor",
  };

  const anterior = await request("/auth/register", {
    method: "POST", body: { ...body, codigoInvitacion: "BB2026_PRO" },
  });
  assert.equal(anterior.status, 401);

  const vigente = await request("/auth/register", {
    method: "POST", body: { ...body, codigoInvitacion: process.env.INVITATION_CODE },
  });
  assert.equal(vigente.status, 200);
  assert.equal(vigente.data.rol, "admin");
});
