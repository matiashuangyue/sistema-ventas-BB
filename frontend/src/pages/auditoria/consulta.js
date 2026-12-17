export function puedeVerAuditoria(usuario) {
  return usuario?.rol === "admin" && usuario.username === "administrador";
}

export function parametrosAuditoria(filtros, page) {
  const params = new URLSearchParams({ page, limit: 25 });
  for (const clave of ["usuario", "modulo", "buscar", "desde", "hasta"]) {
    let valor = filtros[clave]?.trim();
    if (clave === "usuario") valor = valor?.replace(/^@/, "");
    if (valor) params.set(clave, valor);
  }
  return params;
}

const timeZone = "America/Argentina/Buenos_Aires";
const fecha = new Intl.DateTimeFormat("es-AR", {
  timeZone, day: "2-digit", month: "2-digit", year: "numeric",
});
const hora = new Intl.DateTimeFormat("es-AR", { timeZone, timeStyle: "medium", hourCycle: "h23" });

export function fechaHoraArgentina(iso) {
  const instante = new Date(iso);
  return { fecha: fecha.format(instante), hora: hora.format(instante) };
}
