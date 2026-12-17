-- Sin referencias a Usuario. Los eventos sobreviven al borrado de una cuenta
-- y al reemplazo de los datos operativos desde una copia de seguridad.
CREATE TABLE "Auditoria" (
    "id" SERIAL PRIMARY KEY,
    "fecha" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuarioId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "rol" TEXT NOT NULL,
    "modulo" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "detalle" TEXT NOT NULL
);

CREATE INDEX "Auditoria_fecha_id_idx" ON "Auditoria" ("fecha", "id");
CREATE INDEX "Auditoria_modulo_fecha_id_idx" ON "Auditoria" ("modulo", "fecha", "id");
