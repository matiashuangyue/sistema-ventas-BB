BEGIN;

ALTER TABLE "Venta" ADD COLUMN "usuarioId" INTEGER;

CREATE INDEX "Venta_usuarioId_fecha_idx" ON "Venta"("usuarioId", "fecha");

ALTER TABLE "Venta"
ADD CONSTRAINT "Venta_usuarioId_fkey"
FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
