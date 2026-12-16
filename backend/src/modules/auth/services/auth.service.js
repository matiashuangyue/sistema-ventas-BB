const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const env = require("../../../config/env");
const AppError = require("../../../shared/errors/app-error");
const logger = require("../../../shared/logger/logger");
const authRepository = require("../repositories/auth.repository");

const PERMISOS_VENDEDOR = [
  "modificarVentas",
  "eliminarVentas",
  "cobranzas",
  "clientes",
  "productos",
];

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

async function obtenerUsuarioDeSesion(id) {
  const usuario = await authRepository.findSessionUser(id);
  return usuario?.activo ? usuarioDeSesion(usuario) : null;
}

function vendedorPublico(usuario) {
  return {
    ...usuarioDeSesion(usuario),
    activo: usuario.activo,
    clientesAsignados: (usuario.clientesAsignados ?? []).map(({ cliente }) => cliente),
  };
}

async function listarVendedores() {
  const vendedores = await authRepository.findVendedores();
  return vendedores.map(vendedorPublico);
}

async function actualizarPermisosVendedor(id, permisos, clienteIds) {
  if (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647) {
    throw new AppError("ID de vendedor inválido");
  }

  validarPermisos(permisos);
  validarClientes(clienteIds);
  try {
    const vendedor = await authRepository.updatePermisosVendedor(Number(id), permisos, clienteIds);
    return vendedorPublico(vendedor);
  } catch (error) {
    if (error.code === "P2003") throw new AppError("Un cliente seleccionado ya no existe.");
    if (error.code === "P2025") throw new AppError("Vendedor no encontrado", 404);
    throw error;
  }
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
    const usuario = await authRepository.createUsuario({
      nombre: dto.nombre,
      username: dto.username,
      email: dto.email,
      password: passwordHash,
      rol,
      ...(rol === "vendedor" && { permisos: normalizarPermisos(dto.permisos) }),
    }, rol === "vendedor" ? dto.clienteIds : undefined);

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
    },
    env.jwtSecret,
    { expiresIn: "8h" },
  );

  logger.info(`Login exitoso para usuario ${usuario.username}`);

  return {
    token,
    usuario: usuarioDeSesion(usuario),
  };
}

module.exports = {
  actualizarPermisosVendedor,
  listarVendedores,
  login,
  obtenerUsuarioDeSesion,
  registrarUsuario,
  registrarVendedor,
};
