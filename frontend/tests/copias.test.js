import assert from "node:assert/strict";
import { test } from "node:test";
import { nombreDescarga, resumenValido, validarArchivo } from "../src/pages/copias/archivos.js";

test("la copia descargada tiene fecha y hora locales y se puede volver a elegir", () => {
  const name = nombreDescarga(new Date(2026, 0, 3, 23, 4, 5));
  assert.equal(name, "ventas_2026-01-03_23-04-05.bbbackup");
  assert.equal(validarArchivo({ name, size: 1024 }), "");
});

test("la selección descarta otras extensiones, archivos vacíos y copias de más de 50 MiB", () => {
  const name = "archivo.BBBACKUP";
  const limite = 50 * 1024 * 1024;
  assert.equal(validarArchivo({ name, size: limite }), "");
  assert.match(validarArchivo({ name, size: limite + 1 }), /50 MB/);
  assert.match(validarArchivo({ name, size: 0 }), /vacío/);
  assert.match(validarArchivo({ name: "archivo.bbbackup.txt", size: 100 }), /\.bbbackup/);
});

test("solo se habilita la confirmación con fecha, huella y todas las cantidades válidas", () => {
  const resumen = {
    creadoEn: "2026-12-16T20:45:23.456Z",
    huella: "ejemplo",
    cantidades: {
      clientes: 4, productos: 3, usuarios: 2, variantes: 5, ventas: 1, compras: 0, cobros: 0, ajustes: 0,
    },
  };
  assert.equal(resumenValido(resumen), true);
  assert.equal(resumenValido(null), false);
  assert.equal(resumenValido({ ...resumen, creadoEn: "fecha inválida" }), false);
  assert.equal(resumenValido({ ...resumen, huella: "" }), false);
  for (const ventas of [undefined, "1", -1, 1.5]) {
    assert.equal(resumenValido({ ...resumen, cantidades: { ...resumen.cantidades, ventas } }), false);
  }
});
