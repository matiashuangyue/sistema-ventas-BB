import { useEffect, useMemo, useRef, useState } from "react";
import { API_URL as API, apiFetch } from "../../config/api";
import LoadingContent from "../../components/LoadingContent";
import AvisoDeudaCliente from "./AvisoDeudaCliente";
import BorrarBorradorDialog from "./BorrarBorradorDialog";
import { calcularPrecioItem, calcularSubtotalVenta, normalizarAumento, obtenerPrecioAplicado, redondearMonto } from "./preciosVenta";

const VENTA_DRAFT_STORAGE_KEY = "ventas:borrador:v1";

const BORRADOR_INICIAL = {
  busqueda: "",
  carrito: [],
  descuento: 0,
  aumentoPorcentaje: "0",
  cantidadesBusqueda: {},
  clienteBusqueda: "",
  clienteSeleccionado: null,
  formaPago: "CUENTA_CORRIENTE",
  montoPagado: "",
  montoPagadoManual: false,
  observacionesPago: "",
};

function leerBorradorVenta(claveBorrador, esVendedor) {
  try {
    const raw = localStorage.getItem(claveBorrador);
    if (!raw) return BORRADOR_INICIAL;

    const borrador = JSON.parse(raw);

    const recuperado = {
      ...BORRADOR_INICIAL,
      ...borrador,
      carrito: Array.isArray(borrador.carrito) ? borrador.carrito : [],
      descuento: Number(borrador.descuento || 0),
      aumentoPorcentaje: String(borrador.aumentoPorcentaje ?? "0"),
      cantidadesBusqueda:
        borrador.cantidadesBusqueda &&
        typeof borrador.cantidadesBusqueda === "object"
          ? borrador.cantidadesBusqueda
          : {},
      formaPago: borrador.formaPago || BORRADOR_INICIAL.formaPago,
      montoPagado:
        borrador.montoPagado == null ? "" : String(borrador.montoPagado),
      montoPagadoManual: Boolean(borrador.montoPagadoManual),
      observacionesPago: borrador.observacionesPago || "",
    };
    if (esVendedor) {
      // Una asignación pudo cambiar desde la última vez que se guardó la venta.
      const id = borrador.clienteId ?? borrador.clienteSeleccionado?.id;
      recuperado.clienteId = Number.isSafeInteger(id) && id > 0 ? id : null;
      recuperado.clienteBusqueda = "";
      recuperado.clienteSeleccionado = null;
      recuperado.descuento = 0;
      recuperado.aumentoPorcentaje = "0";
      recuperado.carrito = recuperado.carrito.map((item) => ({ ...item, precioEditado: null }));
    }
    return recuperado;
  } catch (error) {
    console.error("No se pudo recuperar el borrador de venta", error);
    localStorage.removeItem(claveBorrador);
    return BORRADOR_INICIAL;
  }
}

function ventaTieneDatos(borrador) {
  return (
    borrador.carrito.length > 0 ||
    Boolean(String(borrador.busqueda || "").trim()) ||
    Boolean(String(borrador.clienteBusqueda || "").trim()) ||
    Boolean(borrador.clienteSeleccionado) ||
    Boolean(borrador.clienteId) ||
    Number(borrador.descuento || 0) > 0 ||
    Number(borrador.aumentoPorcentaje || 0) !== 0 ||
    String(borrador.formaPago || BORRADOR_INICIAL.formaPago) !== BORRADOR_INICIAL.formaPago ||
    Boolean(borrador.montoPagadoManual) ||
    Boolean(String(borrador.observacionesPago || "").trim())
  );
}

const FORMAS_PAGO = [
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "TRANSFERENCIA", label: "Transferencia" },
  { value: "TARJETA", label: "Tarjeta" },
  { value: "CUENTA_CORRIENTE", label: "Cuenta corriente" },
  { value: "OTRO", label: "Otro" },
];

