export const categorias = {
  productos: "Productos",
  variantes: "Variantes",
  clientes: "Clientes",
  usuarios: "Usuarios",
  ventas: "Ventas",
  compras: "Compras",
  cobros: "Cobros",
  ajustes: "Ajustes de cuenta",
};

export function nombreDescarga(fecha = new Date()) {
  const local = new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60_000);
  const marca = local.toISOString().slice(0, 19).replace("T", "_").replaceAll(":", "-");
  return `ventas_${marca}.bbbackup`;
}

export function validarArchivo(archivo) {
  if (!archivo.name.toLowerCase().endsWith(".bbbackup")) return "Elegí un archivo .bbbackup.";
  if (!archivo.size) return "El archivo está vacío. Elegí otra copia.";
  if (archivo.size > 50 * 1024 * 1024) return "El archivo supera el límite de 50 MB.";
  return "";
}

export function resumenValido(datos) {
  return typeof datos?.creadoEn === "string" && Number.isFinite(Date.parse(datos.creadoEn))
    && typeof datos.huella === "string" && datos.huella.length > 0
    && Object.keys(categorias).every((clave) => {
      const cantidad = datos.cantidades?.[clave];
      return Number.isSafeInteger(cantidad) && cantidad >= 0;
    });
}
