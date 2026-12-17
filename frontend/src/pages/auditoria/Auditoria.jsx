import { useEffect, useRef, useState } from "react";
import LoadingContent from "../../components/LoadingContent";
import { API_URL, apiFetch } from "../../config/api";
import { fechaHoraArgentina, parametrosAuditoria } from "./consulta";
import styles from "./Auditoria.module.css";

function Filtros({ modulos, onFiltrar }) {
  const [desde, setDesde] = useState("");

  function aplicar(evento) {
    evento.preventDefault();
    onFiltrar(Object.fromEntries(new FormData(evento.currentTarget)));
  }

  return (
    <form className={styles.filtros} onSubmit={aplicar} onReset={() => {
      setDesde("");
      onFiltrar({});
    }} autoComplete="off">
      <label>
        Usuario
        <input type="search" name="usuario" placeholder="Nombre o @usuario" maxLength={100} />
      </label>
      <label>
        Módulo
        <select name="modulo">
          <option value="">Todos</option>
          {modulos.map((modulo) => <option key={modulo}>{modulo}</option>)}
        </select>
      </label>
      <label>
        Desde
        <input type="date" name="desde" onChange={(evento) => setDesde(evento.target.value)} />
      </label>
      <label>
        Hasta
        <input type="date" name="hasta" min={desde} />
      </label>
      <label className={styles.busqueda}>
        Acción o detalle
        <input type="search" name="buscar" placeholder="Ej. venta, #123" maxLength={100} />
      </label>
      <div className={styles.acciones}>
        <button type="reset">Limpiar</button>
        <button type="submit" className={styles.primario}>Filtrar</button>
      </div>
    </form>
  );
}

function Fila({ evento }) {
  const { fecha, hora } = fechaHoraArgentina(evento.fecha);
  return (
    <tr>
      <td className={styles.fecha}>
        <time dateTime={evento.fecha}>{fecha} <span>{hora}</span></time>
      </td>
      <td>
        <strong>{evento.nombre}</strong>
        <span>@{evento.username} · #{evento.usuarioId}</span>
      </td>
      <td><span className={styles.modulo}>{evento.modulo}</span></td>
      <td className={styles.detalle}>
        <strong>{evento.accion}</strong>
        {evento.detalle && <span>{evento.detalle}</span>}
      </td>
    </tr>
  );
}

function Registro({ resultado, onPagina }) {
  const { items, total, page, totalPages } = resultado;
  return (
    <>
      <header className={styles.encabezado} role="status">
        <strong>{total === 1 ? "1 evento" : `${total.toLocaleString("es-AR")} eventos`}</strong>
        <span>Hora de Argentina</span>
      </header>
      <table className={styles.tabla} aria-label="Registro de actividad">
        <thead>
          <tr>
            <th scope="col">Fecha y hora</th>
            <th scope="col">Usuario</th>
            <th scope="col">Módulo</th>
            <th scope="col">Acción y detalle</th>
          </tr>
        </thead>
        <tbody>
          {items.map((evento) => <Fila key={evento.id} evento={evento} />)}
        </tbody>
      </table>
      {totalPages > 1 && (
        <nav aria-label="Páginas de auditoría" className={styles.paginacion}>
          <button type="button" disabled={page <= 1} onClick={() => onPagina(page - 1)}>Anterior</button>
          <span>{page} de {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => onPagina(page + 1)}>Siguiente</button>
        </nav>
      )}
    </>
  );
}

export default function Auditoria() {
  const registro = useRef(null);
  const [consulta, setConsulta] = useState({ filtros: {}, page: 1 });
  const [modulos, setModulos] = useState([]);
  const [resultado, setResultado] = useState(null);
  const { filtros, page } = consulta;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function cargar() {
      try {
        const params = parametrosAuditoria(consulta.filtros, consulta.page);
        const respuesta = await apiFetch(`${API_URL}/auditoria?${params}`, { signal });
        const datos = await respuesta.json().catch(() => null);
        if (signal.aborted) return;
        if (!respuesta.ok || !Array.isArray(datos?.items) || !Array.isArray(datos.modulos)) {
          setResultado({ error: datos?.error || "No se pudo consultar la auditoría." });
          return;
        }
        setModulos(datos.modulos);
        setResultado(datos);
      } catch {
        if (!signal.aborted) setResultado({ error: "No se pudo conectar con el servidor." });
      }
    }
    cargar();
    return () => controller.abort();
  }, [consulta]);

  function consultar(nuevosFiltros, pagina = 1) {
    setResultado(null);
    setConsulta({ filtros: nuevosFiltros, page: pagina });
  }

  function irAPagina(pagina) {
    registro.current.scrollIntoView();
    consultar(filtros, pagina);
  }

  return (
    <section className={styles.pagina} aria-labelledby="titulo-auditoria">
      <div className={styles.encabezado}>
        <h2 id="titulo-auditoria">Auditoría</h2>
        <button type="button" disabled={!resultado} onClick={() => consultar(filtros)}>Actualizar</button>
      </div>
      <Filtros modulos={modulos} onFiltrar={consultar} />
      <div ref={registro} className={styles.registro}>
        {!resultado ? (
          <div className={styles.estado} role="status">
            <LoadingContent loading loadingText="Cargando actividad…" />
          </div>
        ) : resultado.error ? (
          <div className={styles.estado}>
            <p role="alert">{resultado.error}</p>
            <button type="button" onClick={() => consultar(filtros, page)}>Reintentar</button>
          </div>
        ) : !resultado.items.length ? (
          <p className={styles.estado} role="status">
            {Object.values(filtros).some(Boolean)
              ? "No se encontraron eventos con esos filtros."
              : "Todavía no hay actividad registrada."}
          </p>
        ) : (
          <Registro resultado={resultado} onPagina={irAPagina} />
        )}
      </div>
    </section>
  );
}
