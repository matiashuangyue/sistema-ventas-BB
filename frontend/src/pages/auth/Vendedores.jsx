import { useEffect, useRef, useState } from "react";
import LoadingContent from "../../components/LoadingContent";
import { API_URL, apiFetch } from "../../config/api";
import auth from "./Auth.module.css";
import styles from "./Vendedores.module.css";

const opciones = [
  {
    clave: "modificarVentas",
    titulo: "Modificar ventas",
    detalle: "Puede corregir los productos, las cantidades y los pagos de sus ventas.",
  },
  {
    clave: "eliminarVentas",
    titulo: "Eliminar ventas",
    detalle: "Puede borrar sus ventas y devolver los productos al stock.",
  },
  {
    clave: "cobranzas",
    titulo: "Cobranzas",
    detalle: "Puede consultar y cobrar sus ventas a los clientes asignados.",
  },
  {
    clave: "clientes",
    titulo: "Clientes",
    detalle: "Puede consultar el listado de clientes asignados. Siempre puede buscarlos al vender.",
  },
  {
    clave: "productos",
    titulo: "Productos",
    detalle: "Puede gestionar el catálogo y el stock. Los precios los fija administración.",
  },
];

function todosLosPermisos(habilitar) {
  return Object.fromEntries(opciones.map(({ clave }) => [clave, habilitar]));
}

function resumenPermisos(permisos) {
  const habilitados = opciones.filter(({ clave }) => permisos[clave]);
  if (habilitados.length === opciones.length) return "Todos los permisos de vendedor";
  if (habilitados.length === 0) return "Solo venta y consulta de ventas propias";
  return habilitados.map(({ titulo }) => titulo).join(" · ");
}

function resumenClientes(cantidad) {
  if (!cantidad) return "Sin clientes asignados";
  return cantidad === 1 ? "1 cliente asignado" : `${cantidad} clientes asignados`;
}

