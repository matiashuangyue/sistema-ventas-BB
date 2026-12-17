const cuentaAuditoria = { username: "administrador", rol: "admin" };

function esTitular(usuario) {
  return usuario.username === cuentaAuditoria.username && usuario.rol === cuentaAuditoria.rol;
}

module.exports = { cuentaAuditoria, esTitular };
