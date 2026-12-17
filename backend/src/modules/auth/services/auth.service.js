const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const env = require("../../../config/env");
const AppError = require("../../../shared/errors/app-error");
const logger = require("../../../shared/logger/logger");
const authRepository = require("../repositories/auth.repository");
const { conAuditoria, registrarEvento } = require("../../auditoria/services/registro");

const etiquetasPermisos = {
  modificarVentas: "modificar ventas",
  eliminarVentas: "eliminar ventas",
  cobranzas: "cobranzas",
  clientes: "clientes",
  productos: "productos",
};
const PERMISOS_VENDEDOR = Object.keys(etiquetasPermisos);

function cuenta(usuario) {
  return `@${usuario.username} (#${usuario.id})`;
}

function describirPermisos(vendedor) {
  const extras = PERMISOS_VENDEDOR.filter((p) => vendedor.permisos?.[p] === true)
    .map((p) => etiquetasPermisos[p]);
  const cantidad = vendedor.clientesAsignados.length;
  const asignaciones = cantidad === 1 ? "1 cliente asignado" : `${cantidad} clientes asignados`;
  return `${cuenta(vendedor)} · ${extras.join(", ") || "Solo venta"} · ${asignaciones}`;
}

function normalizarPermisos(permisos) {
  return Object.fromEntries(
    PERMISOS_VENDEDOR.map((clave) => [clave, permisos?.[clave] === true]),
  );
}

function validarPermisos(permisos) {
  if (
    !permisos || typeof permisos !== "object" || Array.isArray(permisos) ||
    Object.keys(permisos).length !== PERMISOS_VENDEDOR.length ||
    !PERMISOS_VENDEDOR.every((clave) => Object.hasOwn(permisos, clave) && typeof permisos[clave] === "boolean")
  ) {
    throw new AppError("Los permisos deben incluir las cinco opciones con valores booleanos");
  }
}

function validarClientes(ids) {
  if (ids === undefined) return;
  if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id) || id <= 0 || id > 2147483647)
      || new Set(ids).size !== ids.length) {
    throw new AppError("Revisá los clientes asignados. Cada cliente debe aparecer una sola vez.");
  }
}

function usuarioDeSesion(usuario) {
  return {
    id: usuario.id,
    nombre: usuario.nombre,
    username: usuario.username,
    rol: usuario.rol,
    ...(usuario.rol === "vendedor" && { permisos: normalizarPermisos(usuario.permisos) }),
  };
}

async function obtenerUsuarioDeSesion(id, versionSesion = 0) {
  const usuario = await authRepository.findSessionUser(id);
  // Las sesiones emitidas antes de esta migración corresponden a la versión inicial.
  if (!usuario?.activo || (usuario.versionSesion ?? 0) !== versionSesion) return null;
  return usuarioDeSesion(usuario);
}

function puedeEliminarVendedor(usuario) {
  return !usuario.tuvoVentas && usuario._count.ventas === 0 && usuario._count.ajustesCuenta === 0;
}

function vendedorPublico(usuario) {
  return {
    ...usuarioDeSesion(usuario),
    activo: usuario.activo,
    puedeEliminar: puedeEliminarVendedor(usuario),
    clientesAsignados: (usuario.clientesAsignados ?? []).map(({ cliente }) => cliente),
  };
}

async function listarVendedores() {
  const vendedores = await authRepository.findVendedores();
  return vendedores.map(vendedorPublico);
}

function validarIdVendedor(id) {
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) {
    throw new AppError("ID de vendedor inválido");
  }
  return Number(id);
}

function validarClaveVendedor(password) {
  if (typeof password !== "string" || !password.trim() || Array.from(password).length < 8) {
    throw new AppError("La contraseña debe tener al menos 8 caracteres.");
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new AppError("La contraseña es demasiado larga. El máximo es de 72 bytes.");
  }
}

async function actualizarPermisosVendedor(id, permisos, clienteIds) {
  const vendedorId = validarIdVendedor(id);
  validarPermisos(permisos);
  validarClientes(clienteIds);
  try {
    const vendedor = await conAuditoria("Usuarios", "Permisos actualizados",
      (tx) => authRepository.updatePermisosVendedor(vendedorId, permisos, clienteIds, tx),
      describirPermisos);
    return vendedorPublico(vendedor);
  } catch (error) {
    if (error.code === "P2003") throw new AppError("Un cliente seleccionado ya no existe.");
    if (error.code === "P2025") throw new AppError("Vendedor no encontrado", 404);
    throw error;
  }
}

async function actualizarAccesoVendedor(id, datos, accion) {
  try {
    const vendedor = await conAuditoria("Usuarios", accion,
      (tx) => authRepository.updateAccesoVendedor(id, datos, tx), cuenta);
    return vendedorPublico(vendedor);
  } catch (error) {
    if (error.code === "P2025") throw new AppError("Vendedor no encontrado", 404);
    throw error;
  }
}

function cambiarEstadoVendedor(id, activo) {
  const vendedorId = validarIdVendedor(id);
  if (typeof activo !== "boolean") throw new AppError("Indicá si la cuenta debe estar activa.");
  return actualizarAccesoVendedor(vendedorId, { activo }, activo ? "Cuenta reactivada" : "Cuenta desactivada");
}

async function cambiarClaveVendedor(id, password) {
  const vendedorId = validarIdVendedor(id);
  validarClaveVendedor(password);
  return actualizarAccesoVendedor(vendedorId, { password: await bcrypt.hash(password, 10) }, "Contraseña cambiada");
}

