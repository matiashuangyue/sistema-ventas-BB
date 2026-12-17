const assert = require("node:assert/strict");
const { beforeEach, test } = require("node:test");

const autor = { id: 7, nombre: "Ana", username: "ana", rol: "admin" };
let estado;
let fallarAuditoria;

// Las escrituras solo están disponibles en el cliente de la transacción.
const prisma = {
  precioVariante: { findFirst: () => estado.precio },
  async $transaction(operacion) {
    const copia = structuredClone(estado);
    const resultado = await operacion({
      auditoria: {
        create({ data }) {
          if (fallarAuditoria) throw new Error("No se pudo insertar");
          copia.eventos.push(data);
        },
      },
      $queryRaw(sql, id) {
        assert.match(sql.join("?"), /FOR UPDATE/);
        const fila = sql[0].includes('"Variante"') ? copia.variante : copia.precio;
        return fila.id === id ? [{ ...fila }] : [];
      },
      variante: {
        update: ({ data }) => Object.assign(copia.variante, data),
      },
      precioVariante: {
        update: ({ data }) => Object.assign(copia.precio, { precio: data.precio }),
        delete: () => copia.precio,
      },
      cliente: {
        create: ({ data }) => ({ id: 8, ...data }),
        update: ({ where, data }) => ({ ...where, ...data }),
      },
    });
    estado = copia;
    return resultado;
  },
};

const ruta = require.resolve("../src/lib/prisma");
require.cache[ruta] = { id: ruta, filename: ruta, loaded: true, exports: prisma };
const { conAutor } = require("../src/modules/auditoria/services/registro");
const clientes = require("../src/modules/clientes/services/clientes.service");
const variantes = require("../src/modules/variantes/services/variantes.service");
const precios = require("../src/modules/precios-variantes/services/precios-variantes.service");

beforeEach(() => {
  estado = {
    variante: { id: 2, nombre: "Azul", productoId: 4, stock: 25 },
    precio: { id: 3, varianteId: 2, listaPrecioId: 5, cantidadMinima: 10, precio: 80 },
    eventos: [],
  };
  fallarAuditoria = false;
});

test("el ajuste de stock conserva el autor y las cantidades antes y después", async () => {
  const vendedor = { ...autor, rol: "vendedor" };
  const actual = await conAutor(vendedor, () => variantes.actualizarStock(2, { stock: 0 }));
  assert.equal(actual.stock, 0);
  assert.equal(estado.eventos.length, 1);
  const [evento] = estado.eventos;
  assert.equal(evento.usuarioId, vendedor.id);
  assert.equal(evento.rol, vendedor.rol);
  assert.equal(evento.modulo, "Productos");
  assert.match(evento.detalle, /#2.*Azul.*25 → 0/);
});

test("una operación rechazada o un error de auditoría no deja cambios parciales", async () => {
  await conAutor(autor, async () => {
    await assert.rejects(variantes.actualizarStock(2, { stock: -1 }), { statusCode: 400 });
    fallarAuditoria = true;
    await assert.rejects(variantes.actualizarStock(2, { stock: 4 }), { statusCode: 500 });
    await assert.rejects(precios.actualizarPrecioVariante(3, { precio: 50 }), { statusCode: 500 });
  });
  assert.equal(estado.variante.stock, 25);
  assert.equal(estado.precio.precio, 80);
  assert.deepEqual(estado.eventos, []);
});

test("editar la escala y borrar el precio dejan un evento por operación", async () => {
  await conAutor(autor, async () => {
    await precios.guardarPrecioVariante({ ...estado.precio, precio: 120 });
    await precios.eliminarPrecioVariante(3);
  });
  assert.deepEqual(estado.eventos.map((e) => e.accion), ["Precio actualizado", "Precio eliminado"]);
  assert.match(estado.eventos[0].detalle, /Variante #2.*Lista #5.*80.*→.*120/);
  assert.match(estado.eventos[1].detalle, /#3.*120/);
});

test("los datos de contacto y las notas del cliente quedan fuera de la auditoría", async () => {
  const datos = { nombre: "El Molino", telefono: "privado", email: "privado", observaciones: "privado" };
  await conAutor(autor, async () => {
    const cliente = await clientes.crearCliente(datos);
    await clientes.actualizarCliente(cliente.id, { ...datos, nombre: "El Mirador" });
  });
  assert.deepEqual(estado.eventos.map((e) => e.detalle), ["Cliente #8 (El Molino)", "Cliente #8 (El Mirador)"]);
  assert.doesNotMatch(JSON.stringify(estado.eventos), /privado/);
});
