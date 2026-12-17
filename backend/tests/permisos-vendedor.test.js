const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, beforeEach, test } = require("node:test");
const jwt = require("jsonwebtoken");

const clavePruebas = "clave-local-de-prueba-para-permisos-de-vendedores";
process.env.JWT_SECRET = clavePruebas;
process.env.INVITATION_CODE = "invitacion-privada-para-pruebas";

const administrador = { id: 1, nombre: "Ana", username: "admin", rol: "admin", activo: true };
const vendedor = { id: 2, nombre: "Bruno", username: "vendedor", rol: "vendedor", activo: true };
const otroVendedor = { id: 3, nombre: "Celeste", username: "otro", rol: "vendedor", activo: true };
const cliente = { id: 4, nombre: "Comercio de prueba", localidad: "Lanús" };
const otroCliente = { id: 5, nombre: "Comercio vecino", localidad: "Quilmes" };
const clientes = [cliente, otroCliente];
const variante = { id: 10, nombre: "Producto de prueba", stock: 20, activo: true, producto: { nombre: "Marca", activo: true } };
const accesoBasico = {
  modificarVentas: false,
  eliminarVentas: false,
  cobranzas: false,
  clientes: false,
  productos: false,
};
const accesoCompleto = Object.fromEntries(Object.keys(accesoBasico).map((clave) => [clave, true]));
let usuarios;
let siguienteUsuarioId;
let asignaciones;
let ajustesCuenta;
let eventos;
let ventas;
let server;