export default function Ventas({ esVendedor, usuarioId, onAbrirCuentaCorriente }) {
  const claveBorrador = esVendedor
    ? `${VENTA_DRAFT_STORAGE_KEY}:${usuarioId}`
    : VENTA_DRAFT_STORAGE_KEY;
  const buscadorRef = useRef(null);
  const [borradorInicial] = useState(() => leerBorradorVenta(claveBorrador, esVendedor));
  const carritoRef = useRef(borradorInicial.carrito);

  const [variantes, setVariantes] = useState([]);
  const [busqueda, setBusqueda] = useState(borradorInicial.busqueda);
  const [carrito, setCarrito] = useState(borradorInicial.carrito);
  const [descuentoManual, setDescuento] = useState(
    borradorInicial.descuento,
  );
  const [aumentoPorcentaje, setAumentoPorcentaje] = useState(
    borradorInicial.aumentoPorcentaje,
  );
  const [cantidadesBusqueda, setCantidadesBusqueda] = useState(
    borradorInicial.cantidadesBusqueda,
  );
  const [clienteBusqueda, setClienteBusqueda] = useState(
    borradorInicial.clienteBusqueda,
  );
  const [clientesEncontrados, setClientesEncontrados] = useState([]);
  const [clienteSeleccionado, setClienteSeleccionado] = useState(
    borradorInicial.clienteSeleccionado,
  );
  const [clienteGuardadoId, setClienteGuardadoId] = useState(esVendedor ? borradorInicial.clienteId : null);
  const [errorAsignacion, setErrorAsignacion] = useState("");
  const clienteAsignadoId = esVendedor ? clienteSeleccionado?.id ?? clienteGuardadoId : null;
  const verificandoCliente = Boolean(clienteGuardadoId);
  const [clienteDeudaConsultadaId, setClienteDeudaConsultadaId] = useState(null);
  const consultandoDeuda = Boolean(
    onAbrirCuentaCorriente && clienteSeleccionado && clienteDeudaConsultadaId !== clienteSeleccionado.id,
  );
  const [formaPago, setFormaPago] = useState(
    borradorInicial.formaPago,
  );
  const [montoPagado, setMontoPagado] = useState(
    borradorInicial.montoPagado,
  );
  const [montoPagadoManual, setMontoPagadoManual] = useState(
    borradorInicial.montoPagadoManual,
  );
  const [observacionesPago, setObservacionesPago] = useState(
    verificandoCliente ? "" : borradorInicial.observacionesPago,
  );
  const [borradorVisible, setBorradorVisible] = useState(
    ventaTieneDatos(borradorInicial),
  );
  const [confirmandoVenta, setConfirmandoVenta] = useState(false);
  const [confirmacionBorradorAbierta, setConfirmacionBorradorAbierta] = useState(false);
  const [resultadoVarianteIds, setResultadoVarianteIds] = useState([]);
  const [buscandoVariantes, setBuscandoVariantes] = useState(false);
  const [editandoPrecio, setEditandoPrecio] = useState(null);

  useEffect(() => {
    carritoRef.current = carrito;
  }, [carrito]);


  useEffect(() => {
    cargarVariantes().catch((error) => console.error(error));

    function refrescarSiVuelveLaPestana() {
      if (document.visibilityState === "visible") {
        cargarVariantes().catch((error) => console.error(error));
      }
    }

    function refrescarAlVolverFoco() {
      cargarVariantes().catch((error) => console.error(error));
    }

    window.addEventListener("focus", refrescarAlVolverFoco);
    document.addEventListener("visibilitychange", refrescarSiVuelveLaPestana);

    return () => {
      window.removeEventListener("focus", refrescarAlVolverFoco);
      document.removeEventListener(
        "visibilitychange",
        refrescarSiVuelveLaPestana,
      );
    };
  // cargarVariantes usa carritoRef para refrescar siempre el carrito actual.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!clienteAsignadoId) return;
    let controller;
    async function verificarCliente() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const res = await apiFetch(`${API}/clientes/${clienteAsignadoId}`, { signal });
        if (!res.ok) {
          throw new Error([403, 404].includes(res.status)
            ? "El cliente ya no está asignado a tu cuenta."
            : "No se pudo verificar el cliente. Volvé a buscarlo.");
        }
        const cliente = await res.json();
        if (signal.aborted) return;
        setClienteSeleccionado(cliente);
        setClienteBusqueda(cliente.nombre);
        if (clienteGuardadoId) setObservacionesPago(borradorInicial.observacionesPago);
        setClienteGuardadoId(null);
        setErrorAsignacion("");
      } catch (error) {
        if (signal.aborted) return;
        setClienteSeleccionado(null);
        setClienteGuardadoId(null);
        setClienteDeudaConsultadaId(null);
        setClienteBusqueda("");
        setClientesEncontrados([]);
        setObservacionesPago("");
        setErrorAsignacion(error.message || "No se pudo verificar el cliente.");
      }
    }
    if (clienteGuardadoId) verificarCliente();
    window.addEventListener("focus", verificarCliente);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", verificarCliente);
    };
  }, [clienteAsignadoId, clienteGuardadoId, borradorInicial.observacionesPago]);

  useEffect(() => {
    const borrador = {
      busqueda,
      carrito,
      descuento: descuentoManual,
      aumentoPorcentaje,
      cantidadesBusqueda,
      ...(esVendedor ? { clienteId: clienteAsignadoId } : { clienteBusqueda, clienteSeleccionado }),
      formaPago,
      montoPagado,
      montoPagadoManual,
      observacionesPago: verificandoCliente ? borradorInicial.observacionesPago : observacionesPago,
    };

    try {
      if (ventaTieneDatos(borrador)) {
        localStorage.setItem(
          claveBorrador,
          JSON.stringify(borrador),
        );
        setBorradorVisible(true);
      } else {
        localStorage.removeItem(claveBorrador);
        setBorradorVisible(false);
      }
    } catch (error) {
      console.error("No se pudo guardar el borrador de venta", error);
    }
  }, [
    claveBorrador,
    busqueda,
    carrito,
    descuentoManual,
    esVendedor,
    clienteAsignadoId,
    verificandoCliente,
    borradorInicial.observacionesPago,
    aumentoPorcentaje,
    cantidadesBusqueda,
    clienteBusqueda,
    clienteSeleccionado,
    formaPago,
    montoPagado,
    montoPagadoManual,
    observacionesPago,
  ]);

  useEffect(() => {
    const texto = clienteBusqueda.trim();
    if (!texto || clienteSeleccionado) return;
    let controller;
    function buscar() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      setClientesEncontrados([]);
      apiFetch(`${API}/clientes/buscar?q=${encodeURIComponent(texto)}`, { signal })
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Error buscando clientes");
          if (!signal.aborted) setClientesEncontrados(data);
        })
        .catch((error) => { if (!signal.aborted) console.error(error); });
    }
    const timeout = setTimeout(buscar, 300);
    if (esVendedor) window.addEventListener("focus", buscar);
    return () => {
      clearTimeout(timeout);
      controller?.abort();
      window.removeEventListener("focus", buscar);
    };
  }, [clienteBusqueda, clienteSeleccionado, esVendedor]);

  function normalizarRespuestaVariantes(data) {
    if (Array.isArray(data)) return data;
    return Array.isArray(data.items) ? data.items : [];
  }

  function fusionarVariantes(nuevasVariantes) {
    setVariantes((prev) => {
      const porId = new Map(prev.map((variante) => [variante.id, variante]));

      nuevasVariantes.forEach((variante) => {
        porId.set(variante.id, variante);
      });

      return Array.from(porId.values());
    });
  }

  async function cargarVariantes(
    ids = carritoRef.current.map((item) => item.varianteId),
  ) {
    const idsUnicos = Array.from(new Set(ids)).filter(Boolean);

    if (idsUnicos.length === 0) {
      return [];
    }

    const params = new URLSearchParams({
      ids: idsUnicos.join(","),
      limit: String(Math.min(Math.max(idsUnicos.length, 1), 100)),
    });
    const res = await apiFetch(`${API}/variantes?${params.toString()}`);
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || "Error cargando productos del carrito");
    }

    const items = normalizarRespuestaVariantes(data);
    fusionarVariantes(items);
    return items;
  }

  useEffect(() => {
    const texto = busqueda.trim();

    if (!texto) {
      setResultadoVarianteIds([]);
      setBuscandoVariantes(false);
      return;
    }

    const timeout = setTimeout(async () => {
      try {
        setBuscandoVariantes(true);
        const params = new URLSearchParams({
          search: texto,
          page: "1",
          limit: "20",
        });
        const res = await apiFetch(`${API}/variantes?${params.toString()}`);
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || "Error buscando productos");
        }

        const items = normalizarRespuestaVariantes(data);

        fusionarVariantes(items);
        setResultadoVarianteIds(items.map((variante) => variante.id));
      } catch (error) {
        console.error(error);
        setResultadoVarianteIds([]);
      } finally {
        setBuscandoVariantes(false);
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [busqueda]);

  function confirmarLimpiezaBorrador() {
    if (confirmandoVenta) return;
    setConfirmacionBorradorAbierta(false);
    limpiarBorradorVenta();
    buscadorRef.current?.focus();
  }

  function limpiarBorradorVenta() {
    localStorage.removeItem(claveBorrador);
    setBusqueda("");
    setCarrito([]);
    setDescuento(0);
    setAumentoPorcentaje("0");
    setCantidadesBusqueda({});
    setClienteBusqueda("");
    setClienteSeleccionado(null);
    setClienteGuardadoId(null);
    setErrorAsignacion("");
    setClienteDeudaConsultadaId(null);
    setClientesEncontrados([]);
    setFormaPago(BORRADOR_INICIAL.formaPago);
    setMontoPagado("");
    setMontoPagadoManual(false);
    setObservacionesPago("");
    setResultadoVarianteIds([]);
    setBuscandoVariantes(false);
    setBorradorVisible(false);
  }

  const variantesFiltradas = useMemo(() => {
    if (!busqueda.trim()) return [];

    return resultadoVarianteIds
      .map((id) => variantes.find((variante) => variante.id === id))
      .filter(Boolean);
  }, [variantes, resultadoVarianteIds, busqueda]);

  const cargandoVariantesCarrito = carrito.some(
    (item) => !variantes.some((variante) => variante.id === item.varianteId),
  );

  function handleCantidadBusquedaChange(varianteId, value) {
    setCantidadesBusqueda((prev) => ({
      ...prev,
      [varianteId]: value === "" ? "" : Math.max(1, Number(value) || 1),
    }));
  }

  function ajustarCantidadBusqueda(variante, diferencia) {
    setCantidadesBusqueda((prev) => {
      const cantidadActual = Number(prev[variante.id] || 1);
      const nuevaCantidad = Math.min(
        variante.stock,
        Math.max(1, cantidadActual + diferencia),
      );

      return { ...prev, [variante.id]: nuevaCantidad };
    });
  }

  function agregarAlCarrito(variante) {
    const cantidadElegida = Number(cantidadesBusqueda[variante.id] || 1);

    if (cantidadElegida <= 0) {
      alert("La cantidad debe ser mayor a 0");
      return;
    }

    if (cantidadElegida > variante.stock) {
      alert(`Stock insuficiente. Stock actual: ${variante.stock}`);
      return;
    }

    setCarrito((prev) => {
      const existe = prev.find((item) => item.varianteId === variante.id);

      if (existe) {
        const nuevaCantidad = existe.cantidad + cantidadElegida;

        if (nuevaCantidad > variante.stock) {
          alert(`Stock insuficiente. Stock actual: ${variante.stock}`);
          return prev;
        }

        return prev.map((item) =>
          item.varianteId === variante.id
            ? { ...item, cantidad: nuevaCantidad }
            : item
        );
      }

      return [
        ...prev,
        {
          varianteId: variante.id,
          nombre: variante.nombre,
          productoNombre: variante.producto?.nombre || "",
          cantidad: cantidadElegida,
          precioEditado: null,
        },
      ];
    });

    setCantidadesBusqueda((prev) => ({
      ...prev,
      [variante.id]: 1,
    }));

  }

  function cambiarCantidadCarrito(varianteId, value) {
    setCarrito((prev) =>
      prev.map((item) => {
        if (item.varianteId !== varianteId) return item;

        const variante = variantes.find((v) => v.id === varianteId);
        if (!variante) return item;

        if (value === "") {
          return { ...item, cantidad: "" };
        }

        let nuevaCantidad = Number(value);

        if (Number.isNaN(nuevaCantidad)) nuevaCantidad = 1;
        if (nuevaCantidad < 1) nuevaCantidad = 1;
        if (nuevaCantidad > variante.stock) nuevaCantidad = variante.stock;

        return {
          ...item,
          cantidad: nuevaCantidad,
        };
      })
    );
  }

  function ajustarCantidadCarrito(varianteId, diferencia) {
    setCarrito((prev) =>
      prev.map((item) => {
        if (item.varianteId !== varianteId) return item;

        const variante = variantes.find((v) => v.id === varianteId);
        if (!variante) return item;

        const cantidadActual = Number(item.cantidad || 1);
        return {
          ...item,
          cantidad: Math.min(
            variante.stock,
            Math.max(1, cantidadActual + diferencia),
          ),
        };
      }),
    );
  }

  function normalizarCantidadesCarrito() {
    setCarrito((prev) =>
      prev.map((item) => {
        if (item.cantidad === "" || item.cantidad == null) {
          return { ...item, cantidad: 1 };
        }
        return item;
      })
    );
  }

  function eliminarItem(varianteId) {
    setCarrito((prev) => prev.filter((item) => item.varianteId !== varianteId));
  }

  function abrirEditarPrecio(varianteId) {
    setEditandoPrecio({ varianteId, tipo: "porcentaje", valor: "" });
  }

  function cerrarEditarPrecio() {
    setEditandoPrecio(null);
  }

  function aplicarPrecioEditado() {
    if (!editandoPrecio) return;
    const { varianteId, tipo, valor } = editandoPrecio;
    const valorNum = Number(valor);

    if (!valor || !Number.isFinite(valorNum) || valorNum < 0) {
      alert("Ingresá un valor válido");
      return;
    }

    if (tipo === "porcentaje" && valorNum > 100) {
      alert("El descuento no puede ser mayor al 100%");
      return;
    }

    const item = carrito.find((i) => i.varianteId === varianteId);
    if (!item) return;

    const variante = variantes.find((v) => v.id === varianteId);
    const aplicado = obtenerPrecioAplicado(variante, Number(item.cantidad || 1));
    const precioBase = aplicado.precioUnitario;

    let nuevoPrecio;
    if (tipo === "porcentaje") {
      nuevoPrecio = redondearMonto(precioBase * (1 - valorNum / 100));
    } else {
      nuevoPrecio = redondearMonto(valorNum);
    }

    setCarrito((prev) =>
      prev.map((i) =>
        i.varianteId === varianteId ? { ...i, precioEditado: nuevoPrecio } : i
      )
    );

    setEditandoPrecio(null);
  }

  function resetearPrecioEditado(varianteId) {
    setCarrito((prev) =>
      prev.map((i) =>
        i.varianteId === varianteId ? { ...i, precioEditado: null } : i
      )
    );
  }

  const aumentoNumerico = normalizarAumento(aumentoPorcentaje);
  const subtotalCalculado = calcularSubtotalVenta(carrito, variantes, aumentoPorcentaje);
  const errorAumento = aumentoNumerico == null
    ? "Ingresá un porcentaje de aumento mayor o igual a cero."
    : !Number.isSafeInteger(Math.round(subtotalCalculado * 100)) || carrito.some((item) => {
      const variante = variantes.find((v) => v.id === item.varianteId);
      return variante && !calcularPrecioItem(item, variante, aumentoPorcentaje).valido;
    }) ? "El aumento genera un importe inválido. Revisá el porcentaje y los precios." : "";
  const subtotal = errorAumento ? 0 : subtotalCalculado;
  const ventaOcupada = confirmandoVenta || cargandoVariantesCarrito || consultandoDeuda ||
    verificandoCliente || Boolean(errorAsignacion) || Boolean(errorAumento);
  const descuento = esVendedor ? 0 : descuentoManual;
  const total = Math.max(0, redondearMonto(subtotal - descuento));
  const montoPagadoNumerico =
    formaPago === "CUENTA_CORRIENTE" ? 0 : Number(montoPagado || 0);
  const saldoPendiente = Math.max(0, redondearMonto(total - montoPagadoNumerico));

  useEffect(() => {
    if (formaPago === "CUENTA_CORRIENTE") {
      setMontoPagado("0");
      setMontoPagadoManual(false);
      return;
    }

    if (!montoPagadoManual) {
      setMontoPagado(total > 0 ? String(total) : "");
    }
  }, [formaPago, montoPagadoManual, total]);

  async function confirmarVenta() {
    if (ventaOcupada) {
      return;
    }

    if (carrito.length === 0) {
      alert("Agregá al menos un producto");
      return;
    }

    const itemsInvalidos = carrito.some(
      (item) => !Number.isSafeInteger(Number(item.cantidad)) || Number(item.cantidad) <= 0
    );

    if (itemsInvalidos) {
      alert("Hay cantidades inválidas en el carrito");
      return;
    }

    if (descuento < 0) {
      alert("El descuento no puede ser negativo");
      return;
    }

    if (descuento > subtotal) {
      alert("El descuento no puede ser mayor al subtotal");
      return;
    }

    if (!Number.isFinite(montoPagadoNumerico) || montoPagadoNumerico < 0) {
      alert("El monto pagado no puede ser negativo");
      return;
    }

    if (montoPagadoNumerico > total) {
      alert("El monto pagado no puede superar el total");
      return;
    }

    if (saldoPendiente > 0 && !clienteSeleccionado) {
      alert("Para dejar saldo pendiente tenes que seleccionar un cliente");
      return;
    }

    try {
      setConfirmandoVenta(true);

      const res = await apiFetch(`${API}/ventas`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
            clienteId: clienteSeleccionado?.id || null,
            descuento,
            aumentoPorcentaje: esVendedor ? 0 : aumentoNumerico,
            formaPago,
            montoPagado: montoPagadoNumerico,
            observacionesPago: observacionesPago.trim(),
            items: carrito.map((item) => ({
              varianteId: item.varianteId,
              cantidad: Number(item.cantidad),
              ...(!esVendedor && { precioEditado: item.precioEditado ?? null }),
            })),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Error al registrar la venta");
      }

      alert("Venta realizada ✔");

      const variantesVendidas = carrito.map((item) => item.varianteId);
      limpiarBorradorVenta();
      await cargarVariantes(variantesVendidas);

      buscadorRef.current?.focus();
    } catch (error) {
      alert(error.message);
    } finally {
      setConfirmandoVenta(false);
    }
  }

  return (
    <div style={styles.container}>
      <h2 style={styles.title}>{esVendedor ? "Nueva venta" : "Ventas"}</h2>

      {borradorVisible && (
        <div style={styles.borradorAviso}>
          <span>
            Venta en curso guardada. Podés volver y continuarla sin perder los datos.
          </span>
          <button
            style={styles.btnSecundario}
            onClick={() => setConfirmacionBorradorAbierta(true)}
            disabled={confirmandoVenta}
            type="button"
          >
            Limpiar borrador
          </button>
        </div>
      )}

      {confirmacionBorradorAbierta && (
        <BorrarBorradorDialog
          onCancelar={() => setConfirmacionBorradorAbierta(false)}
          onConfirmar={confirmarLimpiezaBorrador}
          deshabilitado={confirmandoVenta}
        />
      )}

      <div style={styles.bloque}>
  <label style={styles.label} htmlFor="venta-cliente">
    {esVendedor ? "Cliente asignado (opcional)" : "Cliente (opcional)"}
  </label>

  <input
    id="venta-cliente"
    style={styles.input}
    placeholder={esVendedor ? "Buscar entre mis clientes..." : "Buscar cliente..."}
    value={clienteBusqueda}
    disabled={confirmandoVenta || verificandoCliente}
    onChange={(e) => {
      setClienteBusqueda(e.target.value);
      setClientesEncontrados([]);
      setClienteSeleccionado(null);
      setClienteDeudaConsultadaId(null);
    }}
  />

  {verificandoCliente && <p role="status" style={styles.searchStatus}>Verificando cliente del borrador…</p>}
  {errorAsignacion && (
    <div style={styles.borradorAviso} role="alert">
      <span>{errorAsignacion} Seleccioná otro cliente o continuá como consumidor final.</span>
      <button type="button" style={styles.btnSecundario} onClick={() => setErrorAsignacion("")}>
        Continuar sin cliente
      </button>
    </div>
  )}

  {clienteSeleccionado ? (
    <div style={styles.clienteSeleccionadoBox}>
      <div>
        <strong>{clienteSeleccionado.nombre}</strong>
        {clienteSeleccionado.telefono && (
          <div style={styles.clienteExtra}>{clienteSeleccionado.telefono}</div>
        )}
      </div>

      <button
        style={styles.btnQuitarCliente}
        disabled={confirmandoVenta}
        onClick={() => {
          setClienteSeleccionado(null);
          setClienteDeudaConsultadaId(null);
          setClienteBusqueda("");
          setClientesEncontrados([]);
        }}
      >
        Quitar
      </button>
    </div>
  ) : (
    clientesEncontrados.length > 0 && (
      <div style={styles.clientesDropdown}>
        {clientesEncontrados.map((cliente) => (
          <div
            key={cliente.id}
            style={styles.clienteItem}
            onClick={() => {
              setClienteSeleccionado(cliente);
              setErrorAsignacion("");
              setClienteDeudaConsultadaId(null);
              setClienteBusqueda(cliente.nombre);
              setClientesEncontrados([]);
            }}
          >
            <div style={styles.clienteNombre}>{cliente.nombre}</div>
            <div style={styles.clienteExtra}>
              {cliente.telefono || cliente.localidad || cliente.cuit || ""}
            </div>
          </div>
        ))}
      </div>
    )
  )}

  {!clienteSeleccionado && !verificandoCliente && !errorAsignacion && (
    <div style={styles.clienteFallback}>
      Si no seleccionás un cliente, la venta se registra como <strong>Consumidor Final</strong>.
    </div>
  )}

  {onAbrirCuentaCorriente && clienteSeleccionado && (
    <AvisoDeudaCliente
      key={clienteSeleccionado.id}
      cliente={clienteSeleccionado}
      esVendedor={esVendedor}
      onAbrirCuentaCorriente={onAbrirCuentaCorriente}
      onConsultaFinalizada={setClienteDeudaConsultadaId}
      deshabilitado={confirmandoVenta}
    />
  )}
</div>

      <div style={styles.bloque}>
        <label style={styles.label}>Buscar producto o variante</label>
        <input
          ref={buscadorRef}
          style={styles.input}
          placeholder="Ej: Lavanda, Oreo..."
          value={busqueda}
          disabled={confirmandoVenta}
          onChange={(e) => setBusqueda(e.target.value)}
        />

        {buscandoVariantes && (
          <div style={styles.searchStatus}>
            <LoadingContent loading={true} loadingText="Buscando productos..." />
          </div>
        )}

        {!buscandoVariantes &&
          busqueda.trim() &&
          variantesFiltradas.length === 0 && (
            <div style={styles.searchStatus}>No se encontraron productos.</div>
          )}

        {!buscandoVariantes && variantesFiltradas.length > 0 && (
          <div style={styles.resultadosCompactos}>
            {variantesFiltradas.map((variante) => {
              const cantidadPreview = Number(cantidadesBusqueda[variante.id] || 1);
              const aplicadoPreview = obtenerPrecioAplicado(variante, cantidadPreview);

              return (
                <div key={variante.id} style={styles.resultadoCard}>
  <div style={styles.resultadoLinea1}>
    <div style={styles.resultadoNombreCompleto}>
      {variante.producto?.nombre} - {variante.nombre}
    </div>

    <div style={styles.resultadoStock}>
      Stock: {variante.stock}
    </div>
  </div>

  <div className="venta-resultado-linea2" style={styles.resultadoLinea2}>
    <div className="venta-resultado-escalas" style={styles.resultadoEscalas}>
      {variante.precios?.map((p) => (
        <span key={p.id} style={styles.escalaInline}>
          {p.cantidadMinima}+ ${p.precio}
        </span>
      ))}
    </div>

    <div style={styles.selectorCantidad}>
      <button
        type="button"
        style={styles.btnCantidad}
        onClick={() => ajustarCantidadBusqueda(variante, -1)}
        disabled={confirmandoVenta}
        aria-label="Restar cantidad"
      >
        −
      </button>
      <input
        type="number"
        min="1"
        max={variante.stock}
        style={styles.inputCantidadBusqueda}
        value={cantidadesBusqueda[variante.id] ?? 1}
        disabled={confirmandoVenta}
        onChange={(e) =>
          handleCantidadBusquedaChange(variante.id, e.target.value)
        }
      />
      <button
        type="button"
        style={styles.btnCantidad}
        onClick={() => ajustarCantidadBusqueda(variante, 1)}
        disabled={confirmandoVenta}
        aria-label="Sumar cantidad"
      >
        +
      </button>
    </div>

    <div style={styles.resultadoPrecioAplicado}>
      {aplicadoPreview.cantidadMinima
        ? `${aplicadoPreview.cantidadMinima}+`
        : "-"}{" "}
      ${aplicadoPreview.precioUnitario}
    </div>

    <button
      style={styles.btnAgregar}
      onClick={() => agregarAlCarrito(variante)}
      disabled={confirmandoVenta}
    >
      +
    </button>
  </div>
</div>
              );
            })}
          </div>
        )}
      </div>

      <div style={styles.bloque}>
        <h3 style={styles.subTitle}>Carrito</h3>

        {!esVendedor && <div style={styles.aumentoBox}>
          <label htmlFor="venta-aumento" style={styles.label}>Aumento en todos los ítems (%)</label>
          <div style={styles.aumentoControles}>
            <input
              id="venta-aumento" type="number" min="0" step="0.01" inputMode="decimal"
              style={styles.inputDescuento} value={aumentoPorcentaje} disabled={confirmandoVenta}
              onChange={(event) => setAumentoPorcentaje(event.target.value)}
              aria-describedby={errorAumento ? "venta-aumento-ayuda venta-aumento-error" : "venta-aumento-ayuda"}
              aria-invalid={Boolean(errorAumento)}
            />
            <button type="button" style={styles.btnSecundario}
              onClick={() => setAumentoPorcentaje("0")}
              disabled={confirmandoVenta || aumentoPorcentaje === "0" || aumentoPorcentaje === ""}>
              Quitar aumento
            </button>
          </div>
          <p id="venta-aumento-ayuda" style={styles.aumentoAyuda}>
            Aumenta el precio de cada ítem, incluidos los que agregues después. Solo para esta venta.
          </p>
          {errorAumento && <p id="venta-aumento-error" role="alert" style={styles.aumentoError}>{errorAumento}</p>}
        </div>}

        {carrito.length === 0 && (
          <p style={styles.empty}>Todavía no hay productos agregados.</p>
        )}

        {cargandoVariantesCarrito && (
          <p style={styles.empty}>
            <LoadingContent
              loading={true}
              loadingText="Cargando productos del carrito..."
            />
          </p>
        )}

        {carrito.map((item) => {
          const variante = variantes.find((v) => v.id === item.varianteId);
          const aplicado = calcularPrecioItem(item, variante, aumentoPorcentaje);
          const precioFinal = aplicado.valido ? aplicado.precioUnitario : "—";
          const subtotalItem = aplicado.valido ? aplicado.subtotal : "—";
          const editandoEsteItem = !esVendedor && editandoPrecio?.varianteId === item.varianteId;

          return (
            <div key={item.varianteId} style={styles.carritoCard}>
              <div style={styles.carritoLinea1}>
                <div style={styles.carritoNombreCompleto}>
                  {variante?.producto?.nombre || item.productoNombre || "Producto"} -{" "}
                  {item.nombre}
                </div>

                <button
                  style={styles.btnDelete}
                  onClick={() => eliminarItem(item.varianteId)}
                  disabled={confirmandoVenta}
                  title="Eliminar"
                >
                  🗑
                </button>
              </div>

              <div className="venta-carrito-linea2" style={styles.carritoLinea2}>
                <div style={styles.carritoEscala}>
                  {aplicado.cantidadMinima ? `${aplicado.cantidadMinima}+` : "-"}
                </div>

                <div style={{ ...styles.carritoPrecio, display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                  {!esVendedor && (item.precioEditado != null || aumentoNumerico > 0) ? (
                    <>
                      <span style={styles.precioOriginalTachado} title={aumentoNumerico > 0 ? "Precio antes del aumento" : "Precio de lista"}>
                        ${aumentoNumerico > 0 ? aplicado.precioBase : aplicado.precioLista}
                      </span>
                      <span style={styles.precioEditadoActivo}>${precioFinal}</span>
                      {item.precioEditado != null && <button
                        style={styles.btnPrecioReset}
                        onClick={() => resetearPrecioEditado(item.varianteId)}
                        disabled={confirmandoVenta}
                        title="Quitar precio especial y usar precio de lista con el aumento vigente"
                      >✕</button>}
                    </>
                  ) : (
                    <span>${precioFinal}</span>
                  )}
                  {!esVendedor && aumentoNumerico > 0 && <span style={styles.aumentoDetalle}>+{aumentoNumerico}%</span>}
                  {!esVendedor && <button
                    style={editandoEsteItem ? styles.btnPrecioEditarActivo : styles.btnPrecioEditar}
                    onClick={() => editandoEsteItem ? cerrarEditarPrecio() : abrirEditarPrecio(item.varianteId)}
                    disabled={confirmandoVenta}
                    title="Descuento especial"
                  >%</button>}
                </div>

                <div style={styles.selectorCantidad}>
                  <button
                    type="button"
                    style={styles.btnCantidad}
                    onClick={() => ajustarCantidadCarrito(item.varianteId, -1)}
                    disabled={confirmandoVenta}
                    aria-label="Restar cantidad"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="1"
                    max={variante?.stock}
                    style={styles.carritoCantidad}
                    value={item.cantidad}
                    disabled={confirmandoVenta}
                    onChange={(e) =>
                      cambiarCantidadCarrito(item.varianteId, e.target.value)
                    }
                    onBlur={normalizarCantidadesCarrito}
                  />
                  <button
                    type="button"
                    style={styles.btnCantidad}
                    onClick={() => ajustarCantidadCarrito(item.varianteId, 1)}
                    disabled={confirmandoVenta}
                    aria-label="Sumar cantidad"
                  >
                    +
                  </button>
                </div>

                <div style={styles.carritoSubtotal}>${subtotalItem}</div>
              </div>

              {editandoEsteItem && (
                <div style={styles.carritoEditarPrecio}>
                  {aumentoNumerico > 0 && <p style={styles.aumentoAyuda}>
                    Al precio especial se le aplica el aumento del {aumentoNumerico}%.
                  </p>}
                  <div style={styles.editarTipoGroup}>
                    <button
                      style={editandoPrecio.tipo === "porcentaje" ? styles.editarTipoActivo : styles.editarTipoInactivo}
                      onClick={() => setEditandoPrecio((prev) => ({ ...prev, tipo: "porcentaje", valor: "" }))}
                    >
                      % Descuento
                    </button>
                    <button
                      style={editandoPrecio.tipo === "monto" ? styles.editarTipoActivo : styles.editarTipoInactivo}
                      onClick={() => setEditandoPrecio((prev) => ({ ...prev, tipo: "monto", valor: "" }))}
                    >
                      $ Precio directo
                    </button>
                  </div>
                  <div style={styles.editarInputGroup}>
                    <input
                      type="number"
                      min="0"
                      style={styles.editarPrecioInput}
                      placeholder={editandoPrecio.tipo === "porcentaje" ? "ej. 10 (10% off)" : "ej. 150"}
                      value={editandoPrecio.valor}
                      onChange={(e) => setEditandoPrecio((prev) => ({ ...prev, valor: e.target.value }))}
                      onKeyDown={(e) => e.key === "Enter" && aplicarPrecioEditado()}
                      autoFocus
                    />
                    <button style={styles.btnAplicarPrecio} onClick={aplicarPrecioEditado}>
                      Aplicar
                    </button>
                    <button style={styles.btnCancelarPrecio} onClick={cerrarEditarPrecio}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={styles.bloque}>
        <div style={styles.resumenRow}>
          <span>Subtotal</span>
          <strong>${subtotal}</strong>
        </div>

        {!esVendedor && (
          <div style={styles.resumenRow}>
            <span>Descuento</span>
            <input
              type="number"
              min="0"
              style={styles.inputDescuento}
              value={descuento}
              disabled={confirmandoVenta}
              onChange={(e) => setDescuento(Number(e.target.value) || 0)}
            />
          </div>
        )}

        <div style={styles.pagoGrid}>
          <div>
            <label style={styles.label}>Forma de pago</label>
            <select
              style={styles.input}
              value={formaPago}
              onChange={(e) => {
                setFormaPago(e.target.value);
                setMontoPagadoManual(false);
              }}
            >
              {FORMAS_PAGO.map((forma) => (
                <option key={forma.value} value={forma.value}>
                  {forma.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={styles.label}>Monto pagado</label>
            <input
              type="number"
              min="0"
              max={total}
              style={styles.input}
              value={montoPagado}
              disabled={formaPago === "CUENTA_CORRIENTE"}
              onChange={(e) => {
                setMontoPagado(e.target.value);
                setMontoPagadoManual(true);
              }}
            />
          </div>
        </div>

        {formaPago === "CUENTA_CORRIENTE" && (
          <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
            Seleccioná un cliente. La venta quedará pendiente en su cuenta corriente.
            {onAbrirCuentaCorriente && " Podrás registrar el cobro cuando pague."}
          </p>
        )}

        <textarea
          style={styles.textarea}
          placeholder="Observaciones de pago (opcional)"
          value={observacionesPago}
          disabled={verificandoCliente || confirmandoVenta}
          onChange={(e) => setObservacionesPago(e.target.value)}
        />

        <div style={styles.resumenRow}>
          <span>Saldo pendiente</span>
          <strong>${saldoPendiente}</strong>
        </div>

        <div style={styles.totalRow}>
          <span>Total</span>
          <strong>${total}</strong>
        </div>

        <button
          style={styles.btnConfirmar}
          onClick={confirmarVenta}
          disabled={ventaOcupada}
        >
          <LoadingContent
            loading={confirmandoVenta || consultandoDeuda}
            loadingText={confirmandoVenta ? "Procesando venta..." : "Consultando deuda..."}
          >
            Confirmar venta
          </LoadingContent>
        </button>
      </div>
    </div>
  );
}

const styles = {
  container: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  title: {
    margin: 0,
  },
  borradorAviso: {
    background: "var(--surface-selected)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    padding: 12,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    color: "var(--text-soft)",
    fontSize: 13,
  },
  subTitle: {
    margin: 0,
  },
  bloque: {
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    padding: 14,
  },
  label: {
    display: "block",
    fontSize: 14,
    marginBottom: 6,
    color: "var(--text-soft)",
  },
  aumentoBox: {
    marginTop: 12, marginBottom: 8, padding: 12,
    border: "1px solid var(--border)", borderRadius: 10, background: "var(--surface-soft)",
  },
  aumentoControles: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  aumentoAyuda: { margin: "8px 0 0", fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 },
  aumentoError: { margin: "8px 0 0", fontSize: 13, color: "var(--danger)" },
  aumentoDetalle: { color: "var(--text-soft)", fontSize: 11, whiteSpace: "nowrap" },
  input: {
    width: "100%",
    padding: 10,
    borderRadius: 10,
    border: "1px solid var(--border-strong)",
    fontSize: 15,
    boxSizing: "border-box",
  },
  textarea: {
    width: "100%",
    minHeight: 72,
    padding: 10,
    borderRadius: 10,
    border: "1px solid var(--border-strong)",
    fontSize: 14,
    boxSizing: "border-box",
    resize: "vertical",
    marginBottom: 10,
  },
  pagoGrid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 10,
    marginBottom: 10,
  },
  btnSecundario: {
    border: "1px solid var(--border-strong)",
    borderRadius: 10,
    background: "var(--surface)",
    color: "var(--text)",
    padding: "8px 10px",
    fontWeight: 600,
  },
  resultadosCompactos: {
    marginTop: 10,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  resultadoRow: {
    display: "grid",
    gridTemplateColumns: "1fr auto 1.6fr 70px auto auto",
    gap: 8,
    alignItems: "center",
    borderBottom: "1px solid var(--border-subtle)",
    paddingBottom: 8,
  },
  resultadoNombre: {
    fontWeight: 600,
    fontSize: 14,
  },
  empty: {
    margin: 0,
    color: "var(--text-muted)",
  },
  searchStatus: {
    color: "var(--text-muted)",
    fontSize: 13,
    marginTop: 10,
  },
  carritoCard: {
  borderBottom: "1px solid var(--border-subtle)",
  padding: "10px 0",
  display: "flex",
  flexDirection: "column",
  gap: 6,
},

carritoLinea1: {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 8,
},

carritoNombreCompleto: {
  fontWeight: 600,
  fontSize: 14,
  lineHeight: 1.2,
  flex: 1,
},

carritoLinea2: {
  display: "grid",
  gridTemplateColumns: "0.8fr 1fr auto 1fr",
  gap: 8,
  alignItems: "center",
  fontSize: 14,
},

carritoEscala: {
  textAlign: "left",
  color: "var(--text-soft)",
  fontSize: 13,
},

carritoPrecio: {
  textAlign: "left",
  fontSize: 13,
},

carritoCantidad: {
  width: 52,
  padding: 6,
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  textAlign: "center",
  boxSizing: "border-box",
},

selectorCantidad: {
  display: "flex",
  alignItems: "center",
  gap: 4,
},

btnCantidad: {
  width: 28,
  height: 30,
  padding: 0,
  border: "1px solid var(--border-strong)",
  borderRadius: 8,
  background: "var(--surface)",
  color: "var(--text)",
  fontSize: 18,
  fontWeight: 700,
  cursor: "pointer",
  flexShrink: 0,
},

carritoSubtotal: {
  textAlign: "right",
  fontWeight: 600,
  fontSize: 13,
},

btnDelete: {
  border: "none",
  background: "transparent",
  fontSize: 18,
  cursor: "pointer",
  padding: 0,
},

btnPrecioEditar: {
  border: "1px solid var(--border-strong)",
  borderRadius: 6,
  background: "transparent",
  color: "var(--text-soft)",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  padding: "1px 5px",
  lineHeight: 1.4,
},

btnPrecioEditarActivo: {
  border: "1px solid var(--primary)",
  borderRadius: 6,
  background: "var(--primary-soft)",
  color: "var(--primary)",
  fontSize: 11,
  fontWeight: 700,
  cursor: "pointer",
  padding: "1px 5px",
  lineHeight: 1.4,
},

btnPrecioReset: {
  border: "none",
  background: "transparent",
  color: "var(--text-muted)",
  fontSize: 11,
  cursor: "pointer",
  padding: "1px 3px",
  lineHeight: 1,
},

precioOriginalTachado: {
  textDecoration: "line-through",
  color: "var(--text-muted)",
  fontSize: 11,
},

precioEditadoActivo: {
  color: "var(--warning)",
  fontWeight: 700,
  fontSize: 13,
},

carritoEditarPrecio: {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  padding: "8px 10px",
  display: "flex",
  flexDirection: "column",
  gap: 8,
  marginTop: 2,
},

editarTipoGroup: {
  display: "flex",
  gap: 6,
},

editarTipoActivo: {
  border: "1px solid var(--primary)",
  borderRadius: 6,
  background: "var(--primary-soft)",
  color: "var(--primary)",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  padding: "4px 10px",
},

editarTipoInactivo: {
  border: "1px solid var(--border-strong)",
  borderRadius: 6,
  background: "transparent",
  color: "var(--text-soft)",
  fontSize: 12,
  cursor: "pointer",
  padding: "4px 10px",
},

editarInputGroup: {
  display: "flex",
  gap: 6,
  alignItems: "center",
},

editarPrecioInput: {
  flex: 1,
  padding: "6px 8px",
  borderRadius: 6,
  border: "1px solid var(--border-strong)",
  fontSize: 13,
  boxSizing: "border-box",
},

btnAplicarPrecio: {
  border: "none",
  borderRadius: 6,
  background: "var(--primary)",
  color: "#fff",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  padding: "6px 12px",
  whiteSpace: "nowrap",
},

btnCancelarPrecio: {
  border: "1px solid var(--border-strong)",
  borderRadius: 6,
  background: "transparent",
  color: "var(--text-soft)",
  fontSize: 12,
  cursor: "pointer",
  padding: "6px 10px",
  whiteSpace: "nowrap",
},
  resumenRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  inputDescuento: {
    width: 100,
    padding: 8,
    borderRadius: 8,
    border: "1px solid var(--border-strong)",
    textAlign: "right",
  },
  totalRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: 18,
    marginTop: 8,
    marginBottom: 16,
  },
  btnConfirmar: {
    width: "100%",
    padding: 14,
    border: "none",
    borderRadius: 12,
    background: "var(--success)",
    color: "var(--text-inverse)",
    fontSize: 16,
    fontWeight: 700,
  },
  resultadoCard: {
  borderBottom: "1px solid var(--border-subtle)",
  padding: "8px 0",
  display: "flex",
  flexDirection: "column",
  gap: 6,
},

resultadoLinea1: {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 8,
},

resultadoNombreCompleto: {
  fontWeight: 600,
  fontSize: 14,
  lineHeight: 1.2,
  flex: 1,
},

resultadoStock: {
  fontSize: 12,
  color: "var(--text-soft)",
  whiteSpace: "nowrap",
},

resultadoLinea2: {
  display: "grid",
  gridTemplateColumns: "1fr auto auto auto",
  gap: 8,
  alignItems: "center",
},

resultadoEscalas: {
  fontSize: 12,
  color: "var(--text-muted)",
  display: "flex",
  flexWrap: "wrap",
  gap: 6,
},

escalaInline: {
  whiteSpace: "nowrap",
},

inputCantidadBusqueda: {
  width: 52,
  padding: 6,
  borderRadius: 8,
  border: "1px solid var(--border-strong)",
  textAlign: "center",
  boxSizing: "border-box",
},

resultadoPrecioAplicado: {
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: "nowrap",
},

btnAgregar: {
  border: "none",
  borderRadius: 8,
  background: "var(--primary)",
  color: "var(--text-inverse)",
  width: 34,
  height: 34,
  fontSize: 18,
  fontWeight: 700,
},
clienteSeleccionadoBox: {
  marginTop: 10,
  padding: 10,
  border: "1px solid var(--border-success)",
  background: "var(--surface-success)",
  borderRadius: 10,
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: 10,
},

btnQuitarCliente: {
  border: "none",
  background: "var(--danger)",
  color: "var(--text-inverse)",
  padding: "8px 10px",
  borderRadius: 8,
  fontSize: 12,
},

clientesDropdown: {
  marginTop: 8,
  border: "1px solid var(--border)",
  borderRadius: 10,
  overflow: "hidden",
  background: "var(--surface)",
},

clienteItem: {
  padding: 10,
  borderBottom: "1px solid var(--border-subtle)",
  cursor: "pointer",
},

clienteNombre: {
  fontWeight: 600,
  fontSize: 14,
},

clienteExtra: {
  fontSize: 12,
  color: "var(--text-muted)",
  marginTop: 2,
},

clienteFallback: {
  marginTop: 8,
  fontSize: 12,
  color: "var(--text-muted)",
},
};
