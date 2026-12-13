import assert from "node:assert/strict";
import { test } from "node:test";
import { crearPdfProductos } from "../src/pages/productos/pdfProductos.js";

const lista = { id: 1, nombre: "Minorista" };
const variante = {
  nombre: "Limón",
  producto: { id: 1, nombre: "Jabón líquido", categoria: "Limpieza" },
  stock: 987651,
  stockMinimo: 987652,
  precios: [
    { listaPrecioId: 1, cantidadMinima: 12, precio: 1199 },
    { listaPrecioId: 1, cantidadMinima: 1, precio: 1234.5 },
    { listaPrecioId: 2, cantidadMinima: 1, precio: 987653.25 },
  ],
};

test("la lista de precios conserva sus escalas y omite el stock y las demás listas", () => {
  const fueraDeLista = { ...variante, nombre: "Naranja", precios: [variante.precios[2]] };
  const otroProducto = { ...variante, nombre: "Lavanda", producto: { id: 2, nombre: "Perfume textil" } };
  const fecha = new Date("2026-12-13T02:00:00Z");
  const contenido = crearPdfProductos([fueraDeLista, otroProducto, variante], { listaPrecio: lista, fecha }).output();

  assert.ok(contenido.startsWith("%PDF-"));
  for (const texto of ["Minorista", "12/12/2026", "Jabón líquido · Limpieza", "Limón", "Naranja", "Consultar"]) {
    assert.ok(contenido.includes(`(${texto})`), `Falta ${texto}`);
  }
  let posicion = -1;
  for (const texto of ["Jabón líquido · Limpieza", "Limón", "Naranja", "Perfume textil", "Lavanda"]) {
    const siguiente = contenido.indexOf(`(${texto})`);
    assert.ok(siguiente > posicion, `La posición de ${texto} es incorrecta`);
    posicion = siguiente;
  }

  assert.equal(contenido.match(/\(Limón\)/g)?.length, 1);
  const primeraEscala = contenido.indexOf("($ 1.234,50)");
  assert.ok(primeraEscala >= 0);
  assert.ok(contenido.indexOf("($ 1.199,00)") > primeraEscala);
  assert.doesNotMatch(contenido, /98765[12]|987\.653,25|\(Stock\)/);
});

test("el catálogo con precios combina las escalas de cualquier lista por variante", () => {
  const varianteConDuplicado = {
    ...variante,
    precios: [
      ...variante.precios,
      { listaPrecioId: 3, cantidadMinima: 1, precio: 1234.5 },
      { listaPrecioId: 3, cantidadMinima: 6, precio: 999 },
    ],
  };
  const varianteDeOtraLista = {
    ...variante,
    nombre: "Naranja",
    precios: [{ listaPrecioId: 3, cantidadMinima: 6, precio: 1250 }],
  };
  const sinPrecio = { ...variante, nombre: "Pomelo", precios: [] };
  const contenido = crearPdfProductos([varianteConDuplicado, varianteDeOtraLista, sinPrecio], { conPrecios: true }).output();

  assert.match(contenido, /\(Catálogo con precios\)/);
  assert.equal(contenido.match(/\(\$ 1\.234,50\)/g)?.length, 1);
  assert.match(contenido, /\(Limón\)[\s\S]*\(\$ 1\.234,50\)[\s\S]*\(\$ 987\.653,25\)[\s\S]*\(\$ 999,00\)[\s\S]*\(\$ 1\.199,00\)/);
  assert.match(contenido, /\(Naranja\)[\s\S]*\(\$ 1\.250,00\)[\s\S]*\(Pomelo\)[\s\S]*\(Consultar\)/);
});

test("el catálogo sin precios conserva todas sus variantes y repite los encabezados", () => {
  const variantes = Array.from({ length: 105 }, (_, indice) => ({
    ...variante,
    nombre: `VARIANTE-${String(indice).padStart(3, "0")}`,
  }));
  const doc = crearPdfProductos(variantes);
  const contenido = doc.output();
  const paginas = doc.getNumberOfPages();

  assert.ok(paginas > 1);
  assert.ok(contenido.includes("Catálogo de productos"));
  assert.doesNotMatch(contenido, /Precio unitario|1\.234,50|Consultar/);
  for (const item of variantes) {
    assert.ok(contenido.includes(`(${item.nombre})`), `Falta ${item.nombre}`);
  }
  for (let pagina = 1; pagina <= paginas; pagina += 1) {
    const texto = doc.internal.pages[pagina].join("\n");
    assert.ok(texto.includes("(Jabón líquido · Limpieza)"));
    assert.match(texto, /\(VARIANTE-\d{3}\)/);
    assert.ok(texto.includes(`(Página ${pagina} de ${paginas})`));
  }
});

test("el encabezado del siguiente producto pasa de página junto con su primera variante", () => {
  const variantes = Array.from({ length: 26 }, (_, indice) => ({
    ...variante,
    nombre: `VARIANTE-${indice}`,
  }));
  variantes.push({ ...variante, nombre: "Lavanda", producto: { id: 2, nombre: "Perfume textil" } });

  const doc = crearPdfProductos(variantes);
  assert.equal(doc.getNumberOfPages(), 2);
  const primeraPagina = doc.internal.pages[1].join("\n");
  const segundaPagina = doc.internal.pages[2].join("\n");
  assert.ok(primeraPagina.includes("(VARIANTE-25)"));
  assert.ok(!primeraPagina.includes("(Perfume textil)"));
  assert.match(segundaPagina, /\(Perfume textil\)[\s\S]*\(Lavanda\)/);
});
