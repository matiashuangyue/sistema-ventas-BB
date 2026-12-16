import { useEffect, useState } from "react";
import { API_URL as API, apiFetch } from "../../config/api";
import { FiltroAutor } from "../../components/FiltroAutor";
import LoadingContent from "../../components/LoadingContent";
import { nombreFiltroAutor, nombreRol, nombreUsuario, useAutoresVenta } from "../../services/autoresVenta";
import { descargarReporteVentasPDF, describirPeriodo } from "./pdfReporteVentas";
import vista from "./Reportes.module.css";

const filtrosIniciales = { desde: "", hasta: "", autor: "" };
const moneda = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });

async function obtenerDashboard({ desde, hasta, autor }, signal) {
  const params = new URLSearchParams();
  if (desde) params.append("desde", desde);
  if (hasta) params.append("hasta", hasta);
  if (autor) params.append("autor", autor);

  const res = await apiFetch(`${API}/reportes/dashboard?${params}`, { signal });
  const data = await res.json();
  if (!res.ok || !Array.isArray(data.porAutor)) {
    throw new Error(data.error || "No se pudo cargar el reporte de ventas por usuario.");
  }
  return data;
}

function VentasPorUsuario({ filas }) {
  return (
    <section style={styles.bloque}>
      <h3 id="ventas-por-usuario" style={styles.subTitle}>Ventas por usuario</h3>
      <table className={vista.tabla} aria-labelledby="ventas-por-usuario">
        <thead>
          <tr>
            <th scope="col">Registrada por</th>
            <th scope="col">Ventas</th>
            <th scope="col">Total vendido</th>
            <th scope="col">Ticket promedio</th>
          </tr>
        </thead>
        <tbody>
          {filas.map(({ usuario, cantidad, total, promedio }) => (
            <tr key={usuario?.id ?? "sin-autor"}>
              <th scope="row">
                {usuario ? nombreUsuario(usuario) : "Sin autor registrado"}
                {usuario && <span className={vista.rol}>{nombreRol(usuario.rol)}</span>}
              </th>
              <td data-label="Ventas">{cantidad}</td>
              <td data-label="Total vendido"><strong>{moneda.format(total)}</strong></td>
              <td data-label="Ticket promedio">{moneda.format(promedio)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function Reportes() {
  const { vendedores, errorVendedores } = useAutoresVenta();
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const [consulta, setConsulta] = useState(filtrosIniciales);
  const [{ data, error }, setRespuesta] = useState({});
  const [descargando, setDescargando] = useState(false);
  const loading = !data && !error;
  const autorAplicado = nombreFiltroAutor(consulta.autor, vendedores);

  useEffect(() => {
    const controller = new AbortController();
    obtenerDashboard(consulta, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRespuesta({ data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setRespuesta({ error: error.message });
      });
    return () => controller.abort();
  }, [consulta]);

  function actualizarFiltro(campo, valor) {
    setFiltros((actual) => ({ ...actual, [campo]: valor }));
  }

  function cargarReportes(seleccion) {
    setRespuesta({});
    setConsulta({ ...seleccion });
  }

  async function descargarReportePDF() {
    setDescargando(true);
    try {
      await descargarReporteVentasPDF({
        data,
        desde: consulta.desde,
        hasta: consulta.hasta,
        autor: autorAplicado,
      });
    } catch {
      alert("No se pudo descargar el reporte. Volvé a intentarlo.");
    } finally {
      setDescargando(false);
    }
  }

  return (
    <div style={styles.container}>
      <div style={styles.headerFlex}>
        <h2 style={styles.title}>Reportes</h2>
        {data && (
          <button type="button" style={styles.btnSecundario} onClick={descargarReportePDF} disabled={descargando}>
            <LoadingContent loading={descargando} loadingText="Generando...">
              Descargar PDF
            </LoadingContent>
          </button>
        )}
      </div>

      <form style={styles.bloque} onSubmit={(evento) => {
        evento.preventDefault();
        cargarReportes(filtros);
      }}>
        <div className={vista.filtros}>
          <FiltroAutor
            id="reporte-autor"
            value={filtros.autor}
            onChange={(evento) => actualizarFiltro("autor", evento.target.value)}
            vendedores={vendedores}
            errorVendedores={errorVendedores}
          />
          <div style={styles.inputGroup}>
            <label htmlFor="reporte-desde" style={styles.label}>Desde</label>
            <input
              id="reporte-desde"
              type="date"
              style={styles.input}
              value={filtros.desde}
              max={filtros.hasta}
              onChange={(evento) => actualizarFiltro("desde", evento.target.value)}
            />
          </div>
          <div style={styles.inputGroup}>
            <label htmlFor="reporte-hasta" style={styles.label}>Hasta</label>
            <input
              id="reporte-hasta"
              type="date"
              style={styles.input}
              value={filtros.hasta}
              min={filtros.desde}
              onChange={(evento) => actualizarFiltro("hasta", evento.target.value)}
            />
          </div>
        </div>
        <div className={vista.acciones}>
          <button
            type="button"
            style={styles.btnSecundario}
            disabled={loading}
            onClick={() => {
              setFiltros(filtrosIniciales);
              cargarReportes(filtrosIniciales);
            }}
          >
            Limpiar
          </button>
          <button type="submit" style={styles.btnPrincipal} disabled={loading}>
            <LoadingContent loading={loading} loadingText="Actualizando...">
              Actualizar reporte
            </LoadingContent>
          </button>
        </div>
      </form>

      {error && <div role="alert" className={vista.error}>{error}</div>}
      {data && (
        <>
          <div role="status" className={vista.seleccion}>
            <strong>{autorAplicado}</strong>
            <span>{describirPeriodo(consulta.desde, consulta.hasta)}</span>
          </div>
          <div style={styles.gridCards}>
            <div style={styles.card}>
              <span style={styles.cardLabel}>Total vendido</span>
              <strong style={styles.cardValue}>{moneda.format(data.resumen.total)}</strong>
            </div>
            <div style={styles.card}>
              <span style={styles.cardLabel}>Ventas</span>
              <strong style={styles.cardValue}>{data.resumen.cantidad}</strong>
            </div>
            <div style={styles.card}>
              <span style={styles.cardLabel}>Ticket promedio</span>
              <strong style={{ ...styles.cardValue, color: "var(--primary)" }}>{moneda.format(data.resumen.promedio)}</strong>
            </div>
          </div>

          {data.resumen.cantidad === 0 ? (
            <div style={styles.empty}>No se encontraron ventas para los filtros seleccionados.</div>
          ) : (
            <VentasPorUsuario filas={data.porAutor} />
          )}

          {data.resumen.cantidad > 0 && (
            <div className={vista.rankings}>
              <section style={styles.bloque}>
                <h3 style={styles.subTitle}>Productos más vendidos</h3>
                {data.topProductos.map((producto, indice) => (
                  <div key={indice} style={styles.filaRanking}>
                    <div>
                      <div style={styles.prodNombre}>{producto.nombre}</div>
                      <div style={styles.prodSub}>{producto.cantidad} unid.</div>
                    </div>
                    <div style={styles.montoRanking}>{moneda.format(producto.total)}</div>
                  </div>
                ))}
              </section>
              <section style={styles.bloque}>
                <h3 style={styles.subTitle}>Clientes con mayor importe de compra</h3>
                {data.rankingClientes.map((cliente, indice) => (
                  <div key={indice} style={styles.filaRanking}>
                    <span style={styles.prodNombre}>
                      <span style={styles.badge}>{indice + 1}</span>
                      {cliente.nombre}
                    </span>
                    <div style={styles.montoRanking}>{moneda.format(cliente.total)}</div>
                  </div>
                ))}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const styles = {
  container: { display: "flex", flexDirection: "column", gap: 12, paddingBottom: 20 },
  headerFlex: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  title: { margin: 0, fontSize: 20 },
  bloque: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 12 },
  
  inputGroup: { display: "flex", flexDirection: "column", minWidth: 0 },
  label: { fontSize: 14, marginBottom: 6, color: "var(--text-soft)" },
  input: { padding: 10, borderRadius: 10, border: "1px solid var(--border-strong)", fontSize: 15, width: "100%" },

  btnPrincipal: {
    border: "none", borderRadius: 8, background: "var(--primary)",
    color: "var(--text-inverse)", padding: 12, fontWeight: 600,
  },
  btnSecundario: { background: "var(--surface)", border: "1px solid var(--border-strong)", padding: "8px 12px", borderRadius: 8 },

  // Tarjetas: En celu ocupan todo el ancho, en tablet/PC se ponen de a 3
  gridCards: { 
    display: "grid", 
    gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", 
    gap: 10 
  },
  card: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 },
  cardLabel: { fontSize: 11, color: "var(--text-muted)", textTransform: 'uppercase', letterSpacing: '0.5px' },
  cardValue: { fontSize: 18, color: "var(--text)", fontWeight: 800, display: 'block', marginTop: 4 },

  subTitle: { margin: "0 0 10px 0", fontSize: 15, color: 'var(--text-soft)', fontWeight: '700' },
  filaRanking: { 
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', 
    padding: '10px 0', borderBottom: '1px solid var(--border-subtle)' 
  },
  prodNombre: { fontSize: 14, fontWeight: '600', color: 'var(--text)', overflowWrap: "anywhere" },
  prodSub: { fontSize: 12, color: 'var(--text-muted)' },
  montoRanking: { fontWeight: '700', color: 'var(--success)', fontSize: 14, marginLeft: 10 },
  badge: { background: 'var(--surface-muted)', padding: '2px 6px', borderRadius: 4, fontSize: 10, marginRight: 8, color: 'var(--text-soft)' },
  empty: { textAlign: 'center', padding: 20, color: 'var(--text-muted)' }
};