async function eliminarVendedor(id) {
  const vendedorId = validarIdVendedor(id);
  return authRepository.transaction(async (tx) => {
    const vendedor = await authRepository.findVendedorParaEliminar(tx, vendedorId);
    if (!vendedor) throw new AppError("Vendedor no encontrado", 404);
    if (!puedeEliminarVendedor(vendedor)) {
      throw new AppError("La cuenta tiene historial de ventas o ajustes. Podés desactivarla para conservar sus registros.", 409);
    }
    const eliminado = await authRepository.deleteVendedor(tx, vendedorId);
    await registrarEvento(tx, "Usuarios", "Vendedor eliminado", cuenta(eliminado));
    return { ok: true };
  });
}

async function registrarUsuario(dto) {
  if (!env.invitationCode || ["BB2026_PRO", "Invitacion"].includes(env.invitationCode)) {
    throw new AppError("El registro por invitación está deshabilitado", 403);
  }

  if (dto.codigoInvitacion !== env.invitationCode) {
    logger.warn(
      `Registro rechazado por codigo de invitacion incorrecto para usuario ${dto.username || "sin usuario"}`,
    );
    throw new AppError(
      "Codigo de invitacion incorrecto. Acceso denegado.",
      401,
    );
  }

  return crearUsuario(dto, "admin");
}

function registrarVendedor(dto) {
  validarClaveVendedor(dto.password);
  if (dto.permisos !== undefined) validarPermisos(dto.permisos);
  validarClientes(dto.clienteIds);
  return crearUsuario(dto, "vendedor");
}

async function crearUsuario(dto, rol) {
  if (!dto.nombre || !dto.username || !dto.password || !dto.email) {
    logger.warn("Registro rechazado por datos obligatorios faltantes", {
      tieneNombre: Boolean(dto.nombre),
      tieneUsername: Boolean(dto.username),
      tienePassword: Boolean(dto.password),
      tieneEmail: Boolean(dto.email),
    });
    throw new AppError(
      "Faltan datos obligatorios (nombre, usuario, email y clave)",
    );
  }

  const existeUsuario = await authRepository.findByUsername(dto.username);
  if (existeUsuario) {
    logger.warn(`Registro rechazado: username ya existente ${dto.username}`);
    throw new AppError("El nombre de usuario ya está en uso", 409);
  }

  const existeEmail = await authRepository.findByEmail(dto.email);
  if (existeEmail) {
    logger.warn(`Registro rechazado: email ya registrado para ${dto.username}`);
    throw new AppError("El correo electrónico ya está registrado", 409);
  }

  const passwordHash = await bcrypt.hash(dto.password, 10);
  try {
    const usuario = await authRepository.transaction(async (tx) => {
      const nuevo = await authRepository.createUsuario({
        nombre: dto.nombre,
        username: dto.username,
        email: dto.email,
        password: passwordHash,
        rol,
        ...(rol === "vendedor" && { permisos: normalizarPermisos(dto.permisos) }),
      }, rol === "vendedor" ? dto.clienteIds : undefined, tx);

      if (rol === "vendedor") {
        await registrarEvento(tx, "Usuarios", "Vendedor creado", describirPermisos(nuevo));
      } else {
        await registrarEvento(tx, "Usuarios", "Administrador registrado", "Alta por invitación", nuevo);
      }
      return nuevo;
    });

    logger.info(
      `Usuario registrado correctamente con id ${usuario.id} y username ${usuario.username}`,
    );

    const datos = rol === "vendedor" ? vendedorPublico(usuario) : usuarioDeSesion(usuario);
    return { ...datos, email: usuario.email };
  } catch (error) {
    if (error.code === "P2003") throw new AppError("Un cliente seleccionado ya no existe.");
    if (error.code === "P2002") {
      throw new AppError("El nombre de usuario o el correo electrónico ya está en uso", 409);
    }
    throw error;
  }
}

async function login(dto) {
  logger.info(`Se inicia login del usuario ${dto.username || "sin usuario"}`);

  const usuario = await authRepository.findByUsername(dto.username);

  if (!usuario) {
    logger.warn(`Login rechazado: usuario no encontrado ${dto.username}`);
    throw new AppError("Usuario o contrasena incorrectos", 401);
  }

  if (!usuario.activo) {
    logger.warn(`Login rechazado: usuario inactivo ${usuario.username}`);
    throw new AppError("Usuario inactivo", 403);
  }

  const passwordOk = await bcrypt.compare(dto.password || "", usuario.password);
  if (!passwordOk) {
    logger.warn(
      `Login rechazado: contrasena incorrecta para ${usuario.username}`,
    );
    throw new AppError("Usuario o contrasena incorrectos", 401);
  }

  const token = jwt.sign(
    {
      id: usuario.id,
      username: usuario.username,
      rol: usuario.rol,
      versionSesion: usuario.versionSesion ?? 0,
    },
    env.jwtSecret,
    { expiresIn: "8h" },
  );

  await registrarEvento(null, "Accesos", "Inicio de sesión", "Acceso al sistema", usuario);
  logger.info(`Login exitoso para usuario ${usuario.username}`);

  return {
    token,
    usuario: usuarioDeSesion(usuario),
  };
}

module.exports = {
  actualizarPermisosVendedor,
  cambiarClaveVendedor,
  cambiarEstadoVendedor,
  eliminarVendedor,
  listarVendedores,
  login,
  obtenerUsuarioDeSesion,
  registrarUsuario,
  registrarVendedor,
};