function crearVentaInicial(id, usuarioId, total) {
  return {
    id,
    usuarioId,
    clienteId: cliente.id,
    cliente,
    fecha: new Date(Date.UTC(2026, 10, id, 12)),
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

function estaAsignado(usuarioId, clienteId) {
  return asignaciones.get(usuarioId)?.has(clienteId) ?? false;
}

function guardarUsuario(usuario, data, select) {
  const { clientesAsignados, ...campos } = data;
  if (campos.versionSesion?.increment != null) {
    campos.versionSesion = usuario.versionSesion + campos.versionSesion.increment;
  }
  if (clientesAsignados) {
    const ids = new Set(asignaciones.get(usuario.id));
    if (clientesAsignados.deleteMany) {
      const conservar = clientesAsignados.deleteMany.clienteId.notIn;
      for (const id of ids) if (!conservar.includes(id)) ids.delete(id);
    }
    for (const { clienteId } of clientesAsignados.create ?? clientesAsignados.createMany?.data ?? []) {
      if (!clientes.some(({ id }) => id === clienteId)) {
        throw Object.assign(new Error("Cliente no encontrado"), { code: "P2003" });
      }
      ids.add(clienteId);
    }
    asignaciones.set(usuario.id, ids);
  }
  return seleccionarUsuario(Object.assign(usuario, campos), select);
}

function seleccionarUsuario(usuario, select) {
  if (!usuario) return null;
  if (!select) return usuario;
  const datos = Object.fromEntries(Object.entries(usuario).filter(([campo]) => select[campo]));
  if (select.clientesAsignados) {
    datos.clientesAsignados = clientes.filter(({ id }) => estaAsignado(usuario.id, id))
      .map((cliente) => ({ cliente }));
  }
  if (select._count) {
    datos._count = {};
    if (select._count.select.ventas) {
      datos._count.ventas = ventas.filter((venta) => venta.usuarioId === usuario.id).length;
    }
    if (select._count.select.ajustesCuenta) {
      datos._count.ajustesCuenta = ajustesCuenta.filter((ajuste) => ajuste.usuarioId === usuario.id).length;
    }
  }
  return datos;
}

function buscarUsuario(where) {
  return usuarios.find((usuario) => Object.entries(where).every(([campo, valor]) =>
    valor === undefined || usuario[campo] === valor));
}

function coincideCliente(cliente, where = {}) {
  if (!cliente) return false;
  const usuarioId = where.vendedores?.some?.usuarioId;
  if (usuarioId != null && !estaAsignado(usuarioId, cliente.id)) return false;
  if (where.id?.in && !where.id.in.includes(cliente.id)) return false;
  if (typeof where.id === "number" && where.id !== cliente.id) return false;
  if (where.OR && !where.OR.some((condicion) => coincideCliente(cliente, condicion))) return false;
  if (where.AND && !where.AND.every((condicion) => coincideCliente(cliente, condicion))) return false;
  return Object.entries(where).every(([campo, filtro]) => !filtro?.contains ||
    cliente[campo]?.toLowerCase().includes(filtro.contains.toLowerCase()));
}

function incluirRelacionesVenta(venta, include) {
  const vendedores = include?.cliente?.select?.vendedores;
  if (venta?.cliente && vendedores) {
    const asignados = [...asignaciones.keys()]
      .filter((id) => vendedores.where?.usuarioId == null || vendedores.where.usuarioId === id)
      .filter((id) => estaAsignado(id, venta.clienteId))
      .map((usuarioId) => ({ usuarioId }));
    venta = { ...venta, cliente: { ...venta.cliente, vendedores: asignados } };
  }
  if (!venta || !include?.usuario) return venta;
  const autor = usuarios.find(({ id }) => id === venta.usuarioId);
  return { ...venta, usuario: seleccionarUsuario(autor, include.usuario.select) };
}

function buscarVentas(where = {}) {
  const { id, usuarioId, fecha, cliente: filtroCliente, usuario } = where;
  const rol = usuario?.rol;
  return ventas.filter((venta) => {
    return (
      (id === undefined || venta.id === id) &&
      (usuarioId === undefined || venta.usuarioId === usuarioId) &&
      (!rol || usuarios.some((autor) => autor.id === venta.usuarioId && autor.rol === rol)) &&
      (!fecha?.gte || venta.fecha >= fecha.gte) &&
      (!fecha?.lte || venta.fecha <= fecha.lte) &&
      (!filtroCliente || coincideCliente(venta.cliente, filtroCliente)) &&
      (!where.OR || where.OR.some((condicion) => condicion.clienteId === null
        ? venta.clienteId == null : coincideCliente(venta.cliente, condicion.cliente)))
    );
  });
}

function buscarVenta({ where, include }) {
  return incluirRelacionesVenta(buscarVentas(where)[0] ?? null, include);
}

const prismaDoble = {
  auditoria: {
    async create({ data }) { eventos.push(data); },
  },
  $transaction(operacion) {
    return Array.isArray(operacion) ? Promise.all(operacion) : operacion(prismaDoble);
  },
  async $queryRaw(sql, usuarioId, clienteId) {
    if (sql.join(" ").includes('"ClienteVendedor"')) {
      return estaAsignado(usuarioId, clienteId) ? [{ usuarioId, clienteId }] : [];
    }
    if (sql.join(" ").includes('"Usuario"')) {
      return buscarUsuario({ id: usuarioId, rol: "vendedor" }) ? [{ id: usuarioId }] : [];
    }
    return [];
  },
  async $executeRaw(sql) {
    assert.match(sql.join(" "), /UPDATE "Variante"/);
    return 1;
  },
  usuario: {
    async findMany({ where = {}, select }) {
      return usuarios.filter((usuario) =>
        (!where.rol || usuario.rol === where.rol) &&
        (!where.id?.in || where.id.in.includes(usuario.id)) &&
        (where.activo === undefined || usuario.activo === where.activo)
      ).map((usuario) => seleccionarUsuario(usuario, select));
    },
    async findUnique({ where, select }) {
      return seleccionarUsuario(buscarUsuario(where), select);
    },
    async findFirst({ where }) {
      const [campo, filtro] = Object.entries(where)[0];
      return usuarios.find((usuario) => usuario[campo] === filtro.equals) ?? null;
    },
    async create({ data, select }) {
      const usuario = { id: siguienteUsuarioId++, activo: true, versionSesion: 0, tuvoVentas: false };
      const resultado = guardarUsuario(usuario, data, select);
      usuarios.push(usuario);
      return resultado;
    },
    async update({ where, data, select }) {
      const usuario = buscarUsuario(where);
      if (!usuario) throw Object.assign(new Error("Usuario no encontrado"), { code: "P2025" });
      return guardarUsuario(usuario, data, select);
    },
    async updateMany({ where, data }) {
      const usuario = buscarUsuario(where);
      if (!usuario) return { count: 0 };
      guardarUsuario(usuario, data);
      return { count: 1 };
    },
    async delete({ where, select }) {
      const usuario = buscarUsuario(where);
      if (!usuario) throw Object.assign(new Error("Usuario no encontrado"), { code: "P2025" });
      usuarios.splice(usuarios.indexOf(usuario), 1);
      asignaciones.delete(usuario.id);
      return seleccionarUsuario(usuario, select);
    },
  },
  cliente: {
    async create({ data }) {
      return { id: 6, ...data };
    },
    async update({ where, data }) {
      return { id: where.id, ...data };
    },
    async findMany({ where, skip = 0, take }) {
      return clientes.filter((registro) => coincideCliente(registro, where))
        .slice(skip, take == null ? undefined : skip + take);
    },
    async findFirst({ where }) {
      return clientes.find((registro) => coincideCliente(registro, where)) ?? null;
    },
    async count({ where }) {
      return clientes.filter((registro) => coincideCliente(registro, where)).length;
    },
  },
  venta: {
    async findMany({ where, skip = 0, take, orderBy, include }) {
      const orden = Array.isArray(orderBy) || orderBy?.fecha ? "fecha" : "id";
      const filtradas = buscarVentas(where).sort((a, b) => b[orden] - a[orden]);
      return filtradas.slice(skip, take === undefined ? undefined : skip + take)
        .map((venta) => incluirRelacionesVenta(venta, include));
    },
    findUnique: buscarVenta,
    findFirst: buscarVenta,
    async count({ where }) {
      return buscarVentas(where).length;
    },
    async aggregate({ where }) {
      const filtradas = buscarVentas(where);
      return {
        _sum: { total: filtradas.length ? filtradas.reduce((suma, venta) => suma + venta.total, 0) : null },
        _count: { id: filtradas.length },
      };
    },
    async groupBy({ by: [campo], where, orderBy, take }) {
      const grupos = new Map();
      for (const venta of buscarVentas(where)) {
        const id = venta[campo];
        if (!grupos.has(id)) {
          grupos.set(id, { [campo]: id, _count: { id: 0 }, _sum: { total: 0 } });
        }
        const grupo = grupos.get(id);
        grupo._count.id += 1;
        grupo._sum.total += venta.total;
      }
      const filas = [...grupos.values()];
      const orden = Array.isArray(orderBy) ? orderBy[0] : orderBy;
      if (orden?._sum?.total === "desc") filas.sort((a, b) => b._sum.total - a._sum.total);
      return filas.slice(0, take);
    },
    async create({ data }) {
      const registro = {
        id: ventas.length + 1,
        cliente: clientes.find(({ id }) => id === data.clienteId) ?? null,
        fecha: new Date("2026-11-10T12:00:00Z"),
        detalles: [],
        cobros: [],
        ...data,
      };
      ventas.push(registro);
      return registro;
    },
    async update({ where, data, include }) {
      return incluirRelacionesVenta(Object.assign(buscarVenta({ where }), data), include);
    },
    async delete({ where }) {
      const venta = buscarVenta({ where });
      ventas.splice(ventas.indexOf(venta), 1);
      return venta;
    },
  },
  producto: {
    async findFirst() {
      return null;
    },
    async create({ data }) {
      return { id: 6, ...data };
    },
  },
  compra: {
    async findMany() {
      return [];
    },
  },
  cobro: {
    async deleteMany({ where }) {
      buscarVenta({ where: { id: where.ventaId } }).cobros = [];
    },
    async create({ data }) {
      buscarVenta({ where: { id: data.ventaId } }).cobros.push(data);
      return data;
    },
  },
  variante: {
    async count() {
      return 1;
    },
    async findMany({ where, select }) {
      if (where?.id?.in && !where.id.in.includes(variante.id)) return [];
      return select?.producto ? [{ ...variante, producto: { nombre: "Marca" } }] : [variante];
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
    async deleteMany({ where }) {
      const venta = buscarVenta({ where: { id: where.ventaId } });
      venta.detalles = venta.detalles.filter(({ id }) => where.id?.notIn.includes(id));
    },
    async update({ where, data }) {
      const detalle = ventas.flatMap((venta) => venta.detalles).find(({ id }) => id === where.id);
      return Object.assign(detalle, data);
    },
    async create({ data }) {
      buscarVenta({ where: { id: data.ventaId } }).detalles.push(data);
      return data;
    },
    async groupBy({ where }) {
      const detalles = buscarVentas(where?.venta).flatMap((venta) => venta.detalles);
      if (!detalles.length) return [];
      // Todas las ventas del doble usan la misma variante.
      const cantidad = detalles.reduce((suma, item) => suma + item.cantidad, 0);
      const subtotal = detalles.reduce((suma, item) => suma + item.subtotal, 0);
      return [{ varianteId: variante.id, _sum: { cantidad, subtotal } }];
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
  eventos = [];
  ajustesCuenta = [];
  asignaciones = new Map([
    [vendedor.id, new Set([cliente.id])],
    [otroVendedor.id, new Set([otroCliente.id])],
  ]);
  usuarios = [administrador, vendedor, otroVendedor].map((usuario) => ({
    ...usuario,
    versionSesion: 0,
    tuvoVentas: usuario.rol === "vendedor",
    password: "hash-privado",
    email: `usuario-${usuario.id}@example.test`,
  }));
  siguienteUsuarioId = usuarios.length + 1;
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
  const rutas = ["/ventas", "/ventas/historial", "/ventas/autores", "/ventas/2", "/reportes/dashboard",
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

test("sin permisos extra el vendedor solo consulta sus ventas y el total de todas sus páginas", async () => {
  const opciones = { token: firmar(vendedor) };
  const listado = await request("/ventas?usuarioId=3", opciones);
  assert.equal(listado.status, 200);
  assert.deepEqual(listado.data.map(({ id }) => id), [4, 2]);

  const detalle = await request("/ventas/2", opciones);
  assert.equal(detalle.status, 200);
  assert.equal(detalle.data.total, 125);
  assert.equal(detalle.data.usuario, undefined);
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
});

test("administración y vendedor comparten los límites del día de ventas en Buenos Aires", async () => {
  ventas.find(({ id }) => id === 2).fecha = new Date("2026-11-04T02:59:59.999Z");
  ventas.find(({ id }) => id === 4).fecha = new Date("2026-11-05T02:59:59.999Z");
  const ruta = "/ventas/historial?desde=2026-11-04&hasta=2026-11-04&page=1";
  for (const usuario of [administrador, vendedor]) {
    const filtro = usuario.rol === "admin" ? "&autor=2" : "";
    const { status, data } = await request(ruta + filtro, { token: firmar(usuario) });
    assert.equal(status, 200);
    assert.deepEqual(data.items.map(({ id }) => id), [4]);
    assert.equal(data.totalVendido, 75);
  }
});

test("una cuenta básica no accede a ninguna operación que requiera permiso", async () => {
  const token = firmar(vendedor);
  const rutas = [
    ["GET", "/reportes/dashboard"],
    ["GET", "/auth/vendedores"],
    ["PATCH", "/auth/vendedores/2/permisos"],
    ["GET", "/ventas/autores"],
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

async function configurarPermisos(cambios, clienteIds) {
  const permisos = { ...accesoBasico, ...cambios };
  const resultado = await request("/auth/vendedores/2/permisos", {
    token: firmar(administrador), method: "PATCH", body: { permisos, clienteIds },
  });
  assert.equal(resultado.status, 200, JSON.stringify(resultado.data));
  assert.deepEqual(resultado.data.permisos, permisos);
  return resultado.data;
}

test("solo administración lista permisos y puede modificarlos, sin cambiar roles", async () => {
  const token = firmar(administrador);
  const listado = await request("/auth/vendedores", { token });
  assert.equal(listado.status, 200);
  assert.deepEqual(listado.data.map(({ id }) => id), [2, 3]);
  assert.deepEqual(listado.data[0], {
    ...vendedor, permisos: accesoBasico, clientesAsignados: [cliente], puedeEliminar: false,
  });
  const ruta = "/auth/vendedores/2/permisos";
  for (const permisos of [null, {}, { ...accesoBasico, productos: "true" },
    { ...accesoBasico, reportes: true }, { ...accesoBasico, todasLasVentas: true }]) {
    const invalido = await request(ruta, { token, method: "PATCH", body: { permisos } });
    assert.equal(invalido.status, 400);
  }
  for (const [id, codigo] of [[1, 404], [999, 404], [0, 400]]) {
    const invalido = await request(`/auth/vendedores/${id}/permisos`, {
      token, method: "PATCH", body: { permisos: accesoCompleto },
    });
    assert.equal(invalido.status, codigo);
  }
  const resultado = await request(ruta, {
    token, method: "PATCH", body: { permisos: accesoCompleto, rol: "admin", activo: false },
  });
  assert.deepEqual(resultado.data, {
    ...vendedor, permisos: accesoCompleto, clientesAsignados: [cliente], puedeEliminar: false,
  });
  const otro = await request("/auth/me", { token: firmar(otroVendedor) });
  assert.deepEqual(otro.data.user.permisos, accesoBasico);
});

test("ni los permisos completos ni un permiso antiguo permiten ver ventas ajenas", async () => {
  ventas.push(crearVentaInicial(5, administrador.id, 180));
  const token = firmar({ ...vendedor, rol: "admin" });
  await configurarPermisos(accesoCompleto);
  usuarios[1].permisos.todasLasVentas = true;
  const sesion = await request("/auth/me", { token });
  assert.deepEqual(sesion.data.user.permisos, accesoCompleto);
  const listado = await request("/ventas", { token });
  assert.deepEqual(listado.data.map(({ id }) => id), [4, 2]);
  for (const id of [1, 3, 5]) assert.equal((await request(`/ventas/${id}`, { token })).status, 404);
  for (const filtro of ["", "&autor=admin", "&autor=3", "&soloPropias=false&usuarioId=3"]) {
    const historial = await request("/ventas/historial?page=1&rol=admin&incluirTotal=true" + filtro, { token });
    assert.equal(historial.status, 200);
    assert.deepEqual(historial.data.items.map(({ id }) => id), [4, 2]);
    assert.equal(historial.data.totalVendido, 200);
  }
  const propio = await request("/ventas/historial?page=1&soloPropias=true&autor=admin&usuarioId=3", { token });
  assert.deepEqual(propio.data.items.map(({ id }) => id), [4, 2]);
  assert.equal(propio.data.totalVendido, 200);

  for (const [method, ruta] of [
    ["GET", "/ventas/autores"],
    ["GET", "/reportes/dashboard?autor=2"],
    ["GET", "/auth/vendedores"],
    ["POST", "/auth/vendedores"],
    ["PATCH", "/auth/vendedores/2/permisos"],
  ]) {
    const denegado = await request(ruta, { token, method, body: method !== "GET" ? { permisos: accesoCompleto } : undefined });
    assert.equal(denegado.status, 403, ruta);
  }

  await configurarPermisos(accesoBasico);
  const restringido = await request("/ventas/historial?page=1&soloPropias=false&autor=admin", { token });
  assert.deepEqual(restringido.data.items.map(({ id }) => id), [4, 2]);
  assert.equal(restringido.data.totalVendido, 200);
  assert.equal((await request("/ventas/5", { token })).status, 404);
});

test("editar, corregir pagos y borrar son operaciones limitadas al autor aunque comparta cliente", async () => {
  const token = firmar(vendedor);
  asignaciones.get(otroVendedor.id).add(cliente.id);
  const detalles = [{ id: 40, ventaId: 3, varianteId: 10, cantidad: 1, precioUnitario: 500, subtotal: 500 }];
  ventas[2].detalles = detalles;
  const detalle = await request("/ventas/3", { token: firmar(administrador) });
  const editar = {
    token, method: "PATCH", body: {
      version: detalle.data.versionEdicion, descuento: 0, usuarioId: vendedor.id,
      items: [{ detalleId: 40, varianteId: 10, cantidad: 1, precioUnitario: 500 }],
    },
  };
  const pago = { token, method: "PATCH", body: { formaPago: "EFECTIVO", montoPagado: 50 } };
  const borrar = { token, method: "DELETE" };
  await configurarPermisos({ modificarVentas: true, eliminarVentas: true });
  assert.equal((await request("/ventas/3", editar)).status, 404);
  assert.equal((await request("/ventas/3/pago", pago)).status, 404);
  assert.equal((await request("/ventas/1", borrar)).status, 404);
  assert.equal((await request("/ventas/3", borrar)).status, 404);
  assert.equal(ventas[2].montoPagado, 0);
  assert.equal((await request("/ventas/2/pago", pago)).data.montoPagado, 50);
  await configurarPermisos({ modificarVentas: true });
  assert.equal((await request("/ventas/4", borrar)).status, 403);
  await configurarPermisos({ eliminarVentas: true });
  assert.equal((await request("/ventas/2/pago", pago)).status, 403);
  assert.equal((await request("/ventas/4", borrar)).status, 200);
  assert.equal((await request("/ventas/4", { token })).status, 404);

  editar.token = firmar(administrador);
  editar.body.descuento = 10;
  const cambio = await request("/ventas/3", editar);
  assert.equal(cambio.status, 200, JSON.stringify(cambio.data));
  assert.equal(cambio.data.total, 490);
  assert.equal(cambio.data.usuario.id, otroVendedor.id);
  const correccion = await request("/ventas/3/pago", { ...pago, token: firmar(administrador) });
  assert.equal(correccion.data.saldoPendiente, 440);
  assert.equal(correccion.data.usuario.id, otroVendedor.id);
  const historial = eventos.filter(({ modulo }) => modulo === "Ventas");
  assert.deepEqual(historial.map(({ accion, usuarioId }) => [accion, usuarioId]), [
    ["Pago corregido", vendedor.id], ["Venta eliminada", vendedor.id],
    ["Venta modificada", administrador.id], ["Pago corregido", administrador.id],
  ]);
  assert.match(historial[1].detalle, /Venta #4.*75,00/);
  assert.match(historial[2].detalle, /Venta #3.*500,00.*→.*490,00.*Descuento.*10,00/);
  assert.match(historial[3].detalle, /Venta #3.*0,00.*→.*50,00/);
});

test("solo administración registra o modifica clientes y fija precios y listas", async () => {
  const token = firmar(vendedor);
  const alta = { token, method: "POST", body: { nombre: "Nuevo" } };
  await configurarPermisos(accesoCompleto);
  for (const [method, ruta] of [
    ["POST", "/clientes"], ["PUT", "/clientes/4"], ["PUT", "/clientes/5"],
    ["POST", "/listas-precio"], ["POST", "/precios-variantes"],
    ["POST", "/precios-variantes/por-producto"], ["PUT", "/precios-variantes/1"],
    ["DELETE", "/precios-variantes/1"],
  ]) {
    const resultado = await request(ruta, { ...alta, method });
    assert.equal(resultado.status, 403, `${method} ${ruta}`);
  }
  const admin = firmar(administrador);
  assert.equal((await request("/clientes", { ...alta, token: admin })).data.nombre, "Nuevo");
  const cambio = await request("/clientes/4", { token: admin, method: "PUT", body: { nombre: "Actualizado" } });
  assert.equal(cambio.data.nombre, "Actualizado");
  assert.equal((await request("/productos", alta)).data.nombre, "Nuevo");
  assert.equal((await request("/compras", { token })).status, 200);
});

test("un rol desconocido no recibe acceso aunque tenga marcados los permisos del vendedor", async () => {
  Object.assign(usuarios[1], { rol: "desconocido", permisos: accesoCompleto });
  for (const ruta of ["/ventas", "/clientes", "/cobranzas/resumen", "/auth/vendedores", "/reportes/dashboard"]) {
    assert.equal((await request(ruta, { token: firmar(vendedor) })).status, 403, ruta);
  }
});

test("un vendedor sin permiso de listado puede buscar y consultar solo a sus clientes al vender", async () => {
  const opciones = { token: firmar(vendedor) };
  const resultado = await request("/clientes/buscar?q=Comercio&vendedorId=3", opciones);
  assert.equal(resultado.status, 200);
  assert.deepEqual(resultado.data, [cliente]);
  assert.deepEqual((await request("/clientes/buscar?q=vecino", opciones)).data, []);
  assert.deepEqual((await request("/clientes/4", opciones)).data, cliente);
  assert.equal((await request("/clientes/5?usuarioId=3", opciones)).status, 404);
  assert.equal((await request("/clientes?page=1", opciones)).status, 403);

  const variantes = await request("/variantes", opciones);
  assert.equal(variantes.status, 200);
  assert.equal(variantes.data.items[0].id, variante.id);
});

test("administración puede asignar o quitar clientes sin afectar a otros vendedores", async () => {
  const opciones = { token: firmar(vendedor) };
  const ruta = "/clientes?page=1&limit=1&search=Comercio&usuarioId=3";
  const actual = await configurarPermisos({ clientes: true });
  assert.deepEqual(actual.clientesAsignados, [cliente]);
  const inicial = await request(ruta, opciones);
  assert.equal(inicial.status, 200);
  assert.deepEqual(inicial.data.items, [cliente]);
  assert.equal(inicial.data.total, 1);
  assert.deepEqual((await request("/clientes", opciones)).data, [cliente]);
  assert.equal((await request("/clientes?search=vecino", opciones)).data.total, 0);

  const compartido = await configurarPermisos({ clientes: true }, [4, 5]);
  assert.deepEqual(compartido.clientesAsignados, clientes);
  assert.equal((await request(ruta, opciones)).data.total, 2);
  assert.deepEqual((await request("/clientes/5", opciones)).data, otroCliente);
  const sinClientes = await configurarPermisos({ clientes: true }, []);
  assert.deepEqual(sinClientes.clientesAsignados, []);
  assert.deepEqual((await request("/clientes", opciones)).data, []);
  assert.deepEqual((await request("/clientes/buscar?q=Comercio", opciones)).data, []);
  assert.equal((await request("/clientes/4", opciones)).status, 404);
  assert.equal((await request("/clientes/5", opciones)).status, 404);
  assert.deepEqual((await request("/clientes/5", { token: firmar(otroVendedor) })).data, otroCliente);
  assert.deepEqual((await request("/clientes", { token: firmar(administrador) })).data, clientes);
});

test("las asignaciones inválidas no reemplazan la selección guardada", async () => {
  const token = firmar(administrador);
  for (const clienteIds of [null, "4", [0], [-1], [2.5], ["4"], [2147483648], [4, 4], [999]]) {
    const resultado = await request("/auth/vendedores/2/permisos", {
      token, method: "PATCH", body: { permisos: accesoCompleto, clienteIds },
    });
    assert.equal(resultado.status, 400, JSON.stringify(clienteIds));
  }
  const listado = await request("/auth/vendedores", { token });
  assert.deepEqual(listado.data[0].clientesAsignados, [cliente]);
  assert.deepEqual(listado.data[0].permisos, accesoBasico);
});

test("desasignar un cliente conserva el total personal sin revelar sus datos ni permitir cambios", async () => {
  const token = firmar(vendedor);
  asignaciones.get(otroVendedor.id).add(cliente.id);
  await configurarPermisos(accesoCompleto, []);
  const historial = await request("/ventas/historial?page=1", { token });
  assert.equal(historial.status, 200);
  assert.deepEqual(historial.data.items.map(({ id }) => id), [4, 2]);
  assert.equal(historial.data.totalVendido, 200);
  assert.ok(!JSON.stringify(historial.data).includes(cliente.nombre));
  const filtrado = await request("/ventas/historial?page=1&cliente=prueba", { token });
  assert.deepEqual(filtrado.data.items, []);
  assert.deepEqual((await request("/ventas", { token })).data, []);
  assert.equal((await request("/ventas/2", { token })).status, 404);
  assert.equal((await request("/ventas/2/pago", {
    token, method: "PATCH", body: { formaPago: "EFECTIVO", montoPagado: 50 },
  })).status, 404);
  assert.equal((await request("/ventas/2", { token, method: "DELETE" })).status, 404);
  assert.equal(ventas.length, 4);
  assert.equal(ventas[1].montoPagado, 0);
});

test("un vendedor solo puede registrar ventas a clientes asignados, incluso enviando el ID directamente", async () => {
  const token = firmar(vendedor);
  const registrar = (clienteId) => request("/ventas", {
    token, method: "POST", body: {
      clienteId, formaPago: "CUENTA_CORRIENTE", usuarioId: otroVendedor.id,
      items: [{ varianteId: variante.id, cantidad: 2 }],
    },
  });
  const desconocido = await registrar(otroCliente.id);
  assert.ok([403, 404].includes(desconocido.status), JSON.stringify(desconocido));
  assert.equal(ventas.length, 4);
  const propia = await registrar(cliente.id);
  assert.equal(propia.status, 200, JSON.stringify(propia.data));
  assert.equal(propia.data.usuarioId, vendedor.id);
  assert.equal(propia.data.clienteId, cliente.id);
  await configurarPermisos(accesoCompleto, []);
  assert.ok([403, 404].includes((await registrar(cliente.id)).status));
  assert.equal(ventas.length, 5);
});

test("aunque tenga todos los permisos el vendedor no puede aplicar descuentos ni cambiar precios", async () => {
  const token = firmar(vendedor);
  await configurarPermisos(accesoCompleto);
  const item = { varianteId: variante.id, cantidad: 2 };
  const venta = { clienteId: cliente.id, formaPago: "CUENTA_CORRIENTE", items: [item] };
  for (const cambios of [
    { descuento: 10 },
    { aumentoPorcentaje: 10 },
    { items: [{ ...item, precioEditado: 50 }] },
    { items: [{ ...item, precioEditado: 150 }] },
  ]) {
    const alta = await request("/ventas", { token, method: "POST", body: { ...venta, ...cambios } });
    assert.equal(alta.status, 403);
  }
  assert.equal(ventas.length, 4);
  for (const [ruta, method] of [
    ["/listas-precio", "POST"], ["/precios-variantes", "POST"],
    ["/precios-variantes/por-producto", "POST"], ["/precios-variantes/1", "PUT"],
    ["/precios-variantes/1", "DELETE"],
  ]) {
    assert.equal((await request(ruta, { token, method, body: { precio: 40 } })).status, 403, ruta);
  }
});

test("el vendedor puede editar cantidades a precio de lista y solo administración puede aplicar o quitar descuentos", async () => {
  await configurarPermisos(accesoCompleto);
  const token = firmar(vendedor);
  const admin = firmar(administrador);
  ventas[1].detalles = [{ id: 8, ventaId: 2, cantidad: 1, varianteId: variante.id, precioUnitario: 125, subtotal: 125 }];
  const editar = async (sesion, cantidad, precioUnitario, descuento) => {
    const detalle = await request("/ventas/2", { token: sesion });
    return request("/ventas/2", {
      token: sesion, method: "PATCH",
      body: { version: detalle.data.versionEdicion, descuento,
        items: [{ detalleId: 8, varianteId: variante.id, cantidad, precioUnitario }] },
    });
  };
  assert.equal((await editar(token, 1, 125, 25)).status, 403);
  assert.equal((await editar(token, 1, 100, 0)).status, 403);
  assert.equal((await editar(token, 2, 90, 0)).status, 403);
  assert.equal((await editar(token, 2, 100, 0)).data.total, 200);
  assert.equal((await editar(admin, 2, 100, 30)).data.total, 170);
  for (const descuento of [0, 20, 40]) {
    assert.equal((await editar(token, 2, 100, descuento)).status, 403);
  }
  assert.equal((await request("/ventas/2", { token, method: "DELETE" })).status, 403);
  const propia = await request("/ventas/historial?page=1", { token });
  assert.equal(propia.data.totalVendido, 245);
  assert.equal((await editar(admin, 2, 100, 0)).data.total, 200);
  assert.equal(ventas[1].usuarioId, vendedor.id);
});

test("el administrador conserva las ventas registradas antes de identificar al vendedor", async () => {
  const opciones = { token: firmar(administrador) };
  const listado = await request("/ventas", opciones);
  assert.equal(listado.status, 200);
  assert.deepEqual(listado.data.map(({ id }) => id), [4, 3, 2, 1]);

  const anterior = await request("/ventas/1", opciones);
  assert.equal(anterior.status, 200);
  assert.equal(anterior.data.total, 800);
  assert.equal(anterior.data.usuario, null);

  const reporte = await request("/reportes/dashboard", opciones);
  assert.equal(reporte.status, 200);
  assert.equal(reporte.data.resumen.total, 1500);
  assert.equal(reporte.data.resumen.cantidad, 4);
});

test("el reporte agrupa por autor, incluye ventas históricas y ordena por total vendido", async () => {
  ventas.push(crearVentaInicial(5, administrador.id, 180));
  usuarios.find(({ id }) => id === otroVendedor.id).activo = false;
  const { status, data } = await request("/reportes/dashboard", { token: firmar(administrador) });
  assert.equal(status, 200);
  assert.deepEqual(data.resumen, { total: 1680, cantidad: 5, promedio: 336 });
  assert.deepEqual(data.porAutor, [
    { usuario: null, cantidad: 1, total: 800, promedio: 800 },
    {
      usuario: { id: 3, nombre: "Celeste", username: "otro", rol: "vendedor" },
      cantidad: 1, total: 500, promedio: 500,
    },
    {
      usuario: { id: 2, nombre: "Bruno", username: "vendedor", rol: "vendedor" },
      cantidad: 2, total: 200, promedio: 100,
    },
    {
      usuario: { id: 1, nombre: "Ana", username: "admin", rol: "admin" },
      cantidad: 1, total: 180, promedio: 180,
    },
  ]);
});

test("el reporte usa los mismos filtros de autor que el historial en todas sus secciones", async () => {
  ventas.push(crearVentaInicial(5, administrador.id, 180));
  for (const venta of ventas) {
    venta.detalles = [{ varianteId: variante.id, cantidad: 1, subtotal: venta.total }];
  }
  const opciones = { token: firmar(administrador) };
  for (const [autor, autores, cantidad, total] of [
    ["admin", [1], 1, 180],
    ["vendedor", [3, 2], 3, 700],
    ["2", [2], 2, 200],
    ["sin-autor", [null], 1, 800],
  ]) {
    const { status, data } = await request(`/reportes/dashboard?autor=${autor}`, opciones);
    assert.equal(status, 200, autor);
    assert.equal(data.resumen.cantidad, cantidad, autor);
    assert.equal(data.resumen.total, total, autor);
    assert.equal(data.resumen.promedio, total / cantidad, autor);
    assert.deepEqual(data.porAutor.map(({ usuario }) => usuario?.id ?? null), autores, autor);
    assert.deepEqual(data.rankingClientes, [{ nombre: cliente.nombre, total }], autor);
    assert.deepEqual(data.topProductos, [{ nombre: "Marca Producto de prueba", cantidad, total }], autor);
  }
  const invalido = await request("/reportes/dashboard?autor=desconocido", opciones);
  assert.equal(invalido.status, 400);
});

test("el reporte combina vendedor y día argentino y devuelve totales en cero para un período vacío", async () => {
  ventas.find(({ id }) => id === 2).fecha = new Date("2026-11-03T02:59:59.999Z");
  ventas.find(({ id }) => id === 4).fecha = new Date("2026-11-04T02:59:59.999Z");
  const opciones = { token: firmar(administrador) };
  const dia = await request("/reportes/dashboard?autor=2&desde=2026-11-03&hasta=2026-11-03", opciones);
  assert.equal(dia.status, 200);
  assert.deepEqual(dia.data.resumen, { total: 75, cantidad: 1, promedio: 75 });
  assert.deepEqual(dia.data.porAutor.map(({ total }) => total), [75]);
  assert.deepEqual(dia.data.rankingClientes, [{ nombre: cliente.nombre, total: 75 }]);

  const vacio = await request("/reportes/dashboard?desde=2026-11-04", opciones);
  assert.equal(vacio.status, 200);
  assert.deepEqual(vacio.data.resumen, { total: 0, cantidad: 0, promedio: 0 });
  assert.deepEqual(vacio.data.porAutor, []);
  assert.deepEqual(vacio.data.rankingClientes, []);
  assert.deepEqual(vacio.data.topProductos, []);
});

test("administración puede elegir vendedores activos e inactivos con sus datos de identificación", async () => {
  usuarios.find(({ id }) => id === otroVendedor.id).activo = false;
  const opciones = { token: firmar(administrador) };
  const autores = await request("/ventas/autores", opciones);
  assert.equal(autores.status, 200);
  assert.deepEqual(autores.data, [
    { id: 2, nombre: "Bruno", username: "vendedor" },
    { id: 3, nombre: "Celeste", username: "otro" },
  ]);

  const historial = await request("/ventas/historial?autor=3", opciones);
  assert.equal(historial.status, 200);
  assert.deepEqual(historial.data.map(({ id }) => id), [3]);
  const autor = { id: 3, nombre: "Celeste", username: "otro", rol: "vendedor" };
  assert.deepEqual(historial.data[0].usuario, autor);
  const detalle = await request("/ventas/3", opciones);
  assert.equal(detalle.status, 200);
  assert.deepEqual(detalle.data.usuario, autor);
});

test("el historial de administración distingue los roles, el vendedor individual y las ventas sin autor", async () => {
  ventas.push(crearVentaInicial(5, administrador.id, 180));
  const opciones = { token: firmar(administrador) };
  for (const [autor, ids, totalVendido] of [
    ["", [5, 4, 3, 2, 1], 1680],
    ["admin", [5], 180],
    ["vendedor", [4, 3, 2], 700],
    ["2", [4, 2], 200],
    ["sin-autor", [1], 800],
  ]) {
    const { status, data } = await request(`/ventas/historial?page=1&autor=${autor}`, opciones);
    assert.equal(status, 200, autor);
    assert.deepEqual(data.items.map(({ id }) => id), ids, autor);
    assert.equal(data.total, ids.length, autor);
    assert.equal(data.totalVendido, totalVendido, autor);
    if (autor === "sin-autor") assert.equal(data.items[0].usuario, null);
    if (autor === "admin") {
      assert.deepEqual(data.items[0].usuario, { id: 1, nombre: "Ana", username: "admin", rol: "admin" });
    }
  }
});

test("el total del filtro por autor combina fecha y cliente e incluye todas las páginas", async () => {
  ventas.push(crearVentaInicial(5, administrador.id, 180));
  ventas.push({ ...crearVentaInicial(6, vendedor.id, 350), cliente: { nombre: "Otro comercio" } });
  const opciones = { token: firmar(administrador) };
  const ruta = "/ventas/historial?autor=vendedor&desde=2026-11-03&cliente=prueba&page=2&limit=1";
  const { status, data } = await request(ruta, opciones);
  assert.equal(status, 200);
  assert.deepEqual(data.items.map(({ id }) => id), [3]);
  assert.equal(data.total, 2);
  assert.equal(data.totalPages, 2);
  assert.equal(data.totalVendido, 575);

  const sinVentas = await request("/ventas/historial?autor=2&cliente=inexistente&page=1", opciones);
  assert.equal(sinVentas.status, 200);
  assert.deepEqual(sinVentas.data.items, []);
  assert.equal(sinVentas.data.totalVendido, 0);
});

test("administración recibe un error ante filtros de autor inválidos", async () => {
  const opciones = { token: firmar(administrador) };
  for (const autor of ["desconocido", "0", "-2", "2.5", "2147483648", "admin&autor=2"]) {
    const { status } = await request(`/ventas/historial?autor=${autor}&page=1`, opciones);
    assert.equal(status, 400, autor);
  }
});

test("el parámetro autor nunca amplía ni reemplaza el historial propio del vendedor", async () => {
  ventas.push(crearVentaInicial(5, administrador.id, 180));
  const opciones = { token: firmar(vendedor) };
  for (const autor of ["admin", "vendedor", "3", "sin-autor"]) {
    const { status, data } = await request(`/ventas/historial?autor=${autor}&page=1`, opciones);
    assert.equal(status, 200, autor);
    assert.deepEqual(data.items.map(({ id }) => id), [4, 2], autor);
    assert.equal(data.totalVendido, 200, autor);
    assert.ok(data.items.every((venta) => venta.usuario === undefined));
  }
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
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].usuarioId, vendedor.id);
  assert.equal(eventos[0].accion, "Venta creada");
  assert.match(eventos[0].detalle, /200,00/);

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
      permisos: accesoCompleto,
      clienteIds: [4, 5],
    },
  };
  const sinSesion = await request(ruta, alta);
  assert.equal(sinSesion.status, 401);

  const sinPermiso = await request(ruta, { ...alta, token: firmar(vendedor) });
  assert.equal(sinPermiso.status, 403);

  const duplicado = await request(ruta, {
    ...alta, token: firmar(administrador), body: { ...alta.body, clienteIds: [4, 4] },
  });
  assert.equal(duplicado.status, 400);

  const creado = await request(ruta, { ...alta, token: firmar(administrador) });
  assert.equal(creado.status, 201, JSON.stringify(creado.data));
  assert.equal(creado.data.rol, "vendedor");
  assert.deepEqual(creado.data.permisos, accesoCompleto);
  assert.deepEqual(creado.data.clientesAsignados, clientes);
  assert.equal(creado.data.password, undefined);

  const sesion = await request("/auth/login", { method: "POST", body: credenciales });
  assert.equal(sesion.status, 200);
  assert.equal(sesion.data.usuario.rol, "vendedor");
  assert.deepEqual(sesion.data.usuario.permisos, accesoCompleto);
  assert.deepEqual((await request("/clientes", { token: sesion.data.token })).data, clientes);
  const reporte = await request("/reportes/dashboard", { token: sesion.data.token });
  assert.equal(reporte.status, 403);
});

test("si no se eligieron clientes al crear un vendedor, su lista empieza vacía", async () => {
  const alta = await request("/auth/vendedores", {
    token: firmar(administrador), method: "POST", body: {
      nombre: "Sin asignaciones", username: "sin.clientes", email: "sin-cliente@example.test",
      password: "clave-de-prueba-sin-clientes", permisos: accesoCompleto,
    },
  });
  assert.equal(alta.status, 201);
  assert.deepEqual(alta.data.clientesAsignados, []);
  const token = firmar(alta.data);
  assert.deepEqual((await request("/clientes", { token })).data, []);
  assert.deepEqual((await request("/clientes/buscar?q=Comercio", { token })).data, []);
  assert.equal((await request("/clientes/4", { token })).status, 404);
});

const cuentaPrueba = {
  nombre: "Cuenta de prueba",
  username: "prueba.cuenta",
  email: "prueba.cuenta@example.test",
  password: "clave-inicial-prueba",
  permisos: accesoCompleto,
  clienteIds: [4, 5],
};

async function crearCuentaPrueba() {
  const alta = await request("/auth/vendedores", {
    token: firmar(administrador), method: "POST", body: cuentaPrueba,
  });
  assert.equal(alta.status, 201);
  assert.equal(alta.data.puedeEliminar, true);
  for (const campo of ["password", "versionSesion", "tuvoVentas", "_count"]) {
    assert.equal(alta.data[campo], undefined);
  }
  return alta.data;
}

function loginPrueba(password = cuentaPrueba.password) {
  return request("/auth/login", { method: "POST", body: { username: cuentaPrueba.username, password } });
}

function gestionarCuenta(id, accion, body) {
  return request(`/auth/vendedores/${id}${accion}`, {
    token: firmar(administrador), method: accion ? "PATCH" : "DELETE", body,
  });
}

test("solo un administrador puede gestionar otra cuenta de vendedor y nunca una cuenta de administrador", async () => {
  await configurarPermisos(accesoCompleto);
  const anterior = structuredClone(usuarios);
  for (const [accion, body] of [
    ["/estado", { activo: false }],
    ["/password", { password: "otra-clave-prueba" }],
    ["", undefined],
  ]) {
    const ruta = `/auth/vendedores/2${accion}`;
    const opciones = { method: accion ? "PATCH" : "DELETE", body };
    assert.equal((await request(ruta, opciones)).status, 401);
    for (const cuenta of [vendedor, otroVendedor, { ...vendedor, rol: "admin" }]) {
      assert.equal((await request(ruta, { ...opciones, token: firmar(cuenta) })).status, 403);
    }
    for (const [id, esperado] of [[1, 404], [999, 404], [0, 400], ["abc", 400], [2147483648, 400]]) {
      const respuesta = await gestionarCuenta(id, accion, body);
      assert.equal(respuesta.status, esperado, `${opciones.method} ${id}${accion}`);
    }
  }
  assert.deepEqual(usuarios, anterior);
});

test("desactivar y reactivar preserva permisos, clientes y ventas e invalida las sesiones anteriores", async () => {
  const cuenta = await crearCuentaPrueba();
  const tokenAnterior = firmar(cuenta);
  const sesion = await loginPrueba();
  assert.equal(sesion.status, 200);
  const venta = await request("/ventas", {
    token: sesion.data.token, method: "POST",
    body: { clienteId: 4, formaPago: "CUENTA_CORRIENTE", items: [{ varianteId: 10, cantidad: 1 }] },
  });
  assert.equal(venta.status, 200);
  const tokens = [sesion.data.token, tokenAnterior];
  for (const token of tokens) assert.equal((await request("/auth/me", { token })).status, 200);
  const datosPublicos = {
    id: cuenta.id, nombre: cuenta.nombre, username: cuenta.username, rol: "vendedor",
    permisos: accesoCompleto, clientesAsignados: clientes, puedeEliminar: false,
  };
  const desactivada = await gestionarCuenta(cuenta.id, "/estado", {
    activo: false, rol: "admin", permisos: accesoBasico, clienteIds: [], versionSesion: 0,
  });
  assert.equal(desactivada.status, 200);
  assert.deepEqual(desactivada.data, { ...datosPublicos, activo: false });
  for (const token of tokens) assert.equal((await request("/ventas", { token })).status, 401);
  assert.equal((await loginPrueba()).status, 403);
  const reactivada = await gestionarCuenta(cuenta.id, "/estado", { activo: true });
  assert.equal(reactivada.status, 200);
  assert.deepEqual(reactivada.data, { ...datosPublicos, activo: true });
  for (const token of tokens) assert.equal((await request("/auth/me", { token })).status, 401);
  const nuevaSesion = await loginPrueba();
  assert.equal(nuevaSesion.status, 200);
  const opciones = { token: nuevaSesion.data.token };
  assert.deepEqual((await request("/clientes", opciones)).data, clientes);
  assert.deepEqual((await request("/ventas", opciones)).data.map(({ id }) => id), [venta.data.id]);
});

test("cambiar la contraseña invalida la anterior y las sesiones abiertas sin alterar los demás datos", async () => {
  const cuenta = await crearCuentaPrueba();
  const anterior = await loginPrueba();
  const nuevaClave = "ñ".repeat(36);
  const cambio = await gestionarCuenta(cuenta.id, "/password", {
    password: nuevaClave, activo: false, rol: "admin", clienteIds: [], permisos: accesoBasico,
  });
  assert.equal(cambio.status, 200);
  assert.deepEqual(cambio.data, {
    id: cuenta.id, nombre: cuenta.nombre, username: cuenta.username, rol: "vendedor",
    activo: true, permisos: accesoCompleto, clientesAsignados: clientes, puedeEliminar: true,
  });
  assert.notEqual(buscarUsuario({ id: cuenta.id }).password, nuevaClave);
  assert.equal((await loginPrueba()).status, 401);
  for (const token of [anterior.data.token, firmar(cuenta)]) {
    assert.equal((await request("/auth/me", { token })).status, 401);
  }
  const actual = await loginPrueba(nuevaClave);
  assert.equal(actual.status, 200);
  const sesion = await request("/auth/me", { token: actual.data.token });
  assert.equal(sesion.status, 200);
  assert.deepEqual(sesion.data.user, {
    id: cuenta.id, nombre: cuenta.nombre, username: cuenta.username, rol: "vendedor", permisos: accesoCompleto,
  });
  assert.deepEqual(sesion.data.user, actual.data.usuario);
  assert.equal((await request("/ventas", { token: firmar(vendedor) })).status, 200);
});

test("las altas y los cambios validan las claves y el estado antes de modificar la cuenta", async () => {
  const antes = structuredClone(usuarios);
  for (const password of [undefined, 12345678, "1234567", "        ", "a".repeat(73), "ñ".repeat(37)]) {
    const alta = await request("/auth/vendedores", {
      token: firmar(administrador), method: "POST", body: { ...cuentaPrueba, password },
    });
    assert.equal(alta.status, 400);
    const cambio = await gestionarCuenta(2, "/password", { password });
    assert.equal(cambio.status, 400);
  }
  for (const activo of [undefined, null, 1, 0, "false", "true", []]) {
    assert.equal((await gestionarCuenta(2, "/estado", { activo })).status, 400);
  }
  assert.deepEqual(usuarios, antes);
});

test("eliminar una cuenta de prueba revoca su sesión y mantiene los clientes y las demás asignaciones", async () => {
  const cuenta = await crearCuentaPrueba();
  const sesion = await loginPrueba();
  const resultado = await gestionarCuenta(cuenta.id, "");
  assert.equal(resultado.status, 200);
  assert.deepEqual(resultado.data, { ok: true });
  assert.equal((await request("/auth/me", { token: sesion.data.token })).status, 401);
  assert.equal((await loginPrueba()).status, 401);
  assert.equal((await gestionarCuenta(cuenta.id, "")).status, 404);
  assert.equal(asignaciones.has(cuenta.id), false);
  assert.deepEqual(eventos.map(({ accion, username }) => [accion, username]), [
    ["Vendedor creado", administrador.username],
    ["Inicio de sesión", cuenta.username],
    ["Vendedor eliminado", administrador.username],
  ]);
  assert.ok(eventos[2].detalle.includes(cuenta.username));
  const historial = JSON.stringify(eventos);
  for (const privado of [cuentaPrueba.password, cuentaPrueba.email, sesion.data.token, "$2b$"]) {
    assert.equal(historial.includes(privado), false);
  }
  const admin = { token: firmar(administrador) };
  assert.deepEqual((await request("/clientes", admin)).data, clientes);
  const listado = await request("/auth/vendedores", admin);
  assert.deepEqual(listado.data.map(({ id, clientesAsignados }) => [id, clientesAsignados]), [
    [2, [cliente]], [3, [otroCliente]],
  ]);
});

test("las ventas y los ajustes impiden eliminar incluso una cuenta desactivada", async () => {
  // La relación por sí sola también debe proteger ventas registradas antes de la migración.
  usuarios[1].tuvoVentas = false;
  const cuenta = await crearCuentaPrueba();
  ajustesCuenta.push({ id: 1, usuarioId: cuenta.id, clienteId: 4, monto: 125 });
  const anteriores = structuredClone(ventas);
  for (const id of [vendedor.id, cuenta.id]) {
    const inactiva = await gestionarCuenta(id, "/estado", { activo: false });
    assert.equal(inactiva.data.puedeEliminar, false);
    assert.equal((await gestionarCuenta(id, "")).status, 409);
  }
  assert.deepEqual(ventas, anteriores);
  assert.equal(ajustesCuenta[0].usuarioId, cuenta.id);
  const lista = await request("/auth/vendedores", { token: firmar(administrador) });
  assert.deepEqual(lista.data.filter((u) => !u.activo).map((u) => u.id), [vendedor.id, cuenta.id]);
});

test("una cuenta que registró una venta sigue protegida después de borrar su última venta", async () => {
  const cuenta = await crearCuentaPrueba();
  const token = firmar(cuenta);
  const venta = await request("/ventas", {
    token, method: "POST", body: { formaPago: "EFECTIVO", items: [{ varianteId: 10, cantidad: 2 }] },
  });
  assert.equal(venta.status, 200);
  assert.equal((await request(`/ventas/${venta.data.id}`, { token, method: "DELETE" })).status, 200);
  assert.deepEqual((await request("/ventas", { token })).data, []);
  const lista = await request("/auth/vendedores", { token: firmar(administrador) });
  assert.equal(lista.data.find((u) => u.id === cuenta.id).puedeEliminar, false);
  assert.equal((await gestionarCuenta(cuenta.id, "")).status, 409);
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
