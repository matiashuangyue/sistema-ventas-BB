import { useEffect, useRef, useState } from "react";
import LoadingContent from "../../components/LoadingContent";
import { API_URL, apiFetch } from "../../config/api";
import { getToken } from "../../services/auth";
import { categorias, nombreDescarga, resumenValido, validarArchivo } from "./archivos";
import styles from "./CopiasSeguridad.module.css";

const ruta = `${API_URL}/backups`;
const binario = "application/octet-stream";
const fechaHora = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeStyle: "medium" });

function guardarArchivo(blob) {
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(blob);
  enlace.download = nombreDescarga();
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 30_000);
  return enlace.download;
}

function DialogoRestaurar({ copia, onCancelar, onCopiaRestaurada }) {
  const dialogo = useRef(null);
  const [confirmacion, setConfirmacion] = useState("");
  const [restaurando, setRestaurando] = useState(false);
  const [error, setError] = useState("");
  const habilitado = confirmacion === "RESTAURAR" && !restaurando;

  useEffect(() => {
    const elemento = dialogo.current;
    elemento.showModal();
    return () => elemento.close();
  }, []);

  async function restaurar(evento) {
    evento.preventDefault();
    if (!habilitado) return;
    const token = getToken();
    const sinRespuesta = "No se pudo confirmar el resultado. Revisá los datos antes de intentarlo otra vez.";
    setRestaurando(true);
    setError("");
    try {
      const respuesta = await apiFetch(`${ruta}/restaurar`, {
        method: "POST",
        headers: {
          "Content-Type": binario,
          "X-Confirmacion": confirmacion,
          "X-Huella": copia.huella,
        },
        body: copia.archivo,
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok || datos?.ok !== true) {
        setError(datos?.error || sinRespuesta);
        return;
      }
      if (getToken() === token) onCopiaRestaurada();
    } catch {
      setError(sinRespuesta);
    } finally {
      setRestaurando(false);
      setConfirmacion("");
    }
  }

  return (
    <dialog
      ref={dialogo}
      className={styles.dialogo}
      aria-labelledby="titulo-restaurar"
      aria-describedby="aviso-restaurar"
      onCancel={(evento) => {
        evento.preventDefault();
        if (!restaurando) onCancelar();
      }}
    >
      <form onSubmit={restaurar}>
        <h3 id="titulo-restaurar">Confirmar restauración</h3>
        <p>Copia del <strong>{copia.fecha}</strong> · {copia.archivo.name}</p>
        <p className={styles.aviso} id="aviso-restaurar">
          <strong>Se restaurarán los datos de la copia</strong>, incluidas las cuentas,
          contraseñas y permisos. Se perderán los cambios posteriores a la copia y se cerrarán
          todas las sesiones.
        </p>
        <p>Para volver a ingresar vas a necesitar una cuenta activa en esa fecha.</p>
        <label>
          Escribí <strong>RESTAURAR</strong> para confirmar
          <input
            value={confirmacion}
            onChange={(evento) => setConfirmacion(evento.target.value)}
            disabled={restaurando}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            required
          />
        </label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.acciones}>
          <button type="button" onClick={onCancelar} disabled={restaurando}>Cancelar</button>
          <button type="submit" disabled={!habilitado} className={styles.peligro}>
            <LoadingContent loading={restaurando} loadingText="Restaurando…">
              Restaurar copia
            </LoadingContent>
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function CopiasSeguridad({ onCopiaRestaurada }) {
  const selector = useRef(null);
  const solicitud = useRef(null);
  const [operacion, setOperacion] = useState("");
  const [descarga, setDescarga] = useState("");
  const [error, setError] = useState("");
  const [copia, setCopia] = useState(null);
  const [confirmando, setConfirmando] = useState(false);
  const ocupado = Boolean(operacion);

  useEffect(() => () => solicitud.current?.abort(), []);

  async function descargar() {
    setOperacion("descargar");
    setError("");
    setDescarga("");
    solicitud.current = new AbortController();
    const { signal } = solicitud.current;
    try {
      const respuesta = await apiFetch(ruta, { signal });
      if (!respuesta.ok) {
        const datos = await respuesta.json().catch(() => null);
        setError(datos?.error || "No se pudo generar la copia.");
        return;
      }
      const blob = await respuesta.blob();
      if (!blob.size || !blob.type.startsWith(binario)) {
        setError("El servidor no devolvió una copia válida.");
        return;
      }
      if (!signal.aborted) setDescarga(guardarArchivo(blob));
    } catch {
      if (!signal.aborted) setError("No se pudo descargar la copia. Revisá la conexión.");
    } finally {
      setOperacion("");
    }
  }

  async function verificar(evento) {
    const archivo = evento.target.files[0];
    if (!archivo) return;
    evento.target.value = "";
    setCopia(null);
    setDescarga("");
    const problema = validarArchivo(archivo);
    setError(problema);
    if (problema) return;

    setOperacion("verificar");
    solicitud.current = new AbortController();
    const { signal } = solicitud.current;
    try {
      const respuesta = await apiFetch(`${ruta}/verificar`, {
        method: "POST",
        headers: { "Content-Type": binario },
        body: archivo,
        signal,
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok || !resumenValido(datos)) {
        setError(datos?.error || "No se pudo verificar la copia.");
        return;
      }
      setCopia({ ...datos, archivo, fecha: fechaHora.format(new Date(datos.creadoEn)) });
    } catch {
      if (!signal.aborted) setError("No se pudo verificar la copia. Revisá la conexión.");
    } finally {
      setOperacion("");
    }
  }

  return (
    <section className={styles.pagina} aria-labelledby="titulo-copias">
      <h2 id="titulo-copias">Copias de seguridad</h2>
      <div className={styles.opciones}>
        <section className={styles.panel}>
          <h3>Guardar una copia</h3>
          <p>
            Descargá los datos del sistema en un archivo cifrado. Para recuperarlos,
            el servidor debe conservar la clave original. Los borradores de venta
            quedan en este navegador.
          </p>
          <button type="button" className={styles.primario} disabled={ocupado} onClick={descargar}>
            <LoadingContent loading={operacion === "descargar"} loadingText="Preparando copia…">
              Descargar copia
            </LoadingContent>
          </button>
        </section>
        <section className={styles.panel}>
          <h3>Restaurar desde un archivo</h3>
          <p>
            Elegí una copia <strong>.bbbackup</strong> de hasta 50 MB.
            Vamos a verificarla y mostrarte un resumen antes de modificar los datos.
          </p>
          <input ref={selector} type="file" accept=".bbbackup" hidden onChange={verificar} />
          <button type="button" disabled={ocupado} onClick={() => selector.current.click()}>
            <LoadingContent loading={operacion === "verificar"} loadingText="Verificando copia…">
              {copia ? "Elegir otro archivo" : "Elegir archivo"}
            </LoadingContent>
          </button>
        </section>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {descarga && <p role="status" className={styles.exito}>Se inició la descarga de {descarga}.</p>}
      {copia && (
        <section className={styles.panel}>
          <header role="status">
            <h3>Copia verificada del <time dateTime={copia.creadoEn}>{copia.fecha}</time></h3>
            <p>{copia.archivo.name}</p>
          </header>
          <dl className={styles.resumen}>
            {Object.entries(categorias).map(([clave, etiqueta]) => (
              <div key={clave}>
                <dt>{etiqueta}</dt>
                <dd>{copia.cantidades[clave].toLocaleString("es-AR")}</dd>
              </div>
            ))}
          </dl>
          <p>
            La restauración reemplaza los datos actuales de estas secciones por los de la copia.
            Antes de continuar, descargá una copia actual y pedí que nadie use el sistema durante la restauración.
          </p>
          <div className={styles.acciones}>
            <button type="button" disabled={ocupado} onClick={() => setCopia(null)}>Quitar archivo</button>
            <button type="button" disabled={ocupado} className={styles.peligro}
              onClick={() => setConfirmando(true)} aria-haspopup="dialog">
              Continuar con la restauración
            </button>
          </div>
        </section>
      )}
      {confirmando && (
        <DialogoRestaurar
          copia={copia}
          onCancelar={() => setConfirmando(false)}
          onCopiaRestaurada={onCopiaRestaurada}
        />
      )}
    </section>
  );
}
