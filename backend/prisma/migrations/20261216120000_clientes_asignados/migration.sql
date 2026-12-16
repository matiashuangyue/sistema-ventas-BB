CREATE TABLE "ClienteVendedor" (
  "usuarioId" INTEGER NOT NULL REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "clienteId" INTEGER NOT NULL REFERENCES "Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("usuarioId", "clienteId")
);

CREATE INDEX "ClienteVendedor_clienteId_idx" ON "ClienteVendedor"("clienteId");
