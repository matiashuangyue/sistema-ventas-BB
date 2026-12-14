import { useCallback, useEffect, useState } from "react";
import Layout from "./components/Layout";
import LoadingContent from "./components/LoadingContent";
import { API_URL, apiFetch } from "./config/api";
import { getToken, getUser, logout } from "./services/auth";
import {
  Clientes,
  Cobranzas,
  HistorialVentas,
  Login,
  Productos,
  Reportes,
  Vendedores,
  Ventas,
} from "./pages";

const sections = [
  { key: "ventas", label: "Ventas", labelVendedor: "Nueva venta", Componente: Ventas },
  { key: "compras", label: "Historial de Ventas", labelVendedor: "Mis ventas", Componente: HistorialVentas },
  { key: "cobranzas", label: "Cobranzas", Componente: Cobranzas },
  { key: "productos", label: "Productos", Componente: Productos },
  { key: "clientes", label: "Clientes", Componente: Clientes },
  { key: "reportes", label: "Reportes", Componente: Reportes },
  { key: "vendedores", label: "Vendedores", Componente: Vendedores },
];
const seccionesVendedor = sections.filter((section) => section.labelVendedor);

function App() {
  const [usuario, setUsuario] = useState(null);
  const [cargandoSesion, setCargandoSesion] = useState(() => Boolean(getToken()));
  const [activeSection, setActiveSection] = useState(null);
  const [clienteCuentaId, setClienteCuentaId] = useState(null);
  const esAdmin = usuario?.rol === "admin";
  const esVendedor = usuario?.rol === "vendedor";
  const disponibles = esAdmin ? sections : esVendedor ? seccionesVendedor : [];
  const seccionInicial = esVendedor ? "compras" : "ventas";
  const actual = disponibles.find((section) => section.key === (activeSection ?? seccionInicial));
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

  useEffect(() => {
    const controller = new AbortController();
    const token = getToken();

    async function restaurarSesion() {
      try {
        const res = await apiFetch(`${API_URL}/auth/me`, { signal: controller.signal });
        if (!res.ok) return;
        const { user } = await res.json();
        if (!controller.signal.aborted && getToken() === token) setUsuario(user);
      } catch (error) {
        if (!controller.signal.aborted) console.error(error);
      } finally {
        if (!controller.signal.aborted) setCargandoSesion(false);
      }
    }

    function cambiarSesionEnOtraPestana(evento) {
      if (evento.storageArea !== localStorage) return;
      const tokenActual = getToken();
      const cambioDeToken = evento.key === "token" && evento.newValue === tokenActual;
      const borradoDeSesion = evento.key === null && !tokenActual;
      if (!cambioDeToken && !borradoDeSesion) return;
      controller.abort();
      limpiarSesion();
    }

    window.addEventListener("sesion-vencida", cerrarSesion);
    window.addEventListener("storage", cambiarSesionEnOtraPestana);
    if (token) restaurarSesion();

    return () => {
      window.removeEventListener("sesion-vencida", cerrarSesion);
      window.removeEventListener("storage", cambiarSesionEnOtraPestana);
      controller.abort();
    };
  }, [cerrarSesion, limpiarSesion]);

  function navegar(section) {
    setClienteCuentaId(null);
    setActiveSection(section);
  }

  function abrirCuentaCorriente(clienteId) {
    if (!esAdmin) return;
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
    return <Login onLogin={() => setUsuario(getUser())} />;
  }

  return (
    <Layout
      user={usuario}
      onLogout={cerrarSesion}
      activeSection={actual?.key}
      menuItems={disponibles.map(({ key, label, labelVendedor }) => ({
        key,
        label: esAdmin ? label : labelVendedor,
      }))}
      onNavigate={navegar}
    >
      {ActiveSection ? (
        <ActiveSection
          key={`${actual.key}:${clienteCuentaId ?? ""}`}
          esVendedor={esVendedor}
          usuarioId={usuario.id}
          onAbrirCuentaCorriente={esAdmin ? abrirCuentaCorriente : undefined}
          onNuevaVenta={() => navegar("ventas")}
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
