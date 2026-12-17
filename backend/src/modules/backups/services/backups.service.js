const { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } = require("node:crypto");
const env = require("../../../config/env");
const AppError = require("../../../shared/errors/app-error");
const repository = require("../repositories/backups.repository");
const { registrarEvento } = require("../../auditoria/services/registro");
const tablas = require("../tablas");

const LIMITE = 50 * 1024 * 1024;
// Formato v1: cabecera, IV aleatorio, datos JSON cifrados y etiqueta de autenticación.
const CABECERA = Buffer.from("BBBACKUP-1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const INICIO_DATOS = CABECERA.length + IV_BYTES;

function clave(uso) {
  const secreto = env.backupSecret || env.jwtSecret;
  if (!secreto || secreto.length < 32) {
    throw new AppError("Configurá BACKUP_SECRET con al menos 32 caracteres en el servidor.", 500);
  }
  return hkdfSync("sha256", secreto, "", `sistema-ventas/backups/v1/${uso}`, 32);
}

function validarDatos(datos) {
  if (!datos || Object.keys(datos).length !== tablas.length ||
      !tablas.every((tabla) => Array.isArray(datos[tabla]))) {
    throw new AppError("La copia está incompleta o es incompatible con esta versión del sistema.");
  }
  if (!datos.Usuario.some((u) => u.rol === "admin" && u.activo && u.username && u.password)) {
    throw new AppError("La copia debe incluir al menos un administrador activo.");
  }
}

async function descargar() {
  const iv = randomBytes(IV_BYTES);
  const cifrado = createCipheriv("aes-256-gcm", clave("cifrado"), iv);
  const creadoEn = new Date().toISOString();
  const datos = await repository.leerDatos(LIMITE);
  validarDatos(datos);

  const contenido = JSON.stringify({ creadoEn, datos });
  if (Buffer.byteLength(contenido) + INICIO_DATOS + TAG_BYTES > LIMITE) {
    throw new AppError("Los datos superan el límite de 50 MB para una copia manual.", 413);
  }
  const archivo = Buffer.concat([CABECERA, iv, cifrado.update(contenido), cifrado.final(), cifrado.getAuthTag()]);
  await registrarEvento(null, "Copias de seguridad", "Copia generada", "Archivo preparado para descargar");
  return archivo;
}

function abrir(archivo) {
  if (!Buffer.isBuffer(archivo) || archivo.length <= INICIO_DATOS + TAG_BYTES ||
      !archivo.subarray(0, CABECERA.length).equals(CABECERA)) {
    throw new AppError("Seleccioná un archivo .bbbackup generado por este sistema.");
  }

  const iv = archivo.subarray(CABECERA.length, INICIO_DATOS);
  const descifrado = createDecipheriv("aes-256-gcm", clave("cifrado"), iv);
  descifrado.setAuthTag(archivo.subarray(-TAG_BYTES));
  let copia;
  try {
    const contenido = descifrado.update(archivo.subarray(INICIO_DATOS, -TAG_BYTES));
    descifrado.final();
    copia = JSON.parse(contenido.toString("utf8"));
  } catch {
    throw new AppError("La copia está dañada o se creó con otra clave del servidor.");
  }
  validarDatos(copia.datos);
  return copia;
}

// Vincula la confirmación al archivo verificado y a la sesión que pidió el resumen.
function huella(archivo, sesion) {
  return createHmac("sha256", clave("verificacion"))
    .update(`${sesion.id}:${sesion.versionSesion}:`)
    .update(archivo)
    .digest("hex");
}

function verificar(archivo, sesion) {
  const { creadoEn, datos } = abrir(archivo);
  return {
    creadoEn,
    cantidades: {
      usuarios: datos.Usuario.length,
      clientes: datos.Cliente.length,
      productos: datos.Producto.length,
      variantes: datos.Variante.length,
      ventas: datos.Venta.length,
      compras: datos.Compra.length,
      cobros: datos.Cobro.length,
      ajustes: datos.AjusteCuentaCorriente.length,
    },
    huella: huella(archivo, sesion),
  };
}

async function restaurar(archivo, sesion, confirmacion, huellaVerificada) {
  if (confirmacion !== "RESTAURAR") {
    throw new AppError("Escribí RESTAURAR para confirmar el reemplazo de los datos.");
  }
  const { datos } = abrir(archivo);
  if (huellaVerificada !== huella(archivo, sesion)) {
    throw new AppError("Volvé a verificar el archivo antes de restaurarlo.");
  }
  await repository.reemplazarDatos(datos, sesion);
}

module.exports = { descargar, verificar, restaurar, LIMITE };
