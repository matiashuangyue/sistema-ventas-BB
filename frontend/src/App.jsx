import { useCallback, useEffect, useState } from "react";
import Layout from "./components/Layout";
import LoadingContent from "./components/LoadingContent";
import { API_URL, apiFetch } from "./config/api";
import { getToken, getUser, logout } from "./services/auth";
import {
  Auditoria,
  Clientes,
  Cobranzas,
  CopiasSeguridad,
  HistorialVentas,
  Login,
  Productos,
  Reportes,
  Vendedores,
  Ventas,
  puedeVerAuditoria,
} from "./pages";

const sections = [
  { key: "ventas", label: "Ventas", labelVendedor: "Nueva venta", Componente: Ventas },
  { key: "mis-ventas", label: "Mis ventas", Componente: HistorialVentas, rol: "vendedor" },
  { key: "historial", label: "Historial de Ventas", Componente: HistorialVentas, rol: "admin" },
  { key: "cobranzas", label: "Cobranzas", Componente: Cobranzas, permiso: "cobranzas" },
  { key: "productos", label: "Productos", Componente: Productos, permiso: "productos" },
  { key: "clientes", label: "Clientes", labelVendedor: "Mis clientes", Componente: Clientes, permiso: "clientes" },
  { key: "reportes", label: "Reportes", Componente: Reportes, rol: "admin" },
  { key: "vendedores", label: "Vendedores y permisos", Componente: Vendedores, rol: "admin" },
  { key: "auditoria", label: "Auditoría", Componente: Auditoria, acceso: puedeVerAuditoria },
  { key: "copias", label: "Copias de seguridad", Componente: CopiasSeguridad, rol: "admin" },
];

function App() {
  const [usuario, setUsuario] = useState(null);
  const [cargandoSesion, setCargandoSesion] = useState(() => Boolean(getToken()));
  const [activeSection, setActiveSection] = useState(null);
  const [clienteCuentaId, setClienteCuentaId] = useState(null);
  const [copiaRestaurada, setCopiaRestaurada] = useState(false);
  const esAdmin = usuario?.rol === "admin";
  const esVendedor = usuario?.rol === "vendedor";
  const permite = (permiso) => esAdmin || usuario?.permisos?.[permiso] === true;
  const disponibles = esAdmin || esVendedor
    ? sections.filter(({ rol, permiso, acceso }) =>
        (!rol || rol === usuario.rol) && (!permiso || permite(permiso)) && (!acceso || acceso(usuario))
      )
    : [];
  const seccionInicial = esVendedor ? "mis-ventas" : "ventas";
  const actual = disponibles.find((section) => section.key === activeSection)
    ?? disponibles.find((section) => section.key === seccionInicial);
  const ActiveSection = actual?.Componente;

  const limpiarSesion = useCallback(() => {
    setUsuario(null);
    setCargandoSesion(false);
    setClienteCuentaId(null);
    setActiveSection(null);
  }, []);

  const cerrarSesion = useCallback(() => {
    logout();
    limpiarSesion();
  }, [limpiarSesion]);

  const usuarioId = usuario?.id;
  useEffect(() => {
    let controller;
    const token = getToken();

    async function actualizarSesion() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        if (!token || getToken() !== token) return;
        const res = await apiFetch(`${API_URL}/auth/me`, { signal });
        if (!res.ok) return;
        const { user } = await res.json();
        if (!signal.aborted && getToken() === token && (!usuarioId || user.id === usuarioId)) {
          setUsuario(user);
        }
      } catch (error) {
        if (!signal.aborted) console.error(error);
      } finally {
        if (!signal.aborted && cargandoSesion) setCargandoSesion(false);
      }
    }

    function cambiarSesionEnOtraPestana(evento) {
      if (evento.storageArea !== localStorage) return;
      const tokenActual = getToken();
      const cambioDeToken = evento.key === "token" && evento.newValue === tokenActual;
      const borradoDeSesion = evento.key === null && !tokenActual;
      if (!cambioDeToken && !borradoDeSesion) return;
      controller?.abort();
      limpiarSesion();
    }

    window.addEventListener("sesion-vencida", cerrarSesion);
    window.addEventListener("storage", cambiarSesionEnOtraPestana);
    if (cargandoSesion) actualizarSesion();
    if (usuarioId) {
      // Reflejar los permisos que administración haya cambiado desde otra sesión.
      window.addEventListener("focus", actualizarSesion);
      window.addEventListener("acceso-denegado", actualizarSesion);
    }

    return () => {
      window.removeEventListener("sesion-vencida", cerrarSesion);
      window.removeEventListener("storage", cambiarSesionEnOtraPestana);
      window.removeEventListener("focus", actualizarSesion);
      window.removeEventListener("acceso-denegado", actualizarSesion);
      controller?.abort();
    };
  }, [cargandoSesion, usuarioId, cerrarSesion, limpiarSesion]);

  function navegar(section) {
    setClienteCuentaId(null);
    setActiveSection(section);
  }

  function abrirCuentaCorriente(clienteId) {
    setClienteCuentaId(clienteId);
    setActiveSection("cobranzas");
  }

  if (cargandoSesion) {
    return (
      <div role="status" style={{ display: "grid", minHeight: "100vh", placeItems: "center" }}>
        <LoadingContent loading loadingText="Cargando sesión..." />
      </div>
    );
  }

  if (!usuario) {
    return (
      <Login
        copiaRestaurada={copiaRestaurada}
        onLogin={() => {
          setCopiaRestaurada(false);
          setUsuario(getUser());
        }}
      />
    );
  }

  return (
    <Layout
      user={usuario}
      onLogout={cerrarSesion}
      activeSection={actual?.key}
      menuItems={disponibles.map(({ key, label, labelVendedor }) => ({
        key,
        label: esVendedor && labelVendedor ? labelVendedor : label,
      }))}
      onNavigate={navegar}
    >
      {ActiveSection ? (
        <ActiveSection
          key={`${actual.key}:${clienteCuentaId ?? ""}`}
          esVendedor={esVendedor}
          puedeModificar={permite("modificarVentas")}
          puedeEliminar={permite("eliminarVentas")}
          usuarioId={usuario.id}
          onAbrirCuentaCorriente={permite("cobranzas") ? abrirCuentaCorriente : undefined}
          onNuevaVenta={() => navegar("ventas")}
          onCopiaRestaurada={() => {
            cerrarSesion();
            setCopiaRestaurada(true);
          }}
          clienteInicialId={clienteCuentaId}
          onVolverVenta={clienteCuentaId != null ? () => navegar("ventas") : undefined}
        />
      ) : (
        <p role="alert">Tu cuenta no tiene acceso a esta sección.</p>
      )}
    </Layout>
  );
}

export default App;