function BuscadorClientes({ asignados, onCambiar }) {
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const tiempo = setTimeout(async () => {
      const params = new URLSearchParams({ page: pagina, limit: 25, search: busqueda.trim() });
      try {
        const respuesta = await apiFetch(`${API_URL}/clientes?${params}`, { signal: controller.signal });
        const datos = await respuesta.json();
        if (!respuesta.ok || !Array.isArray(datos?.items)) throw new Error();
        if (!controller.signal.aborted) setResultado(datos);
      } catch {
        if (!controller.signal.aborted) setResultado({ error: true });
      }
    }, busqueda ? 250 : 0);
    return () => {
      clearTimeout(tiempo);
      controller.abort();
    };
  }, [busqueda, pagina, intento]);

  function irAPagina(numero) {
    setResultado(null);
    setPagina(numero);
  }

  return (
    <div className={styles.buscador} id="buscar-clientes-vendedor">
      <label className={`${auth.inputGroup} ${auth.label}`}>
        Buscar clientes
        <input
          className={auth.input}
          type="search"
          autoComplete="off"
          placeholder="Nombre, localidad, teléfono o CUIT"
          value={busqueda}
          onChange={(evento) => {
            setBusqueda(evento.target.value);
            irAPagina(1);
          }}
          onKeyDown={(evento) => {
            if (evento.key === "Enter") evento.preventDefault();
          }}
        />
      </label>
      {!resultado ? (
        <div role="status">
          <LoadingContent loading loadingText="Buscando clientes..." />
        </div>
      ) : resultado.error ? (
        <div className={styles.encabezado}>
          <span role="alert">No se pudieron cargar los clientes.</span>
          <button type="button" onClick={() => {
            setResultado(null);
            setIntento((actual) => actual + 1);
          }}>Reintentar</button>
        </div>
      ) : !resultado.items.length ? (
        <span role="status">{busqueda.trim() ? "No hay coincidencias." : "Todavía no hay clientes cargados."}</span>
      ) : (
        <>
          <div className={styles.resultados}>
            {resultado.items.map((cliente) => (
              <label key={cliente.id} className={styles.resultado}>
                <input
                  type="checkbox"
                  checked={asignados.has(cliente.id)}
                  onChange={() => onCambiar(cliente)}
                />
                <span>{cliente.nombre}{cliente.localidad && ` · ${cliente.localidad}`}</span>
                <span className={styles.identificador}>#{cliente.id}</span>
              </label>
            ))}
          </div>
          {resultado.totalPages > 1 && (
            <div className={styles.paginacion}>
              <button type="button" disabled={resultado.page <= 1} onClick={() => irAPagina(resultado.page - 1)}>
                Anterior
              </button>
              <span>{resultado.page} de {resultado.totalPages}</span>
              <button type="button" disabled={resultado.page >= resultado.totalPages} onClick={() => irAPagina(resultado.page + 1)}>
                Siguiente
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ClientesAsignados({ asignados, onCambiar }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <section className={styles.asignaciones} aria-labelledby="titulo-asignaciones">
      <div className={styles.encabezado}>
        <h3 id="titulo-asignaciones">Clientes asignados ({asignados.size})</h3>
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls={abierto ? "buscar-clientes-vendedor" : undefined}
          onClick={() => setAbierto(!abierto)}
        >
          {abierto ? "Cerrar lista" : "Asignar clientes"}
        </button>
      </div>
      <p className={styles.ayuda}>
        Solo podrá acceder a los clientes que elijas acá. Administración crea y modifica sus datos.
      </p>
      {abierto && <BuscadorClientes asignados={asignados} onCambiar={onCambiar} />}
      {asignados.size > 0 && (
        <ul className={styles.asignados}>
          {Array.from(asignados.values(), (cliente) => (
            <li key={cliente.id}>
              <span>{cliente.nombre}{cliente.localidad && ` · ${cliente.localidad}`} (#{cliente.id})</span>
              <button
                type="button"
                aria-label={`Quitar a ${cliente.nombre} (#${cliente.id}) de este vendedor`}
                onClick={() => onCambiar(cliente)}
              >×</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EditorVendedor({ vendedor, onCancelar, onGuardado }) {
  const creando = vendedor.id == null;
  const [permisos, setPermisos] = useState(vendedor.permisos);
  const clientesIniciales = vendedor.clientesAsignados ?? [];
  const [asignados, setAsignados] = useState(() => new Map(
    clientesIniciales.map((cliente) => [cliente.id, cliente]),
  ));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const dialogoRef = useRef(null);
  const hayCambios = opciones.some(({ clave }) => permisos[clave] !== vendedor.permisos[clave])
    || asignados.size !== clientesIniciales.length
    || clientesIniciales.some(({ id }) => !asignados.has(id));

  function cambiarAsignacion(cliente) {
    setAsignados((anteriores) => {
      const siguientes = new Map(anteriores);
      if (siguientes.has(cliente.id)) siguientes.delete(cliente.id);
      else siguientes.set(cliente.id, cliente);
      return siguientes;
    });
  }

  useEffect(() => {
    const dialogo = dialogoRef.current;
    dialogo.showModal();
    return () => dialogo.close();
  }, []);

  async function guardar(evento) {
    evento.preventDefault();
    if (guardando) return;

    const datosCuenta = creando ? Object.fromEntries(new FormData(evento.currentTarget)) : {};
    const ruta = creando ? "/auth/vendedores" : `/auth/vendedores/${vendedor.id}/permisos`;
    setGuardando(true);
    setError("");
    try {
      const respuesta = await apiFetch(`${API_URL}${ruta}`, {
        method: creando ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...datosCuenta, permisos, clienteIds: [...asignados.keys()] }),
      });
      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok || !datos?.permisos) {
        setError(datos?.error || "No se pudieron guardar los datos del vendedor.");
        return;
      }
      onGuardado(datos, creando);
    } catch {
      setError("No se pudo conectar con el servidor. Volvé a intentarlo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <dialog
      ref={dialogoRef}
      aria-labelledby="titulo-vendedor"
      className={styles.dialogo}
      onCancel={(evento) => {
        evento.preventDefault();
        if (!guardando) onCancelar();
      }}
    >
      <form className={styles.formulario} onSubmit={guardar}>
        <header>
          <h2 id="titulo-vendedor" className={styles.titulo}>
            {creando ? "Crear vendedor" : "Editar permisos y clientes"}
          </h2>
          {!creando && <p className={styles.identidad}>{vendedor.nombre} (@{vendedor.username})</p>}
        </header>
        <fieldset disabled={guardando} className={styles.contenido}>
          {creando && (
            <div className={styles.grilla}>
              <label className={`${auth.inputGroup} ${auth.label}`}>
                Nombre completo
                <input className={auth.input} name="nombre" autoComplete="off" required />
              </label>
              <label className={`${auth.inputGroup} ${auth.label}`}>
                Nombre de usuario
                <input className={auth.input} name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
              </label>
              <label className={`${auth.inputGroup} ${auth.label}`}>
                Correo electrónico
                <input className={auth.input} name="email" type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
              </label>
              <label className={`${auth.inputGroup} ${auth.label}`}>
                Contraseña
                <input className={auth.input} name="password" type="password" autoComplete="new-password" required />
              </label>
            </div>
          )}

          <ClientesAsignados asignados={asignados} onCambiar={cambiarAsignacion} />
          <div className={styles.encabezado}>
            <h3>Permisos del vendedor</h3>
            <div className={styles.atajos}>
              <button type="button" onClick={() => setPermisos(todosLosPermisos(true))}>Marcar todos</button>
              <button type="button" onClick={() => setPermisos(todosLosPermisos(false))}>Solo venta</button>
            </div>
          </div>
          <p className={styles.ayuda}>
            Siempre puede vender y consultar sus propias ventas con su total. Los precios por cantidad son automáticos.
            Solo administración puede cambiar precios y descuentos, consultar reportes o gestionar cuentas.
          </p>
          <div className={styles.grilla}>
            {opciones.map(({ clave, titulo, detalle }) => (
              <label key={clave} className={styles.opcion}>
                <input
                  type="checkbox"
                  checked={permisos[clave]}
                  onChange={(evento) => setPermisos({ ...permisos, [clave]: evento.target.checked })}
                />
                <span>
                  <strong>{titulo}</strong>
                  <span className={styles.ayuda}>{detalle}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <footer className={styles.pie}>
          {error && <p role="alert" className={auth.errorBox}>{error}</p>}
          <div className={styles.acciones}>
            <button type="button" disabled={guardando} onClick={onCancelar}>Cancelar</button>
            <button
              type="submit"
              className={styles.primario}
              disabled={guardando || (!creando && !hayCambios)}
            >
              <LoadingContent loading={guardando} loadingText="Guardando...">
                {creando ? "Crear cuenta de vendedor" : "Guardar permisos"}
              </LoadingContent>
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

export default function Vendedores() {
  const [vendedores, setVendedores] = useState(null);
  const [errorCarga, setErrorCarga] = useState("");
  const [intento, setIntento] = useState(0);
  const [edicion, setEdicion] = useState(null);
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function cargarVendedores() {
      try {
        const respuesta = await apiFetch(`${API_URL}/auth/vendedores`, { signal: controller.signal });
        const datos = await respuesta.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!respuesta.ok || !Array.isArray(datos)) {
          setErrorCarga(datos?.error || "No se pudo cargar la lista de vendedores.");
          return;
        }
        setVendedores(datos);
      } catch {
        if (!controller.signal.aborted) setErrorCarga("No se pudo conectar con el servidor.");
      }
    }
    cargarVendedores();
    return () => controller.abort();
  }, [intento]);

  function abrirEditor(vendedor) {
    setMensaje("");
    setEdicion(vendedor);
  }

  function guardarResultado(datos, creando) {
    setVendedores((actuales) => creando
      ? [datos, ...actuales]
      : actuales.map((vendedor) => vendedor.id === datos.id ? datos : vendedor)
    );
    setMensaje(creando
      ? `La cuenta @${datos.username} ya puede iniciar sesión.`
      : `Se guardaron los permisos y clientes de @${datos.username}.`
    );
    setEdicion(null);
  }

  return (
    <section className={styles.pagina} aria-labelledby="titulo-vendedores">
      <div className={styles.encabezado}>
        <h2 className={styles.titulo} id="titulo-vendedores">Vendedores y permisos</h2>
        <button
          type="button"
          className={styles.primario}
          disabled={!vendedores}
          onClick={() => abrirEditor({ permisos: todosLosPermisos(true) })}
        >
          Crear vendedor
        </button>
      </div>
      {mensaje && <p className={auth.successBox} role="status">{mensaje}</p>}
      {errorCarga ? (
        <div className={styles.estado}>
          <p role="alert">{errorCarga}</p>
          <button type="button" onClick={() => {
            setErrorCarga("");
            setIntento((actual) => actual + 1);
          }}>Reintentar</button>
        </div>
      ) : !vendedores ? (
        <div role="status" className={styles.estado}>
          <LoadingContent loading loadingText="Cargando vendedores..." />
        </div>
      ) : vendedores.length === 0 ? (
        <p className={styles.estado}>Todavía no hay vendedores. Creá una cuenta para asignarle permisos.</p>
      ) : (
        <ul className={styles.lista}>
          {vendedores.map((vendedor) => (
            <li key={vendedor.id} className={styles.fila}>
              <div>
                <strong>{vendedor.nombre}</strong>
                <span className={styles.usuario}>@{vendedor.username}{vendedor.activo === false && " · Cuenta inactiva"}</span>
                <p className={styles.cantidad}>{resumenClientes(vendedor.clientesAsignados?.length)}</p>
                <p className={styles.ayuda}>{resumenPermisos(vendedor.permisos)}</p>
              </div>
              <button
                type="button"
                aria-label={`Editar permisos de @${vendedor.username}`}
                onClick={() => abrirEditor(vendedor)}
              >
                Editar permisos
              </button>
            </li>
          ))}
        </ul>
      )}
      {edicion && (
        <EditorVendedor vendedor={edicion} onCancelar={() => setEdicion(null)} onGuardado={guardarResultado} />
      )}
    </section>
  );
}
