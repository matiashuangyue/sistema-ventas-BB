import { useState } from "react";
import LoadingContent from "../../components/LoadingContent";
import { API_URL, apiFetch } from "../../config/api";
import styles from "./Auth.module.css";

const formularioVacio = { nombre: "", username: "", email: "", password: "" };

export default function Vendedores() {
  const [formulario, setFormulario] = useState(formularioVacio);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [usuarioCreado, setUsuarioCreado] = useState("");

  function actualizarCampo({ target: { name, value } }) {
    setFormulario((actual) => ({ ...actual, [name]: value }));
  }

  async function crearVendedor(evento) {
    evento.preventDefault();
    setGuardando(true);
    setError("");
    setUsuarioCreado("");

    try {
      const respuesta = await apiFetch(`${API_URL}/auth/vendedores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formulario),
      });
      const datos = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        setError(datos?.error || "No se pudo crear la cuenta de vendedor.");
        return;
      }

      setUsuarioCreado(datos?.username || formulario.username.trim().toLowerCase());
      setFormulario(formularioVacio);
    } catch {
      setError("No se pudo conectar para crear la cuenta. Intentá de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className={`${styles.card} ${styles.provisioning}`} aria-labelledby="crear-vendedor-titulo">
      <header>
        <h2 id="crear-vendedor-titulo" className={styles.provisioningTitle}>Crear vendedor</h2>
        <p className={styles.subtitle}>La cuenta permite registrar y consultar sus propias ventas.</p>
      </header>

      <form className={styles.form} onSubmit={crearVendedor}>
        <label className={`${styles.inputGroup} ${styles.label}`}>
          Nombre completo
          <input
            className={styles.input}
            name="nombre"
            autoComplete="off"
            required
            disabled={guardando}
            value={formulario.nombre}
            onChange={actualizarCampo}
          />
        </label>

        <label className={`${styles.inputGroup} ${styles.label}`}>
          Nombre de usuario
          <input
            className={styles.input}
            name="username"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            required
            disabled={guardando}
            value={formulario.username}
            onChange={actualizarCampo}
          />
        </label>

        <label className={`${styles.inputGroup} ${styles.label}`}>
          Correo electrónico
          <input
            className={styles.input}
            name="email"
            type="email"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            required
            disabled={guardando}
            value={formulario.email}
            onChange={actualizarCampo}
          />
        </label>

        <label className={`${styles.inputGroup} ${styles.label}`}>
          Contraseña
          <input
            className={styles.input}
            name="password"
            type="password"
            autoComplete="new-password"
            required
            disabled={guardando}
            value={formulario.password}
            onChange={actualizarCampo}
          />
        </label>

        <button
          className={`${styles.primaryButton} ${guardando ? styles.loading : ""}`}
          type="submit"
          disabled={guardando}
        >
          <LoadingContent loading={guardando} loadingText="Creando cuenta...">
            Crear cuenta de vendedor
          </LoadingContent>
        </button>

        {error && <p className={styles.errorBox} role="alert">{error}</p>}
        {usuarioCreado && (
          <p className={styles.successBox} role="status">
            La cuenta <strong>{usuarioCreado}</strong> ya puede iniciar sesión.
          </p>
        )}
      </form>
    </section>
  );
}
