import assert from "node:assert/strict";
import { test } from "node:test";
import { crearReporteVentasPDF } from "../src/pages/reportes/pdfReporteVentas.js";

test("el reporte conserva filtros, roles, históricos y el promedio por venta con centavos", () => {
  const doc = crearReporteVentasPDF({
    desde: "2026-12-01",
    hasta: "2026-12-14",
    autor: "Todas las ventas",
    data: {
      resumen: { cantidad: 4, total: 1234.5, promedio: 308.625 },
      porAutor: [
        { usuario: { nombre: "Ana", username: "ana", rol: "admin" }, cantidad: 2, total: 900, promedio: 450 },
        { usuario: { nombre: "Luis", username: "luis", rol: "vendedor" }, cantidad: 1, total: 334, promedio: 334 },
        { usuario: null, cantidad: 1, total: 0.5, promedio: 0.5 },
      ],
    },
  });
  const contenido = doc.output();
  assert.ok(contenido.startsWith("%PDF-"));
  for (const texto of [
    "Del 01/12/2026 al 14/12/2026", "Todas las ventas", "$ 1.234,50", "$ 308,63",
    "@ana", "Administrador", "@luis", "Vendedor", "Sin autor registrado", "$ 0,50",
  ]) {
    assert.ok(contenido.includes(texto), `Falta ${texto}`);
  }
});

test("el PDF de varias páginas incluye cada persona y repite el filtro y los encabezados", () => {
  const porAutor = Array.from({ length: 65 }, (_, indice) => ({
    usuario: { nombre: "Ventas", username: `ventas${String(indice).padStart(3, "0")}`, rol: "vendedor" },
    cantidad: 1, total: 100, promedio: 100,
  }));
  const doc = crearReporteVentasPDF({
    desde: "2026-12-01",
    autor: "Todos los vendedores",
    data: { resumen: { cantidad: 65, total: 6500, promedio: 100 }, porAutor },
  });
  const paginas = doc.getNumberOfPages();
  assert.ok(paginas > 1);
  const contenido = doc.output();
  for (const { usuario } of porAutor) assert.ok(contenido.includes(`@${usuario.username}`));
  for (let pagina = 1; pagina <= paginas; pagina += 1) {
    const texto = doc.internal.pages[pagina].join("\n");
    assert.ok(texto.includes("Desde el 01/12/2026"));
    assert.ok(texto.includes("Todos los vendedores"));
    assert.ok(texto.includes("Nombre y usuario"));
    assert.ok(texto.includes(`Página ${pagina} de ${paginas}`));
  }
});

test("el PDF indica cuando ningún registro coincide con el filtro", () => {
  const doc = crearReporteVentasPDF({
    hasta: "2026-11-01",
    autor: "Administradores",
    data: { resumen: { cantidad: 0, total: 0, promedio: 0 }, porAutor: [] },
  });
  const contenido = doc.output();
  assert.ok(contenido.includes("Hasta el 01/11/2026"));
  assert.ok(contenido.includes("Administradores"));
  assert.ok(contenido.includes("Sin ventas para los filtros seleccionados."));
  assert.ok(contenido.includes("$ 0,00"));
});
