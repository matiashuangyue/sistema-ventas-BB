import assert from "node:assert/strict";
import { test } from "node:test";
import { fechaHoraArgentina, parametrosAuditoria, puedeVerAuditoria } from "../src/pages/auditoria/consulta.js";

test("solo la cuenta administrador con rol de administración ve el registro", () => {
  assert.equal(puedeVerAuditoria({ rol: "admin", username: "administrador" }), true);
  for (const usuario of [
    null,
    { rol: "admin", username: "admin", nombre: "administrador" },
    { rol: "admin", username: "Administrador" },
    { rol: "vendedor", username: "administrador", permisos: { auditoria: true } },
  ]) {
    assert.equal(puedeVerAuditoria(usuario), false);
  }
});

test("la consulta admite @usuario, conserva filtros al paginar y codifica los textos", () => {
  const params = parametrosAuditoria({
    usuario: " @ana ", buscar: " Venta #1 & 2 ", modulo: "Ventas",
    desde: "2026-12-01", hasta: "2026-12-15",
  }, 2);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(params.toString())), {
    page: "2", limit: "25", usuario: "ana", buscar: "Venta #1 & 2", modulo: "Ventas",
    desde: "2026-12-01", hasta: "2026-12-15",
  });
  assert.deepEqual(Object.fromEntries(parametrosAuditoria({ usuario: "  ", modulo: "" }, 1)), {
    page: "1", limit: "25",
  });
});

test("la fecha de los eventos cambia a medianoche de Argentina", () => {
  assert.deepEqual(fechaHoraArgentina("2026-12-16T02:59:59Z"), { fecha: "15/12/2026", hora: "23:59:59" });
  assert.deepEqual(fechaHoraArgentina("2026-12-16T03:00:00Z"), { fecha: "16/12/2026", hora: "00:00:00" });
});
